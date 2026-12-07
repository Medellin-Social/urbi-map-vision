// Operaciones de edición del plano que PRESERVAN el teselado: mover un muro
// ajusta todos los cuartos que lo comparten, dividir/unir no deja huecos.
// Puras (sin React) → testeables. Todo en metros.
import { MIN_SIDE, ZONE, stripExtras, type FloorPlan, type Room, type Side } from "@/lib/floorplan";

const EPS = 0.02;
export const FINE = 0.05;     // snap fino de muros (m)
export const MAGNET = 0.15;   // imán a otros muros (m)

export type { Side };
const near = (a: number, b: number) => Math.abs(a - b) < EPS;
const r2 = (v: number) => Math.round(v * 100) / 100 || 0;   // || 0 evita guardar -0

export const edgeOf = (r: Room, s: Side) =>
  s === "l" ? r.x : s === "r" ? r.x + r.w : s === "t" ? r.y : r.y + r.h;
const span = (r: Room, axis: "x" | "y"): [number, number] =>
  axis === "x" ? [r.y, r.y + r.h] : [r.x, r.x + r.w];   // tramo a lo largo del muro
const overlaps = (a: [number, number], b: [number, number]) => Math.min(a[1], b[1]) - Math.max(a[0], b[0]) > EPS;

export interface WallGroup {
  axis: "x" | "y";   // x = muro vertical (se mueve en x), y = muro horizontal
  line: number;
  neg: number[];     // cuartos a la izquierda/arriba del muro (su borde derecho/inferior está en line)
  pos: number[];     // cuartos a la derecha/abajo (su borde izquierdo/superior está en line)
  min: number; max: number;   // rango permitido para line
}

/** El tramo de muro continuo que contiene el lado `side` del cuarto i (cierre transitivo). */
export function wallGroup(rooms: Room[], i: number, side: Side, W: number, H: number, ext = 0): WallGroup | null {
  const axis: "x" | "y" = side === "l" || side === "r" ? "x" : "y";
  const line = edgeOf(rooms[i], side);
  const isNeg = side === "r" || side === "b";
  const negEdge = (r: Room) => (axis === "x" ? r.x + r.w : r.y + r.h);
  const posEdge = (r: Room) => (axis === "x" ? r.x : r.y);

  const neg = new Set<number>(), pos = new Set<number>();
  (isNeg ? neg : pos).add(i);
  let grew = true;
  while (grew) {
    grew = false;
    const spans = [...neg, ...pos].map((j) => span(rooms[j], axis));
    rooms.forEach((r, j) => {
      if (neg.has(j) || pos.has(j)) return;
      const s = span(r, axis);
      if (!spans.some((q) => overlaps(q, s))) return;
      if (near(negEdge(r), line)) { neg.add(j); grew = true; }
      else if (near(posEdge(r), line)) { pos.add(j); grew = true; }
    });
  }
  const limit = axis === "x" ? W : rooms[i].t === "garden" ? H + ext : H;
  // Fachada (borde de la huella, sin nadie del otro lado): fija, salvo patios.
  const exterior = (near(line, 0) && !neg.size) || (near(line, limit) && !pos.size);
  if (exterior && rooms[i].t !== "garden") return null;

  const N = [...neg], P = [...pos];
  const min = Math.max(0, ...N.map((j) => posEdge(rooms[j]) + MIN_SIDE));
  const max = Math.min(axis === "x" ? W : H + ext, ...P.map((j) => negEdge(rooms[j]) - MIN_SIDE));
  if (max - min < EPS) return null;
  return { axis, line, neg: N, pos: P, min, max };
}

/** Imán: pega a muros existentes cercanos; si no, snap fino. */
export function snapLine(v: number, candidates: number[], g = FINE): number {
  let best = v, d = MAGNET;
  for (const c of candidates) if (Math.abs(c - v) < d) { d = Math.abs(c - v); best = c; }
  return best === v ? Math.round(v / g) * g : best;
}

export function lineCandidates(rooms: Room[], axis: "x" | "y", skip: Set<number>, W: number, H: number): number[] {
  const out = [0, axis === "x" ? W : H];
  rooms.forEach((r, j) => {
    if (skip.has(j)) return;
    if (axis === "x") out.push(r.x, r.x + r.w); else out.push(r.y, r.y + r.h);
  });
  return out;
}

export function moveWall(rooms: Room[], g: WallGroup, to: number): Room[] {
  const line = r2(Math.max(g.min, Math.min(g.max, to)));
  return rooms.map((r, j) => {
    if (g.neg.includes(j)) return g.axis === "x" ? { ...r, w: r2(line - r.x) } : { ...r, h: r2(line - r.y) };
    if (g.pos.includes(j)) {
      if (g.axis === "x") { const x2 = r.x + r.w; return { ...r, x: line, w: r2(x2 - line) }; }
      const y2 = r.y + r.h; return { ...r, y: line, h: r2(y2 - line) };
    }
    return r;
  });
}

/** Cambia el ancho/largo de un cuarto moviendo el muro que se pueda (derecho/inferior primero). */
export function resizeRoom(rooms: Room[], i: number, dim: "w" | "h", value: number, W: number, H: number, ext = 0): Room[] {
  const r = rooms[i];
  const cur = dim === "w" ? r.w : r.h;
  const delta = value - cur;
  if (Math.abs(delta) < 0.005) return rooms;
  const [a, b]: [Side, Side] = dim === "w" ? ["r", "l"] : ["b", "t"];
  for (const s of [a, b]) {
    const g = wallGroup(rooms, i, s, W, H, ext);
    if (!g) continue;
    const target = s === a ? edgeOf(r, s) + delta : edgeOf(r, s) - delta;
    return moveWall(rooms, g, target);
  }
  return rooms;
}

export function splitRoom(rooms: Room[], i: number, dir: "v" | "h", ratio = 0.5): Room[] {
  const r = rooms[i];
  const side = dir === "v" ? r.w : r.h;
  if (side < 2 * MIN_SIDE) return rooms;
  const cut = r2(Math.max(MIN_SIDE, Math.min(side - MIN_SIDE, side * ratio)));
  const a: Room = dir === "v" ? { ...r, w: cut } : { ...r, h: cut };
  const base = stripExtras(r);   // la mitad nueva arranca con puerta automática
  const b: Room = dir === "v"
    ? { ...base, x: r2(r.x + cut), w: r2(r.w - cut), n: ZONE[r.t].label }
    : { ...base, y: r2(r.y + cut), h: r2(r.h - cut), n: ZONE[r.t].label };
  const out = rooms.slice();
  out.splice(i, 1, a, b);
  return out;
}

/** Vecinos con los que el cuarto i comparte un lado COMPLETO (unirlos da un rectángulo). */
export function mergeable(rooms: Room[], i: number): number[] {
  const a = rooms[i];
  return rooms.flatMap((b, j) => {
    if (j === i) return [];
    const vert = near(a.y, b.y) && near(a.h, b.h) && (near(a.x + a.w, b.x) || near(b.x + b.w, a.x));
    const horz = near(a.x, b.x) && near(a.w, b.w) && (near(a.y + a.h, b.y) || near(b.y + b.h, a.y));
    return vert || horz ? [j] : [];
  });
}

export function mergeRooms(rooms: Room[], i: number, j: number): Room[] {
  const a = rooms[i], b = rooms[j];
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  const m: Room = { ...a, x, y, w: r2(Math.max(a.x + a.w, b.x + b.w) - x), h: r2(Math.max(a.y + a.h, b.y + b.h) - y) };
  return rooms.flatMap((r, k) => (k === i ? [m] : k === j ? [] : [r]));
}

// ---------------------------------------------------------------------------
// Espacios con forma (L, T, U): varias piezas con el mismo `g`.
// ---------------------------------------------------------------------------
function touch(a: Room, b: Room): number {
  if (near(a.x + a.w, b.x) || near(b.x + b.w, a.x)) return Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (near(a.y + a.h, b.y) || near(b.y + b.h, a.y)) return Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  return 0;
}
const membersOf = (rooms: Room[], i: number) => (rooms[i].g ? rooms.flatMap((r, j) => (r.g === rooms[i].g ? [j] : [])) : [i]);

/** Espacios vecinos del espacio de i con los que se puede unir (uno por espacio). */
export function joinable(rooms: Room[], i: number): { j: number; rect: boolean }[] {
  const mine = new Set(membersOf(rooms, i));
  const seen = new Set<string>();
  const out: { j: number; rect: boolean }[] = [];
  rooms.forEach((b, j) => {
    if (mine.has(j) || (b.t === "garden") !== (rooms[i].t === "garden")) return;
    const key = b.g ?? `#${j}`;
    if (seen.has(key)) return;
    if (![...mine].some((m) => touch(rooms[m], b) > 0.6)) return;
    seen.add(key);
    // Rectángulo limpio solo si ambos son piezas sueltas y comparten un lado completo.
    out.push({ j, rect: !rooms[i].g && !b.g && mergeable(rooms, i).includes(j) });
  });
  return out;
}

/** Une el espacio de j al de i: rectángulo si encajan, si no un espacio en L/T con el nombre y tipo de i. */
export function joinRooms(rooms: Room[], i: number, j: number): Room[] {
  if (!rooms[i].g && !rooms[j].g && mergeable(rooms, i).includes(j)) return mergeRooms(rooms, i, j);
  const g = rooms[i].g ?? rooms[j].g ?? `g${Math.random().toString(36).slice(2, 8)}`;
  const absorb = new Set([...membersOf(rooms, i), ...membersOf(rooms, j)]);
  const { t, n } = rooms[i];
  return rooms.map((r, k) => (absorb.has(k) ? { ...r, g, t, n } : r));
}

/** Separa un espacio con forma en cuartos rectangulares independientes. */
export function ungroupRooms(rooms: Room[], i: number): Room[] {
  const m = membersOf(rooms, i);
  if (m.length < 2) return rooms;
  const biggest = [...m].sort((a, b) => rooms[b].w * rooms[b].h - rooms[a].w * rooms[a].h)[0];
  return rooms.map((r, k) => {
    if (!m.includes(k)) return r;
    const { g: _g, ...rest } = r;
    return k === biggest ? rest : { ...stripExtras(rest), n: ZONE[r.t].label };
  });
}

export type Corner = "tl" | "tr" | "bl" | "br";

/** Qué queda en la esquina recortada según el cuarto (lo más común en una casa real). */
function cornerKind(r: Room): { t: Room["t"]; n: string } {
  if (r.t === "alc") return { t: "closet", n: "Clóset" };
  if (r.t === "social") return { t: "study", n: "Estudio" };
  if (r.t === "serv") return { t: "closet", n: "Alacena" };
  if (r.t === "hall") return { t: "closet", n: "Depósito" };
  return { t: "closet", n: "Depósito" };
}

/** Convierte la pieza i en una L recortándole una esquina. La L sigue siendo el mismo
 *  espacio (mismo nombre/tipo); la esquina queda como un espacio nuevo, editable. */
export function carveL(rooms: Room[], i: number, corner: Corner, frac = 0.42): Room[] {
  const r = rooms[i];
  if (r.w < 2 * MIN_SIDE || r.h < 2 * MIN_SIDE) return rooms;
  const cw = r2(Math.max(MIN_SIDE, Math.min(r.w - MIN_SIDE, r.w * frac)));
  const ch = r2(Math.max(MIN_SIDE, Math.min(r.h - MIN_SIDE, r.h * frac)));
  const left = corner === "tl" || corner === "bl", top = corner === "tl" || corner === "tr";
  const g = r.g ?? `g${Math.random().toString(36).slice(2, 8)}`;
  const xs = left ? r.x : r2(r.x + r.w - cw);          // x de la columna de la esquina
  const ys = top ? r.y : r2(r.y + r.h - ch);           // y de la fila de la esquina
  // Pieza ancha (sin la columna de la esquina) + pieza bajo/sobre la esquina + la esquina.
  const main: Room = { ...r, g, x: left ? r2(r.x + cw) : r.x, w: r2(r.w - cw) };
  const leg: Room = { ...stripExtras(r), g, x: xs, w: cw, y: top ? r2(r.y + ch) : r.y, h: r2(r.h - ch) };
  const ck = cornerKind(r);
  const cut: Room = { t: ck.t, n: ck.n, x: xs, y: ys, w: cw, h: ch };
  const out = rooms.slice();
  out.splice(i, 1, main, leg, cut);
  return out;
}

// ---------------------------------------------------------------------------
// Mover con reacomodo: el plano nunca queda con huecos ni cuartos montados.
//   · soltar en el centro de otro cuarto → se intercambian los lugares
//   · soltar cerca de un borde → se mete ahí; ese cuarto se encoge y el hueco
//     que dejó lo absorbe un vecino (rectángulo si encaja, si no queda en L)
// ---------------------------------------------------------------------------
export type Drop = { j: number; mode: "swap" } | { j: number; mode: "insert"; side: Side };
const EDGE_BAND = 0.26;   // fracción del cuarto destino que cuenta como "borde"
const SWAP_RATIO = 1.6;   // más diferencia de área que esto → no se intercambian

const rectOf = (r: Room) => ({ x: r.x, y: r.y, w: r.w, h: r.h });
const resetDoor = (r: Room): Room => { const { d: _d, dp: _dp, dh: _dh, dout: _o, o: _r, ...rest } = r; return rest; };

/** ¿Sobre qué cuarto (y en qué zona) se soltaría la pieza i en el punto p? */
export function dropTarget(rooms: Room[], i: number, p: { x: number; y: number }): Drop | null {
  const src = rooms[i];
  const j = rooms.findIndex((r, k) => k !== i && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h);
  if (j < 0) return null;
  const t = rooms[j];
  if ((t.t === "garden") !== (src.t === "garden")) return null;   // exterior con exterior
  if (src.g && t.g === src.g) return null;
  // Realismo: intercambiar solo espacios de tamaño parecido. Un cuarto mucho más chico
  // (baño sobre alcoba) se METE en el borde más cercano conservando su tamaño; uno mucho
  // más grande que el destino no cabe → no se permite.
  const ratio = (src.w * src.h) / (t.w * t.h);
  if (ratio > SWAP_RATIO) return null;
  const u = (p.x - t.x) / t.w, v = (p.y - t.y) / t.h;
  const m = Math.min(u, 1 - u, v, 1 - v);
  if (m >= EDGE_BAND && !t.g && ratio >= 1 / SWAP_RATIO) return { j, mode: "swap" };
  const side: Side = m === u ? "l" : m === 1 - u ? "r" : m === v ? "t" : "b";
  const depth = side === "l" || side === "r" ? t.w : t.h;
  if (depth < 2 * MIN_SIDE) return t.g || ratio < 1 / SWAP_RATIO ? null : { j, mode: "swap" };
  return { j, mode: "insert", side };
}

/** Intercambia los lugares de dos cuartos (cada uno conserva nombre, tipo y muebles). */
export function swapRooms(rooms: Room[], i: number, j: number): Room[] {
  const out = rooms.slice();
  out[i] = { ...resetDoor(rooms[i]), ...rectOf(rooms[j]) };
  out[j] = { ...resetDoor(rooms[j]), ...rectOf(rooms[i]) };
  return out;
}

/** El hueco v (que dejó un cuarto) se reparte: lo absorbe el vecino que mejor encaja. */
function fillHole(rooms: Room[], v: { x: number; y: number; w: number; h: number }, skip: number): Room[] {
  const hole: Room = { t: "hall", n: "", ...v };
  const pref = (r: Room) => (r.t === "hall" || r.t === "social" ? 0 : r.t === "alc" || r.t === "study" ? 1 : r.t === "serv" ? 2 : 3);
  const cands = rooms.map((r, k) => ({ r, k, len: k === skip || r.t === "garden" ? 0 : touch(r, hole) }))
    .filter((c) => c.len > 0.6);
  // 1) un vecino que comparta un lado COMPLETO con el hueco → crece en rectángulo
  const full = cands.filter((c) => mergeable([...rooms, hole], c.k).includes(rooms.length) && !c.r.g)
    .sort((a, b) => pref(a.r) - pref(b.r) || b.len - a.len)[0];
  if (full) return mergeRooms([...rooms, hole], full.k, rooms.length);
  // 2) si no, el hueco pasa a ser parte del vecino (espacio en L)
  const part = cands.sort((a, b) => pref(a.r) - pref(b.r) || b.len - a.len)[0];
  if (part) {
    const g = part.r.g ?? `g${Math.random().toString(36).slice(2, 8)}`;
    const out = rooms.slice();
    out[part.k] = { ...part.r, g };
    out.push({ ...stripExtras(part.r), g, ...v });
    return out;
  }
  // 3) sin vecinos: queda libre (la casa toma esa forma)
  return rooms;
}

/** Mete la pieza i en el borde `side` del cuarto j, conservando su área en lo posible. */
export function insertRoom(rooms: Room[], i: number, j: number, side: Side): Room[] {
  const a = rooms[i], t = rooms[j];
  const horiz = side === "l" || side === "r";
  const span = horiz ? t.h : t.w, depth = horiz ? t.w : t.h;
  const s = r2(Math.max(MIN_SIDE, Math.min(depth - MIN_SIDE, (a.w * a.h) / span)));
  const slot = side === "l" ? { x: t.x, y: t.y, w: s, h: t.h }
    : side === "r" ? { x: r2(t.x + t.w - s), y: t.y, w: s, h: t.h }
    : side === "t" ? { x: t.x, y: t.y, w: t.w, h: s }
    : { x: t.x, y: r2(t.y + t.h - s), w: t.w, h: s };
  const rest = side === "l" ? { x: r2(t.x + s), w: r2(t.w - s) } : side === "r" ? { w: r2(t.w - s) }
    : side === "t" ? { y: r2(t.y + s), h: r2(t.h - s) } : { h: r2(t.h - s) };
  const vac = rectOf(a);
  let out = rooms.slice();
  out[j] = { ...t, ...rest };
  out[i] = { ...resetDoor(a), ...slot };
  out = fillHole(out, vac, i);
  return out;
}

export function applyDrop(rooms: Room[], i: number, d: Drop): Room[] {
  return d.mode === "swap" ? swapRooms(rooms, i, d.j) : insertRoom(rooms, i, d.j, d.side);
}

// ---------------------------------------------------------------------------
// REACOMODO CONSERVANDO ÁREAS
// El plano se lee como un árbol de franjas/columnas (cortes de lado a lado). Mover un
// cuarto = moverlo de lugar en ese árbol y volver a repartir el espacio en proporción
// a las áreas: cada cuarto conserva sus m² exactos; cambian posiciones y proporciones.
// ---------------------------------------------------------------------------
type TNode = { leaf: number } | { axis: "x" | "y"; kids: TNode[] };
type Box = { x: number; y: number; w: number; h: number };
export type Reflow = { j: number; mode: "swap" } | { j: number; mode: "insert"; side: Side };

function buildTree(rooms: Room[], ids: number[]): TNode | null {
  if (ids.length === 1) return { leaf: ids[0] };
  let best: { axis: "x" | "y"; groups: number[][] } | null = null;
  for (const axis of ["y", "x"] as const) {
    const lo = (r: Room) => (axis === "x" ? r.x : r.y), hi = (r: Room) => lo(r) + (axis === "x" ? r.w : r.h);
    const sorted = [...ids].sort((a, b) => lo(rooms[a]) - lo(rooms[b]));
    const groups: number[][] = [];
    let cur: number[] = [], maxHi = -Infinity;
    for (const k of sorted) {
      if (cur.length && lo(rooms[k]) >= maxHi - EPS) { groups.push(cur); cur = []; maxHi = -Infinity; }
      cur.push(k); maxHi = Math.max(maxHi, hi(rooms[k]));
    }
    groups.push(cur);
    if (groups.length > 1 && (!best || groups.length > best.groups.length)) best = { axis, groups };
  }
  if (!best) return null;   // no es de franjas (p. ej. tras mover cuartos a mano)
  const kids: TNode[] = [];
  for (const g of best.groups) { const k = buildTree(rooms, g); if (!k) return null; kids.push(k); }
  return { axis: best.axis, kids };
}

const leafArea = (n: TNode, areas: number[]): number => ("leaf" in n ? areas[n.leaf] : n.kids.reduce((s, k) => s + leafArea(k, areas), 0));

function layoutTree(n: TNode, b: Box, areas: number[], out: Box[]) {
  if ("leaf" in n) { out[n.leaf] = b; return; }
  const tot = leafArea(n, areas) || 1;
  const start = n.axis === "x" ? b.x : b.y, len = n.axis === "x" ? b.w : b.h;
  let cum = 0, prev = r2(start);
  n.kids.forEach((k, idx) => {
    cum += leafArea(k, areas);
    const next = idx === n.kids.length - 1 ? r2(start + len) : r2(start + (len * cum) / tot);
    layoutTree(k, n.axis === "x" ? { x: prev, y: b.y, w: r2(next - prev), h: b.h } : { x: b.x, y: prev, w: b.w, h: r2(next - prev) }, areas, out);
    prev = next;
  });
}

const mapLeaves = (n: TNode, f: (i: number) => number): TNode => ("leaf" in n ? { leaf: f(n.leaf) } : { axis: n.axis, kids: n.kids.map((k) => mapLeaves(k, f)) });

function removeLeaf(n: TNode, i: number): TNode | null {
  if ("leaf" in n) return n.leaf === i ? null : n;
  const kids = n.kids.map((k) => removeLeaf(k, i)).filter((k): k is TNode => !!k);
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  // aplanar: un hijo con el mismo eje se funde con el padre
  return { axis: n.axis, kids: kids.flatMap((k) => ("axis" in k && k.axis === n.axis ? k.kids : [k])) };
}

function insertLeaf(n: TNode, j: number, i: number, side: Side): TNode {
  const axis: "x" | "y" = side === "l" || side === "r" ? "x" : "y";
  const before = side === "l" || side === "t";
  if ("leaf" in n) return n.leaf === j ? { axis, kids: before ? [{ leaf: i }, n] : [n, { leaf: i }] } : n;
  if (n.axis === axis && n.kids.some((k) => "leaf" in k && k.leaf === j)) {
    const kids: TNode[] = [];
    for (const k of n.kids) {
      if ("leaf" in k && k.leaf === j) { if (before) kids.push({ leaf: i }, k); else kids.push(k, { leaf: i }); }
      else kids.push(k);
    }
    return { axis: n.axis, kids };
  }
  return { axis: n.axis, kids: n.kids.map((k) => insertLeaf(k, j, i, side)) };
}

/** ¿El plano se puede reacomodar conservando áreas? (está hecho de franjas y columnas) */
export function reflowable(rooms: Room[], H: number): boolean {
  const ids = rooms.flatMap((r, k) => (r.t !== "garden" && r.y < H - EPS ? [k] : []));
  return ids.length > 1 && !!buildTree(rooms, ids);
}

/** ¿Dónde caería la pieza i si se suelta en p? (centro → ocupa su lugar; borde → al lado). */
export function reflowTarget(rooms: Room[], i: number, p: { x: number; y: number }): Reflow | null {
  const j = rooms.findIndex((r, k) => k !== i && r.t !== "garden" && p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h);
  if (j < 0 || rooms[i].t === "garden") return null;
  const t = rooms[j];
  const u = (p.x - t.x) / t.w, v = (p.y - t.y) / t.h;
  const m = Math.min(u, 1 - u, v, 1 - v);
  if (m >= EDGE_BAND) return { j, mode: "swap" };
  return { j, mode: "insert", side: m === u ? "l" : m === 1 - u ? "r" : m === v ? "t" : "b" };
}

/** Reacomoda el plano para que la pieza i quede donde se soltó, conservando el área de
 *  TODOS los espacios. null si no se puede (cuarto demasiado angosto o plano irregular). */
export function reflowMove(rooms: Room[], i: number, drop: Reflow, W: number, H: number): Room[] | null {
  const ids = rooms.flatMap((r, k) => (r.t !== "garden" && r.y < H - EPS ? [k] : []));
  if (!ids.includes(i) || !ids.includes(drop.j)) return null;
  const tree = buildTree(rooms, ids);
  if (!tree) return null;
  const areas = rooms.map((r) => r.w * r.h);
  // la caja raíz debe estar llena (casas en L con huecos → no se reacomoda así)
  const bx0 = Math.min(...ids.map((k) => rooms[k].x)), by0 = Math.min(...ids.map((k) => rooms[k].y));
  const bx1 = Math.max(...ids.map((k) => rooms[k].x + rooms[k].w)), by1 = Math.max(...ids.map((k) => rooms[k].y + rooms[k].h));
  const sum = ids.reduce((s, k) => s + areas[k], 0);
  if (Math.abs(sum - (bx1 - bx0) * (by1 - by0)) > 0.02 * sum) return null;

  let t2: TNode | null;
  if (drop.mode === "swap") t2 = mapLeaves(tree, (k) => (k === i ? drop.j : k === drop.j ? i : k));
  else { const rm = removeLeaf(tree, i); t2 = rm ? insertLeaf(rm, drop.j, i, drop.side) : null; }
  if (!t2) return null;
  const out: Box[] = [];
  layoutTree(t2, { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 }, areas, out);
  let next = rooms.map((r, k) => (out[k] ? { ...r, ...out[k] } : r));
  // Realismo: ningún cuarto queda más angosto que lo mínimo habitable.
  if (ids.some((k) => next[k].w < MIN_SIDE * 0.95 || next[k].h < MIN_SIDE * 0.95)) return null;
  next = splitBrokenGroups(next);
  return reattachGardens(rooms, next, H);
}

// Si al mover, las piezas de un espacio en L quedaron separadas, cada parte pasa a ser
// su propio cuarto (una "Sala-comedor" separada queda como "Sala" + "Comedor").
function splitBrokenGroups(rooms: Room[]): Room[] {
  const out = rooms.slice();
  const groups = new Map<string, number[]>();
  rooms.forEach((r, k) => { if (r.g) groups.set(r.g, [...(groups.get(r.g) ?? []), k]); });
  for (const [g, m] of groups) {
    if (m.length < 2) continue;
    const comps: number[][] = [];
    const left = new Set(m);
    while (left.size) {
      const seed = left.values().next().value as number; left.delete(seed);
      const comp = [seed], q = [seed];
      while (q.length) { const a = q.pop()!; for (const b of [...left]) if (touch(rooms[a], rooms[b]) > 0.6) { left.delete(b); comp.push(b); q.push(b); } }
      comps.push(comp);
    }
    if (comps.length < 2) continue;
    const area = (c: number[]) => c.reduce((s, k) => s + rooms[k].w * rooms[k].h, 0);
    comps.sort((a, b) => area(b) - area(a));
    const sc = /sala.?comedor/i.test(rooms[m[0]].n);
    comps.forEach((c, ci) => {
      const n = sc ? (ci === 0 ? "Sala" : "Comedor") : ci === 0 ? rooms[c[0]].n : ZONE[rooms[c[0]].t].label;
      const ng = c.length > 1 ? `${g}${ci}` : undefined;
      c.forEach((k) => { const { g: _g, ...rest } = out[k]; out[k] = ng ? { ...rest, n, g: ng } : { ...rest, n }; });
    });
  }
  return out;
}

// Los patios/balcones siguen al cuarto al que estaban pegados, si este sigue en la fachada.
function reattachGardens(before: Room[], after: Room[], H: number): Room[] {
  return after.map((g) => {
    if (g.t !== "garden" || g.y < H - EPS) return g;
    const idx = before.findIndex((r) => r.t !== "garden" && near(r.y + r.h, H) && Math.min(r.x + r.w, g.x + g.w) - Math.max(r.x, g.x) > 0.5);
    if (idx < 0) return g;
    const a = after[idx];
    if (!near(a.y + a.h, H)) return g;
    return { ...g, x: a.x, w: r2(Math.min(Math.max(g.w, MIN_SIDE), a.w)) };
  });
}

/** Borra el espacio completo (todas sus piezas). */
export function deleteSpace(rooms: Room[], i: number): Room[] {
  const m = new Set(membersOf(rooms, i));
  return rooms.filter((_, k) => !m.has(k));
}

/** Cambia las medidas totales de la huella escalando todos los niveles. */
export function scalePlan(p: FloorPlan, W2: number, H2: number): FloorPlan {
  const fx = W2 / p.W, fy = H2 / p.H;
  return {
    ...p, W: W2, H: H2,
    levels: p.levels.map((l) => ({
      ...l,
      rooms: l.rooms.map((r) => {
        const out = r.y >= p.H - EPS
          ? { ...r, x: r2(r.x * fx), w: r2(r.w * fx), y: r2(r.y - p.H + H2) }     // patio: solo se corre
          : { ...r, x: r2(r.x * fx), w: r2(r.w * fx), y: r2(r.y * fy), h: r2(r.h * fy) };
        return out;
      }),
    })),
  };
}

// ---------------------------------------------------------------------------
// Rotaciones / espejo del plano completo (todos los niveles).
// Las puertas conservan su posición física: si el muro cambia de sentido, dp → 1-dp
// y la bisagra se invierte. Los patios/balcones exteriores se re-anclan bajo el
// cuarto al que estaban pegados (el modelo solo tiene franja exterior abajo).
// ---------------------------------------------------------------------------
const ROT_CW: Record<Side, Side> = { t: "r", r: "b", b: "l", l: "t" };

function withDoor(r: Room, d: Side | undefined, reversed: boolean): Room {
  const out: Room = { ...r };
  if (d) out.d = d; else delete out.d;
  if (reversed) {
    if (out.dp != null) out.dp = r2(1 - out.dp);
    if (out.dh) delete out.dh; else out.dh = true;
  }
  return out;
}

function anchorOf(g: Room, interior: Room[], H: number): number {
  let best = -1, ov = 0;
  interior.forEach((r, j) => {
    if (!near(r.y + r.h, H)) return;
    const o = Math.min(r.x + r.w, g.x + g.w) - Math.max(r.x, g.x);
    if (o > ov) { ov = o; best = j; }
  });
  return best;
}

function transformPlan(p: FloorPlan, W2: number, H2: number, map: (r: Room) => Room): FloorPlan {
  return {
    ...p, W: W2, H: H2,
    levels: p.levels.map((l) => {
      const interior = l.rooms.filter((r) => r.y < p.H - EPS);
      const mapped = interior.map(map);
      const gardens = l.rooms.filter((r) => r.y >= p.H - EPS).map((g) => {
        const a = anchorOf(g, interior, p.H);
        const t = a >= 0 ? mapped[a] : { x: 0, w: W2 } as Room;
        const w = r2(Math.min(Math.max(g.w, MIN_SIDE), t.w));
        return { ...g, x: t.x, w, y: H2 };
      });
      return { ...l, rooms: [...mapped, ...gardens] };
    }),
  };
}

/** Gira el plano 90° en sentido horario. */
export function rotatePlan(p: FloorPlan): FloorPlan {
  return transformPlan(p, p.H, p.W, (r) => {
    const g: Room = { ...r, x: r2(p.H - (r.y + r.h)), y: r.x, w: r.h, h: r.w };
    return withDoor(g, r.d ? ROT_CW[r.d] : undefined, r.d === "r" || r.d === "l");
  });
}

/** Espejo izquierda ↔ derecha. */
export function mirrorPlan(p: FloorPlan): FloorPlan {
  // Espejo puro en x: los patios siguen abajo, no hace falta re-anclar.
  return {
    ...p,
    levels: p.levels.map((l) => ({
      ...l,
      rooms: l.rooms.map((r) => {
        const g: Room = { ...r, x: r2(p.W - r.x - r.w) };
        const d = r.d === "l" ? "r" : r.d === "r" ? "l" : r.d;
        return withDoor(g, d, r.d === "t" || r.d === "b");
      }),
    })),
  };
}

/** Gira un cuarto 90° sobre su centro (puede montarse sobre vecinos: se avisa en el editor). */
export function rotateRoom(rooms: Room[], i: number, W: number, H: number, ext = 0): Room[] {
  const r = rooms[i];
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const maxH = r.t === "garden" ? H + ext : H;
  const w = Math.min(r.h, W), h = Math.min(r.w, maxH);
  const x = r2(Math.max(0, Math.min(W - w, cx - w / 2)));
  const y = r2(Math.max(0, Math.min(maxH - h, cy - h / 2)));
  const d = r.d ? ROT_CW[r.d] : undefined;
  const out = rooms.slice();
  out[i] = withDoor({ ...r, x, y, w: r2(w), h: r2(h) }, d, r.d === "r" || r.d === "l");
  return out;
}

/** Pares de cuartos que se montan (área común > 0.05 m²). */
export function overlapping(rooms: Room[]): Set<number> {
  const bad = new Set<number>();
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i], b = rooms[j];
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (w > EPS && h > EPS && w * h > 0.05) { bad.add(i); bad.add(j); }
  }
  return bad;
}

/** m² de la huella sin ningún cuarto (muestreo a 10 cm). */
export function uncovered(rooms: Room[], W: number, H: number): number {
  const s = 0.1;
  let free = 0;
  for (let x = s / 2; x < W; x += s) for (let y = s / 2; y < H; y += s) {
    if (!rooms.some((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h)) free++;
  }
  return free * s * s;
}

/** Mejor hueco libre para un cuarto nuevo (o el centro si no hay). */
export function freeSpot(rooms: Room[], W: number, H: number, w = 3, h = 3): { x: number; y: number; w: number; h: number } {
  for (let y = 0; y + MIN_SIDE <= H; y += 0.25) for (let x = 0; x + MIN_SIDE <= W; x += 0.25) {
    const ww = Math.min(w, W - x), hh = Math.min(h, H - y);
    const hit = rooms.some((r) => x < r.x + r.w - EPS && x + ww > r.x + EPS && y < r.y + r.h - EPS && y + hh > r.y + EPS);
    if (!hit && ww >= MIN_SIDE * 1.5 && hh >= MIN_SIDE * 1.5) return { x, y, w: ww, h: hh };
  }
  return { x: r2(W / 2 - w / 2), y: r2(H / 2 - h / 2), w, h };
}
