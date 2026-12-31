/**
 * A very small PDF writer (no library needed): A4 pages (or any size, e.g. A3 landscape) with text (Helvetica /
 * Helvetica-Bold), filled / stroked rectangles, lines and JPEG pictures.
 * Coordinates are in points from the TOP-left corner (converted here).
 */

export const A4 = { w: 595.28, h: 841.89 };
/** A3 turned sideways (wide tables). */
export const A3_LANDSCAPE = { w: 1190.55, h: 841.89 };
export interface PageSize { w: number; h: number }
type RGB = [number, number, number];
export interface PdfImage { id: string; w: number; h: number; bytes: Uint8Array }

const enc = new TextEncoder();
/** Page content as single bytes (WinAnsi), so · é etc. print right. */
const latin1 = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff; return b; };
const col = (c: RGB) => c.map((v) => (v / 255).toFixed(3)).join(' ');

/** Text as WinAnsi (Latin-1) bytes in a PDF string; other characters become close ASCII. */
function pdfText(s: string): string {
  const t = s
    .replace(/[‘’‛′]/g, "'").replace(/[“”″]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/₹/g, 'Rs ')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, (ch) => ch.normalize('NFKD').replace(/[^\x20-\x7e]/g, ''));
  return '(' + t.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
}

// Helvetica widths (per 1000 em) for printable ASCII — used for wrapping / centring
const HW = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HBW = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
export function textWidth(s: string, size: number, bold = false): number {
  const w = bold ? HBW : HW;
  let t = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); t += c >= 32 && c <= 126 ? w[c - 32] : c === 0xb7 ? 278 : 556; }
  return (t * size) / 1000;
}
/** Splits text into lines that fit maxWidth (at most maxLines; the last one gets "..."). */
export function wrap(s: string, size: number, maxWidth: number, maxLines = 2, bold = false): string[] {
  const words = s.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(next, size, bold) <= maxWidth) { cur = next; continue; }
    if (cur) lines.push(cur);
    cur = w;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const keep = lines.slice(0, maxLines);
    let last = keep[maxLines - 1];
    while (last && textWidth(last + '...', size, bold) > maxWidth) last = last.slice(0, -1);
    keep[maxLines - 1] = last.trimEnd() + '...';
    return keep;
  }
  return lines;
}

class Page {
  ops: string[] = [];
  images = new Set<string>();
  readonly w: number;
  readonly h: number;
  constructor(size: PageSize = A4) { this.w = size.w; this.h = size.h; }
  rect(x: number, y: number, w: number, h: number, fill?: RGB, stroke?: RGB, lw = 0.6) {
    const Y = this.h - y - h;
    if (fill) this.ops.push(`${col(fill)} rg`);
    if (stroke) this.ops.push(`${col(stroke)} RG ${lw} w`);
    this.ops.push(`${x.toFixed(2)} ${Y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re ${fill && stroke ? 'B' : fill ? 'f' : 'S'}`);
  }
  line(x1: number, y1: number, x2: number, y2: number, c: RGB, lw = 0.6) {
    this.ops.push(`${col(c)} RG ${lw} w ${x1.toFixed(2)} ${(this.h - y1).toFixed(2)} m ${x2.toFixed(2)} ${(this.h - y2).toFixed(2)} l S`);
  }
  /** y = baseline from the top. */
  text(s: string, x: number, y: number, size: number, c: RGB, bold = false, align: 'left' | 'right' | 'center' = 'left', spacing = 0) {
    let X = x;
    const w = textWidth(s, size, bold) + spacing * Math.max(0, s.length - 1);
    if (align === 'right') X = x - w; else if (align === 'center') X = x - w / 2;
    this.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${col(c)} rg ${spacing ? `${spacing} Tc ` : ''}${X.toFixed(2)} ${(this.h - y).toFixed(2)} Td ${pdfText(s)} Tj ${spacing ? '0 Tc ' : ''}ET`);
  }
  image(img: PdfImage, x: number, y: number, w: number, h: number) {
    this.images.add(img.id);
    this.ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${x.toFixed(2)} ${(this.h - y - h).toFixed(2)} cm /${img.id} Do Q`);
  }
}

export class PdfDoc {
  pages: Page[] = [];
  private imgs = new Map<string, PdfImage>();
  addPage(size: PageSize = A4): Page { const p = new Page(size); this.pages.push(p); return p; }
  addJpeg(bytes: Uint8Array, w: number, h: number): PdfImage {
    const img = { id: `Im${this.imgs.size + 1}`, w, h, bytes };
    this.imgs.set(img.id, img);
    return img;
  }
  save(title = 'Report'): Blob {
    const chunks: Uint8Array[] = [];
    const offsets: number[] = [];
    let len = 0;
    const put = (x: string | Uint8Array) => { const b = typeof x === 'string' ? enc.encode(x) : x; chunks.push(b); len += b.length; };
    const obj = (n: number, body: () => void) => { offsets[n] = len; put(`${n} 0 obj\n`); body(); put('\nendobj\n'); };
    put('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    // 1 catalog, 2 pages, 3 F1, 4 F2, 5 info, then images, then page + content pairs
    const imgList = [...this.imgs.values()];
    const imgNum = new Map(imgList.map((im, i) => [im.id, 6 + i]));
    const firstPage = 6 + imgList.length;
    const pageNums = this.pages.map((_, i) => firstPage + i * 2);
    obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => put(`<< /Type /Pages /Count ${this.pages.length} /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] >>`));
    obj(3, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'));
    obj(4, () => put('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'));
    obj(5, () => put(`<< /Title ${pdfText(title)} /Producer (Ritvaa dashboard) >>`));
    for (const im of imgList) {
      obj(imgNum.get(im.id)!, () => {
        put(`<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`);
        put(im.bytes);
        put('\nendstream');
      });
    }
    this.pages.forEach((p, i) => {
      const n = pageNums[i];
      const xo = [...p.images].map((id) => `/${id} ${imgNum.get(id)} 0 R`).join(' ');
      obj(n, () => put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.w} ${p.h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>${xo ? ` /XObject << ${xo} >>` : ''} >> /Contents ${n + 1} 0 R >>`));
      const content = latin1(p.ops.join('\n'));
      obj(n + 1, () => { put(`<< /Length ${content.length} >>\nstream\n`); put(content); put('\nendstream'); });
    });
    const total = firstPage + this.pages.length * 2;
    const xref = len;
    let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let i = 1; i < total; i++) x += `${String(offsets[i] ?? 0).padStart(10, '0')} 00000 n \n`;
    put(x);
    put(`trailer\n<< /Size ${total} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(chunks, { type: 'application/pdf' });
  }
}

/** Any picture (data URL) -> JPEG bytes on a white background, at most `max` px. */
export function toJpeg(src: string, max = 520): Promise<{ bytes: Uint8Array; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const s = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
      const w = Math.max(1, Math.round(im.naturalWidth * s)), h = Math.max(1, Math.round(im.naturalHeight * s));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const g = c.getContext('2d');
      if (!g) return resolve(null);
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      g.drawImage(im, 0, 0, w, h);
      const b64 = c.toDataURL('image/jpeg', 0.86).split(',')[1];
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      resolve({ bytes, w, h });
    };
    im.onerror = () => resolve(null);
    im.src = src;
  });
}
