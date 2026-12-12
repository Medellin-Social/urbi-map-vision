// Editor de planta — pensado para el realtor en el celular, con calidad de herramienta pro.
//
// Modelo mental: se editan MUROS, no cajas. Tocar un cuarto lo selecciona y muestra
// sus muros movibles; arrastrar un muro ajusta los dos lados (nunca quedan huecos ni
// cuartos montados). Dividir/unir para redistribuir, medidas exactas, puerta de cada
// cuarto, pisos, deshacer/rehacer con toasts. Lienzo con pan/zoom (rueda, pellizco).
// Puertas, ventanas y muebles se recalculan solos (LevelDecor).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Plus, Minus, X, Trash2, RotateCcw, Sofa, Utensils, Bed, Bath, DoorClosed, Package,
  BookOpen, Layers, Trees, Maximize2, Check, ChevronLeft, ChevronRight, ChevronUp, ChevronDown,
  ArrowUp, ArrowDown, ArrowLeft, ArrowRight, AlertTriangle, CheckCircle, Info,
} from "@/lib/icons";
import {
  ZONE, ROOM_TYPES, WALL, ACCENT, MIN_SIDE, totalArea, clampRoom, isInterior, groupMembers, groupInfo,
  CORNERS, WIN_KIND, ALT_DEFAULT, chamfersOf, maxChamfer, pieceArea, faltante3D,
  type FloorPlan, type Room, type RoomType, type Side, type Win, type WinKind,
} from "@/lib/floorplan";
import {
  wallGroup, moveWall, snapLine, lineCandidates, resizeRoom, splitRoom, joinable, joinRooms, ungroupRooms, deleteSpace, carveL, type Corner,
  dropTarget, applyDrop, reflowTarget, reflowMove, reflowable, type Drop, type Reflow,
  scalePlan, overlapping, freeSpot, rotatePlan, mirrorPlan, rotateRoom, type WallGroup,
  windowSides, addWindow, editWindow, facadeSpans, chamferableCorners, setChamfer,
  outdoorSides, addOutdoor, OUTDOOR, type OutdoorKind,
} from "@/lib/floorplanEdit";
import {
  Labels, RoomShape, LevelDecor, Dims, WallsUnder, WallsOver, Bridges, ChamferCut, NorthArrow, planWindows,
  viewBoxFor, doorSides, hasDoor, isEntry, roomDoor, hasFixedFurniture,
} from "@/components/FloorplanSvg";
import {
  T, Button, IconButton, Section, Divider, Hint, TextField, NumberField, Segmented, Chip, TypeTile, Kbd, Toast, useIsDesktop,
} from "@/components/floorplan-editor/ui";
import { useViewport, parseViewBox } from "@/components/floorplan-editor/useViewport";

const DEFAULT_NAME: Record<RoomType, string> = {
  social: "Sala", serv: "Cocina", alc: "Alcoba", wet: "Baño", hall: "Circulación", closet: "Clóset",
  study: "Estudio", stairs: "Escalera", garden: "Terraza", void: "Doble altura",
};
const SHORT: Record<RoomType, string> = {
  social: "Social", serv: "Servicio", alc: "Alcoba", wet: "Baño", hall: "Pasillo", closet: "Clóset",
  study: "Estudio", stairs: "Escalera", garden: "Exterior", void: "Vacío",
};
const TYPE_ICON: Record<RoomType, typeof Bed> = {
  social: Sofa, serv: Utensils, alc: Bed, wet: Bath, hall: DoorClosed, closet: Package,
  study: BookOpen, stairs: Layers, garden: Trees, void: Maximize2,
};
const ZONE_ORDER: RoomType[] = ["social", "serv", "alc", "wet", "closet", "study", "hall", "stairs", "garden", "void"];
const QUICK_NAMES: Partial<Record<RoomType, string[]>> = {
  social: ["Sala-comedor", "Sala", "Comedor", "Sala de TV"],
  serv: ["Cocina", "Lavandería", "Cocineta", "Patio de ropas"],
  alc: ["Alcoba principal", "Alcoba 2", "Alcoba 3", "Alcoba de servicio"],
  wet: ["Baño", "Baño principal", "Baño social", "Baño de visitas"],
  hall: ["Circulación", "Entrada", "Hall"],
  closet: ["Clóset", "Vestier", "Depósito"],
  study: ["Estudio", "Oficina", "Estudio / TV"],
  garden: ["Balcón", "Terraza", "Patio / jardín"],
};
const SIDE_LABEL: Record<Side, string> = { t: "Arriba", r: "Derecha", b: "Abajo", l: "Izquierda" };
const CORNER_LABEL: Record<Corner, string> = { tl: "↖", tr: "↗", bl: "↙", br: "↘" };
const NORTE_OPTS = [0, 45, 90, 135, 180, 225, 270, 315];
const NORTE_LABEL = ["Arriba", "Arriba a la derecha", "Derecha", "Abajo a la derecha", "Abajo", "Abajo a la izquierda", "Izquierda", "Arriba a la izquierda"];
const COACH_KEY = "fpEditor.coach.v1";
const r2 = (v: number) => Math.round(v * 100) / 100;

type Drag =
  | { kind: "wall"; g: WallGroup; start: number; base: FloorPlan; moved: boolean }
  | { kind: "move"; i: number; sx: number; sy: number; ox: number; oy: number; base: FloorPlan; moved: boolean; drop?: Drop | Reflow | null; reflow?: boolean }
  | { kind: "pan"; px: number; py: number; moved: boolean; bg: boolean }
  | { kind: "door"; i: number; o: "v" | "h"; from: number; to: number; w: number; base: FloorPlan; moved: boolean }
  | { kind: "win"; i: number; n: number; o: "v" | "h"; from: number; len: number; base: FloorPlan; moved: boolean };

/** Ventana del cuarto seleccionado tal como se ve, con lo necesario para arrastrarla. */
type WinHandleInfo = { n: number; o: "v" | "h"; at: number; center: number; from: number; len: number; ok: boolean };
function winHandles(rooms: Room[], i: number): WinHandleInfo[] {
  const r = rooms[i];
  if (!r?.win) return [];
  return r.win.map((w, n) => {
    const vert = w.s === "l" || w.s === "r";
    const from = vert ? r.y : r.x, len = vert ? r.h : r.w;
    const at = w.s === "l" ? r.x : w.s === "r" ? r.x + r.w : w.s === "t" ? r.y : r.y + r.h;
    const center = from + w.p * len;
    const ok = facadeSpans(rooms, i, w.s).some(([a, b]) => center - w.w / 2 >= a - 0.03 && center + w.w / 2 <= b + 0.03);
    return { n, o: vert ? "v" : "h", at, center, from, len, ok };
  });
}

export function FloorplanEditorModal({
  initial, area, onSave, onClose,
}: { initial: FloorPlan; area?: number | null; onSave: (p: FloorPlan) => void; onClose: () => void }) {
  const desktop = useIsDesktop();
  const [plan, setPlan] = useState<FloorPlan>(initial);
  const [past, setPast] = useState<FloorPlan[]>([]);
  const [future, setFuture] = useState<FloorPlan[]>([]);
  const [li, setLi] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [guide, setGuide] = useState<{ axis: "x" | "y"; line: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  // Silueta del cuarto que se arrastra (el plano debajo ya muestra cómo quedaría).
  const [ghost, setGhost] = useState<{ x: number; y: number; w: number; h: number; n: string; t: RoomType; mode: "swap" | "insert" | "blocked" | null } | null>(null);
  // Animar cambios de geometría (reacomodo, deshacer…). Al arrastrar muros va directo.
  const [animate, setAnimate] = useState(false);
  const [toast, setToast] = useState<{ id: number; msg: string } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [coach, setCoach] = useState(() => { try { return !localStorage.getItem(COACH_KEY); } catch { return false; } });
  const svgRef = useRef<SVGSVGElement | null>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; v0: { x: number; y: number; w: number; h: number }; m0: { x: number; y: number }; c0: { x: number; y: number } } | null>(null);

  const level = plan.levels[Math.min(li, plan.levels.length - 1)];
  const rooms = level.rooms;
  const ext = li === 0 ? plan.ext : 0;
  const { W, H } = plan;
  const selRoom = sel != null ? rooms[sel] ?? null : null;
  const vp = useViewport(parseViewBox(viewBoxFor({ W, H, ext })));
  const shown = useTween(rooms, animate);   // lo que se dibuja (animado); la edición usa `rooms`
  const k = vp.zoom;

  // ---------- historial ----------
  const commit = useCallback((next: FloorPlan, msg?: string) => {
    setPast((p) => [...p.slice(-80), plan]);
    setFuture([]);
    setAnimate(true);
    setPlan(next);
    if (msg) setToast({ id: Date.now(), msg });
  }, [plan]);
  const undo = useCallback(() => {
    if (!past.length) return;
    setAnimate(true);
    setFuture([plan, ...future]); setPlan(past[past.length - 1]); setPast(past.slice(0, -1)); setSel(null);
  }, [plan, past, future]);
  const redo = useCallback(() => {
    if (!future.length) return;
    setAnimate(true);
    setPast([...past, plan]); setPlan(future[0]); setFuture(future.slice(1)); setSel(null);
  }, [plan, past, future]);

  const withRooms = (p: FloorPlan, rs: Room[]): FloorPlan => ({ ...p, levels: p.levels.map((l, i) => (i === li ? { ...l, rooms: rs } : l)) });
  const editRooms = (fn: (rs: Room[]) => Room[], msg?: string) => commit(withRooms(plan, fn(rooms)), msg);

  const dirty = past.length > 0;
  const cerrar = () => { if (dirty && !window.confirm("¿Salir sin aplicar los cambios del plano?")) return; onClose(); };
  const aplicar = () => { onSave(plan); onClose(); };
  const select = (i: number | null) => {
    setSel(i);
    if (i != null && coach) { setCoach(false); try { localStorage.setItem(COACH_KEY, "1"); } catch { /* sin storage */ } }
  };

  // ---------- puntero / gestos ----------
  const toMeter = (p: { clientX: number; clientY: number }) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint(); pt.x = p.clientX; pt.y = p.clientY;
    const m = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: m.x, y: m.y };
  };
  const metersPerPx = () => {
    const r = svgRef.current!.getBoundingClientRect();
    return Math.max(vp.view.w / r.width, vp.view.h / r.height);
  };

  const onDownCapture = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // Segundo dedo: cancela cualquier arrastre y empieza pellizco.
      const d = drag.current;
      if (d && d.kind !== "pan" && d.moved) setPlan(d.base);
      drag.current = null; setGuide(null); setDragging(false);
      const [a, b] = [...pointers.current.values()];
      const c0 = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch.current = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, v0: vp.view, m0: toMeter({ clientX: c0.x, clientY: c0.y }), c0 };
      svgRef.current?.setPointerCapture(e.pointerId);
    }
  };

  const onBgDown = (e: React.PointerEvent) => {
    if (pinch.current) return;
    drag.current = { kind: "pan", px: e.clientX, py: e.clientY, moved: false, bg: true };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onRoomDown = (e: React.PointerEvent, i: number) => {
    e.stopPropagation();
    if (pinch.current) return;
    if (sel !== i) {
      // 1er toque selecciona; si arrastra, mueve la vista (no el cuarto).
      select(i);
      drag.current = { kind: "pan", px: e.clientX, py: e.clientY, moved: false, bg: false };
      svgRef.current?.setPointerCapture(e.pointerId);
      return;
    }
    const m = toMeter(e);
    drag.current = { kind: "move", i, sx: m.x, sy: m.y, ox: rooms[i].x, oy: rooms[i].y, base: plan, moved: false };
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onWallDown = (e: React.PointerEvent, g: WallGroup) => {
    e.stopPropagation();
    if (pinch.current) return;
    const m = toMeter(e);
    setAnimate(false);   // arrastrar muros: sin animación (precisión)
    drag.current = { kind: "wall", g, start: g.axis === "x" ? m.x : m.y, base: plan, moved: false };
    setGuide({ axis: g.axis, line: g.line }); setDragging(true);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onDoorDown = (e: React.PointerEvent, i: number, info: NonNullable<ReturnType<typeof roomDoor>>) => {
    e.stopPropagation();
    if (pinch.current) return;
    setAnimate(false);
    drag.current = { kind: "door", i, o: info.o, from: info.from, to: info.to, w: info.w, base: plan, moved: false };
    setDragging(true);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onWinDown = (e: React.PointerEvent, i: number, h: WinHandleInfo) => {
    e.stopPropagation();
    if (pinch.current) return;
    setAnimate(false);
    drag.current = { kind: "win", i, n: h.n, o: h.o, from: h.from, len: h.len, base: plan, moved: false };
    setDragging(true);
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: React.PointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pz = pinch.current;
    if (pz && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const f = d / pz.d0;
      const w = pz.v0.w / f, h = pz.v0.h / f;
      const rect = svgRef.current!.getBoundingClientRect();
      const mpp = Math.max(w / rect.width, h / rect.height);
      vp.set({
        x: pz.m0.x - (pz.m0.x - pz.v0.x) * (w / pz.v0.w) - (c.x - pz.c0.x) * mpp,
        y: pz.m0.y - (pz.m0.y - pz.v0.y) * (h / pz.v0.h) - (c.y - pz.c0.y) * mpp,
        w, h,
      });
      return;
    }
    const d = drag.current; if (!d) return;
    if (d.kind === "pan") {
      const dx = e.clientX - d.px, dy = e.clientY - d.py;
      if (!d.moved && Math.hypot(dx, dy) < 5) return;
      d.moved = true;
      const mpp = metersPerPx();
      vp.panBy(dx * mpp, dy * mpp);
      d.px = e.clientX; d.py = e.clientY;
      return;
    }
    const m = toMeter(e);
    const baseRooms = d.base.levels[li].rooms;
    if (d.kind === "door") {
      // Desliza la puerta a lo largo de su muro; imán al centro.
      const span = d.to - d.from;
      const u = d.o === "v" ? m.y : m.x;
      const lo = (d.w / 2 + 0.05) / span, hi = 1 - lo;
      let dp = Math.max(lo, Math.min(hi, (u - d.from) / span));
      if (Math.abs(dp - 0.5) < 0.04) dp = 0.5;
      d.moved = true;
      const rs = baseRooms.slice(); rs[d.i] = { ...rs[d.i], dp: r2(dp) };
      setPlan(withRooms(d.base, rs));
      return;
    }
    if (d.kind === "win") {
      // Desliza la ventana por su muro; se queda dentro del tramo de fachada. Imán al centro.
      let p = ((d.o === "v" ? m.y : m.x) - d.from) / d.len;
      if (Math.abs(p - 0.5) < 0.04) p = 0.5;
      d.moved = true;
      setPlan(withRooms(d.base, editWindow(baseRooms, d.i, d.n, { p: Math.max(0, Math.min(1, p)) })));
      return;
    }
    if (d.kind === "wall") {
      const raw = d.g.line + ((d.g.axis === "x" ? m.x : m.y) - d.start);
      const skip = new Set([...d.g.neg, ...d.g.pos]);
      const to = snapLine(raw, lineCandidates(baseRooms, d.g.axis, skip, W, H));
      const clamped = Math.max(d.g.min, Math.min(d.g.max, to));
      if (Math.abs(clamped - d.g.line) > 0.001) d.moved = true;
      setGuide({ axis: d.g.axis, line: clamped });
      setPlan(withRooms(d.base, moveWall(baseRooms, d.g, clamped)));
    } else {
      const dx = m.x - d.sx, dy = m.y - d.sy;
      if (!d.moved && Math.hypot(dx, dy) < 0.15) return;
      if (!d.moved) setDragging(true);
      d.moved = true;
      const r = baseRooms[d.i];
      const ghostOf = (mode: "swap" | "insert" | "blocked" | null) =>
        setGhost({ x: d.ox + dx, y: d.oy + dy, w: r.w, h: r.h, n: r.n || ZONE[r.t].label, t: r.t, mode });
      // 1) Reacomodo conservando áreas: el cuarto va donde se suelta y TODO se reordena
      //    para hacerle espacio (nadie cambia de m²). Animado en vivo.
      if (r.t !== "garden" && (d.reflow ??= reflowable(baseRooms, H))) {
        const drop = reflowTarget(baseRooms, d.i, m);
        const next = drop ? reflowMove(baseRooms, d.i, drop, W, H) : null;
        d.drop = next ? drop : null;
        ghostOf(next ? drop!.mode : drop ? "blocked" : null);
        setAnimate(true);
        setPlan(withRooms(d.base, next ?? baseRooms));
        return;
      }
      // 2) Plano irregular: intercambio / inserción simple (sin huecos ni montados).
      const grouped = !!r.g && baseRooms.some((q, k) => k !== d.i && q.g === r.g);
      if (r.t !== "garden" && !grouped) {
        const drop = dropTarget(baseRooms, d.i, m);
        d.drop = drop;
        ghostOf(drop ? drop.mode : null);
        setAnimate(true);
        setPlan(withRooms(d.base, drop ? applyDrop(baseRooms, d.i, drop) : baseRooms));
        return;
      }
      const skip = new Set([d.i]);
      const cx = lineCandidates(baseRooms, "x", skip, W, H), cy = lineCandidates(baseRooms, "y", skip, W, H);
      let nx = d.ox + dx, ny = d.oy + dy;
      const sl = snapLine(nx, cx), sr = snapLine(nx + r.w, cx) - r.w;
      nx = Math.abs(sl - nx) <= Math.abs(sr - nx) ? sl : sr;
      const st = snapLine(ny, cy), sb = snapLine(ny + r.h, cy) - r.h;
      ny = Math.abs(st - ny) <= Math.abs(sb - ny) ? st : sb;
      const maxH = r.t === "garden" ? H + ext : H;
      const rs = baseRooms.slice();
      rs[d.i] = { ...r, x: r2(Math.max(0, Math.min(W - r.w, nx))), y: r2(Math.max(0, Math.min(maxH - r.h, ny))) };
      setPlan(withRooms(d.base, rs));
    }
  };

  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (svgRef.current?.hasPointerCapture(e.pointerId)) svgRef.current.releasePointerCapture(e.pointerId);
    if (pinch.current) { if (pointers.current.size < 2) pinch.current = null; return; }
    const d = drag.current; if (!d) return;
    drag.current = null; setGuide(null); setDragging(false);
    if (d.kind === "pan") { if (!d.moved && d.bg) select(null); return; }
    setGhost(null);
    // Mover con reacomodo: si se soltó fuera de otro cuarto, no cambia nada.
    if (d.kind === "move" && d.drop === null) { setPlan(d.base); return; }
    if (d.moved) {
      setPast((p) => [...p.slice(-80), d.base]); setFuture([]);
      if (d.kind === "move" && d.drop) {
        const n = d.base.levels[li].rooms[d.i].n || "Cuarto";
        setToast({ id: Date.now(), msg: d.reflow ? `${n} movido · todo se reacomodó, nadie cambió de tamaño` : d.drop.mode === "swap" ? "Cuartos intercambiados" : "Cuarto movido · los vecinos se reacomodaron" });
      }
    }
    else setPlan(d.base);
  };

  // Rueda / pellizco de trackpad: zoom hacia el cursor (listener nativo, no pasivo).
  useEffect(() => {
    const svg = svgRef.current; if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      vp.zoomAt(f, toMeter(e));
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  });

  const zoomBtn = (f: number) => vp.zoomAt(f, { x: vp.view.x + vp.view.w / 2, y: vp.view.y + vp.view.h / 2 });

  // ---------- acciones ----------
  // Nombre y tipo son del ESPACIO (todas sus piezas); puerta/muebles/medidas, de la pieza.
  const update = (patch: Partial<Room>) => {
    if (sel == null) return;
    const space = "n" in patch || "t" in patch;
    const targets = new Set(space ? groupMembers(rooms, sel) : [sel]);
    editRooms((rs) => rs.map((r, i) => (targets.has(i) ? { ...r, ...patch } : r)));
  };
  const setDim = (dim: "w" | "h", v: number) => {
    if (sel == null || !isFinite(v)) return;
    const next = resizeRoom(rooms, sel, dim, Math.max(MIN_SIDE, r2(v)), W, H, ext);
    if (next !== rooms) editRooms(() => next);
  };
  const split = (dir: "v" | "h") => { if (sel == null) return; editRooms((rs) => splitRoom(rs, sel, dir), "Cuarto dividido en dos"); };
  const merge = (j: number, rect: boolean) => {
    if (sel == null) return;
    const next = joinRooms(rooms, sel, j);
    editRooms(() => next, rect ? "Cuartos unidos" : "Ahora es un solo espacio con forma");
    setSel(rect ? Math.min(sel, j) : sel);
  };
  const makeL = (corner: Corner) => {
    if (sel == null) return;
    const r = rooms[sel];
    if (r.w < 2 * MIN_SIDE || r.h < 2 * MIN_SIDE) { setToast({ id: Date.now(), msg: "Muy pequeño para una L — agrándalo primero" }); return; }
    const next = carveL(rooms, sel, corner);
    const cut = next[sel + 2];
    editRooms(() => next, `${r.n || "Cuarto"} ahora es en L · la esquina quedó como ${cut.n}`);
  };
  const separate = () => { if (sel == null) return; editRooms((rs) => ungroupRooms(rs, sel), "Separado en cuartos"); };
  const turnFurniture = () => {
    if (sel == null) return;
    const o = (((rooms[sel].o ?? 0) + 1) % 4) as 0 | 1 | 2 | 3;
    update({ o: o === 0 ? undefined : o });
  };
  const turnRoom = () => { if (sel == null) return; editRooms((rs) => rotateRoom(rs, sel, W, H, ext), "Cuarto girado 90°"); };
  const turnPlan = () => { commit(rotatePlan(plan), "Plano girado 90°"); setSel(null); };
  const flipPlan = () => { commit(mirrorPlan(plan), "Plano volteado en espejo"); setSel(null); };
  const resetDoor = () => update({ d: undefined, dp: undefined, dh: undefined, dout: undefined, vano: undefined });

  // Ventanas: pasar de automáticas a "a mano" arranca con las mismas que se ven (nada desaparece).
  const currentWins = (): Win[] => {
    if (sel == null) return [];
    const r = rooms[sel];
    if (r.win) return r.win;
    return planWindows(rooms, W, H).filter((w) => w.i === sel).map((w) => {
      const vert = w.s === "l" || w.s === "r";
      const a = vert ? r.y : r.x, len = vert ? r.h : r.w;
      return { s: w.s, p: r2(((w.from + w.to) / 2 - a) / len), w: r2(w.to - w.from) };
    });
  };
  const winsManual = () => update({ win: currentWins() });
  const winsAuto = () => { update({ win: undefined }); setToast({ id: Date.now(), msg: "Ventanas automáticas otra vez" }); };
  const winAdd = (k: WinKind = "v") => {
    if (sel == null) return;
    const next = addWindow(rooms, sel, k, currentWins());
    if (next === rooms) { setToast({ id: Date.now(), msg: "No queda muro de fachada libre para otra ventana" }); return; }
    editRooms(() => next, "Ventana agregada");
  };
  const winEdit = (n: number, patch: Partial<Win> | null) => {
    if (sel == null) return;
    const next = editWindow(rooms, sel, n, patch);
    if (next !== rooms) editRooms(() => next, patch === null ? "Ventana quitada" : undefined);
  };
  const toggleChamfer = (c: Corner) => {
    if (sel == null) return;
    const r = rooms[sel];
    if (r.ch?.[c] != null) { editRooms((rs) => setChamfer(rs, sel, c, null), "Esquina recta otra vez"); return; }
    if (!chamferableCorners(rooms, sel).includes(c)) {
      setToast({ id: Date.now(), msg: "Esa esquina toca otro espacio: solo se cortan esquinas que dan a la fachada" });
      return;
    }
    editRooms((rs) => setChamfer(rs, sel, c, Math.min(1.2, maxChamfer(r))), `Esquina ${CORNER_LABEL[c]} en diagonal`);
  };
  const chamferSize = (c: Corner, v: number) => { if (sel != null && isFinite(v)) editRooms((rs) => setChamfer(rs, sel, c, v)); };
  const setAlt = (v: number) => { if (isFinite(v) && v >= 1.8 && v <= 8) commit({ ...plan, alt: r2(v) }); };
  const setNorte = (v: number | null) => {
    const { norte: _n, ...rest } = plan;
    commit(v == null ? rest : { ...rest, norte: v }, v == null ? undefined : "Norte guardado");
  };
  const del = () => { if (sel == null) return; const n = rooms[sel].n || "Cuarto"; editRooms((rs) => deleteSpace(rs, sel), `${n} borrado · la casa toma la nueva forma`); setSel(null); };
  const addOut = (kind: OutdoorKind, side?: Side, i: number | null = sel) => {
    if (i == null) return false;
    const res = addOutdoor(plan, li, i, kind, side);
    if (!res) { setToast({ id: Date.now(), msg: "Ahí no cabe: ese muro ya tiene algo afuera" }); return false; }
    const grew = res.plan.W !== W || res.plan.H !== H;
    commit(res.plan, `${OUTDOOR[kind].n} agregado${grew ? " · la planta se amplió para que quepa" : ""}`);
    setSel(res.idx);
    return true;
  };
  const addRoom = (t: RoomType) => {
    // Exterior: se pega a la sala (o al cuarto con más fachada) en vez de caer encima de algo.
    if (t === "garden") {
      const rank = (r: Room) => (r.t === "social" ? 0 : r.t === "alc" ? 1 : r.t === "study" ? 2 : 5);
      const best = rooms.map((r, i) => ({ r, i })).filter(({ i }) => outdoorSides(rooms, i).length)
        .sort((a, b) => rank(a.r) - rank(b.r) || b.r.w * b.r.h - a.r.w * a.r.h)[0];
      if (best) addOut("balcon", undefined, best.i);
      else setToast({ id: Date.now(), msg: "Ningún cuarto tiene muro libre hacia afuera" });
      return;
    }
    const s = freeSpot(rooms, W, H);
    const r = clampRoom({ t, n: DEFAULT_NAME[t], ...s }, W, H, ext);
    editRooms((rs) => [...rs, r], `${r.n} agregado`);
    select(rooms.length);
  };
  const setFootprint = (dim: "W" | "H", v: number) => {
    if (!isFinite(v) || v < 3 || v > 60) return;
    commit(scalePlan(plan, dim === "W" ? r2(v) : W, dim === "H" ? r2(v) : H));
  };
  const addLevel = () => {
    if (plan.levels.length >= 4) return;
    const names = ["Primer piso", "Segundo piso", "Tercer piso", "Cuarto piso"];
    const copy = { n: names[plan.levels.length] ?? `Nivel ${plan.levels.length + 1}`, rooms: rooms.filter((r) => r.y < H - 0.02).map((r) => ({ ...r })) };
    const levels = plan.levels.map((l, i) => (plan.levels.length === 1 && i === 0 && l.n === "Planta" ? { ...l, n: names[0] } : l));
    commit({ ...plan, levels: [...levels, copy] }, `${copy.n} agregado (copia de este)`);
    setLi(plan.levels.length); setSel(null);
  };
  const removeLevel = () => {
    if (plan.levels.length < 2) return;
    commit({ ...plan, levels: plan.levels.filter((_, i) => i !== li) }, `${level.n} quitado`);
    setLi(Math.max(0, li - 1)); setSel(null);
  };
  const renameLevel = (n: string) => setPlan({ ...plan, levels: plan.levels.map((l, i) => (i === li ? { ...l, n } : l)) });

  // ---------- teclado ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input,textarea,select");
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(); return; }
      if (mod && e.key.toLowerCase() === "y") { e.preventDefault(); redo(); return; }
      if (mod && e.key.toLowerCase() === "s") { e.preventDefault(); aplicar(); return; }
      if (typing) return;
      if (e.key === "Escape") { if (helpOpen) setHelpOpen(false); else if (sel != null) select(null); else cerrar(); }
      if ((e.key === "Delete" || e.key === "Backspace") && sel != null) { e.preventDefault(); del(); }
      if (e.key === "+" || e.key === "=") zoomBtn(1.25);
      if (e.key === "-") zoomBtn(0.8);
      if (e.key === "0") vp.reset();
      if (e.key === "?") setHelpOpen((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---------- derivados ----------
  const bad = useMemo(() => overlapping(rooms), [rooms]);
  // El espacio sin cuartos ya no es un error: la casa toma esa forma (muros sobre el contorno real).
  const free = 0;
  const info = useMemo(() => groupInfo(rooms), [rooms]);
  const members = useMemo(() => new Set(sel != null && rooms[sel] ? groupMembers(rooms, sel) : []), [rooms, sel]);
  const spaceArea = sel != null && info[sel] ? info[sel].area : 0;
  const tot = totalArea(plan);
  const stats = useMemo(() => {
    // Cuenta espacios (un espacio en L cuenta una vez).
    const spaces = plan.levels.flatMap((l) => { const gi = groupInfo(l.rooms); return l.rooms.filter((_, i) => gi[i].primary); });
    return { alc: spaces.filter((r) => r.t === "alc").length, wet: spaces.filter((r) => r.t === "wet").length, pisos: plan.levels.length };
  }, [plan]);
  const matches = area && area > 0 ? Math.abs(tot - area) / area <= 0.15 : null;
  const walls = useMemo(() => {
    if (sel == null || !rooms[sel]) return [];
    return (["l", "r", "t", "b"] as Side[]).flatMap((s) => { const g = wallGroup(rooms, sel, s, W, H, ext); return g ? [{ s, g }] : []; });
  }, [rooms, sel, W, H, ext]);
  const merges = sel != null && rooms[sel] ? joinable(rooms, sel) : [];
  const doors = sel != null && rooms[sel] && hasDoor(rooms[sel]) ? doorSides(rooms, sel, W, H) : [];
  const doorInfo = useMemo(() => (sel != null && rooms[sel] && hasDoor(rooms[sel]) ? roomDoor(rooms, sel, W, H) : null), [rooms, sel, W, H]);
  const canWin = !!selRoom && selRoom.t !== "garden" && selRoom.t !== "void";
  const wSides = sel != null && canWin ? windowSides(rooms, sel) : [];
  const wHandles = useMemo(() => (sel != null ? winHandles(rooms, sel) : []), [rooms, sel]);
  const autoWinCount = useMemo(() => (sel != null && selRoom && !selRoom.win ? planWindows(rooms, W, H).filter((w) => w.i === sel).length : 0), [rooms, sel, selRoom, W, H]);
  const chOk = sel != null && selRoom ? chamferableCorners(rooms, sel) : [];
  const chOn = sel != null && selRoom ? chamfersOf(rooms, sel) : [];
  const faltan = faltante3D({ ...plan, auto: undefined });   // al aplicar, el plano queda revisado
  const oSides = sel != null && selRoom ? outdoorSides(rooms, sel) : [];

  // Posición en pantalla de la barra flotante (sobre el cuarto seleccionado).
  const [bar, setBar] = useState<{ x: number; y: number; below: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!selRoom || !svgRef.current || !canvasRef.current) { setBar(null); return; }
    const ctm = svgRef.current.getScreenCTM(); if (!ctm) return;
    const c = canvasRef.current.getBoundingClientRect();
    const pt = svgRef.current.createSVGPoint();
    pt.x = selRoom.x + selRoom.w / 2; pt.y = selRoom.y;
    const top = pt.matrixTransform(ctm);
    pt.y = selRoom.y + selRoom.h;
    const bottom = pt.matrixTransform(ctm);
    const below = top.y - c.top < 120;   // no tapar las pestañas de pisos ni la barra superior
    const next = { x: Math.max(130, Math.min(c.width - 130, top.x - c.left)), y: below ? bottom.y - c.top + 10 : top.y - c.top - 10, below };
    setBar((b) => (b && Math.abs(b.x - next.x) < 0.5 && Math.abs(b.y - next.y) < 0.5 && b.below === next.below ? b : next));
  });

  const hs = 1 / Math.max(1, k);   // tamaño de manijas constante en pantalla

  // ---------- paneles ----------
  const roomPanel = selRoom && sel != null && (
    <div className="space-y-5">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 grid h-11 w-11 shrink-0 place-items-center rounded-[12px]" style={{ background: ZONE[selRoom.t].fill, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.12)", color: T.ink2 }}>
          {(() => { const I = TYPE_ICON[selRoom.t]; return <I className="h-5 w-5" />; })()}
        </span>
        <div className="min-w-0 flex-1">
          <TextField big value={selRoom.n} onChange={(e) => update({ n: e.target.value })} maxLength={24} placeholder="Nombre del cuarto" aria-label="Nombre del cuarto" />
          <p className="mt-1.5 text-[12.5px] tabular-nums" style={{ color: T.muted }}>{ZONE[selRoom.t].label} · {spaceArea.toFixed(1)} m²{selRoom.t === "garden" ? " exterior" : ""}{members.size > 1 ? ` · forma de ${members.size} partes` : ""}</p>
        </div>
      </div>
      {QUICK_NAMES[selRoom.t] && (
        <div className="-mt-1 flex flex-wrap gap-1.5">
          {QUICK_NAMES[selRoom.t]!.filter((n) => n !== selRoom.n).slice(0, 4).map((n) => <Chip key={n} onClick={() => update({ n })}>{n}</Chip>)}
        </div>
      )}
      <Divider />
      <Section title="Tipo de espacio">
        <div className="grid grid-cols-5 gap-1.5">
          {ROOM_TYPES.map((t) => {
            const I = TYPE_ICON[t];
            const keepName = selRoom.n && selRoom.n !== DEFAULT_NAME[selRoom.t] && selRoom.n !== ZONE[selRoom.t].label;
            return <TypeTile key={t} icon={<I className="h-4 w-4" />} label={SHORT[t]} color={ZONE[t].fill} active={selRoom.t === t}
                             onClick={() => selRoom.t !== t && update({ t, n: keepName ? selRoom.n : DEFAULT_NAME[t] })} />;
          })}
        </div>
      </Section>
      <Section title="Forma" aside={members.size > 1 ? `${members.size} partes` : "Rectangular"}>
        <div className="grid grid-cols-5 gap-1.5">
          <TypeTile icon={<ShapeIcon />} label="Rect." color={T.soft} active={members.size < 2}
                    onClick={() => members.size > 1 && separate()} />
          {(["tl", "tr", "bl", "br"] as Corner[]).map((c) => (
            <TypeTile key={c} icon={<ShapeIcon corner={c} />} label={{ tl: "L ↖", tr: "L ↗", bl: "L ↙", br: "L ↘" }[c]} color={T.soft}
                      onClick={() => makeL(c)} />
          ))}
        </div>
        <Hint>Elige qué esquina recortar: el cuarto queda en L y la esquina como un espacio nuevo (clóset, estudio…). Arrastra sus muros para ajustar la L, o únela a otro vecino.</Hint>
        {selRoom.t !== "garden" && (
          <>
            <p className="mb-1.5 mt-4 text-[12px] font-medium" style={{ color: T.muted }}>Esquina en diagonal</p>
            <div className="grid grid-cols-4 gap-1.5">
              {CORNERS.map((c) => {
                const on = selRoom.ch?.[c] != null;
                return <TypeTile key={c} icon={<ChamferIcon corner={c} />} label={`Diag. ${CORNER_LABEL[c]}`} color={T.soft} active={on}
                                 disabled={!on && !chOk.includes(c)}
                                 title={!on && !chOk.includes(c) ? "Esta esquina toca otro espacio" : on ? "Volver a esquina recta" : "Cortar en diagonal"}
                                 onClick={() => toggleChamfer(c)} />;
              })}
            </div>
            {chOn.length > 0 && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {chOn.map(({ c }) => (
                  <NumberField key={c} label={`Corte ${CORNER_LABEL[c]}`} value={selRoom.ch![c]!} min={0.3} step={0.1} onChange={(v) => chamferSize(c, v)} />
                ))}
              </div>
            )}
            {CORNERS.some((c) => selRoom.ch?.[c] != null && !chOn.some((q) => q.c === c)) && (
              <p className="mt-2 flex items-start gap-1.5 text-[12px] leading-snug" style={{ color: T.warn }}>
                <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> Una diagonal no se ve: esa esquina ya no da a la fachada. Tócala para quitarla.
              </p>
            )}
            <Hint>Para fachadas con la esquina cortada (ochave). Solo en esquinas que dan afuera; el corte se mide sobre cada muro.</Hint>
          </>
        )}
      </Section>

      {canWin && (
        <Section title={members.size > 1 ? "Ventanas de esta parte" : "Ventanas"}
                 aside={selRoom.win
                   ? <button onClick={winsAuto} className="font-semibold hover:underline" style={{ color: T.brand }}>Automáticas</button>
                   : "Automáticas"}>
          {!wSides.length ? (
            <Hint>Este espacio no tiene muro hacia afuera: no puede llevar ventanas.</Hint>
          ) : !selRoom.win ? (
            <div className="flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2.5" style={{ borderColor: T.line2, background: T.soft }}>
              <span className="text-[12.5px]" style={{ color: T.ink2 }}>
                {autoWinCount ? `${autoWinCount} ${autoWinCount === 1 ? "ventana puesta" : "ventanas puestas"} solas` : "Sin ventanas automáticas"}
              </span>
              <Button size="sm" onClick={winsManual}>Ajustar a mano</Button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {selRoom.win.map((w, n) => {
                const h = wHandles[n];
                return (
                  <div key={n} className="space-y-2.5 rounded-[12px] border p-3" style={{ borderColor: h && !h.ok ? T.warn : T.line2 }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold" style={{ color: T.ink }}>
                        Ventana {n + 1}{h && !h.ok && <span className="ml-1.5 font-medium" style={{ color: T.warn }}>· no está en la fachada</span>}
                      </span>
                      <IconButton label="Quitar ventana" onClick={() => winEdit(n, null)}><Trash2 className="h-4 w-4" style={{ color: T.bad }} /></IconButton>
                    </div>
                    <Segmented<WinKind> label="Tipo de ventana" value={w.k ?? "v"} onChange={(k) => winEdit(n, { k, w: WIN_KIND[k].ancho })}
                      options={(["v", "p", "a"] as WinKind[]).map((k) => ({ v: k, label: WIN_KIND[k].label }))} />
                    <Segmented<Side> label="Muro de la ventana" value={w.s} onChange={(s) => winEdit(n, { s, p: 0.5 })}
                      options={[
                        { v: "t", label: "Arriba", icon: <ArrowUp className="h-4 w-4" />, disabled: !wSides.includes("t") },
                        { v: "r", label: "Derecha", icon: <ArrowRight className="h-4 w-4" />, disabled: !wSides.includes("r") },
                        { v: "b", label: "Abajo", icon: <ArrowDown className="h-4 w-4" />, disabled: !wSides.includes("b") },
                        { v: "l", label: "Izquierda", icon: <ArrowLeft className="h-4 w-4" />, disabled: !wSides.includes("l") },
                      ]} />
                    <div className="grid grid-cols-2 gap-2.5">
                      <NumberField label="Ancho" value={w.w} min={0.4} step={0.1} onChange={(v) => winEdit(n, { w: v })} />
                      <div>
                        <span className="mb-1.5 block text-[12px] font-medium" style={{ color: T.muted }}>Posición</span>
                        <Segmented<"a" | "c" | "z" | "x"> label="Posición de la ventana"
                          value={w.p < 0.3 ? "a" : w.p > 0.7 ? "z" : Math.abs(w.p - 0.5) < 0.02 ? "c" : "x"}
                          onChange={(v) => v !== "x" && winEdit(n, { p: v === "a" ? 0 : v === "z" ? 1 : 0.5 })}
                          options={[{ v: "a", label: "Inicio", icon: <span className="text-[12px]">Ini.</span> }, { v: "c", label: "Centro", icon: <span className="text-[12px]">Centro</span> }, { v: "z", label: "Final", icon: <span className="text-[12px]">Fin</span> }]} />
                      </div>
                    </div>
                  </div>
                );
              })}
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => winAdd("v")}><Plus className="h-4 w-4" /> Ventana</Button>
                <Button onClick={() => winAdd("p")}><Plus className="h-4 w-4" /> Ventanal</Button>
              </div>
              <Hint>
                <b>Ventana</b>: desde 90 cm del piso. <b>Ventanal</b>: de piso a techo. <b>Alta</b>: arriba, típica de baños.
                {" "}También puedes <b>arrastrar el punto azul</b> para moverla por el muro.
              </Hint>
            </div>
          )}
        </Section>
      )}

      {oSides.length > 0 && (
        <Section title="Balcón o terraza">
          <div className="grid grid-cols-2 gap-2">
            <Button onClick={() => addOut("balcon")}><Plus className="h-4 w-4" /> Balcón</Button>
            <Button onClick={() => addOut("terraza")}><Plus className="h-4 w-4" /> Terraza</Button>
          </div>
          {oSides.length > 1 && (
            <div className="mt-2.5">
              <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>O elige el muro (balcón)</p>
              <Segmented<Side | "x"> label="Muro del balcón" value="x" onChange={(s) => s !== "x" && addOut("balcon", s)}
                options={[
                  { v: "t", label: "Arriba", icon: <ArrowUp className="h-4 w-4" />, disabled: !oSides.includes("t") },
                  { v: "r", label: "Derecha", icon: <ArrowRight className="h-4 w-4" />, disabled: !oSides.includes("r") },
                  { v: "b", label: "Abajo", icon: <ArrowDown className="h-4 w-4" />, disabled: !oSides.includes("b") },
                  { v: "l", label: "Izquierda", icon: <ArrowLeft className="h-4 w-4" />, disabled: !oSides.includes("l") },
                ]} />
            </div>
          )}
          <Hint>Se pega por fuera de este cuarto con puerta corrediza. Balcón: 1,30 m de fondo; terraza: 2,50 m. Luego ajusta sus medidas como cualquier espacio.</Hint>
        </Section>
      )}

      <Section title={members.size > 1 ? "Medidas de esta parte" : "Medidas"} aside={`${pieceArea(rooms, sel).toFixed(2)} m²`}>
        <div className="grid grid-cols-2 gap-2.5">
          <NumberField label="Ancho" value={selRoom.w} min={MIN_SIDE} onChange={(v) => setDim("w", v)} />
          <NumberField label="Largo" value={selRoom.h} min={MIN_SIDE} onChange={(v) => setDim("h", v)} />
        </div>
        <Hint>Mantén presionado − / + para ir más rápido. El cuarto vecino se ajusta solo.</Hint>
      </Section>
      {hasDoor(selRoom) && (
        <Section title={isEntry(selRoom) ? "Entrada principal" : "Puerta"}
                 aside={(selRoom.d || selRoom.dp != null || selRoom.dh || selRoom.dout || selRoom.vano)
                   ? <button onClick={resetDoor} className="font-semibold hover:underline" style={{ color: T.brand }}>Automática</button>
                   : "Automática"}>
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>{isEntry(selRoom) ? "Fachada por donde se entra" : "Muro"}</p>
              <Segmented<"auto" | Side> label="Muro de la puerta" value={selRoom.d ?? "auto"}
                onChange={(v) => update({ d: v === "auto" ? undefined : v, dp: undefined })}
                options={[
                  { v: "auto", label: "Automático", icon: <span className="text-[12.5px]">Auto</span> },
                  { v: "t", label: "Arriba", icon: <ArrowUp className="h-4 w-4" />, disabled: !doors.includes("t") },
                  { v: "r", label: "Derecha", icon: <ArrowRight className="h-4 w-4" />, disabled: !doors.includes("r") },
                  { v: "b", label: "Abajo", icon: <ArrowDown className="h-4 w-4" />, disabled: !doors.includes("b") },
                  { v: "l", label: "Izquierda", icon: <ArrowLeft className="h-4 w-4" />, disabled: !doors.includes("l") },
                ]} />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>Tipo</p>
                <Segmented<"p" | "v"> label="Tipo de abertura" value={selRoom.vano ? "v" : "p"} onChange={(v) => update({ vano: v === "v" ? true : undefined })}
                  options={[{ v: "p", label: "Puerta" }, { v: "v", label: "Vano" }]} />
              </div>
              <div>
                <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>Abre hacia</p>
                <Segmented<"in" | "out"> label="Hacia dónde abre" value={selRoom.dout ? "out" : "in"} onChange={(v) => update({ dout: v === "out" ? true : undefined })}
                  options={[{ v: "in", label: "Adentro", disabled: selRoom.vano }, { v: "out", label: "Afuera", disabled: selRoom.vano }]} />
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>Posición en el muro</p>
              <div className="flex gap-2">
                <div className="flex-1">
                  <Segmented<"a" | "c" | "z" | "x"> label="Posición de la puerta"
                    value={selRoom.dp == null ? "x" : selRoom.dp < 0.34 ? "a" : selRoom.dp > 0.66 ? "z" : "c"}
                    onChange={(v) => v !== "x" && update({ dp: v === "a" ? 0 : v === "z" ? 1 : 0.5 })}
                    options={[{ v: "a", label: "Inicio" }, { v: "c", label: "Centro" }, { v: "z", label: "Final" }]} />
                </div>
                <Button onClick={() => update({ dh: selRoom.dh ? undefined : true })} disabled={selRoom.vano} title="Cambiar el lado de la bisagra">
                  <FlipIcon /> Bisagra
                </Button>
              </div>
              <Hint>También puedes <b>arrastrar el punto verde</b> sobre la puerta para moverla en el plano.</Hint>
            </div>
          </div>
        </Section>
      )}

      {hasFixedFurniture(selRoom) && (
        <Section title="Muebles">
          <Button full onClick={turnFurniture}><RotateCcw className="h-4 w-4" mirrored /> Girar muebles 90°{selRoom.o ? ` · ${selRoom.o * 90}°` : ""}</Button>
          <Hint>Gira el mesón, el baño o la escalera dentro del cuarto.</Hint>
        </Section>
      )}
      <Section title="Distribución">
        <p className="mb-2.5 rounded-[10px] px-3 py-2 text-[12.5px] leading-snug" style={{ background: T.brandSoft, color: T.brandDark }}>
          <b>Para moverlo, arrástralo.</b> Suéltalo sobre otro cuarto y ocupa su lugar; hacia un borde, queda a ese lado. Todo se reordena para hacerle espacio y <b>nadie cambia de tamaño</b>.
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button onClick={() => split("v")} disabled={selRoom.w < 2 * MIN_SIDE}><SplitIcon dir="v" /> Dividir a lo ancho</Button>
          <Button onClick={() => split("h")} disabled={selRoom.h < 2 * MIN_SIDE}><SplitIcon dir="h" /> Dividir a lo largo</Button>
          <Button onClick={turnRoom} className="col-span-2"><RotateCcw className="h-4 w-4" mirrored /> Girar cuarto 90°</Button>
        </div>
        {merges.length > 0 && (
          <div className="mt-3">
            <p className="mb-1.5 text-[12px] font-medium" style={{ color: T.muted }}>Unir con</p>
            <div className="flex flex-wrap gap-1.5">
              {merges.map(({ j, rect }) => (
                <Chip key={j} onClick={() => merge(j, rect)}>
                  <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: ZONE[rooms[j].t].fill, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.25)" }} />
                  {rooms[j].n || ZONE[rooms[j].t].label}
                  {!rect && <span className="text-[11px] font-semibold" style={{ color: T.faint }}>· forma L</span>}
                </Chip>
              ))}
            </div>
            <Hint>Si no encajan en un rectángulo, se unen como un solo espacio en L o T: sin muro entre ellos, un nombre y un área.</Hint>
          </div>
        )}
        {members.size > 1 && (
          <div className="mt-3 flex items-center justify-between gap-2 rounded-[12px] border px-3 py-2.5" style={{ borderColor: T.line2, background: T.soft }}>
            <span className="text-[12.5px]" style={{ color: T.ink2 }}><b>Espacio con forma</b> · {members.size} partes</span>
            <Button size="sm" onClick={separate}>Separar en cuartos</Button>
          </div>
        )}
      </Section>
      <Button variant="danger" full onClick={del}><Trash2 className="h-4 w-4" /> Borrar cuarto</Button>
    </div>
  );

  const roomsSorted = rooms.map((r, i) => ({ r, i })).filter(({ i }) => info[i]?.primary).sort((a, b) => ZONE_ORDER.indexOf(a.r.t) - ZONE_ORDER.indexOf(b.r.t) || a.r.n.localeCompare(b.r.n));
  const overviewPanel = (
    <div className="space-y-5">
      <div className="rounded-[14px] border p-4" style={{ borderColor: T.line2, background: T.soft }}>
        <div className="flex items-baseline gap-1.5">
          <span className="text-[28px] font-bold leading-none tracking-tight tabular-nums" style={{ color: T.ink }}>{tot.toFixed(1)}</span>
          <span className="text-[14px] font-medium" style={{ color: T.muted }}>m² construidos</span>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {[["Alcobas", stats.alc], ["Baños", stats.wet], [stats.pisos === 1 ? "Piso" : "Pisos", stats.pisos]].map(([l, v]) => (
            <div key={l as string} className="rounded-[10px] px-2.5 py-2" style={{ background: T.bg, border: `1px solid ${T.line2}` }}>
              <div className="text-[17px] font-bold tabular-nums leading-tight" style={{ color: T.ink }}>{v}</div>
              <div className="text-[11.5px]" style={{ color: T.muted }}>{l}</div>
            </div>
          ))}
        </div>
        {matches != null && (
          <p className="mt-3 flex items-start gap-1.5 text-[12.5px] leading-snug" style={{ color: matches ? T.brandDark : T.warn }}>
            {matches ? <CheckCircle className="mt-px h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-px h-4 w-4 shrink-0" />}
            {matches ? `Coincide con el aviso (${area} m²).` : `El aviso dice ${area} m². Ajusta las medidas para que el plano sea creíble.`}
          </p>
        )}
      </div>

      <Section title={plan.levels.length > 1 ? `Cuartos · ${level.n}` : "Cuartos"} aside={`${rooms.length}`}>
        <ul className="overflow-hidden rounded-[12px] border" style={{ borderColor: T.line2 }}>
          {roomsSorted.map(({ r, i }, n) => (
            <li key={i}>
              <button onClick={() => { select(i); setSheetOpen(true); }} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}
                      className="flex min-h-[46px] w-full items-center gap-3 px-3 text-left transition-colors hover:bg-black/[0.025]"
                      style={{ borderTop: n ? `1px solid ${T.line2}` : undefined }}>
                <span className="h-3.5 w-3.5 shrink-0 rounded-[4px]" style={{ background: ZONE[r.t].fill, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.22)" }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium" style={{ color: T.ink }}>{r.n || ZONE[r.t].label}</span>
                </span>
                {bad.has(i) && <AlertTriangle className="h-4 w-4 shrink-0" style={{ color: T.bad }} />}
                <span className="text-[13px] tabular-nums" style={{ color: T.muted }}>{(info[i]?.area ?? r.w * r.h).toFixed(1)} m²</span>
                <ChevronRight className="h-4 w-4 shrink-0" style={{ color: T.faint }} />
              </button>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Agregar espacio">
        <div className="grid grid-cols-5 gap-1.5">
          {ROOM_TYPES.map((t) => { const I = TYPE_ICON[t]; return <TypeTile key={t} icon={<I className="h-4 w-4" />} label={SHORT[t]} color={ZONE[t].fill} onClick={() => addRoom(t)} />; })}
        </div>
        <Hint>Se ubica en un espacio libre. Si no hay, mejor divide un cuarto existente.</Hint>
      </Section>

      <Section title="Tamaño de la planta" aside={`${(W * H).toFixed(0)} m² por piso`}>
        <div className="grid grid-cols-2 gap-2.5">
          <NumberField label="Frente" value={W} step={0.25} min={3} onChange={(v) => setFootprint("W", v)} />
          <NumberField label="Fondo" value={H} step={0.25} min={3} onChange={(v) => setFootprint("H", v)} />
        </div>
        <Hint>Estira o encoge todos los cuartos en proporción.</Hint>
      </Section>

      <Section title="Para la vista 3D" aside={faltan.length ? `Falta ${faltan.length}` : <span className="font-semibold" style={{ color: T.brandDark }}>Completo</span>}>
        <NumberField label="Altura de piso a techo" value={plan.alt ?? ALT_DEFAULT} min={1.8} step={0.05} onChange={setAlt} />
        {plan.alt == null && (
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-[12px] leading-snug" style={{ color: T.muted }}>Sin confirmar. La típica en Medellín es 2,40 m.</p>
            <Button size="sm" onClick={() => setAlt(ALT_DEFAULT)}>Es 2,40 m</Button>
          </div>
        )}
        <p className="mb-1.5 mt-4 text-[12px] font-medium" style={{ color: T.muted }}>¿Hacia dónde queda el norte en este plano?</p>
        <div className="grid grid-cols-3 gap-1.5" role="radiogroup" aria-label="Dirección del norte">
          {[315, 0, 45, 270, null, 90, 225, 180, 135].map((v) => {
            const on = v == null ? plan.norte == null : plan.norte === v;
            return (
              <button key={String(v)} type="button" role="radio" aria-checked={on} onClick={() => setNorte(v)}
                      aria-label={v == null ? "No sé" : NORTE_LABEL[NORTE_OPTS.indexOf(v)]} title={v == null ? "No sé" : NORTE_LABEL[NORTE_OPTS.indexOf(v)]}
                      className="grid min-h-[40px] place-items-center rounded-[10px] border text-[12.5px] font-semibold transition-colors"
                      style={{ borderColor: on ? T.brand : T.line2, background: on ? T.brandSoft : T.bg, color: on ? T.brand : T.ink2 }}>
                {v == null ? "No sé" : <ArrowUp className="h-4 w-4" style={{ transform: `rotate(${v}deg)` }} />}
              </button>
            );
          })}
        </div>
        <Hint>Con la brújula del celular: sostenlo apuntando hacia <b>arriba del plano</b> y toca la flecha que señala el norte.</Hint>
        <p className="mt-3 flex items-start gap-1.5 text-[12.5px] leading-snug" style={{ color: faltan.length ? T.warn : T.brandDark }}>
          {faltan.length ? <AlertTriangle className="mt-px h-4 w-4 shrink-0" /> : <CheckCircle className="mt-px h-4 w-4 shrink-0" />}
          {faltan.length ? `Falta: ${faltan.join(" · ").toLowerCase()}.` : "Listo: el plano tiene lo que necesita la vista 3D. Revisa que las ventanas coincidan con las reales."}
        </p>
      </Section>

      {plan.levels.length > 1 && (
        <Section title="Este piso">
          <div className="flex gap-2">
            <TextField value={level.n} onChange={(e) => renameLevel(e.target.value)} maxLength={20} aria-label="Nombre del piso" />
            <Button variant="danger" onClick={removeLevel}><Trash2 className="h-4 w-4" /> Quitar</Button>
          </div>
        </Section>
      )}
    </div>
  );

  // Mobile: cabecera del sheet (siempre visible).
  const sheetHeader = (
    <button onClick={() => setSheetOpen((v) => !v)} className="flex w-full items-center gap-3 px-4 pb-3 pt-1 text-left" aria-expanded={sheetOpen}>
      {selRoom ? (
        <>
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]" style={{ background: ZONE[selRoom.t].fill, color: T.ink2, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.12)" }}>
            {(() => { const I = TYPE_ICON[selRoom.t]; return <I className="h-[18px] w-[18px]" />; })()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold" style={{ color: T.ink }}>{selRoom.n || ZONE[selRoom.t].label}</span>
            <span className="block text-[12.5px] tabular-nums" style={{ color: T.muted }}>{members.size > 1 ? `Espacio en ${members.size} partes` : `${selRoom.w.toFixed(2)} × ${selRoom.h.toFixed(2)} m`} · {spaceArea.toFixed(1)} m²</span>
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold tabular-nums" style={{ color: T.ink }}>{tot.toFixed(1)} m² · {stats.alc} alc · {stats.wet} baños</span>
          <span className="block text-[12.5px]" style={{ color: T.muted }}>{sheetOpen ? "Toca un cuarto en el plano o en la lista" : "Ver cuartos, agregar espacios y medidas"}</span>
        </span>
      )}
      <span className="grid h-9 w-9 place-items-center rounded-full" style={{ background: T.soft, color: T.ink2 }}>
        {sheetOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
      </span>
    </button>
  );

  const warnings = (
    <>
      {bad.size > 0 && (
        <button onClick={() => select([...bad][0])} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold" style={{ background: T.badSoft, color: T.bad }}>
          <AlertTriangle className="h-3.5 w-3.5" /> Cuartos montados · Ver
        </button>
      )}
      {free >= 0.5 && (
        <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold tabular-nums" style={{ background: T.warnSoft, color: T.warn }}>
          <Info className="h-3.5 w-3.5" /> {free.toFixed(1)} m² sin asignar
        </span>
      )}
    </>
  );

  return (
    <div className="fixed inset-0 z-[60] flex" role="dialog" aria-modal="true" aria-label="Editar plano">
      <div className="absolute inset-0 hidden bg-[#0d1210]/60 backdrop-blur-[3px] sm:block" onClick={cerrar} />
      <div className="paper-theme relative flex h-full w-full flex-col overflow-hidden sm:m-auto sm:h-[min(94vh,940px)] sm:max-w-[1240px] sm:rounded-[20px] sm:border"
           style={{ borderColor: T.line, background: T.bg, boxShadow: desktop ? T.shadowLg : undefined }}>

        {/* ── Barra superior ── */}
        <header className="flex items-center gap-1.5 border-b px-2 py-2 sm:gap-2 sm:px-4" style={{ borderColor: T.line2 }}>
          <IconButton label="Cerrar" onClick={cerrar}><X className="h-5 w-5" /></IconButton>
          <div className="min-w-0 flex-1 pl-1">
            <h3 className="truncate text-[15.5px] font-semibold tracking-tight" style={{ color: T.ink }}>Editar plano</h3>
            <p className="truncate text-[12px] tabular-nums" style={{ color: T.muted }}>
              {dirty ? "Cambios sin aplicar" : "Sin cambios"} · {W.toFixed(1)} × {H.toFixed(1)} m
            </p>
          </div>
          <div className="flex items-center rounded-[12px] p-0.5" style={{ background: T.soft }}>
            <IconButton label="Deshacer (Ctrl+Z)" disabled={!past.length} onClick={undo}><RotateCcw className="h-[18px] w-[18px]" /></IconButton>
            <IconButton label="Rehacer (Ctrl+Shift+Z)" disabled={!future.length} onClick={redo}><RotateCcw className="h-[18px] w-[18px]" mirrored /></IconButton>
          </div>
          {desktop && (
            <div className="relative">
              <IconButton label="Atajos de teclado (?)" active={helpOpen} onClick={() => setHelpOpen((v) => !v)}><span className="text-[15px] font-bold">?</span></IconButton>
              {helpOpen && (
                <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-[14px] border p-4 text-[13px]" style={{ borderColor: T.line, background: T.bg, boxShadow: T.shadowLg }}>
                  <p className="mb-3 font-semibold" style={{ color: T.ink }}>Atajos</p>
                  {[[["Ctrl", "Z"], "Deshacer"], [["Ctrl", "⇧", "Z"], "Rehacer"], [["Supr"], "Borrar cuarto"], [["Esc"], "Soltar selección"], [["+", "−"], "Acercar / alejar"], [["0"], "Ajustar a pantalla"], [["Ctrl", "S"], "Aplicar"]].map(([keys, l]) => (
                    <div key={l as string} className="flex items-center justify-between py-1" style={{ color: T.ink2 }}>
                      <span>{l as string}</span><span className="flex gap-1">{(keys as string[]).map((x) => <Kbd key={x}>{x}</Kbd>)}</span>
                    </div>
                  ))}
                  <p className="mt-3 border-t pt-3 text-[12px]" style={{ borderColor: T.line2, color: T.muted }}>Rueda del mouse o pellizco para zoom · arrastra el fondo para moverte.</p>
                </div>
              )}
            </div>
          )}
          <Button variant="primary" onClick={aplicar} className="ml-1"><Check className="h-4 w-4" /> Aplicar</Button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* ── Lienzo ── */}
          <div ref={canvasRef} className="relative min-h-0 flex-1 overflow-hidden"
               style={{ background: T.canvas, backgroundImage: "radial-gradient(rgba(42,51,46,0.13) 1px, transparent 1.2px)", backgroundSize: "20px 20px" }}>
            {/* Pisos */}
            <div className="absolute left-3 top-3 z-10 flex max-w-[calc(100%-24px)] items-center gap-1 overflow-x-auto rounded-[12px] border p-1"
                 style={{ borderColor: T.line, background: "rgba(255,255,255,0.92)", backdropFilter: "blur(6px)", boxShadow: T.shadow }}>
              {plan.levels.map((l, i) => (
                <button key={i} onClick={() => { setLi(i); setSel(null); }}
                        className="min-h-[34px] shrink-0 rounded-[9px] px-3 text-[13px] font-semibold transition-colors"
                        style={i === li ? { background: T.ink, color: "#fff" } : { color: T.ink2 }}>
                  {plan.levels.length === 1 ? "Planta" : l.n}
                </button>
              ))}
              {plan.levels.length < 4 && (
                <button onClick={addLevel} title="Agregar piso" className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-[9px] px-2.5 text-[13px] font-medium transition-colors hover:bg-black/[0.04]" style={{ color: T.muted }}>
                  <Plus className="h-3.5 w-3.5" /> Piso
                </button>
              )}
            </div>

            {/* Orientación del plano */}
            <div className="absolute right-3 top-3 z-10 flex items-center rounded-[12px] border p-0.5"
                 style={{ borderColor: T.line, background: "rgba(255,255,255,0.92)", backdropFilter: "blur(6px)", boxShadow: T.shadow }}>
              <IconButton label="Girar plano 90°" onClick={turnPlan}><RotateCcw className="h-[18px] w-[18px]" mirrored /></IconButton>
              <IconButton label="Voltear en espejo" onClick={flipPlan}><FlipIcon /></IconButton>
            </div>

            <svg
              ref={svgRef}
              viewBox={`${vp.view.x} ${vp.view.y} ${vp.view.w} ${vp.view.h}`}
              className="absolute inset-0 h-full w-full"
              style={{ userSelect: "none", WebkitUserSelect: "none", touchAction: "none", cursor: drag.current?.kind === "pan" && drag.current.moved ? "grabbing" : "default" }}
              onPointerDownCapture={onDownCapture}
              onPointerDown={onBgDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            >
              <ChamferCut rooms={shown}>
                <WallsUnder rooms={shown} />
                {shown.map((r, i) => (
                  <RoomShape key={i} room={r} H={H}
                             stroke={bad.has(i) ? T.bad : members.has(i) ? ACCENT : hover === i ? "#7FB89A" : undefined}
                             strokeWidth={bad.has(i) || members.has(i) ? 0.07 * hs + 0.02 : hover === i ? 0.05 : undefined}
                             style={{ cursor: i === sel ? "move" : "pointer" }}
                             onPointerEnter={() => desktop && setHover(i)} onPointerLeave={() => setHover(null)}
                             onPointerDown={(e) => onRoomDown(e, i)} />
                ))}
                <Bridges rooms={shown} />
                {[...members].map((m) => shown[m] && isInterior(shown[m]) && (
                  <rect key={`t${m}`} x={shown[m].x + 0.055} y={shown[m].y + 0.055} width={Math.max(0, shown[m].w - 0.11)} height={Math.max(0, shown[m].h - 0.11)}
                        fill={ACCENT} fillOpacity={m === sel ? 0.09 : 0.05} pointerEvents="none" />
                ))}
                <WallsOver rooms={shown} />
                <LevelDecor rooms={shown} W={W} H={H} />
              </ChamferCut>
              <Labels rooms={shown} />
              {/* en el editor, la esquina de arriba la tapan los botones de girar/voltear */}
              {plan.norte != null && <NorthArrow norte={plan.norte} x={W + 0.55} y={1.1} />}

              {guide && (guide.axis === "x"
                ? <line x1={guide.line} y1={-0.4} x2={guide.line} y2={H + ext + 0.4} stroke={ACCENT} strokeWidth={0.035 * hs + 0.01} strokeDasharray={`${0.18 * hs} ${0.12 * hs}`} pointerEvents="none" />
                : <line x1={-0.4} y1={guide.line} x2={W + 0.4} y2={guide.line} stroke={ACCENT} strokeWidth={0.035 * hs + 0.01} strokeDasharray={`${0.18 * hs} ${0.12 * hs}`} pointerEvents="none" />)}

              {ghost && (
                <g pointerEvents="none">
                  <rect x={ghost.x} y={ghost.y} width={ghost.w} height={ghost.h} rx={0.06}
                        fill={ZONE[ghost.t].fill} fillOpacity={0.6} stroke={ACCENT} strokeWidth={0.05 * hs + 0.01} strokeDasharray={`${0.16 * hs} ${0.1 * hs}`} />
                  <text x={ghost.x + ghost.w / 2} y={ghost.y + ghost.h / 2} textAnchor="middle" fontSize={0.24 * Math.min(1.4, hs * 1.4)} fontWeight={700} fill="#2B332F" style={{ letterSpacing: "0.06em" }}>{ghost.n.toUpperCase()}</text>
                  <g transform={`translate(${ghost.x + ghost.w / 2} ${ghost.y + ghost.h / 2 + 0.42 * Math.max(hs, 0.6)})`}>
                    <rect x={-1.45 * hs} y={-0.2 * hs} width={2.9 * hs} height={0.4 * hs} rx={0.2 * hs}
                          fill={ghost.mode === "blocked" ? T.bad : ghost.mode ? ACCENT : "#5F6762"} />
                    <text y={0.07 * hs} textAnchor="middle" fontSize={0.19 * hs} fontWeight={700} fill="#fff">
                      {ghost.mode === "swap" ? "Suelta: va aquí y todo se acomoda"
                        : ghost.mode === "insert" ? "Suelta: va a este lado"
                        : ghost.mode === "blocked" ? "Aquí quedaría muy angosto"
                        : "Arrástralo sobre otro cuarto"}
                    </text>
                  </g>
                </g>
              )}

              {selRoom && !ghost && <SelDims r={selRoom} s={hs} />}
              {selRoom && !ghost && walls.map(({ s, g }) => (
                <WallHandle key={s} r={selRoom} side={s} s={hs} active={!!guide && guide.axis === g.axis && dragging}
                            onDown={(e) => onWallDown(e, g)} />
              ))}
              {selRoom && sel != null && doorInfo && !ghost && (
                <DoorHandle info={doorInfo} s={hs} active={dragging && drag.current?.kind === "door"} onDown={(e) => onDoorDown(e, sel, doorInfo)} />
              )}
              {selRoom && sel != null && !ghost && wHandles.filter((h) => h.ok).map((h) => (
                <WinHandle key={`wh${h.n}`} h={h} s={hs} active={dragging && drag.current?.kind === "win" && drag.current.n === h.n}
                           onDown={(e) => onWinDown(e, sel, h)} />
              ))}
              <Dims W={W} H={H} ext={ext} />
            </svg>

            {/* Barra flotante del cuarto seleccionado */}
            {selRoom && bar && !dragging && (
              <div className="absolute z-20 flex items-center gap-0.5 rounded-[12px] border p-1"
                   style={{ left: bar.x, top: bar.y, transform: `translate(-50%, ${bar.below ? "0" : "-100%"})`, borderColor: T.line, background: T.bg, boxShadow: T.shadowLg }}
                   onPointerDown={(e) => e.stopPropagation()}>
                <button onClick={() => { setSheetOpen(true); }} className="flex max-w-[150px] items-center gap-2 rounded-[9px] px-2.5 py-1.5 text-[13px] font-semibold hover:bg-black/[0.04]" style={{ color: T.ink }}>
                  <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: ZONE[selRoom.t].fill, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.3)" }} />
                  <span className="truncate">{selRoom.n || ZONE[selRoom.t].label}</span>
                </button>
                <span className="mx-0.5 h-5 w-px" style={{ background: T.line }} />
                <IconButton label="Forma en L" onClick={() => makeL("tr")}><ShapeIcon corner="tr" /></IconButton>
                {hasFixedFurniture(selRoom) && <IconButton label="Girar muebles 90°" onClick={turnFurniture}><RotateCcw className="h-[18px] w-[18px]" mirrored /></IconButton>}
                <IconButton label="Dividir a lo ancho" onClick={() => split("v")} disabled={selRoom.w < 2 * MIN_SIDE}><SplitIcon dir="v" /></IconButton>
                <IconButton label="Dividir a lo largo" onClick={() => split("h")} disabled={selRoom.h < 2 * MIN_SIDE}><SplitIcon dir="h" /></IconButton>
                <IconButton label="Borrar cuarto" onClick={del}><Trash2 className="h-[18px] w-[18px]" style={{ color: T.bad }} /></IconButton>
              </div>
            )}

            {/* Guía inicial */}
            {coach && !selRoom && (
              <div className="absolute inset-x-3 top-[62px] z-10 mx-auto max-w-sm rounded-[14px] border p-4 animate-in fade-in slide-in-from-top-2 duration-300"
                   style={{ borderColor: T.line, background: T.bg, boxShadow: T.shadowLg }}>
                <p className="text-[14.5px] font-semibold" style={{ color: T.ink }}>Así se edita el plano</p>
                <ol className="mt-2 space-y-1.5 text-[13px]" style={{ color: T.ink2 }}>
                  <li className="flex gap-2"><Step n={1} /> Toca un cuarto para seleccionarlo.</li>
                  <li className="flex gap-2"><Step n={2} /> Arrastra sus <b style={{ color: T.brand }}>muros verdes</b> para cambiar medidas.</li>
                  <li className="flex gap-2"><Step n={3} /> Arrástralo sobre otro cuarto para cambiarlo de lugar; el resto se reacomoda.</li>
                  <li className="flex gap-2"><Step n={4} /> Cambia nombre, tipo, forma o puerta en el panel.</li>
                </ol>
                <div className="mt-3 flex justify-end"><Button size="sm" variant="primary" onClick={() => { setCoach(false); try { localStorage.setItem(COACH_KEY, "1"); } catch { /* */ } }}>Entendido</Button></div>
              </div>
            )}

            {/* Avisos (escritorio) */}
            {desktop && (bad.size > 0 || free >= 0.5) && <div className="absolute bottom-4 left-4 z-10 flex flex-wrap gap-2">{warnings}</div>}

            {/* Zoom */}
            <div className="absolute bottom-4 right-4 z-10 flex items-center rounded-[12px] border p-0.5" style={{ borderColor: T.line, background: "rgba(255,255,255,0.94)", boxShadow: T.shadow }}>
              <IconButton label="Alejar (−)" disabled={k <= 1.001} onClick={() => zoomBtn(0.8)}><Minus className="h-4 w-4" /></IconButton>
              <button onClick={vp.reset} title="Ajustar a pantalla (0)" className="min-w-[52px] rounded-[8px] px-1 py-2 text-[12.5px] font-semibold tabular-nums hover:bg-black/[0.04]" style={{ color: T.ink2 }}>{Math.round(k * 100)}%</button>
              <IconButton label="Acercar (+)" disabled={k >= 5.99} onClick={() => zoomBtn(1.25)}><Plus className="h-4 w-4" /></IconButton>
            </div>

            {/* Toast */}
            <div className="pointer-events-none absolute inset-x-0 bottom-20 z-30 flex justify-center px-4 md:bottom-6">
              {toast && <Toast key={toast.id} msg={toast.msg} action={past.length ? "Deshacer" : undefined} onAction={undo} onDone={() => setToast(null)} />}
            </div>
          </div>

          {/* ── Panel ── */}
          {desktop ? (
            <aside className="flex w-[360px] shrink-0 flex-col border-l" style={{ borderColor: T.line2, background: T.bg }}>
              {selRoom && (
                <button onClick={() => select(null)} className="flex items-center gap-1 border-b px-4 py-2.5 text-[13px] font-medium transition-colors hover:bg-black/[0.02]" style={{ borderColor: T.line2, color: T.muted }}>
                  <ChevronLeft className="h-4 w-4" /> Todos los cuartos
                </button>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto p-5">{selRoom ? roomPanel : overviewPanel}</div>
              {!selRoom && <div className="border-t px-5 py-3 text-[12px]" style={{ borderColor: T.line2, color: T.muted }}>Pulsa <Kbd>?</Kbd> para ver los atajos</div>}
            </aside>
          ) : (
            <aside className="relative z-20 shrink-0 rounded-t-[18px] border-t" style={{ borderColor: T.line, background: T.bg, boxShadow: "0 -8px 24px rgba(20,24,22,0.08)", marginTop: -14 }}>
              <div className="flex justify-center pt-2"><span className="h-1 w-10 rounded-full" style={{ background: T.line }} /></div>
              {sheetHeader}
              {!sheetOpen && (bad.size > 0 || free >= 0.5) && <div className="flex flex-wrap gap-2 px-4 pb-3">{warnings}</div>}
              {sheetOpen && (
                <div className="max-h-[56vh] overflow-y-auto border-t px-4 pb-6 pt-4" style={{ borderColor: T.line2 }}>
                  {(bad.size > 0 || free >= 0.5) && <div className="mb-4 flex flex-wrap gap-2">{warnings}</div>}
                  {selRoom ? roomPanel : overviewPanel}
                </div>
              )}
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}

// Interpola la geometría de los cuartos hacia el nuevo plano (ease-out, ~0.2 s) para que
// el reacomodo se VEA: los cuartos se deslizan a su lugar en vez de saltar.
function useTween(target: Room[], on: boolean): Room[] {
  const [shown, setShown] = useState(target);
  const cur = useRef(target);
  useEffect(() => {
    const from = cur.current;
    if (!on || from.length !== target.length) { cur.current = target; setShown(target); return; }
    let raf = 0;
    const t0 = performance.now(), D = 190;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3);
      const frame = k >= 1 ? target : target.map((r, i) => {
        const a = from[i];
        return a ? { ...r, x: a.x + (r.x - a.x) * e, y: a.y + (r.y - a.y) * e, w: a.w + (r.w - a.w) * e, h: a.h + (r.h - a.h) * e } : r;
      });
      cur.current = frame; setShown(frame);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, on]);
  return shown;
}

// ---------- piezas del lienzo ----------
function WallHandle({ r, side, s, active, onDown }: { r: Room; side: Side; s: number; active: boolean; onDown: (e: React.PointerEvent) => void }) {
  const vert = side === "l" || side === "r";
  const len = Math.min(0.95 * s, (vert ? r.h : r.w) * 0.45);
  const th = 0.28 * s;
  const cx = side === "l" ? r.x : side === "r" ? r.x + r.w : r.x + r.w / 2;
  const cy = side === "t" ? r.y : side === "b" ? r.y + r.h : r.y + r.h / 2;
  const w = vert ? th : len, h = vert ? len : th;
  const hitW = vert ? 0.9 * s : len + 0.3 * s, hitH = vert ? len + 0.3 * s : 0.9 * s;
  const g = 0.11 * s;   // grip
  return (
    <g style={{ cursor: vert ? "ew-resize" : "ns-resize" }} onPointerDown={onDown}>
      <rect x={cx - hitW / 2} y={cy - hitH / 2} width={hitW} height={hitH} fill="transparent" />
      <rect x={cx - w / 2 + 0.02 * s} y={cy - h / 2 + 0.05 * s} width={w} height={h} rx={th / 2} fill="rgba(20,24,22,0.18)" />
      <rect x={cx - w / 2} y={cy - h / 2} width={w} height={h} rx={th / 2} fill={active ? ACCENT : "#fff"} stroke={ACCENT} strokeWidth={0.055 * s} />
      {vert
        ? [-1, 1].map((d) => <line key={d} x1={cx + d * 0.045 * s} y1={cy - g} x2={cx + d * 0.045 * s} y2={cy + g} stroke={active ? "#fff" : ACCENT} strokeWidth={0.03 * s} strokeLinecap="round" />)
        : [-1, 1].map((d) => <line key={d} x1={cx - g} y1={cy + d * 0.045 * s} x2={cx + g} y2={cy + d * 0.045 * s} stroke={active ? "#fff" : ACCENT} strokeWidth={0.03 * s} strokeLinecap="round" />)}
    </g>
  );
}

function SelDims({ r, s }: { r: Room; s: number }) {
  const tag = (x: number, y: number, txt: string, rot = false) => (
    <g transform={rot ? `rotate(-90 ${x} ${y})` : undefined} pointerEvents="none">
      <rect x={x - 0.52 * s} y={y - 0.16 * s} width={1.04 * s} height={0.32 * s} rx={0.16 * s} fill={ACCENT} />
      <text x={x} y={y + 0.07 * s} textAnchor="middle" fontSize={0.2 * s} fontWeight={700} fill="#fff" style={{ fontVariantNumeric: "tabular-nums" }}>{txt}</text>
    </g>
  );
  const pad = 0.36 * s;
  return (
    <g>
      {r.w >= 1.6 * s && tag(r.x + r.w / 2, r.y + pad, `${r.w.toFixed(2)} m`)}
      {r.h >= 1.6 * s && tag(r.x + pad, r.y + r.h / 2, `${r.h.toFixed(2)} m`, true)}
    </g>
  );
}

function DoorHandle({ info, s, active, onDown }: { info: NonNullable<ReturnType<typeof roomDoor>>; s: number; active: boolean; onDown: (e: React.PointerEvent) => void }) {
  const cx = info.o === "v" ? info.at : info.center;
  const cy = info.o === "v" ? info.center : info.at;
  const r = 0.2 * s;
  return (
    <g style={{ cursor: info.o === "v" ? "ns-resize" : "ew-resize" }} onPointerDown={onDown}>
      <circle cx={cx} cy={cy} r={0.5 * s} fill="transparent" />
      <circle cx={cx + 0.02 * s} cy={cy + 0.04 * s} r={r} fill="rgba(20,24,22,0.2)" />
      <circle cx={cx} cy={cy} r={r} fill={active ? "#fff" : ACCENT} stroke={active ? ACCENT : "#fff"} strokeWidth={0.06 * s} />
      {info.o === "v"
        ? <path d={`M ${cx - 0.07 * s} ${cy - 0.03 * s} L ${cx} ${cy - 0.1 * s} L ${cx + 0.07 * s} ${cy - 0.03 * s} M ${cx - 0.07 * s} ${cy + 0.03 * s} L ${cx} ${cy + 0.1 * s} L ${cx + 0.07 * s} ${cy + 0.03 * s}`} fill="none" stroke={active ? ACCENT : "#fff"} strokeWidth={0.03 * s} strokeLinecap="round" strokeLinejoin="round" />
        : <path d={`M ${cx - 0.03 * s} ${cy - 0.07 * s} L ${cx - 0.1 * s} ${cy} L ${cx - 0.03 * s} ${cy + 0.07 * s} M ${cx + 0.03 * s} ${cy - 0.07 * s} L ${cx + 0.1 * s} ${cy} L ${cx + 0.03 * s} ${cy + 0.07 * s}`} fill="none" stroke={active ? ACCENT : "#fff"} strokeWidth={0.03 * s} strokeLinecap="round" strokeLinejoin="round" />}
    </g>
  );
}

// Manija de ventana: cuadrito azul sobre el centro de la ventana (la puerta es un círculo verde).
const WIN_BLUE = "#2F7FB0";
function WinHandle({ h, s, active, onDown }: { h: WinHandleInfo; s: number; active: boolean; onDown: (e: React.PointerEvent) => void }) {
  const cx = h.o === "v" ? h.at : h.center, cy = h.o === "v" ? h.center : h.at;
  const r = 0.17 * s;
  return (
    <g style={{ cursor: h.o === "v" ? "ns-resize" : "ew-resize" }} onPointerDown={onDown}>
      <circle cx={cx} cy={cy} r={0.45 * s} fill="transparent" />
      <rect x={cx - r} y={cy - r} width={2 * r} height={2 * r} rx={0.05 * s} transform={`rotate(45 ${cx} ${cy})`}
            fill={active ? "#fff" : WIN_BLUE} stroke={active ? WIN_BLUE : "#fff"} strokeWidth={0.05 * s} />
    </g>
  );
}

// Esquina cortada en diagonal.
function ChamferIcon({ corner }: { corner: Corner }) {
  const P: Record<Corner, string> = {
    tl: "M9 3 H17 V17 H3 V9 Z",
    tr: "M3 3 H11 L17 9 V17 H3 Z",
    bl: "M3 3 H17 V17 H9 L3 11 Z",
    br: "M3 3 H17 V11 L11 17 H3 Z",
  };
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      <path d={P[corner]} />
    </svg>
  );
}

// Silueta de la forma: rectángulo, o L con la esquina indicada recortada.
function ShapeIcon({ corner }: { corner?: Corner }) {
  const P: Record<Corner, string> = {
    tr: "M3 3 H10 V10 H17 V17 H3 Z",
    tl: "M10 3 H17 V17 H3 V10 H10 Z",
    br: "M3 3 H17 V10 H10 V17 H3 Z",
    bl: "M3 3 H17 V17 H10 V10 H3 Z",
  };
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="currentColor" fillOpacity={0.18} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
      {corner ? <path d={P[corner]} /> : <rect x={3} y={4} width={14} height={12} rx={1} />}
    </svg>
  );
}

function FlipIcon() {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <line x1={10} y1={2.5} x2={10} y2={17.5} strokeDasharray="2 1.8" />
      <path d="M7 5 L2.5 15 H7 Z" /><path d="M13 5 L17.5 15 H13 Z" fill="currentColor" fillOpacity={0.15} />
    </svg>
  );
}

function Step({ n }: { n: number }) {
  return <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: T.brand }}>{n}</span>;
}

function SplitIcon({ dir }: { dir: "v" | "h" }) {
  return (
    <svg viewBox="0 0 20 20" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth={1.6}>
      <rect x={2.5} y={3.5} width={15} height={13} rx={2} />
      {dir === "v" ? <line x1={10} y1={3.5} x2={10} y2={16.5} strokeDasharray="2.2 1.6" /> : <line x1={2.5} y1={10} x2={17.5} y2={10} strokeDasharray="2.2 1.6" />}
    </svg>
  );
}
