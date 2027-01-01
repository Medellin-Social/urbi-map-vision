// Código QR en SVG, sin servicios externos.
import { useMemo } from "react";
import qrcode from "qrcode-generator";

export function Qr({ texto, lado = 160, etiqueta }: { texto: string; lado?: number; etiqueta: string }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, "M");
    q.addData(texto);
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { n: n + 8, d };
  }, [texto]);
  return (
    <svg role="img" aria-label={etiqueta} width={lado} height={lado} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" style={{ background: "#fff", borderRadius: 10, maxWidth: "100%" }}>
      <path d={d} fill="#111418" />
    </svg>
  );
}
