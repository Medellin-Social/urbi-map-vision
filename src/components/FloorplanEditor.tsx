// Editor interactivo de planta (1 nivel). Arrastra para mover, esquina para
// redimensionar; agregar/renombrar/cambiar tipo/borrar cuartos. Sin dependencias:
// coords de puntero → metros vía getScreenCTM; snap a 0.25 m.
import { useRef, useState } from "react";
import { Plus, X } from "@/lib/icons";
import {
  ZONE, ROOM_TYPES, WALL, ACCENT, totalArea, clampRoom, snap, MIN_SIDE,
  type FloorPlan, type Room, type RoomType,
} from "@/lib/floorplan";
import { RoomLabel } from "@/components/FloorplanSvg";

const UI = { ink: "#111418", sub: "#5B5F5C", muted: "#6E726E", line: "#E7E2D6", card: "#FFFFFF", soft: "#F6F3EC", brand: "#0F8A4F", bad: "#d03b3b" };
const DEFAULT_NAME: Record<RoomType, string> = { social: "Sala", serv: "Cocina", alc: "Alcoba", wet: "Baño", hall: "Circulación", closet: "Clóset" };

type Drag = { mode: "move" | "resize"; i: number; sm: { x: number; y: number }; s: { x: number; y: number; w: number; h: number } } | null;

export function FloorplanEditorModal({
  initial, area, onSave, onClose,
}: { initial: FloorPlan; area?: number | null; onSave: (p: FloorPlan) => void; onClose: () => void }) {
  const [plan, setPlan] = useState<FloorPlan>(initial);
  const [sel, setSel] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const drag = useRef<Drag>(null);

  const toMeter = (e: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const m = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: m.x, y: m.y };
  };

  const startDrag = (e: React.PointerEvent, i: number, mode: "move" | "resize") => {
    e.stopPropagation();
    setSel(i); setAddOpen(false);
    const r = plan.rooms[i];
    drag.current = { mode, i, sm: toMeter(e), s: { x: r.x, y: r.y, w: r.w, h: r.h } };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const m = toMeter(e);
    setPlan((p) => {
      const rooms = p.rooms.slice();
      const r = { ...rooms[d.i] };
      if (d.mode === "move") { r.x = snap(d.s.x + (m.x - d.sm.x)); r.y = snap(d.s.y + (m.y - d.sm.y)); }
      else { r.w = snap(Math.max(MIN_SIDE, d.s.w + (m.x - d.sm.x))); r.h = snap(Math.max(MIN_SIDE, d.s.h + (m.y - d.sm.y))); }
      rooms[d.i] = clampRoom(r, p.W, p.H);
      return { ...p, rooms };
    });
  };
  const endDrag = (e: React.PointerEvent) => {
    if (drag.current) { svgRef.current?.releasePointerCapture(e.pointerId); drag.current = null; }
  };

  const update = (patch: Partial<Room>) =>
    setPlan((p) => { if (sel == null) return p; const rooms = p.rooms.slice(); rooms[sel] = { ...rooms[sel], ...patch }; return { ...p, rooms }; });
  const addRoom = (t: RoomType) => {
    setPlan((p) => {
      const r = clampRoom({ t, n: DEFAULT_NAME[t], x: p.W / 2 - 1.5, y: p.H / 2 - 1.5, w: 3, h: 3 }, p.W, p.H);
      const rooms = [...p.rooms, r];
      setSel(rooms.length - 1);
      return { ...p, rooms };
    });
    setAddOpen(false);
  };
  const delRoom = () => setPlan((p) => { if (sel == null) return p; const rooms = p.rooms.filter((_, i) => i !== sel); setSel(null); return { ...p, rooms }; });

  const tot = totalArea(plan);
  const deviates = area && area > 0 ? Math.abs(tot - area) / area > 0.15 : false;
  const hs = 0.5; // lado del handle (m)

  return (
    <div className="fixed inset-0 z-[60] flex flex-col" role="dialog" aria-modal="true" aria-label="Editar planta">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <div className="paper-theme relative m-auto flex max-h-[96vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border shadow-2xl" style={{ borderColor: UI.line, background: UI.card }}>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3 sm:px-6" style={{ borderColor: UI.line, background: UI.soft }}>
          <div>
            <h3 className="text-[16px] font-bold tracking-tight" style={{ color: UI.ink }}>Editar planta</h3>
            <p className="text-[11px]" style={{ color: UI.muted }}>Arrastra para mover · esquina para redimensionar · esquemático, no oficial</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: UI.muted }}><X className="h-5 w-5" /></button>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2.5 sm:px-6" style={{ borderColor: UI.line, background: UI.card }}>
          <div className="relative">
            <button onClick={() => setAddOpen((v) => !v)} className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-white" style={{ background: UI.brand }}>
              <Plus className="h-4 w-4" /> Cuarto
            </button>
            {addOpen && (
              <div className="absolute left-0 top-full z-10 mt-1 grid w-44 gap-1 rounded-xl border p-1.5 shadow-lg" style={{ borderColor: UI.line, background: UI.card }}>
                {ROOM_TYPES.map((t) => (
                  <button key={t} onClick={() => addRoom(t)} className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-black/5" style={{ color: UI.ink }}>
                    <span className="h-3.5 w-3.5 rounded border" style={{ background: ZONE[t].fill, borderColor: WALL }} /> {ZONE[t].label}
                  </button>
                ))}
              </div>
            )}
          </div>
          {sel != null && plan.rooms[sel] ? (
            <>
              <input value={plan.rooms[sel].n} onChange={(e) => update({ n: e.target.value })} maxLength={24} placeholder="Nombre"
                     className="min-h-[40px] w-36 rounded-lg border px-3 text-sm outline-none" style={{ borderColor: UI.line, color: UI.ink }} />
              <select value={plan.rooms[sel].t} onChange={(e) => update({ t: e.target.value as RoomType })}
                      className="min-h-[40px] rounded-lg border px-2 text-sm" style={{ borderColor: UI.line, color: UI.ink }}>
                {ROOM_TYPES.map((t) => <option key={t} value={t}>{ZONE[t].label}</option>)}
              </select>
              <button onClick={delRoom} className="min-h-[40px] rounded-lg border px-3 text-sm font-medium" style={{ borderColor: UI.line, color: UI.bad }}>Borrar</button>
            </>
          ) : (
            <span className="text-xs" style={{ color: UI.muted }}>Toca un cuarto para editarlo</span>
          )}
        </div>

        {/* Lienzo */}
        <div className="flex-1 overflow-auto p-3 sm:p-5" style={{ background: UI.soft }}>
          <svg
            ref={svgRef}
            viewBox={`-0.4 -0.4 ${plan.W + 0.8} ${plan.H + 0.8}`}
            style={{ width: "100%", height: "auto", display: "block", maxHeight: "62vh", touchAction: "none" }}
            onPointerDown={() => { setSel(null); setAddOpen(false); }}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* poché */}
            <rect x={0} y={0} width={plan.W} height={plan.H} fill={WALL} />
            {plan.rooms.map((r, i) => {
              const on = i === sel;
              return (
                <g key={i}>
                  <rect
                    x={r.x + 0.055} y={r.y + 0.055} width={Math.max(0, r.w - 0.11)} height={Math.max(0, r.h - 0.11)}
                    fill={ZONE[r.t].fill} stroke={on ? ACCENT : WALL} strokeWidth={on ? 0.08 : 0.03}
                    style={{ cursor: "move" }}
                    onPointerDown={(e) => startDrag(e, i, "move")}
                  />
                  <RoomLabel r={r} />
                  {on && (
                    <rect
                      x={r.x + r.w - hs} y={r.y + r.h - hs} width={hs} height={hs}
                      fill={ACCENT} stroke="#fff" strokeWidth={0.04} rx={0.08}
                      style={{ cursor: "nwse-resize" }}
                      onPointerDown={(e) => startDrag(e, i, "resize")}
                    />
                  )}
                </g>
              );
            })}
            <rect x={0} y={0} width={plan.W} height={plan.H} fill="none" stroke={WALL} strokeWidth={0.11} pointerEvents="none" />
          </svg>
          <p className="mt-2 text-center text-[11px]" style={{ color: UI.muted }}>Huella {plan.W.toFixed(1)} × {plan.H.toFixed(1)} m · en escritorio es más cómodo editar</p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t px-4 py-3 sm:px-6" style={{ borderColor: UI.line, background: UI.soft }}>
          <p className="text-xs" style={{ color: deviates ? UI.bad : UI.sub }}>
            Suma de cuartos: <b>{tot.toFixed(1)} m²</b>
            {area ? <> · anuncio {area} m²{deviates ? " ⚠" : ""}</> : null}
          </p>
          <div className="flex gap-2">
            <button onClick={onClose} className="min-h-[44px] rounded-lg border px-4 text-sm font-medium" style={{ borderColor: UI.line, color: UI.sub }}>Cancelar</button>
            <button onClick={() => { onSave(plan); onClose(); }} className="min-h-[44px] rounded-lg px-5 text-sm font-semibold text-white" style={{ background: UI.brand }}>Aplicar planta</button>
          </div>
        </div>
      </div>
    </div>
  );
}
