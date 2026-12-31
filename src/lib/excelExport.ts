/**
 * "Export to Excel" for every page.
 *
 * Every KPI card, chart and table on a page registers the numbers it shows
 * (useExportKpi / useExportTable). The Export button collects what is on the
 * page right now — filters and all — and writes one .xlsx: a Summary sheet
 * (page, time, KPIs) and one sheet per TABLE, with every row of the table
 * (not just the top 10 / the first page shown). Graphs register as
 * `chart: true` and are not written to the file.
 *
 * The .xlsx file is written here (plain zip + XML), so no extra package is needed.
 */
import { createContext, isValidElement, useContext, useEffect, useRef, type ReactNode, type RefObject } from 'react';

export type Cell = string | number | boolean | null | undefined;
export type Row = Record<string, Cell>;

interface Entry {
  /** 'chart' = numbers behind a graph: kept for the page but NOT written to Excel */
  kind: 'table' | 'kpi' | 'chart';
  title: string;
  subtitle?: string;
  rows: Row[];
  el: () => HTMLElement | null;
}

const registry = new Map<number, Entry>();
let seq = 0;

/** Set by ChartCard so the charts inside it know their title. */
export interface ExportCard { title: string; subtitle?: string; ref: RefObject<HTMLElement> }
export const ExportCardContext = createContext<ExportCard | null>(null);

function useId(): number {
  const id = useRef<number>(0);
  if (!id.current) id.current = ++seq;
  return id.current;
}

/**
 * Register the rows a chart or table shows. Inside a ChartCard the card's
 * title names the sheet; elsewhere pass `title` (and `ref` for its position).
 */
export function useExportTable(rows: Row[] | null | undefined, opts: { title?: string; subtitle?: string; ref?: RefObject<HTMLElement>; fallbackTitle?: string; chart?: boolean } = {}) {
  const card = useContext(ExportCardContext);
  const id = useId();
  const title = opts.title ?? card?.title ?? opts.fallbackTitle;
  const ref = card && !opts.title ? card.ref : opts.ref ?? card?.ref;
  useEffect(() => {
    if (!title || !rows) registry.delete(id);
    else registry.set(id, { kind: opts.chart ? 'chart' : 'table', title, subtitle: opts.subtitle ?? card?.subtitle, rows, el: () => ref?.current ?? document.querySelector('main') });
  });
  useEffect(() => () => { registry.delete(id); }, [id]);
}

/**
 * Register a table's FULL rows from inside its ChartCard (for tables that only
 * show the top 10 / 20 or one page on screen). Renders nothing.
 */
export function ExportRows({ rows, title }: { rows: Row[]; title?: string }): null {
  useExportTable(rows, title ? { title } : {});
  return null;
}

/** Register a KPI card (goes on the Summary sheet). */
export function useExportKpi(ref: RefObject<HTMLElement>, label: string, value: Cell, note?: string) {
  const id = useId();
  useEffect(() => {
    registry.set(id, { kind: 'kpi', title: label, rows: [{ KPI: label, Value: value, Note: note ?? '' }], el: () => ref.current });
  });
  useEffect(() => () => { registry.delete(id); }, [id]);
}

/** label / value rows with a share-of-total column, for bar, pie and donut charts. */
export function shareRows(data: { label: string; value: number }[], valueHeader = 'Value', extra?: (i: number) => Row): Row[] {
  const total = data.reduce((s, d) => s + Math.max(0, d.value || 0), 0);
  return data.map((d, i) => ({
    Name: d.label,
    [valueHeader]: round(d.value),
    'Share %': total > 0 ? round((Math.max(0, d.value || 0) / total) * 100, 1) : 0,
    ...(extra ? extra(i) : {}),
  }));
}

export const round = (v: number, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : 0);
export const valueHeader = (fmt?: string) => (fmt === 'currency' ? 'Amount (₹)' : 'Value');

/** Plain text of what a table cell shows (for tables whose cells are JSX). */
export function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join('');
  if (isValidElement(node)) {
    const el = node as { type: unknown; props: { children?: ReactNode } & Record<string, unknown> };
    if (typeof el.type === 'function') {
      // Small display components (chips, pills): render them as text
      try { return nodeText((el.type as (p: unknown) => ReactNode)(el.props)); } catch { return ''; }
    }
    return nodeText(el.props.children);
  }
  return '';
}

/** "1,234" / "₹1,234" become numbers so Excel can add them up; everything else stays text. */
export function toCell(v: string): Cell {
  const t = v.trim();
  if (t === '—' || t === '-') return '';
  if (/^-?₹?\s?[\d,]+(\.\d+)?$/.test(t) && /\d/.test(t)) {
    const n = Number(t.replace(/[₹,\s]/g, ''));
    if (Number.isFinite(n)) return n;
  }
  return t;
}

/** Rows for a table given its columns: { label, value(row) }. */
export function columnRows<T>(rows: T[], cols: { label: string; value: (r: T) => Cell | ReactNode }[]): Row[] {
  return rows.map((r) => Object.fromEntries(cols.map((c) => {
    const v = c.value(r);
    return [c.label, typeof v === 'number' ? round(v) : typeof v === 'string' ? toCell(v) : nodeText(v as ReactNode)];
  })));
}

// ---------------------------------------------------------------------------
// Collect what is on screen and download it
// ---------------------------------------------------------------------------

/**
 * A page can replace what "Export Excel" writes (e.g. the Overview: every order + product
 * line, no KPIs or graphs). The latest page that registered one wins while it is on screen.
 */
let pageExporter: ((pageName: string) => void) | null = null;
export function useExportOverride(fn: ((pageName: string) => void) | null) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!fn) return;
    const call = (n: string) => ref.current?.(n);
    pageExporter = call;
    return () => { if (pageExporter === call) pageExporter = null; };
  }, [!!fn]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Write plain data sheets (no Summary sheet), header in the given colour (RRGGBB). */
export function exportDataSheets(fileStem: string, sheets: Sheet[], headerRgb = '93272C'): void {
  const day = new Date().toISOString().slice(0, 10);
  download(`${fileStem.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}_${day}.xlsx`, buildXlsx(sheets, headerRgb));
}

export function exportPage(pageName: string, notes: string[] = []): number {
  if (pageExporter) { pageExporter(pageName); return 1; }
  // Only KPIs and tables go to Excel — the numbers behind graphs are left out.
  const live = [...registry.values()].filter((e) => {
    if (e.kind === 'chart') return false;
    const el = e.el();
    return !!el && el.isConnected && e.rows.length > 0;
  });
  const pos = (a: Entry, b: Entry) => {
    const ea = a.el()!, eb = b.el()!;
    if (ea === eb) return 0;
    return ea.compareDocumentPosition(eb) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  };
  // Plain <table>s on the page that don't register their data: read them off the screen
  document.querySelectorAll<HTMLTableElement>('table:not([data-export-skip])').forEach((t) => {
    if (!t.isConnected || t.closest('[data-export-skip]') || !t.offsetParent) return;
    const rows = scrapeTable(t);
    if (!rows.length) return;
    const title = t.closest('[data-export-title]')?.getAttribute('data-export-title') || 'Table';
    const subtitle = t.closest('[data-export-title]')?.getAttribute('data-export-subtitle') || undefined;
    live.push({ kind: 'table', title, subtitle, rows, el: () => t });
  });
  live.sort(pos);
  const kpis = live.filter((e) => e.kind === 'kpi').flatMap((e) => e.rows);
  const tables = live.filter((e) => e.kind === 'table');

  const now = new Date();
  const stamp = now.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const sheets: Sheet[] = [{
    name: 'Summary',
    title: `Ritvaa · ${pageName}`,
    lines: [`Exported ${stamp}`, ...notes],
    rows: kpis,
    empty: 'No KPI cards on this page.',
  }];
  for (const t of tables) sheets.push({ name: t.title, title: t.title, lines: t.subtitle ? [t.subtitle] : [], rows: t.rows });

  const day = now.toISOString().slice(0, 10);
  const file = `Ritvaa_${pageName.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}_${day}.xlsx`;
  download(file, buildXlsx(sheets));
  return tables.length;
}

function scrapeTable(t: HTMLTableElement): Row[] {
  // Text of a cell: its words separated by spaces, leaving out thumbnails / icons marked data-export-ignore
  const text = (c: Element) => {
    const parts: string[] = [];
    const walk = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n.parentElement?.closest('[data-export-ignore]')) continue;
      const t = (n.textContent ?? '').trim();
      if (t) parts.push(t);
    }
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  };
  let head = [...t.querySelectorAll('thead tr:last-child th, thead tr:last-child td')].map(text);
  const body = [...t.querySelectorAll('tbody tr')];
  if (!head.length && body.length) head = [...body[0].children].map((_, i) => `Column ${i + 1}`);
  const names = head.map((h, i) => h || (i === 0 ? '#' : `Column ${i + 1}`));
  // Same column name twice → add a number
  const seen = new Map<string, number>();
  const keys = names.map((n) => { const k = (seen.get(n) ?? 0) + 1; seen.set(n, k); return k > 1 ? `${n} ${k}` : n; });
  const out: Row[] = [];
  for (const tr of body) {
    const cells = [...tr.children].filter((c) => c.tagName === 'TD' || c.tagName === 'TH');
    if (!cells.length) continue;
    const row: Row = {};
    let any = false;
    // (a single wide cell — a group heading — lands in the first column)
    cells.forEach((c, i) => {
      const v = toCell(text(c));
      if (v !== '') any = true;
      row[keys[i] ?? `Column ${i + 1}`] = v;
    });
    if (any) out.push(row);
  }
  return out;
}

function download(name: string, bytes: Uint8Array) {
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// ---------------------------------------------------------------------------
// .xlsx writer
// ---------------------------------------------------------------------------

export interface Sheet { name: string; title: string; lines: string[]; rows: Row[]; empty?: string }

const esc = (s: string) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function colName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function sheetNames(sheets: Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s) => {
    const base = (s.name.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '') || 'Sheet').slice(0, 31).trim();
    let name = base;
    for (let k = 2; used.has(name.toLowerCase()); k++) name = `${base.slice(0, 31 - String(k).length - 3)} (${k})`;
    used.add(name.toLowerCase());
    return name;
  });
}

// Styles: 0 normal, 1 header, 2 title, 3 whole number, 4 decimal, 5 note
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00"/></numFmts>
<fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF4C1D95"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF6D28D9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function cellXml(ref: string, v: Cell, style?: number): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number' && Number.isFinite(v)) {
    const s = style ?? (Number.isInteger(v) ? 3 : 4);
    return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
  }
  if (typeof v === 'boolean') return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t>${v ? 'Yes' : 'No'}</t></is></c>`;
  return `<c r="${ref}" t="inlineStr"${style ? ` s="${style}"` : ''}><is><t xml:space="preserve">${esc(String(v))}</t></is></c>`;
}

function sheetXml(s: Sheet): { xml: string; filter?: string } {
  const cols: string[] = [];
  for (const r of s.rows) for (const k of Object.keys(r)) if (!cols.includes(k)) cols.push(k);
  const out: string[] = [];
  let r = 1;
  out.push(`<row r="${r}">${cellXml(`A${r}`, s.title, 2)}</row>`); r++;
  for (const line of s.lines) { out.push(`<row r="${r}">${cellXml(`A${r}`, line, 5)}</row>`); r++; }
  r++; // blank line
  const head = r;
  let filter: string | undefined;
  if (cols.length && s.rows.length) {
    out.push(`<row r="${r}">${cols.map((c, i) => cellXml(`${colName(i)}${r}`, c, 1)).join('')}</row>`); r++;
    for (const row of s.rows) {
      out.push(`<row r="${r}">${cols.map((c, i) => cellXml(`${colName(i)}${r}`, row[c])).join('')}</row>`); r++;
    }
    filter = `$A$${head}:$${colName(cols.length - 1)}$${r - 1}`;
  } else if (s.empty) {
    out.push(`<row r="${r}">${cellXml(`A${r}`, s.empty, 5)}</row>`);
  }
  // Column widths from the longest value (capped)
  const widths = cols.map((c) => Math.min(60, Math.max(10, c.length + 2, ...s.rows.slice(0, 500).map((row) => {
    const v = row[c];
    return v === null || v === undefined ? 0 : (typeof v === 'number' ? v.toLocaleString('en-IN').length + 2 : String(v).length + 2);
  }))));
  if (!widths.length) widths.push(60);
  else widths[0] = Math.max(widths[0], Math.min(60, s.title.length * 0.9));
  const colsXml = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.round(w)}" customWidth="1"/>`).join('')}</cols>`;
  const pane = filter ? `<pane ySplit="${head}" topLeftCell="A${head + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>${colsXml}<sheetData>${out.join('')}</sheetData>${filter ? `<autoFilter ref="${filter.replace(/\$/g, '')}"/>` : ''}</worksheet>`;
  return { xml, filter };
}

export function buildXlsx(sheets: Sheet[], headerRgb = '6D28D9'): Uint8Array {
  const names = sheetNames(sheets);
  const built = sheets.map(sheetXml);
  const files: [string, string][] = [];
  files.push(['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${built.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`]);
  files.push(['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  const defined = built.map((b, i) => (b.filter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(names[i].replace(/'/g, "''"))}'!${b.filter}</definedName>` : '')).join('');
  files.push(['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${defined ? `<definedNames>${defined}</definedNames>` : ''}</workbook>`]);
  files.push(['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${built.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${built.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`]);
  files.push(['xl/styles.xml', STYLES.replace('FF6D28D9', `FF${headerRgb.replace('#', '').toUpperCase()}`)]);
  built.forEach((b, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, b.xml]));
  return zip(files);
}

// Minimal zip (files stored, not compressed)
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [string, string][]): Uint8Array {
  const enc = new TextEncoder();
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, text] of files) {
    const nameB = enc.encode(name);
    const data = enc.encode(text);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameB.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true); lv.setUint16(12, date, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, nameB.length, true); lv.setUint16(28, 0, true);
    local.set(nameB, 30);
    const cen = new Uint8Array(46 + nameB.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true); cv.setUint16(14, date, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, nameB.length, true);
    cv.setUint32(42, offset, true);
    cen.set(nameB, 46);
    parts.push(local, data);
    central.push(cen);
    offset += local.length + data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true); ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const a of all) { out.set(a, p); p += a.length; }
  return out;
}
