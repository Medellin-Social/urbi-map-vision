// Render read-only de un plano esquemático (muros poché + cuartos por zona + etiquetas).
// viewBox en metros → todo escala con el contenedor. Usado por el viewer del listing
// y como base visual del editor.
import { ZONE, WALL, roomArea, readFloorPlan, type FloorPlan, type Room } from "@/lib/floorplan";

const INSET = 0.055;   // medio muro interior (m)

export function RoomLabel({ r }: { r: Room }) {
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const small = r.w < 1.8 || r.h < 1.1;
  if (small) {
    return <text x={cx} y={cy + 0.12} textAnchor="middle" fontSize={0.3} fontWeight={600} fill="#1C2521">{r.n || ZONE[r.t].label}</text>;
  }
  return (
    <g>
      <text x={cx} y={cy - 0.05} textAnchor="middle" fontSize={0.38} fontWeight={600} fill="#1C2521">{r.n || ZONE[r.t].label}</text>
      <text x={cx} y={cy + 0.42} textAnchor="middle" fontSize={0.3} fill="#5A635C">{roomArea(r).toFixed(1)} m²</text>
    </g>
  );
}

export function FloorplanSvg({ plan, className }: { plan: FloorPlan; className?: string }) {
  const { W, H, rooms } = plan;
  return (
    <svg viewBox={`-0.15 -0.15 ${W + 0.3} ${H + 0.3}`} className={className}
         style={{ width: "100%", height: "auto", display: "block" }}
         role="img" aria-label="Plano esquemático del inmueble">
      {/* poché: huella sólida; cuartos restados dejan los muros */}
      <rect x={0} y={0} width={W} height={H} fill={WALL} />
      {rooms.map((r, i) => (
        <rect key={i} x={r.x + INSET} y={r.y + INSET} width={Math.max(0, r.w - 2 * INSET)} height={Math.max(0, r.h - 2 * INSET)}
              fill={ZONE[r.t].fill} stroke={WALL} strokeWidth={0.03} />
      ))}
      <rect x={0} y={0} width={W} height={H} fill="none" stroke={WALL} strokeWidth={0.11} />
      {rooms.map((r, i) => <RoomLabel key={`l${i}`} r={r} />)}
    </svg>
  );
}

// Viewer para el listing público: lee caracteristicas.floorplan y lo pinta read-only.
export function FloorplanViewer({ c }: { c?: Record<string, unknown> | null }) {
  const plan = readFloorPlan(c);
  if (!plan) return null;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#111418]">Plano</h3>
        <span className="text-[10px] text-[#8A9088]">esquemático · no oficial</span>
      </div>
      <div className="rounded-xl border border-[#E5E0D5] bg-[#F7F5F0] p-2">
        <FloorplanSvg plan={plan} />
      </div>
    </div>
  );
}
