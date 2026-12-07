// Vista del lienzo (pan/zoom) como un viewBox en metros. "Ajustar" = vista base.
import { useCallback, useEffect, useState } from "react";

export interface View { x: number; y: number; w: number; h: number }
export const MAX_ZOOM = 6;

export function parseViewBox(vb: string): View {
  const [x, y, w, h] = vb.split(" ").map(Number);
  return { x, y, w, h };
}

export function useViewport(base: View) {
  const [view, setView] = useState<View>(base);
  const key = `${base.x}|${base.y}|${base.w}|${base.h}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setView(base), [key]);

  const clamp = useCallback((v: View): View => {
    let { w, h } = v;
    const k = base.w / w;
    if (k <= 1.001) return base;                       // nunca más lejos que "ajustar"
    if (k > MAX_ZOOM) { w = base.w / MAX_ZOOM; h = base.h / MAX_ZOOM; }
    const cx = Math.min(base.x + base.w, Math.max(base.x, v.x + v.w / 2));
    const cy = Math.min(base.y + base.h, Math.max(base.y, v.y + v.h / 2));
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  /** Zoom manteniendo fijo el punto p (en metros) bajo el cursor/dedos. */
  const zoomAt = useCallback((factor: number, p: { x: number; y: number }) => setView((v) => {
    const w = v.w / factor, h = v.h / factor;
    return clamp({ x: p.x - (p.x - v.x) * (w / v.w), y: p.y - (p.y - v.y) * (h / v.h), w, h });
  }), [clamp]);
  const panBy = useCallback((dx: number, dy: number) => setView((v) => clamp({ ...v, x: v.x - dx, y: v.y - dy })), [clamp]);
  const set = useCallback((v: View) => setView(clamp(v)), [clamp]);
  const reset = useCallback(() => setView(base), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  return { view, zoom: base.w / view.w, zoomAt, panBy, set, reset };
}
