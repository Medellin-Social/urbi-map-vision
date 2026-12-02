// Posiciona el tooltip de los tours guiados DENTRO del viewport visible.
// En móvil el navegador reserva una franja (barra de URL / botón atrás) que
// `window.innerHeight` incluye pero que tapa lo que quede debajo — por eso el
// botón "Siguiente" quedaba inalcanzable. Usamos `visualViewport` (área real
// visible) + la altura MEDIDA de la tarjeta para clamping: la tarjeta completa
// (con su botón) siempre cabe por encima del chrome del navegador.
import { useEffect, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

const GAP = 24; // separación del elemento resaltado (PAD*2 + 8 aprox.)
const SAFE = 20; // margen inferior sobre el chrome / notch
const CARD_W = 320;

function readVp() {
  if (typeof window === "undefined") return { h: 800, top: 0, w: 360 };
  const vv = window.visualViewport;
  return {
    h: vv?.height ?? window.innerHeight,
    top: vv?.offsetTop ?? 0,
    w: vv?.width ?? window.innerWidth,
  };
}

export function useTourTooltipStyle(
  rect: DOMRect | null,
  tooltipRef: RefObject<HTMLElement | null>,
  dep: unknown, // cambia (p.ej. el paso) → re-medir la tarjeta
): React.CSSProperties {
  const [tipH, setTipH] = useState(0);
  const [vp, setVp] = useState(readVp);

  // El chrome del navegador aparece/desaparece al scrollear → recolocar.
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    const update = () => setVp(readVp());
    update();
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // Medir la altura real de la tarjeta (varía según el texto del paso / idioma).
  useLayoutEffect(() => {
    if (tooltipRef.current) setTipH(tooltipRef.current.offsetHeight);
  }, [dep, rect, vp.h, tooltipRef]);

  if (!rect) {
    // Sin objetivo → centrado en el área VISIBLE (no detrás del chrome).
    return {
      position: "fixed",
      left: 0,
      top: vp.top,
      width: vp.w,
      height: vp.h,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
    };
  }

  const h = tipH || 240; // fallback hasta la primera medición
  let top = rect.bottom + GAP; // preferir debajo del elemento
  if (top + h > vp.top + vp.h - SAFE) top = rect.top - GAP - h; // no cabe → arriba
  // Clamp final: la tarjeta entera dentro del viewport visible.
  top = Math.max(vp.top + SAFE, Math.min(top, vp.top + vp.h - h - SAFE));
  const left = Math.min(Math.max(rect.left, 16), Math.max(16, vp.w - CARD_W - 16));

  return { position: "fixed", left, top };
}
