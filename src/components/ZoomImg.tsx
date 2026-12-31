import { useState, type ImgHTMLAttributes } from 'react';

/**
 * Product picture that zooms into the spot under the mouse (as on Trending).
 * The parent must clip (overflow-hidden) and be the same size as the picture.
 */
export function ZoomImg({ zoom = 1.9, className = '', style, onMouseMove, onMouseLeave, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { zoom?: number }) {
  const [origin, setOrigin] = useState<string | null>(null);
  return (
    <img
      {...rest}
      className={`${className} transition-transform duration-300 ease-out will-change-transform`}
      style={{ ...style, transform: origin ? `scale(${zoom})` : undefined, transformOrigin: origin ?? 'center' }}
      onMouseMove={(e) => {
        const box = (e.currentTarget.parentElement ?? e.currentTarget).getBoundingClientRect();
        const x = Math.min(100, Math.max(0, ((e.clientX - box.left) / box.width) * 100));
        const y = Math.min(100, Math.max(0, ((e.clientY - box.top) / box.height) * 100));
        setOrigin(`${x}% ${y}%`);
        onMouseMove?.(e);
      }}
      onMouseLeave={(e) => { setOrigin(null); onMouseLeave?.(e); }}
    />
  );
}
