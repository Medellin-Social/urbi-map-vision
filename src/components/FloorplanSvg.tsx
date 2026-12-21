// Render de un plano esquemático: muros poché + cuartos por zona + puertas,
// ventanas, mobiliario a escala, etiquetas y cotas. viewBox en metros → escala
// con el contenedor. Las puertas/ventanas/muebles se DERIVAN de la geometría y
// el nombre del cuarto (no se guardan): editar el plano los recoloca solo.
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from "react";
import {
  ZONE, WALL, PAPER, ACCENT, roomArea, planoPublico, groupInfo, groupMembers, chamfersOf, levelArea as roomsArea,
  type FloorPlan, type Room, type Side, type Corner, type WinKind,
} from "@/lib/floorplan";
import { facadeSpans } from "@/lib/floorplanEdit";

// ---------- apariencia ----------
// "clean": plano de portal (estilo Zillow) — cuartos blancos, muros gris carbón, solo
// muebles fijos (cocina, baños, escalera, clósets), nombre + medidas. "detail": la versión
// ilustrada (pisos con acabado, camas, salas, comedores, plantas).
export type PlanLook = "clean" | "detail";
const LookCtx = createContext<PlanLook>("clean");
export const PlanLookProvider = LookCtx.Provider;
type Theme = {
  clean: boolean; wall: string; paper: string; accent: string; glass: string; ink: string;
  fill: (r: Room) => string;
};
const THEMES: Record<PlanLook, Theme> = {
  clean: {
    clean: true, wall: "#2B2B2B", paper: "#FFFFFF", accent: "#2B2B2B", glass: "#A9B4BA", ink: "#3A3A3A",
    fill: (r) => (r.t === "garden" ? "#F3F3F0" : r.t === "void" ? "#FAFAFA" : "#FFFFFF"),
  },
  detail: {
    clean: false, wall: WALL, paper: PAPER, accent: ACCENT, glass: "#7FA9BA", ink: "#2B332F",
    fill: (r) => ZONE[r.t].fill,
  },
};
const useTheme = () => THEMES[useContext(LookCtx)];
// Muebles fijos (los que trae la propiedad): lo único que muestra el plano limpio.
const FIXED = new Set<string>(["kitchen", "laundry", "wet", "powder", "closet", "stairs", "void"]);
/** Aviso de plano estimado (auto): mismo texto en el pop-up del mapa y en el detalle. */
export const FLOORPLAN_ESTIMATE_NOTE = {
  es: "Este plano no es el real: es una estimación hecha con los datos del anuncio y aún no se ha comprobado.",
  en: "This is not the actual floor plan: it's an estimate based on the listing details and hasn't been verified yet.",
} as const;

/** ¿El cuarto muestra muebles en el plano limpio? (cocina, baños, lavandería, clóset, escalera) */
export const hasFixedFurniture = (r: Room) => FIXED.has(kind(r)) && r.t !== "void";
const dec = (v: number, d = 1) => v.toFixed(d).replace(".", ",");

const INSET = 0.055;   // medio muro interior (m)
const FX_DETAIL = "#8A9088";  // trazo de las hojas de puerta
const SW = 0.025;
const EPS = 0.03;

export const viewBoxFor = (p: Pick<FloorPlan, "W" | "H" | "ext">) =>
  `-1.05 -1.05 ${p.W + 2.1} ${p.H + p.ext + 2.0}`;   // margen para cotas y la flecha de entrada

// Balcones, terrazas y patios son exteriores estén en la franja de abajo o pegados a
// cualquier otro muro (sin muros propios, borde punteado, sin puertas batientes).
const isExterior = (r: Room, _H?: number) => r.t === "garden";

type Kind = Room["t"] | "kitchen" | "laundry" | "entry" | "powder";
function kind(r: Room): Kind {
  const n = r.n.toLowerCase();
  if (r.t === "serv" && /lavand|ropa/.test(n)) return "laundry";
  if (r.t === "serv" && /cocin/.test(n)) return "kitchen";
  if (r.t === "hall" && /entrada|acceso|recibidor/.test(n)) return "entry";
  if (r.t === "wet" && /visita|social/.test(n)) return "powder";
  return r.t;
}

// ---------- geometría ----------
type Edge = { o: "v" | "h"; at: number; from: number; to: number };

function sharedEdge(a: Room, b: Room): Edge | null {
  for (const [ea, eb] of [[a.x + a.w, b.x], [a.x, b.x + b.w]]) {
    if (Math.abs(ea - eb) < EPS) {
      const from = Math.max(a.y, b.y), to = Math.min(a.y + a.h, b.y + b.h);
      if (to - from > 0.6) return { o: "v", at: ea, from, to };
    }
  }
  for (const [ea, eb] of [[a.y + a.h, b.y], [a.y, b.y + b.h]]) {
    if (Math.abs(ea - eb) < EPS) {
      const from = Math.max(a.x, b.x), to = Math.min(a.x + a.w, b.x + b.w);
      if (to - from > 0.6) return { o: "h", at: ea, from, to };
    }
  }
  return null;
}

// Piezas "construidas" (llevan muros): todo menos patios/terrazas/balcones.
const isSolid = (r: Room) => r.t !== "garden";
const near = (a: number, b: number) => Math.abs(a - b) < EPS;

/** Cuánto del lado s del cuarto r está cubierto por otras piezas construidas. */
function sideCover(r: Room, s: Side, rooms: Room[]): number {
  let c = 0;
  for (const b of rooms) {
    if (b === r || !isSolid(b)) continue;
    if (s === "l" && near(b.x + b.w, r.x)) c += Math.max(0, Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y));
    if (s === "r" && near(b.x, r.x + r.w)) c += Math.max(0, Math.min(r.y + r.h, b.y + b.h) - Math.max(r.y, b.y));
    if (s === "t" && near(b.y + b.h, r.y)) c += Math.max(0, Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x));
    if (s === "b" && near(b.y, r.y + r.h)) c += Math.max(0, Math.min(r.x + r.w, b.x + b.w) - Math.max(r.x, b.x));
  }
  return c;
}
const sideLen = (r: Room, s: Side) => (s === "l" || s === "r" ? r.h : r.w);
const sideEdge = (r: Room, s: Side): Edge =>
  s === "t" ? { o: "h", at: r.y, from: r.x, to: r.x + r.w } : s === "b" ? { o: "h", at: r.y + r.h, from: r.x, to: r.x + r.w }
  : s === "l" ? { o: "v", at: r.x, from: r.y, to: r.y + r.h } : { o: "v", at: r.x + r.w, from: r.y, to: r.y + r.h };

// Bordes del cuarto que son fachada: sin ninguna pieza construida del otro lado. Sigue la
// forma REAL de la casa (si falta un cuarto en una esquina, la casa queda en L).
function outerEdges(r: Room, W: number, H: number, rooms?: Room[]): Edge[] {
  return (["t", "b", "l", "r"] as Side[]).filter((s) => {
    if (rooms) return sideCover(r, s, rooms) < EPS;
    const e = sideEdge(r, s);
    return near(e.at, 0) || (e.o === "h" ? near(e.at, H) : near(e.at, W));
  }).map((s) => sideEdge(r, s));
}

// ¿Sobre qué lado del cuarto r queda el borde e?
function sideOf(r: Room, e: Edge): Side {
  if (e.o === "v") return Math.abs(e.at - r.x) < EPS ? "l" : "r";
  return Math.abs(e.at - r.y) < EPS ? "t" : "b";
}

export const isEntry = (r: Room) => kind(r) === "entry";
/** Cuartos con puerta (no planta abierta). */
export const hasDoor = (r: Room) => r.t !== "social" && r.t !== "stairs" && r.t !== "garden" && r.t !== "void" && kind(r) !== "kitchen" && (r.t !== "hall" || isEntry(r));

/** Lados donde el realtor puede poner la puerta del cuarto i (vecino interior, o fachada si es la entrada). */
export function doorSides(rooms: Room[], i: number, W: number, H: number): Side[] {
  const r = rooms[i];
  if (isEntry(r)) return [...new Set(outerEdges(r, W, H, rooms).filter((e) => e.to - e.from >= 1).map((e) => sideOf(r, e)))];
  const out = new Set<Side>();
  rooms.forEach((b, j) => {
    if (j === i || isExterior(b, H) || b.t === "void" || (r.g && b.g === r.g)) return;
    const e = sharedEdge(r, b);
    if (e && e.to - e.from >= 0.8) out.add(sideOf(r, e));
  });
  return (["t", "r", "b", "l"] as Side[]).filter((s) => out.has(s));
}

// ---------- conexiones (puertas / aperturas) ----------
type Conn = { e: Edge; r: Room; k: "door" | "open" | "slide" | "main"; w: number; ri?: number };

function connections(rooms: Room[], W: number, H: number): Conn[] {
  const out: Conn[] = [];
  const linked = new Set<number>();
  const interior = rooms.map((r) => !isExterior(r, H) && r.t !== "void");
  const openish = (r: Room) => r.t === "social" || r.t === "hall" || r.t === "stairs" || kind(r) === "kitchen";
  const same = (i: number, j: number) => !!rooms[i].g && rooms[i].g === rooms[j].g;
  const groupKey = (i: number) => rooms[i].g ?? `#${i}`;
  const linkedG = new Set<string>();   // espacios (grupos) ya comunicados

  // ¿La cocina i tiene sala/comedor al lado? Entonces se abre SOLO hacia ahí.
  const kitchenHasSocial = (i: number) => rooms.some((b, j) => j !== i && interior[j] && b.t === "social" && !!sharedEdge(rooms[i], b));
  // Reglas realistas de planta abierta: la cocina se abre a la sala/comedor; nunca a la
  // entrada ni a la escalera, y a un pasillo solo si no tiene zona social al lado.
  const openPair = (i: number, j: number) => {
    const ki = kind(rooms[i]), kj = kind(rooms[j]);
    if (ki === "kitchen" && kj === "kitchen") return false;
    for (const [k, o, oi] of [[ki, kj, i], [kj, ki, j]] as const) {
      if (k !== "kitchen") continue;
      if (o === "entry" || o === "stairs") return false;
      if (o === "hall" && kitchenHasSocial(oi)) return false;
    }
    return true;
  };

  // 1) Planta abierta: sala/cocina/pasillos/escalera se comunican sin puerta.
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    if (same(i, j)) continue;   // piezas del mismo espacio: sin muro (Bridges)
    if (!interior[i] || !interior[j] || !openish(rooms[i]) || !openish(rooms[j])) continue;
    if (!openPair(i, j)) continue;
    const e = sharedEdge(rooms[i], rooms[j]);
    if (!e) continue;
    const span = e.to - e.from;
    out.push({ e, r: rooms[i], k: "open", w: Math.min(span - 0.3, rooms[i].t === "hall" && rooms[j].t === "hall" ? span : 1.6) });
    linked.add(i); linked.add(j); linkedG.add(groupKey(i)); linkedG.add(groupKey(j));
  }

  // 2) Patio/balcón: puerta corrediza desde la zona social; si no da a ella, desde el
  //    estudio o la alcoba (balcón de la alcoba principal, típico en apartamentos).
  const slideRank = (r: Room) => (r.t === "social" ? 0 : r.t === "study" ? 1 : r.t === "alc" ? 2 : 9);
  rooms.forEach((g) => {
    if (g.t !== "garden") return;
    const best = rooms.map((r) => ({ r, e: r === g || r.t === "garden" ? null : sharedEdge(r, g) }))
      .filter((c) => c.e && slideRank(c.r) < 9)
      .sort((a, b) => slideRank(a.r) - slideRank(b.r) || (b.e!.to - b.e!.from) - (a.e!.to - a.e!.from))[0];
    if (best) out.push({ e: best.e!, r: best.r, k: "slide", w: Math.min(2.4, best.e!.to - best.e!.from - 0.4) });
  });

  // 3) Cuartos cerrados: una puerta hacia el vecino más lógico.
  // Un espacio con forma (varias piezas) lleva UNA sola puerta: se prueba desde la pieza
  // más grande primero.
  const order = rooms.map((_, i) => i).sort((a, b) => rooms[b].w * rooms[b].h - rooms[a].w * rooms[a].h);
  order.forEach((i) => {
    const r = rooms[i];
    // La cocina entra aquí solo si quedó aislada (sin abertura permitida): entonces lleva puerta.
    if (!interior[i] || linked.has(i) || linkedG.has(groupKey(i)) || r.t === "social" || r.t === "hall" || r.t === "stairs") return;
    const n = r.n.toLowerCase();
    const privado = r.t !== "alc" && /principal|vestier/.test(n);
    const score = (b: Room): number => {
      const bn = b.n.toLowerCase();
      if (privado && b.t === "alc" && /principal/.test(bn)) return 0;
      if (r.t !== "alc" && b.t === "alc" && n.includes(bn)) return 0;          // "Baño alcoba 2" → Alcoba 2
      if (kind(r) === "laundry" && kind(b) === "kitchen") return 0.5;
      if (kind(r) === "kitchen") {                  // cocina sin zona social al lado: puerta al pasillo
        if (b.t === "hall" && kind(b) !== "entry") return 1;
        return kind(b) === "entry" || b.t === "stairs" ? 9 : 5;
      }
      if (b.t === "hall") return kind(b) === "entry" && r.t === "alc" ? 2.5 : 1;
      if (b.t === "social") return r.t === "alc" ? 3 : 2;   // una alcoba no abre a la sala si hay pasillo
      if (b.t === "stairs") return 4;
      if (kind(b) === "kitchen") return kind(r) === "laundry" ? 0.5 : 8;   // nadie pasa por la cocina salvo la lavandería
      return 6;
    };
    const all = rooms
      .map((b, j) => ({ b, j, e: j === i || !interior[j] || same(i, j) ? null : sharedEdge(r, b) }))
      .filter((c) => c.e && c.e.to - c.e.from >= 0.8);
    // Puerta fijada por el realtor: solo vecinos de ese lado (si existe alguno).
    const fixed = r.d ? all.filter((c) => sideOf(r, c.e!) === r.d) : [];
    const cands = (fixed.length ? fixed : all.filter((c) => !(c.b.t === "alc" && score(c.b) > 0 && r.t === "alc")))
      .sort((a, b) => score(a.b) - score(b.b));
    const c = cands[0];
    if (!c) return;
    const small = r.t === "wet" || r.t === "closet";
    out.push({ e: c.e!, r, k: "door", w: Math.min(small ? 0.7 : 0.85, c.e!.to - c.e!.from - 0.2), ri: i });
    linkedG.add(groupKey(i));
  });

  // 4) Puerta principal: fachada de la entrada (prefiere la que no da al patio).
  // Sin "Entrada" explícita, un pasillo con fachada hace de acceso — pero solo en planos
  // de un nivel (si hay escalera, es un piso superior o el acceso está nombrado).
  let entries = rooms.filter((r) => kind(r) === "entry");
  if (!entries.length && !rooms.some((r) => r.t === "stairs")) {
    const h = rooms.find((r) => r.t === "hall" && outerEdges(r, W, H, rooms).length);
    if (h) entries = [h];
  }
  // La entrada puede ser un espacio de varias piezas: se elige la mejor fachada entre todas.
  const cands = entries.flatMap((en) => outerEdges(en, W, H, rooms).map((e) => ({ en, e })))
    .filter((c) => c.e.to - c.e.from >= 1)
    .sort((a, b) =>
      (a.en.d ? (sideOf(a.en, a.e) === a.en.d ? 0 : 1) : 0.5) - (b.en.d ? (sideOf(b.en, b.e) === b.en.d ? 0 : 1) : 0.5)
      || (near(a.e.at, H) ? 1 : 0) - (near(b.e.at, H) ? 1 : 0) || (b.e.to - b.e.from) - (a.e.to - a.e.from));
  const best = cands[0];
  if (best) out.push({ e: best.e, r: best.en, k: "main", w: Math.min(1.0, best.e.to - best.e.from - 0.3), ri: rooms.indexOf(best.en) });
  return out;
}

/**
 * Recorrido del plano: grafo de espacios unidos por puertas/aberturas (las piezas del mismo
 * espacio cuentan como una). Sirve para verificar realismo: desde la puerta principal se debe
 * llegar a todo, y a la sala sin cruzar la cocina.
 */
export function circulation(rooms: Room[], W: number, H: number) {
  const conns = connections(rooms, W, H);
  const adj = rooms.map(() => new Set<number>());
  const link = (a: number, b: number) => { adj[a].add(b); adj[b].add(a); };
  rooms.forEach((r, i) => rooms.forEach((b, j) => { if (i < j && r.g && r.g === b.g && sharedEdge(r, b)) link(i, j); }));
  let entry = -1;
  for (const c of conns) {
    const a = c.ri ?? rooms.indexOf(c.r);
    if (c.k === "main") { entry = a; continue; }
    rooms.forEach((b, j) => {
      if (j === a) return;
      const e = sharedEdge(rooms[a], b);
      if (e && e.o === c.e.o && near(e.at, c.e.at) && e.from < c.e.to - EPS && c.e.from < e.to - EPS) link(a, j);
    });
  }
  // Pisos superiores (sin puerta principal): el recorrido arranca en la escalera.
  const start = entry >= 0 ? entry : rooms.findIndex((r) => r.t === "stairs");
  const bfs = (skip: (j: number) => boolean) => {
    const seen = new Set<number>(start >= 0 ? [start] : []);
    const q = [...seen];
    while (q.length) for (const n of adj[q.shift()!]) if (!seen.has(n) && !skip(n)) { seen.add(n); q.push(n); }
    return seen;
  };
  return {
    entry,
    start,
    reach: bfs(() => false),
    reachNoKitchen: bfs((j) => kind(rooms[j]) === "kitchen"),
    kindOf: (i: number) => kind(rooms[i]),
  };
}

// Geometría de una puerta batiente según los ajustes del cuarto (posición, bisagra, sentido).
function doorGeom(c: Conn) {
  const { e, r, k, w } = c;
  const span = e.to - e.from;
  const pos = r.dp ?? (k === "door" ? (0.12 + w / 2) / span : 0.5);
  const start = Math.max(e.from + 0.05, Math.min(e.to - 0.05 - w, e.from + span * pos - w / 2));
  // normal que apunta hacia adentro del cuarto r
  const into = e.o === "v" ? (Math.abs(r.x + r.w - e.at) < EPS ? -1 : 1) : (Math.abs(r.y + r.h - e.at) < EPS ? -1 : 1);
  return { start, into, n: r.dout ? -into : into, hingeU: r.dh ? start + w : start, freeU: r.dh ? start : start + w };
}
const onEdge = (e: Edge, u: number, v: number) => (e.o === "v" ? { x: v, y: u } : { x: u, y: v });

/** Puerta del cuarto i tal como se dibuja (para la manija de arrastre del editor). */
export function roomDoor(rooms: Room[], i: number, W: number, H: number) {
  const c = connections(rooms, W, H).find((q) => q.ri === i && (q.k === "door" || q.k === "main"));
  if (!c) return null;
  const g = doorGeom(c);
  return { o: c.e.o, at: c.e.at, from: c.e.from, to: c.e.to, w: c.w, center: g.start + c.w / 2, main: c.k === "main" };
}

/** Vanos del nivel tal como se dibujan (puertas, aperturas, corredizas): lo que usa la vista 3D
 *  para abrir los muros en el mismo sitio que el plano. */
export type PlanOpening = { o: "v" | "h"; at: number; from: number; to: number; k: Conn["k"] };
export function planOpenings(rooms: Room[], W: number, H: number): PlanOpening[] {
  return connections(rooms, W, H).filter((c) => c.w > 0.2).map((c) => {
    const start = c.k === "door" || c.k === "main" ? doorGeom(c).start : (c.e.from + c.e.to) / 2 - c.w / 2;
    return { o: c.e.o, at: c.e.at, from: start, to: start + c.w, k: c.k };
  });
}

function Leaf({ e, g, w, color, sw }: { e: Edge; g: ReturnType<typeof doorGeom>; w: number; color: string; sw: number }) {
  const h = onEdge(e, g.hingeU, e.at);
  const end = onEdge(e, g.hingeU, e.at + g.n * w);
  const free = onEdge(e, g.freeU, e.at);
  // sentido del arco: producto cruz (en SVG, y hacia abajo → cruz > 0 = horario = sweep 1)
  const sweep = (end.x - h.x) * (free.y - h.y) - (end.y - h.y) * (free.x - h.x) > 0 ? 1 : 0;
  return (
    <g>
      <line x1={h.x} y1={h.y} x2={end.x} y2={end.y} stroke={color} strokeWidth={sw * 1.3} strokeLinecap="round" />
      <path d={`M ${end.x} ${end.y} A ${w} ${w} 0 0 ${sweep} ${free.x} ${free.y}`} fill="none" stroke={color} strokeWidth={sw} />
    </g>
  );
}

function ConnMark({ c }: { c: Conn }) {
  const th = useTheme();
  const { e, r, k, w } = c;
  const isDoor = k === "door" || k === "main";
  const g = isDoor ? doorGeom(c) : null;
  const start = g ? g.start : (e.from + e.to) / 2 - w / 2;
  const outer = k === "main" || k === "slide";      // atraviesan el muro exterior (más grueso)
  const fill = k === "main" ? th.paper : th.fill(r);
  const ACCENT = th.accent, FX = th.clean ? "#6B6B6B" : FX_DETAIL;
  const t = outer ? EXT_T + 0.02 : 0.15;
  const gap = e.o === "v"
    ? <rect x={e.at - t / 2} y={start} width={t} height={w} fill={fill} />
    : <rect x={start} y={e.at - t / 2} width={w} height={t} fill={fill} />;
  if (k === "open") return gap;
  if (k === "slide") {
    return (
      <g>{gap}{e.o === "v"
        ? <line x1={e.at} y1={start} x2={e.at} y2={start + w} stroke={ACCENT} strokeWidth={0.05} />
        : <line x1={start} y1={e.at} x2={start + w} y2={e.at} stroke={ACCENT} strokeWidth={0.05} />}</g>
    );
  }
  const leaf = r.vano ? null : <Leaf e={e} g={g!} w={w} color={k === "main" ? ACCENT : FX} sw={k === "main" ? 0.03 : SW} />;
  if (k === "door") return <g>{gap}{leaf}</g>;
  // Puerta principal: flecha "entrada" afuera de la fachada, centrada en la puerta.
  const out = -g!.into, dc = start + w / 2;
  const a = 0.5, tip = 0.22, half = 0.17;
  const p = (u: number, v: number) => onEdge(e, u, v);
  const v0 = e.at + out * a, v1 = e.at + out * (a + tip), v2 = e.at + out * (a + tip + 0.3);
  const t1 = p(dc - half, v1), t2 = p(dc, v0), t3 = p(dc + half, v1), s1 = p(dc, v1), s2 = p(dc, v2);
  return (
    <g>
      {gap}{leaf}
      <path d={`M ${t1.x} ${t1.y} L ${t2.x} ${t2.y} L ${t3.x} ${t3.y} Z`} fill={ACCENT} />
      <line x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y} stroke={ACCENT} strokeWidth={0.05} />
    </g>
  );
}

// ---------- ventanas ----------
// Ventana estándar de plano: vano blanco en el muro exterior + marco a ambos lados + vidrio al centro.
const EXT_T = 0.24;   // grosor del muro exterior (m)

/** Ventana resuelta del nivel: las que puso el realtor (r.win) o, si el cuarto no tiene, las
 *  automáticas. Es lo que se dibuja y lo que debe usar el 3D (o: v = muro vertical). */
export type PlanWin = { i: number; s: Side; o: "v" | "h"; at: number; from: number; to: number; k: WinKind; auto: boolean };

export function planWindows(rooms: Room[], W: number, H: number, conns: Conn[] = connections(rooms, W, H)): PlanWin[] {
  const out: PlanWin[] = [];
  const busy = conns.filter((c) => c.k === "main" || c.k === "slide").map((c) => c.e);
  const clash = (e: Edge) => busy.some((b) => b.o === e.o && Math.abs(b.at - e.at) < EPS && b.from < e.to && e.from < b.to);
  rooms.forEach((r, i) => {
    if (r.t === "garden" || r.t === "void") return;
    if (r.win) {
      for (const w of r.win) {
        const e = sideEdge(r, w.s);
        const c = e.from + w.p * (e.to - e.from), from = c - w.w / 2, to = c + w.w / 2;
        // Solo sobre fachada: si el cuarto se movió y ese muro ya no da afuera, no se dibuja.
        if (!facadeSpans(rooms, i, w.s).some(([f0, f1]) => from >= f0 - EPS && to <= f1 + EPS)) continue;
        out.push({ i, s: w.s, o: e.o, at: e.at, from, to, k: w.k ?? "v", auto: false });
      }
      return;
    }
    const k = kind(r);
    if (!(r.t === "alc" || r.t === "social" || r.t === "study" || k === "kitchen")) return;
    let edges = outerEdges(r, W, H, rooms).filter((e) => !clash(e) && e.to - e.from >= 0.9);
    if (r.t !== "social") edges = edges.sort((a, b) => (b.to - b.from) - (a.to - a.from)).slice(0, 1);
    edges.forEach((e) => {
      const len = Math.min(r.t === "social" ? 2.4 : 1.5, (e.to - e.from) * 0.55);
      const s = (e.from + e.to) / 2 - len / 2;
      out.push({ i, s: sideOf(r, e), o: e.o, at: e.at, from: s, to: s + len, k: "v", auto: true });
    });
  });
  return out;
}

function windows(rooms: Room[], W: number, H: number, conns: Conn[], th: Theme = THEMES.detail): ReactNode[] {
  const WALL = th.wall, GLASS = th.glass;
  return planWindows(rooms, W, H, conns).map((pw, j) => {
    const { o, at, from: s } = pw;
    const len = pw.to - pw.from;
    const h = EXT_T / 2;
    const ln = (off: number, color: string, sw: number, dash?: string) => o === "h"
      ? <line x1={s} y1={at + off} x2={s + len} y2={at + off} stroke={color} strokeWidth={sw} strokeDasharray={dash} />
      : <line x1={at + off} y1={s} x2={at + off} y2={s + len} stroke={color} strokeWidth={sw} strokeDasharray={dash} />;
    // Ventanal: doble vidrio. Ventana alta: vidrio punteado (convención de plano).
    const glass = pw.k === "p" ? <>{ln(-0.035, GLASS, 0.025)}{ln(0.035, GLASS, 0.025)}</>
      : pw.k === "a" ? ln(0, GLASS, 0.03, "0.07 0.05") : ln(0, GLASS, 0.03);
    return (
      <g key={`w${j}`}>
        {o === "h" ? <rect x={s} y={at - h} width={len} height={EXT_T} fill="#FFFFFF" /> : <rect x={at - h} y={s} width={EXT_T} height={len} fill="#FFFFFF" />}
        {ln(-h + 0.01, WALL, 0.02)}{ln(h - 0.01, WALL, 0.02)}{glass}
        {o === "h"
          ? <><line x1={s} y1={at - h} x2={s} y2={at + h} stroke={WALL} strokeWidth={0.02} /><line x1={s + len} y1={at - h} x2={s + len} y2={at + h} stroke={WALL} strokeWidth={0.02} /></>
          : <><line x1={at - h} y1={s} x2={at + h} y2={s} stroke={WALL} strokeWidth={0.02} /><line x1={at - h} y1={s + len} x2={at + h} y2={s + len} stroke={WALL} strokeWidth={0.02} /></>}
      </g>
    );
  });
}

// ---------- esquinas en diagonal ----------
// Se recorta la esquina con una máscara (borra piso, muros y muebles más allá de la
// diagonal) y encima se dibuja el muro de fachada en diagonal.
function chamferGeom(r: Room, c: Corner, s: number) {
  const left = c === "tl" || c === "bl", top = c === "tl" || c === "tr";
  const cx = left ? r.x : r.x + r.w, cy = top ? r.y : r.y + r.h;
  const ux = left ? 1 : -1, uy = top ? 1 : -1;
  const P = (a: number, b: number) => `${cx + ux * a},${cy + uy * b}`;
  const e = EXT_T;
  const out = EXT_T / 2;                       // el muro de fachada sobresale esto hacia afuera
  const d = (out - INSET) / 2;                 // centro del muro diagonal (hacia afuera)
  const k = s - d * Math.SQRT2 + out;          // corta la cara exterior de los muros rectos
  return {
    cut: [P(s + e, -e), P(-e, -e), P(-e, s + e)].join(" "),
    wall: { x1: cx + ux * k, y1: cy + uy * -out, x2: cx + ux * -out, y2: cy + uy * k, w: out + INSET },
  };
}

/** Envuelve las capas del nivel y les corta las esquinas en diagonal. */
export function ChamferCut({ rooms, children }: { rooms: Room[]; children: ReactNode }) {
  const th = useTheme();
  const id = `fpcut${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const cuts = rooms.flatMap((r, i) => chamfersOf(rooms, i).map((q) => chamferGeom(r, q.c, q.s)));
  if (!cuts.length) return <>{children}</>;
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x={-500} y={-500} width={1000} height={1000}>
        <rect x={-500} y={-500} width={1000} height={1000} fill="#fff" />
        {cuts.map((g, k) => <polygon key={k} points={g.cut} fill="#000" />)}
      </mask>
      <g mask={`url(#${id})`}>{children}</g>
      <g pointerEvents="none">
        {cuts.map((g, k) => <line key={k} x1={g.wall.x1} y1={g.wall.y1} x2={g.wall.x2} y2={g.wall.y2} stroke={th.wall} strokeWidth={g.wall.w} />)}
      </g>
    </>
  );
}

/** Flecha del norte (grados horarios desde arriba del plano), con la "N" siempre derecha. */
export function NorthArrow({ norte, x, y, size = 0.28 }: { norte: number; x: number; y: number; size?: number }) {
  const th = useTheme();
  const a = (norte * Math.PI) / 180;
  const tx = x + Math.sin(a) * (size + 0.17), ty = y - Math.cos(a) * (size + 0.17);
  return (
    <g pointerEvents="none" aria-label="Norte">
      <circle cx={x} cy={y} r={size} fill="#fff" stroke={th.ink} strokeWidth={0.02} />
      <g transform={`rotate(${norte} ${x} ${y})`}>
        <path d={`M ${x} ${y - size * 0.85} L ${x + size * 0.38} ${y + size * 0.5} L ${x} ${y + size * 0.25} L ${x - size * 0.38} ${y + size * 0.5} Z`} fill={th.ink} />
      </g>
      <text x={tx} y={ty + 0.07} textAnchor="middle" fontSize={0.2} fontWeight={700} fill={th.ink}>N</text>
    </g>
  );
}

// ---------- acabados de piso ----------
const GLASS = "#7FA9BA";
const INK = "#5F6762";          // trazo de mobiliario
const WHITE = "#FFFFFF";
const SOFT = "#F3F0E9";         // telas / cojines
const STONE = "#E6E2DA";        // mesones
const RUG = "#E4DCCB";

type Floor = "wood" | "tile" | "tileL" | "deck" | "grass" | null;
function floorOf(r: Room): Floor {
  const k = kind(r);
  if (r.t === "garden") return /patio|jard/i.test(r.n) ? "grass" : "deck";
  if (k === "wet" || k === "powder" || k === "laundry") return "tile";
  if (k === "kitchen" || r.t === "hall" || k === "entry") return "tileL";
  if (r.t === "alc" || r.t === "study" || r.t === "closet" || r.t === "social") return "wood";
  return null;
}

/** Patrones de piso en metros. Se incluyen una vez por SVG (ids idénticos son inocuos). */
export function PlanDefs() {
  return (
    <defs>
      <pattern id="fp-wood" width={1.4} height={0.28} patternUnits="userSpaceOnUse">
        <path d="M0 0.14 H1.4 M0 0.28 H1.4 M0.35 0 V0.14 M1.05 0.14 V0.28" stroke="rgba(120,90,48,0.14)" strokeWidth={0.008} fill="none" />
      </pattern>
      <pattern id="fp-tile" width={0.3} height={0.3} patternUnits="userSpaceOnUse">
        <path d="M0.3 0 V0.3 M0 0.3 H0.3" stroke="rgba(55,95,88,0.17)" strokeWidth={0.008} fill="none" />
      </pattern>
      <pattern id="fp-tileL" width={0.6} height={0.6} patternUnits="userSpaceOnUse">
        <path d="M0.6 0 V0.6 M0 0.6 H0.6" stroke="rgba(95,85,65,0.13)" strokeWidth={0.008} fill="none" />
      </pattern>
      <pattern id="fp-deck" width={1.8} height={0.3} patternUnits="userSpaceOnUse">
        <path d="M0 0.15 H1.8 M0 0.3 H1.8 M0.6 0 V0.15 M1.5 0.15 V0.3" stroke="rgba(110,92,58,0.22)" strokeWidth={0.01} fill="none" />
      </pattern>
      <pattern id="fp-grass" width={0.32} height={0.32} patternUnits="userSpaceOnUse">
        <path d="M0.05 0.14 l0.02 -0.07 M0.09 0.14 l-0.01 -0.06 M0.2 0.3 l0.02 -0.07 M0.24 0.3 l-0.01 -0.05 M0.25 0.1 l0.015 -0.05" stroke="rgba(76,120,58,0.32)" strokeWidth={0.01} strokeLinecap="round" fill="none" />
      </pattern>
    </defs>
  );
}

// ---------- mobiliario ----------
const SW2 = 0.02;
const P = { fill: "none", stroke: INK, strokeWidth: SW2 } as const;
const PW = { fill: WHITE, stroke: INK, strokeWidth: SW2 } as const;
const PS = { fill: SOFT, stroke: INK, strokeWidth: SW2 } as const;
const PK = { fill: STONE, stroke: INK, strokeWidth: SW2 } as const;

// Caja útil del cuarto (descuenta muro + holgura).
const inner = (r: Room, m = 0.1) => ({ x: r.x + INSET + m, y: r.y + INSET + m, w: r.w - 2 * (INSET + m), h: r.h - 2 * (INSET + m) });

// Coordenadas locales: u = a lo largo del muro largo, v = hacia adentro. Si el cuarto
// es más alto que ancho, se refleja en la diagonal (matrix(0 1 1 0)).
function along(b: { x: number; y: number; w: number; h: number }) {
  const horiz = b.w >= b.h;
  return { len: horiz ? b.w : b.h, dep: horiz ? b.h : b.w, horiz, tf: horiz ? `translate(${b.x} ${b.y})` : `matrix(0 1 1 0 ${b.x} ${b.y})` };
}

// Cama que quepa con circulación mínima realista (≈0.40 m al pie): doble (1.60 / 1.40) donde
// corresponde, si no sencilla (1.00 / 0.90). Una alcoba de ~6 m² (2.5 × 2.4) siempre lleva cama.
const BED_CLEAR = 0.4;
function bedPlace(r: Room) {
  const b = inner(r, 0.02);
  const wantDbl = /principal|huésped|huesped/i.test(r.n) || roomArea(r) >= 10.5;
  const sizes: [number, number][] = wantDbl ? [[1.6, 2.0], [1.4, 1.9], [1.0, 1.9], [0.9, 1.9]] : [[1.0, 1.9], [0.9, 1.9]];
  for (const [bw, bl] of sizes) {
    const dbl = bw >= 1.3;
    if (b.h >= bl + BED_CLEAR && b.w >= bw + 0.05) return { v: true, x: b.x + (b.w - bw) / 2, y: b.y, bw, bl, dbl, side: (b.w - bw) / 2 };
    if (b.w >= bl + BED_CLEAR && b.h >= bw + 0.05) return { v: false, x: b.x, y: b.y + (b.h - bw) / 2, bw, bl, dbl, side: (b.h - bw) / 2 };
  }
  return null;
}
/** ¿Cabe una cama en esta alcoba? (para verificar el generador) */
export const hasBedSpace = (r: Room) => !!bedPlace(r);

function Bed({ r }: { r: Room }) {
  const p = bedPlace(r);
  if (!p) return null;
  const { bw, bl, dbl } = p;
  const tf = p.v ? `translate(${p.x} ${p.y})` : `translate(${p.x} ${p.y + bw}) rotate(-90)`;
  const pw = dbl ? bw / 2 - 0.14 : bw - 0.26;
  return (
    <g transform={tf}>
      {p.side >= 0.5 && [-0.5, bw + 0.08].map((x) => (
        <g key={x}>
          <rect x={x} y={0.02} width={0.42} height={0.4} rx={0.05} {...PW} />
          <circle cx={x + 0.21} cy={0.22} r={0.11} {...P} /><circle cx={x + 0.21} cy={0.22} r={0.04} fill={INK} />
        </g>
      ))}
      <rect x={-0.03} y={0} width={bw + 0.06} height={0.1} rx={0.03} fill="#D9D2C4" stroke={INK} strokeWidth={SW2} />
      <rect x={0} y={0.08} width={bw} height={bl - 0.08} rx={0.08} {...PW} />
      {dbl
        ? <><rect x={0.1} y={0.17} width={pw} height={0.34} rx={0.09} {...PS} /><rect x={bw - 0.1 - pw} y={0.17} width={pw} height={0.34} rx={0.09} {...PS} /></>
        : <rect x={0.13} y={0.17} width={pw} height={0.34} rx={0.09} {...PS} />}
      <path d={`M 0 0.66 H ${bw} V ${bl - 0.08} Q ${bw} ${bl} ${bw - 0.08} ${bl} H 0.08 Q 0 ${bl} 0 ${bl - 0.08} Z`} fill="#F1EDE4" stroke={INK} strokeWidth={SW2} />
      <line x1={0} y1={0.82} x2={bw} y2={0.82} stroke={INK} strokeWidth={SW2 * 0.7} strokeOpacity={0.6} />
      <path d={`M ${bw - 0.42} ${bl} L ${bw} ${bl - 0.42}`} stroke={INK} strokeWidth={SW2 * 0.7} strokeOpacity={0.45} />
    </g>
  );
}

function Sofa({ x, y, w }: { x: number; y: number; w: number }) {
  // y = borde inferior (respaldo contra el muro). Brazos, respaldo y cojines.
  const d = 0.9, arm = 0.2, back = 0.22;
  const seats = w >= 2 ? 3 : 2;
  const sx = x + arm, sw = w - 2 * arm;
  return (
    <g>
      <rect x={x} y={y - d} width={w} height={d} rx={0.1} {...PW} />
      <rect x={x} y={y - back} width={w} height={back} rx={0.07} {...PS} />
      <rect x={x} y={y - d} width={arm} height={d} rx={0.07} {...PS} />
      <rect x={x + w - arm} y={y - d} width={arm} height={d} rx={0.07} {...PS} />
      {Array.from({ length: seats - 1 }, (_, i) => (
        <line key={i} x1={sx + (sw / seats) * (i + 1)} y1={y - d + 0.04} x2={sx + (sw / seats) * (i + 1)} y2={y - back} stroke={INK} strokeWidth={SW2 * 0.8} />
      ))}
    </g>
  );
}

function Living({ z }: { z: { x: number; y: number; w: number; h: number } }) {
  if (z.w < 1.6 || z.h < 1.6) return null;
  const sw = Math.min(2.3, z.w - 0.3);
  const sx = z.x + (z.w - sw) / 2, bottom = z.y + z.h;
  const rugW = Math.min(z.w - 0.1, sw + 0.6), rugH = Math.min(z.h - 0.3, 2.1);
  const tableY = bottom - 0.9 - 0.95;
  return (
    <g>
      <rect x={z.x + (z.w - rugW) / 2} y={bottom - 0.25 - rugH} width={rugW} height={rugH} rx={0.06} fill={RUG} fillOpacity={0.75} />
      {z.h >= 2.6 && <rect x={z.x + z.w / 2 - 0.5} y={tableY} width={1.0} height={0.55} rx={0.08} {...PW} />}
      <Sofa x={sx} y={bottom} w={sw} />
      {z.h >= 3.4 && (
        <g>
          <rect x={z.x + z.w / 2 - 0.85} y={z.y} width={1.7} height={0.4} rx={0.04} {...PW} />
          <rect x={z.x + z.w / 2 - 0.55} y={z.y + 0.08} width={1.1} height={0.06} rx={0.02} fill={INK} />
        </g>
      )}
    </g>
  );
}

function Chair({ cx, cy, back }: { cx: number; cy: number; back: "n" | "s" | "e" | "w" }) {
  const s = 0.42, b = 0.09;
  const br = back === "n" ? { x: cx - s / 2, y: cy - s / 2 - b + 0.02, w: s, h: b }
    : back === "s" ? { x: cx - s / 2, y: cy + s / 2 - 0.02, w: s, h: b }
    : back === "w" ? { x: cx - s / 2 - b + 0.02, y: cy - s / 2, w: b, h: s }
    : { x: cx + s / 2 - 0.02, y: cy - s / 2, w: b, h: s };
  return (
    <g>
      <rect x={cx - s / 2} y={cy - s / 2} width={s} height={s} rx={0.08} {...PW} />
      <rect x={br.x} y={br.y} width={br.w} height={br.h} rx={0.04} {...PS} />
    </g>
  );
}

function Dining({ z }: { z: { x: number; y: number; w: number; h: number } }) {
  const cx = z.x + z.w / 2, cy = z.y + z.h / 2;
  if (z.w >= 2.4 && z.h >= 1.8) {
    const tw = Math.min(1.9, z.w - 1.3), th = Math.min(0.95, z.h - 0.9);
    const n = tw >= 1.6 ? 3 : 2;
    const ends = z.w >= tw + 1.4;
    const chairs: ReactNode[] = [];
    for (let i = 0; i < n; i++) {
      const x = cx - tw / 2 + (tw / n) * (i + 0.5);
      chairs.push(<Chair key={`n${i}`} cx={x} cy={cy - th / 2 - 0.2} back="n" />);
      chairs.push(<Chair key={`s${i}`} cx={x} cy={cy + th / 2 + 0.2} back="s" />);
    }
    if (ends) { chairs.push(<Chair key="w" cx={cx - tw / 2 - 0.2} cy={cy} back="w" />); chairs.push(<Chair key="e" cx={cx + tw / 2 + 0.2} cy={cy} back="e" />); }
    return <g>{chairs}<rect x={cx - tw / 2} y={cy - th / 2} width={tw} height={th} rx={0.06} {...PW} /><rect x={cx - tw / 2 + 0.25} y={cy - 0.12} width={tw - 0.5} height={0.24} rx={0.04} {...PS} /></g>;
  }
  if (z.w >= 1.7 && z.h >= 1.7) {
    const rr = Math.min(0.5, (Math.min(z.w, z.h) - 0.9) / 2);
    return (
      <g>
        <Chair cx={cx} cy={cy - rr - 0.15} back="n" /><Chair cx={cx} cy={cy + rr + 0.15} back="s" />
        <Chair cx={cx - rr - 0.15} cy={cy} back="w" /><Chair cx={cx + rr + 0.15} cy={cy} back="e" />
        <circle cx={cx} cy={cy} r={rr} {...PW} />
      </g>
    );
  }
  return null;
}

function socialZones(r: Room) {
  const b = inner(r, 0.15);
  const n = r.n.toLowerCase();
  const living = !/^\s*comedor/.test(n) && !/trabajo|venta/.test(n);
  const dining = /comedor/.test(n) && roomArea(r) >= 11;
  if (living && dining) {
    if (b.w >= b.h) { const hw = b.w * 0.52; return { living: { ...b, w: hw }, dining: { ...b, x: b.x + hw, w: b.w - hw } }; }
    const hh = b.h * 0.55; return { living: { ...b, y: b.y + b.h - hh, h: hh }, dining: { ...b, h: b.h - hh } };
  }
  return { living: living ? b : null, dining: dining ? b : null };
}

type SocialMode = "auto" | "living" | "dining" | "none";
function Social({ r, mode = "auto" }: { r: Room; mode?: SocialMode }) {
  if (mode === "none") return null;
  if (mode === "living") return <Living z={inner(r, 0.15)} />;
  if (mode === "dining") return <Dining z={inner(r, 0.05)} />;
  const n = r.n.toLowerCase();
  if (/trabajo/.test(n)) {
    const b = inner(r, 0.2);
    const items: ReactNode[] = [];
    for (let y = b.y; y + 1.5 <= b.y + b.h; y += 1.9)
      for (let x = b.x; x + 1.4 <= b.x + b.w; x += 1.8)
        items.push(<g key={`${x}-${y}`}><rect x={x} y={y} width={1.4} height={0.7} rx={0.04} {...PW} /><circle cx={x + 0.7} cy={y + 1.05} r={0.22} {...PW} /></g>);
    return <g>{items}</g>;
  }
  const z = socialZones(r);
  return <g>{z.living && <Living z={z.living} />}{z.dining && <Dining z={z.dining} />}</g>;
}

function Kitchen({ r }: { r: Room }) {
  const b = inner(r, 0.0);
  const { len, dep, tf } = along(b);
  const d = 0.62;
  const fridge = len >= 2.6;
  const run = fridge ? len - 0.76 : len;
  const island = dep >= 3.0 && len >= 3.2;
  const leg = !island && dep >= 2.0 && len >= 1.8 ? Math.min(dep - d - 0.95, 1.8) : 0;
  const sinkU = Math.max(0.1, run * 0.22), stoveU = Math.min(Math.max(sinkU + 1.0, run * 0.6), run - 0.66);
  return (
    <g transform={tf}>
      <rect x={0} y={0} width={run} height={d} rx={0.02} {...PK} />
      {leg > 0.5 && <rect x={0} y={d - 0.02} width={d} height={leg} rx={0.02} {...PK} />}
      {/* lavaplatos doble */}
      <rect x={sinkU} y={0.09} width={0.8} height={0.44} rx={0.05} {...PW} />
      <rect x={sinkU + 0.05} y={0.14} width={0.33} height={0.34} rx={0.05} {...P} />
      <rect x={sinkU + 0.42} y={0.14} width={0.33} height={0.34} rx={0.05} {...P} />
      <circle cx={sinkU + 0.4} cy={0.07} r={0.03} fill={INK} />
      {/* estufa */}
      {stoveU > sinkU + 0.85 && (
        <g>
          <rect x={stoveU} y={0.05} width={0.62} height={0.52} rx={0.03} {...PW} />
          {[[0.16, 0.16, 0.09], [0.46, 0.16, 0.07], [0.16, 0.38, 0.07], [0.46, 0.38, 0.09]].map(([ox, oy, rr], i) => (
            <g key={i}><circle cx={stoveU + ox} cy={0.05 + oy - 0.02} r={rr} {...P} /><circle cx={stoveU + ox} cy={0.05 + oy - 0.02} r={rr * 0.45} {...P} /></g>
          ))}
        </g>
      )}
      {/* nevera */}
      {fridge && (
        <g>
          <rect x={len - 0.72} y={0} width={0.72} height={0.72} rx={0.04} {...PW} />
          <line x1={len - 0.72} y1={0.6} x2={len} y2={0.6} stroke={INK} strokeWidth={SW2} />
          <line x1={len - 0.6} y1={0.66} x2={len - 0.12} y2={0.66} stroke={INK} strokeWidth={SW2 * 1.5} strokeLinecap="round" />
        </g>
      )}
      {/* isla con bancos */}
      {island && (
        <g>
          <rect x={len / 2 - 0.9} y={1.6} width={1.8} height={0.9} rx={0.04} {...PK} />
          {[-0.55, 0, 0.55].map((o) => <circle key={o} cx={len / 2 + o} cy={2.82} r={0.18} {...PW} />)}
        </g>
      )}
    </g>
  );
}

function Laundry({ r }: { r: Room }) {
  const b = inner(r, 0.02);
  const { len, tf } = along(b);
  const n = len >= 1.35 ? 2 : 1;
  return (
    <g transform={tf}>
      {Array.from({ length: n }, (_, i) => {
        const x = 0.04 + i * 0.66;
        return (
          <g key={i}>
            <rect x={x} y={0} width={0.62} height={0.62} rx={0.05} {...PW} />
            <line x1={x} y1={0.12} x2={x + 0.62} y2={0.12} stroke={INK} strokeWidth={SW2 * 0.8} />
            <circle cx={x + 0.31} cy={0.38} r={0.19} {...P} /><circle cx={x + 0.31} cy={0.38} r={0.12} {...P} />
          </g>
        );
      })}
      {len >= 2.0 && <g><rect x={1.42} y={0} width={0.55} height={0.5} rx={0.05} {...PW} /><rect x={1.48} y={0.06} width={0.43} height={0.36} rx={0.06} {...P} /></g>}
    </g>
  );
}

function Toilet({ u }: { u: number }) {
  return (
    <g>
      <rect x={u} y={0.02} width={0.44} height={0.2} rx={0.05} {...PW} />
      <path d={`M ${u + 0.04} 0.22 Q ${u + 0.02} 0.72 ${u + 0.22} 0.72 Q ${u + 0.42} 0.72 ${u + 0.4} 0.22 Z`} {...PW} />
      <ellipse cx={u + 0.22} cy={0.42} rx={0.12} ry={0.17} {...P} />
    </g>
  );
}

function Bath({ r }: { r: Room }) {
  const b = inner(r, 0.02);
  const { len, dep, tf } = along(b);
  if (len < 0.8 || dep < 0.7) return null;
  const powder = kind(r) === "powder";
  const tub = !powder && /principal/i.test(r.n) && len >= 2.9 && dep >= 0.95;
  const shower = !powder && !tub && len >= 2.0 && dep >= 0.85;
  const vanity = len >= 1.2;
  const sd = Math.min(0.9, dep);
  return (
    <g transform={tf}>
      <Toilet u={0.06} />
      {vanity && (
        <g>
          <rect x={0.62} y={0} width={0.66} height={0.48} rx={0.05} {...PW} />
          <ellipse cx={0.95} cy={0.26} rx={0.21} ry={0.14} {...P} />
          <circle cx={0.95} cy={0.07} r={0.025} fill={INK} />
        </g>
      )}
      {shower && (
        <g>
          <rect x={len - 0.9} y={0} width={0.9} height={sd} rx={0.02} fill="#F5F8F7" stroke={INK} strokeWidth={SW2} />
          <line x1={len - 0.9} y1={0} x2={len} y2={sd} stroke={INK} strokeWidth={SW2 * 0.6} strokeOpacity={0.5} />
          <line x1={len} y1={0} x2={len - 0.9} y2={sd} stroke={INK} strokeWidth={SW2 * 0.6} strokeOpacity={0.5} />
          <circle cx={len - 0.45} cy={sd / 2} r={0.05} {...PW} />
          <line x1={len - 0.9} y1={0} x2={len - 0.9} y2={sd} stroke={GLASS} strokeWidth={0.035} />
        </g>
      )}
      {tub && (
        <g>
          <rect x={len - 1.6} y={0} width={1.6} height={0.78} rx={0.08} {...PW} />
          <rect x={len - 1.5} y={0.08} width={1.4} height={0.62} rx={0.26} fill="#F5F8F7" stroke={INK} strokeWidth={SW2} />
          <circle cx={len - 0.3} cy={0.39} r={0.04} {...P} />
        </g>
      )}
    </g>
  );
}

function Closet({ r }: { r: Room }) {
  const b = inner(r, 0.02);
  const { len, dep, tf } = along(b);
  const d = Math.min(0.6, dep);
  const both = dep >= 1.6;   // vestier: clóset a ambos lados
  const unit = (v0: number, key: string) => {
    const ticks: ReactNode[] = [];
    for (let u = 0.12; u < len - 0.06; u += 0.13) ticks.push(<line key={u} x1={u - 0.03} y1={v0 + 0.1} x2={u + 0.03} y2={v0 + d - 0.1} stroke={INK} strokeWidth={SW2 * 0.7} strokeOpacity={0.7} />);
    return <g key={key}><rect x={0} y={v0} width={len} height={d} rx={0.02} fill="#F7F5F0" stroke={INK} strokeWidth={SW2} /><line x1={0.05} y1={v0 + d / 2} x2={len - 0.05} y2={v0 + d / 2} stroke={INK} strokeWidth={SW2} />{ticks}</g>;
  };
  return <g transform={tf}>{unit(0, "a")}{both && unit(dep - d, "b")}</g>;
}

function Stairs({ r }: { r: Room }) {
  const b = inner(r, 0);
  const { len, dep, tf } = along(b);
  const treads: ReactNode[] = [];
  for (let u = 0.28; u < len - 0.05; u += 0.28) treads.push(<line key={u} x1={u} y1={0.04} x2={u} y2={dep - 0.04} stroke={INK} strokeWidth={SW2} />);
  const m = dep / 2;
  return (
    <g transform={tf}>
      <rect x={0} y={0.04} width={len} height={dep - 0.08} fill={WHITE} fillOpacity={0.55} />
      {treads}
      <line x1={0} y1={0.04} x2={len} y2={0.04} stroke={INK} strokeWidth={SW2 * 1.4} />
      <line x1={0} y1={dep - 0.04} x2={len} y2={dep - 0.04} stroke={INK} strokeWidth={SW2 * 1.4} />
      <circle cx={0.2} cy={m} r={0.05} fill={INK} />
      <line x1={0.2} y1={m} x2={len - 0.25} y2={m} stroke={INK} strokeWidth={SW2 * 1.3} />
      <path d={`M ${len - 0.48} ${m - 0.14} L ${len - 0.25} ${m} L ${len - 0.48} ${m + 0.14}`} fill="none" stroke={INK} strokeWidth={SW2 * 1.3} strokeLinejoin="round" />
    </g>
  );
}

function Study({ r }: { r: Room }) {
  const b = inner(r, 0.08);
  const { len, dep, tf } = along(b);
  if (len < 1.4 || dep < 1.3) return null;
  const shelf = len >= 2.6;
  return (
    <g transform={tf}>
      <rect x={0.12} y={0} width={1.35} height={0.62} rx={0.04} {...PW} />
      <rect x={0.47} y={0.08} width={0.65} height={0.07} rx={0.03} fill={INK} />
      <rect x={0.25} y={0.3} width={0.32} height={0.2} rx={0.03} {...P} />
      <circle cx={0.8} cy={0.98} r={0.25} {...PW} />
      <rect x={0.58} y={1.17} width={0.44} height={0.1} rx={0.05} {...PS} />
      {shelf && (
        <g>
          <rect x={len - 0.36} y={0} width={0.34} height={Math.min(dep - 0.1, 1.8)} rx={0.02} {...PW} />
          {Array.from({ length: Math.floor(Math.min(dep - 0.1, 1.8) / 0.3) }, (_, i) => (
            <line key={i} x1={len - 0.36} y1={0.3 * (i + 1)} x2={len - 0.02} y2={0.3 * (i + 1)} stroke={INK} strokeWidth={SW2 * 0.7} />
          ))}
        </g>
      )}
    </g>
  );
}

function Plant({ cx, cy, s = 1 }: { cx: number; cy: number; s?: number }) {
  return (
    <g>
      <rect x={cx - 0.24 * s} y={cy - 0.24 * s} width={0.48 * s} height={0.48 * s} rx={0.06 * s} fill="#EFEAE0" stroke={INK} strokeWidth={SW2} />
      <circle cx={cx} cy={cy} r={0.2 * s} fill="#CFE0C3" stroke="#6E8F5E" strokeWidth={SW2} />
      {[0, 72, 144, 216, 288].map((a) => <circle key={a} cx={cx + Math.cos((a * Math.PI) / 180) * 0.1 * s} cy={cy + Math.sin((a * Math.PI) / 180) * 0.1 * s} r={0.06 * s} fill="#B9D3A9" stroke="#6E8F5E" strokeWidth={SW2 * 0.6} />)}
    </g>
  );
}

function Garden({ r }: { r: Room }) {
  const b = inner(r, 0.12);
  const items: ReactNode[] = [];
  items.push(<Plant key="p1" cx={b.x + 0.25} cy={b.y + 0.25} />);
  if (b.w >= 2) items.push(<Plant key="p2" cx={b.x + b.w - 0.25} cy={b.y + 0.25} />);
  if (b.h >= 1.6 && b.w >= 2.6) {
    // dos asoleadoras + mesita
    [b.x + 0.75, b.x + 1.55].forEach((x, i) => items.push(
      <g key={`l${i}`}><rect x={x} y={b.y + b.h - 1.5} width={0.6} height={1.5} rx={0.08} {...PW} /><rect x={x} y={b.y + b.h - 1.5} width={0.6} height={0.42} rx={0.08} {...PS} /></g>,
    ));
    items.push(<circle key="t" cx={b.x + 2.45} cy={b.y + b.h - 0.5} r={0.24} {...PW} />);
  } else if (b.h >= 0.9 && b.w >= 2.4) {
    // balcón: juego de sillas al extremo derecho, el nombre queda libre a la izquierda
    const cx = b.x + b.w - 0.95, cy = b.y + b.h / 2 + 0.05;
    items.push(<g key="set"><Chair cx={cx - 0.5} cy={cy} back="w" /><circle cx={cx} cy={cy} r={0.22} {...PW} /><Chair cx={cx + 0.5} cy={cy} back="e" /></g>);
  }
  return <g>{items}</g>;
}

// Recibidor: mueble de entrada (consola) contra el muro largo + matera.
function Entry({ r }: { r: Room }) {
  const b = inner(r, 0.1);
  const { len, dep, tf } = along(b);
  if (len < 1.6 || dep < 1.1) return null;
  const cw = Math.min(1.4, len - 0.7);
  const v = dep - 0.36;   // contra el muro interior (la puerta principal está en la fachada)
  return (
    <g transform={tf}>
      <rect x={0.15} y={v} width={cw} height={0.36} rx={0.04} {...PW} />
      <circle cx={0.15 + cw / 2} cy={v + 0.18} r={0.09} {...P} />
      {len >= 2.4 && <Plant cx={len - 0.3} cy={dep - 0.3} s={0.9} />}
    </g>
  );
}

function FurnitureBase({ r, mode }: { r: Room; mode?: SocialMode }) {
  switch (kind(r)) {
    case "entry": return <Entry r={r} />;
    case "alc": return <Bed r={r} />;
    case "social": return <Social r={r} mode={mode} />;
    case "kitchen": return <Kitchen r={r} />;
    case "laundry": return <Laundry r={r} />;
    case "wet": case "powder": return <Bath r={r} />;
    case "closet": return <Closet r={r} />;
    case "stairs": return <Stairs r={r} />;
    case "study": return <Study r={r} />;
    case "garden": return <Garden r={r} />;
    case "void": return (
      <g><line x1={r.x} y1={r.y} x2={r.x + r.w} y2={r.y + r.h} stroke={INK} strokeWidth={SW2} strokeDasharray="0.15 0.1" />
        <line x1={r.x + r.w} y1={r.y} x2={r.x} y2={r.y + r.h} stroke={INK} strokeWidth={SW2} strokeDasharray="0.15 0.1" /></g>
    );
    default: return null;
  }
}

// Giro del mobiliario: se acomoda en un cuarto "virtual" con lados intercambiados
// y se rota sobre el centro → siempre cabe en el cuarto real.
function Furniture({ r, mode }: { r: Room; mode?: SocialMode }) {
  if (!r.o) return <FurnitureBase r={r} mode={mode} />;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const v = r.o % 2 === 1 ? { ...r, x: cx - r.h / 2, y: cy - r.w / 2, w: r.h, h: r.w } : r;
  return <g transform={`rotate(${r.o * 90} ${cx} ${cy})`}><FurnitureBase r={v} mode={mode} /></g>;
}

// En un espacio de varias piezas: la sala va en la pieza grande y el comedor en la
// siguiente; el resto de tipos amobla solo la pieza principal.
function partMode(rooms: Room[], i: number, info: ReturnType<typeof groupInfo>): SocialMode | null {
  const gi = info[i];
  if (gi.size < 2) return "auto";
  const r = rooms[i];
  const social = groupMembers(rooms, i).filter((j) => rooms[j].t === "social");
  if (r.t === "social" && social.length > 1) {
    // ¿Cabe un comedor en la 2ª pieza? Si no, la principal lleva sala + comedor y la otra queda libre.
    const second = social.find((j) => info[j].rank === 1);
    const fits = second != null && Math.min(rooms[second].w, rooms[second].h) - 2 * (INSET + 0.05) >= 1.7;
    if (!fits) return gi.rank === 0 ? "auto" : "none";
    return gi.rank === 0 ? "living" : gi.rank === 1 ? "dining" : "none";
  }
  return gi.primary ? "auto" : null;
}

/** Capa derivada de un nivel: puertas, ventanas y mobiliario. Sin eventos de puntero. */
export function LevelDecor({ rooms, W, H }: { rooms: Room[]; W: number; H: number }) {
  const th = useTheme();
  const conns = connections(rooms, W, H);
  const info = groupInfo(rooms);
  return (
    <g pointerEvents="none">
      <PlanDefs />
      <g opacity={th.clean ? 0.5 : 1}>{/* limpio: aparatos en gris suave, el texto manda */}
        {rooms.map((r, i) => {
          if (th.clean && !FIXED.has(kind(r))) return null;
          const m = partMode(rooms, i, info);
          return m == null ? null : <Furniture key={`f${i}`} r={r} mode={m} />;
        })}
      </g>
      {windows(rooms, W, H, conns, th)}
      {conns.map((c, i) => <ConnMark key={`c${i}`} c={c} />)}
    </g>
  );
}

export function Dims({ W, H, ext }: { W: number; H: number; ext: number }) {
  const y = H + ext + 0.5, x = -0.55, t = 0.1;
  const s = { stroke: "#7A827C", strokeWidth: 0.018 };
  const lbl = { fontSize: 0.26, fontWeight: 600, fill: "#4E5752", style: { fontVariantNumeric: "tabular-nums" as const, letterSpacing: "0.01em" } };
  return (
    <g pointerEvents="none">
      <line x1={0} y1={y} x2={W} y2={y} {...s} />
      {[0, W].map((v) => <line key={v} x1={v - t} y1={y + t} x2={v + t} y2={y - t} {...s} strokeWidth={0.03} />)}
      {[0, W].map((v) => <line key={`e${v}`} x1={v} y1={y - 0.22} x2={v} y2={y + 0.12} {...s} />)}
      <rect x={W / 2 - 0.5} y={y - 0.17} width={1.0} height={0.34} fill={PAPER} />
      <text x={W / 2} y={y + 0.09} textAnchor="middle" {...lbl}>{W.toFixed(2)} m</text>
      <line x1={x} y1={0} x2={x} y2={H} {...s} />
      {[0, H].map((v) => <line key={v} x1={x - t} y1={v + t} x2={x + t} y2={v - t} {...s} strokeWidth={0.03} />)}
      {[0, H].map((v) => <line key={`e${v}`} x1={x - 0.12} y1={v} x2={x + 0.22} y2={v} {...s} />)}
      <rect x={x - 0.17} y={H / 2 - 0.5} width={0.34} height={1.0} fill={PAPER} />
      <text x={x + 0.09} y={H / 2} textAnchor="middle" {...lbl} transform={`rotate(-90 ${x + 0.09} ${H / 2})`}>{H.toFixed(2)} m</text>
    </g>
  );
}

// Dónde poner el nombre: en el espacio libre del cuarto, no encima de la cama o el comedor.
// w = ancho disponible para el texto en ese punto.
function labelAt(r: Room, mode: SocialMode = "auto"): { x: number; y: number; w: number } {
  const c = { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w };
  if (r.o) return c;
  const k = kind(r);
  if (k === "social" && mode === "living") return { ...c, y: r.y + Math.max(0.55, (r.h - 1.95) / 2) };
  if (k === "alc") {
    const p = bedPlace(r);
    if (p?.v) { const free = r.y + r.h - (p.y + p.bl); if (free >= 0.75) return { ...c, y: p.y + p.bl + free / 2 - 0.05 }; }
    if (p && !p.v) { const free = r.x + r.w - (p.x + p.bl); if (free >= 1.3) return { x: p.x + p.bl + free / 2, y: c.y, w: free }; }
  }
  if (k === "kitchen") return r.w >= r.h ? { ...c, y: c.y + 0.32 } : { ...c, x: c.x + 0.32, w: r.w - 0.64 };
  if (k === "social") {
    const z = socialZones(r);
    if (z.living && z.dining) {
      const L = z.living;
      return r.w >= r.h ? { x: L.x + L.w / 2, y: L.y + Math.max(0.45, (L.h - 3.0) / 2 + 0.45), w: L.w } : { ...c, y: L.y + 0.2 };
    }
    if (z.living) return { ...c, y: r.y + Math.max(0.55, (r.h - 1.95) / 2) };
  }
  if (k === "study") return r.w >= r.h ? { ...c, y: r.y + r.h - 0.55 } : { x: r.x + r.w - 0.6, y: c.y, w: 1.1 };
  if (k === "garden") {
    const b = inner(r, 0.12);
    if (b.h >= 1.6 && b.w >= 2.6) return { x: (b.x + 2.75 + r.x + r.w) / 2, y: c.y, w: r.x + r.w - (b.x + 2.75) };
    if (b.h >= 0.9 && b.w >= 2.4) return { x: (r.x + b.x + b.w - 1.7) / 2, y: c.y, w: b.w - 1.7 };
  }
  return c;
}

/** Un nombre por espacio (en la pieza principal), con el área total del espacio. */
export function Labels({ rooms }: { rooms: Room[] }) {
  const info = groupInfo(rooms);
  return <>{rooms.map((r, i) => (info[i].primary
    // espacio en L o con esquina en diagonal: se muestra el área, no "ancho × largo"
    ? <RoomLabel key={`l${i}`} r={r} area={info[i].area} group={info[i].size > 1 || chamfersOf(rooms, i).length > 0} mode={partMode(rooms, i, info) ?? "auto"} />
    : null))}</>;
}

/** Etiqueta de portal: nombre tal cual lo escribió el realtor + medidas (o m² si el espacio es en L). */
function CleanLabel({ r, area, group }: { r: Room; area?: number; group?: boolean }) {
  const k = kind(r);
  // Sin muebles sueltos el centro queda libre; la cocina se corre del mesón.
  const p = k === "kitchen" || k === "stairs" || k === "closet" || r.t === "wet" ? labelAt(r) : { x: r.x + r.w / 2, y: r.y + r.h / 2, w: r.w };
  const name = r.n || ZONE[r.t].label;
  const small = r.w < 1.8 || r.h < 1.2;
  const room = Math.min(p.w, r.w) - 0.3;
  const fit = (base: number, s: string) => Math.max(0.14, Math.min(base, room / (0.56 * Math.max(1, s.length))));
  const sub = r.t === "hall" || r.t === "stairs" ? null
    : group ? `${dec(area ?? roomArea(r))} m²` : `${dec(r.w)} × ${dec(r.h)} m`;
  const halo = { stroke: "#FFFFFF", strokeWidth: 0.1, paintOrder: "stroke" as const, strokeLinejoin: "round" as const };
  const num = { fontVariantNumeric: "tabular-nums" as const };
  const nameSize = fit(small ? 0.2 : 0.26, name);
  return (
    <g pointerEvents="none">
      <text x={p.x} y={sub && !small ? p.y - 0.04 : p.y + 0.08} textAnchor="middle" fontSize={nameSize} fontWeight={600}
            fill="#1F1F1F" {...halo}>{name}</text>
      {sub && !small && (
        <text x={p.x} y={p.y + 0.28} textAnchor="middle" fontSize={fit(0.2, sub)} fontWeight={400} fill="#6B6B6B" style={num} {...halo}>{sub}</text>
      )}
    </g>
  );
}

export function RoomLabel({ r, area, mode, group }: { r: Room; area?: number; mode?: SocialMode; group?: boolean }) {
  const th = useTheme();
  if (th.clean) return <CleanLabel r={r} area={area} group={group} />;
  const { x: cx, y: cy, w: aw } = labelAt(r, mode);
  const small = r.w < 1.8 || r.h < 1.2;
  const fill = ZONE[r.t].fill;
  const halo = { stroke: fill, strokeWidth: 0.12, paintOrder: "stroke" as const, strokeLinejoin: "round" as const };
  const name = (r.n || ZONE[r.t].label).toUpperCase();
  // Ajusta el tamaño para que el nombre quepa (~0.7em por carácter en versalitas + tracking).
  const fit = (base: number) => Math.max(0.15, Math.min(base, (Math.min(aw, r.w) - 0.3) / (0.72 * Math.max(1, name.length))));
  const style = { letterSpacing: "0.06em", fontVariantNumeric: "tabular-nums" as const };
  if (small) {
    return <text x={cx} y={cy + 0.08} textAnchor="middle" fontSize={fit(0.2)} fontWeight={700} fill="#2B332F" pointerEvents="none" style={style} {...halo}>{name}</text>;
  }
  return (
    <g pointerEvents="none">
      <text x={cx} y={cy - 0.02} textAnchor="middle" fontSize={fit(0.25)} fontWeight={700} fill="#2B332F" style={style} {...halo}>{name}</text>
      {r.t !== "hall" && r.t !== "stairs" && (
        <text x={cx} y={cy + 0.3} textAnchor="middle" fontSize={0.22} fontWeight={500} fill="#5F6762" style={{ fontVariantNumeric: "tabular-nums" }} {...halo}>{(area ?? roomArea(r)).toFixed(1)} m²</text>
      )}
    </g>
  );
}

/** Cuarto con estilo de plano: piso con acabado, poché interior; patio exterior punteado. */
export function RoomShape({ room: r, H, stroke, strokeWidth, ...rest }: { room: Room; H: number; stroke?: string; strokeWidth?: number } & Omit<React.SVGProps<SVGGElement>, "r">) {
  const th = useTheme();
  const f = th.clean ? null : floorOf(r);
  const ext = isExterior(r, H);
  const x = ext ? r.x : r.x + INSET, y = ext ? r.y : r.y + INSET;
  const w = ext ? r.w : Math.max(0, r.w - 2 * INSET), h = ext ? r.h : Math.max(0, r.h - 2 * INSET);
  const line = th.clean && !ext && !stroke ? null : (
    <rect x={x} y={y} width={w} height={h} fill="none"
          stroke={stroke ?? (ext ? (th.clean ? "#A3A3A3" : "#8C958E") : th.wall)} strokeWidth={strokeWidth ?? (ext ? 0.03 : 0.02)}
          strokeDasharray={ext && !stroke ? "0.16 0.1" : undefined} pointerEvents="none" />
  );
  return (
    <g {...rest}>
      <rect x={x} y={y} width={w} height={h} fill={th.fill(r)} />
      {f && <rect x={x} y={y} width={w} height={h} fill={`url(#fp-${f})`} pointerEvents="none" />}
      {line}
    </g>
  );
}

// Contorno real de la casa: segmentos donde termina lo construido. Rejilla con los
// bordes de todos los cuartos; un borde es fachada si de un lado hay piezas y del otro no.
type Seg = { o: "v" | "h"; at: number; from: number; to: number; n: 1 | -1 };
function outline(rooms: Room[]): Seg[] {
  const solid = rooms.filter(isSolid);
  if (!solid.length) return [];
  const uniq = (a: number[]) => [...new Set(a.map((v) => Math.round(v * 1000) / 1000))].sort((p, q) => p - q);
  const xs = uniq(solid.flatMap((r) => [r.x, r.x + r.w])), ys = uniq(solid.flatMap((r) => [r.y, r.y + r.h]));
  const occ = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    return solid.some((r) => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h);
  };
  const segs: Seg[] = [];
  const push = (s: Seg) => {
    const last = segs[segs.length - 1];
    if (last && last.o === s.o && near(last.at, s.at) && last.n === s.n && near(last.to, s.from)) last.to = s.to;
    else segs.push(s);
  };
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < ys.length - 1; j++) {
    const a = occ(i - 1, j), b = occ(i, j);
    if (a !== b) push({ o: "v", at: xs[i], from: ys[j], to: ys[j + 1], n: a ? 1 : -1 });
  }
  for (let j = 0; j < ys.length; j++) for (let i = 0; i < xs.length - 1; i++) {
    const a = occ(i, j - 1), b = occ(i, j);
    if (a !== b) push({ o: "h", at: ys[j], from: xs[i], to: xs[i + 1], n: a ? 1 : -1 });
  }
  return segs;
}

/** Muros (debajo de los cuartos): poché de cada pieza construida, ensanchada hacia afuera
 *  en los lados que son fachada → muro exterior grueso que sigue la forma de la casa. */
export function WallsUnder({ rooms }: { rooms: Room[]; W?: number; H?: number }) {
  const th = useTheme();
  const solid = rooms.filter(isSolid);
  const e = EXT_T / 2;
  return (
    <g pointerEvents="none">
      {!th.clean && solid.map((r, i) => <rect key={`s${i}`} x={r.x + 0.06} y={r.y + 0.1} width={r.w} height={r.h} fill="rgba(20,24,22,0.10)" />)}
      {solid.map((r, i) => {
        const L = sideCover(r, "l", rooms) < sideLen(r, "l") - EPS ? e : 0, R = sideCover(r, "r", rooms) < sideLen(r, "r") - EPS ? e : 0;
        const T = sideCover(r, "t", rooms) < sideLen(r, "t") - EPS ? e : 0, B = sideCover(r, "b", rooms) < sideLen(r, "b") - EPS ? e : 0;
        return <rect key={i} x={r.x - L} y={r.y - T} width={r.w + L + R} height={r.h + T + B} fill={th.wall} />;
      })}
    </g>
  );
}
/** Muros (encima): banda exterior sobre el contorno real, para que patios y balcones no la tapen. */
export function WallsOver({ rooms }: { rooms: Room[]; W?: number; H?: number }) {
  const { wall } = useTheme();
  return (
    <g pointerEvents="none">
      {outline(rooms).map((s, i) => {
        const off = s.n * EXT_T / 4;
        return s.o === "v"
          ? <line key={i} x1={s.at + off} y1={s.from} x2={s.at + off} y2={s.to} stroke={wall} strokeWidth={EXT_T / 2} />
          : <line key={i} x1={s.from} y1={s.at + off} x2={s.to} y2={s.at + off} stroke={wall} strokeWidth={EXT_T / 2} />;
      })}
    </g>
  );
}

/** Piezas del mismo espacio (L, T…): se borra el muro entre ellas para que lean como uno solo. */
export function Bridges({ rooms }: { rooms: Room[] }) {
  const th = useTheme();
  const out: ReactNode[] = [];
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
    const a = rooms[i], b = rooms[j];
    if (!a.g || a.g !== b.g) continue;
    const e = sharedEdge(a, b);
    if (!e) continue;
    const f = th.clean ? null : floorOf(a);
    const t = 2 * INSET + 0.02, from = e.from + INSET, len = e.to - e.from - 2 * INSET;
    if (len <= 0) continue;
    const box = e.o === "v" ? { x: e.at - t / 2, y: from, width: t, height: len } : { x: from, y: e.at - t / 2, width: len, height: t };
    out.push(<g key={`${i}-${j}`}><rect {...box} fill={th.fill(a)} />{f && <rect {...box} fill={`url(#fp-${f})`} />}</g>);
  }
  return <g pointerEvents="none">{out}</g>;
}

function LevelSvg({ plan, li, style }: { plan: FloorPlan; li: number; style?: React.CSSProperties }) {
  const th = useTheme();
  const { W, H } = plan;
  const ext = li === 0 ? plan.ext : 0;
  const rooms = plan.levels[li].rooms;
  return (
    <svg viewBox={viewBoxFor({ W, H, ext })} style={{ width: "100%", height: "auto", display: "block", ...style }}
         role="img" aria-label={`Plano — ${plan.levels[li].n}`}>
      <ChamferCut rooms={rooms}>
        <WallsUnder rooms={rooms} />
        {rooms.map((r, i) => <RoomShape key={i} room={r} H={H} />)}
        <Bridges rooms={rooms} />
        <WallsOver rooms={rooms} />
        <LevelDecor rooms={rooms} W={W} H={H} />
      </ChamferCut>
      <Labels rooms={rooms} />
      {!th.clean && <Dims W={W} H={H} ext={ext} />}
      {plan.norte != null && <NorthArrow norte={plan.norte} x={W + 0.5} y={-0.5} />}
    </svg>
  );
}

/** Todos los pisos lado a lado (vista previa en el dashboard del realtor). */
export function FloorplanSvg({ plan, className, look = "clean" }: { plan: FloorPlan; className?: string; look?: PlanLook }) {
  const multi = plan.levels.length > 1;
  return (
    <LookCtx.Provider value={look}>
      <div className={className} style={{ display: "flex", flexWrap: "wrap", gap: 16, justifyContent: "center" }}>
        {plan.levels.map((l, i) => (
          <figure key={i} style={{ flex: multi ? "1 1 260px" : "1 1 100%", minWidth: 0, margin: 0 }}>
            {multi && <figcaption style={{ textAlign: "center", fontSize: 12, fontWeight: 600, color: "#3A3A3A", margin: "0 0 6px" }}>{l.n}</figcaption>}
            <LevelSvg plan={plan} li={i} />
          </figure>
        ))}
      </div>
    </LookCtx.Provider>
  );
}

const levelArea = (l: FloorPlan["levels"][number]) => roomsArea(l.rooms);
function planSummary(plan: FloorPlan) {
  let alc = 0, banos = 0;
  for (const l of plan.levels) {
    const info = groupInfo(l.rooms);
    l.rooms.forEach((r, i) => {
      if (!info[i].primary) return;
      if (r.t === "alc") alc++;
      if (r.t === "wet") banos++;
    });
  }
  const m2 = plan.levels.reduce((s, l) => s + levelArea(l), 0);
  return [`${Math.round(m2)} m²`, alc && `${alc} ${alc === 1 ? "alcoba" : "alcobas"}`, banos && `${banos} ${banos === 1 ? "baño" : "baños"}`]
    .filter(Boolean).join(" · ");
}

/** Pestañas de piso + plano grande (estilo portal). */
function PlanPanel({ plan, li, setLi, tall }: { plan: FloorPlan; li: number; setLi: (i: number) => void; tall?: boolean }) {
  const multi = plan.levels.length > 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      {multi && (
        <div role="tablist" aria-label="Pisos" className="inline-flex self-start rounded-full bg-[#F1F1F1] p-1">
          {plan.levels.map((l, i) => (
            <button key={i} role="tab" aria-selected={i === li} onClick={() => setLi(i)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${i === li ? "bg-white text-[#1F1F1F] shadow-sm" : "text-[#6B6B6B] hover:text-[#1F1F1F]"}`}>
              {l.n} <span className="font-normal text-[#8A8A8A]">· {Math.round(levelArea(l))} m²</span>
            </button>
          ))}
        </div>
      )}
      <div className="flex min-h-0 flex-1 items-center justify-center">
        {/* En la ficha el plano no pasa de ~460 px de alto (en escritorio la columna es muy
            ancha y el plano tapaba todo); "Ampliar" lo muestra completo. */}
        <LevelSvg plan={plan} li={li} style={tall ? { maxHeight: "100%", width: "auto", maxWidth: "100%" } : { maxHeight: 460, width: "auto", maxWidth: "100%" }} />
      </div>
    </div>
  );
}

// Viewer para el listing público: pinta read-only el plano (foto o dibujo) que el realtor decidió mostrar.
export function FloorplanViewer({ c }: { c?: Record<string, unknown> | null }) {
  const pub = planoPublico(c);
  const [li, setLi] = useState(0);
  const [full, setFull] = useState(false);
  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  if (!pub) return null;
  const { foto, plan } = pub;
  const auto = !!plan?.auto;
  const level = plan ? Math.min(li, plan.levels.length - 1) : 0;
  const note = foto
    ? "Plano compartido por el agente · confirma las medidas en la visita."
    : auto
    ? FLOORPLAN_ESTIMATE_NOTE.es
    : "Plano ilustrativo · medidas aproximadas, no es un plano oficial.";
  const badge = auto && (
    <span className="ml-2 inline-flex items-center rounded-full bg-[#FFF3D6] px-2 py-0.5 align-middle text-[10px] font-semibold text-[#7A5A00]">Estimado</span>
  );
  return (
    <LookCtx.Provider value="clean">
      <section className="space-y-2.5" aria-label="Plano de la propiedad">
        <div className="flex items-end justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-[#1F1F1F]">{auto ? "Distribución estimada" : "Plano"}{badge}</h3>
            {plan && <p className="text-xs text-[#6B6B6B]">{planSummary(plan)}</p>}
          </div>
          <button onClick={() => setFull(true)}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DADADA] px-3 py-1.5 text-xs font-semibold text-[#1F1F1F] hover:bg-[#F5F5F5]">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="M7 1h4v4M5 11H1V7M11 1 7 5M1 11l4-4" /></svg>
            Ampliar
          </button>
        </div>
        {/* Estimado: el aviso va ARRIBA del dibujo (si va abajo queda fuera de vista). */}
        {auto && (
          <p className="rounded-lg bg-[#FFF8E6] px-3 py-2 text-xs leading-snug text-[#7A5A00]">{note}</p>
        )}
        <div className="cursor-zoom-in rounded-xl border border-[#E6E6E6] bg-white p-3" onClick={(e) => { if (!(e.target as HTMLElement).closest("[role=tab]")) setFull(true); }}>
          {plan
            ? <PlanPanel plan={plan} li={level} setLi={setLi} />
            : <img src={foto} alt="Plano de la propiedad" loading="lazy" className="mx-auto block max-h-[460px] max-w-full object-contain" />}
        </div>
        {!auto && <p className="text-[11px] text-[#8A8A8A]">{note}</p>}
      </section>
      {full && (
        <div role="dialog" aria-modal="true" aria-label="Plano ampliado" className="fixed inset-0 z-[1000] flex flex-col bg-white">
          <div className="flex items-center justify-between border-b border-[#EDEDED] px-4 py-3 sm:px-6">
            <div>
              <div className="text-sm font-semibold text-[#1F1F1F]">{auto ? "Distribución estimada" : "Plano"}{badge}</div>
              {plan && <div className="text-xs text-[#6B6B6B]">{planSummary(plan)}</div>}
            </div>
            <button onClick={() => setFull(false)} aria-label="Cerrar"
                    className="grid h-9 w-9 place-items-center rounded-full hover:bg-[#F2F2F2]">
              <svg width="16" height="16" viewBox="0 0 16 16" stroke="#1F1F1F" strokeWidth="1.6" aria-hidden><path d="M3 3l10 10M13 3 3 13" /></svg>
            </button>
          </div>
          {auto && (
            <p className="mx-4 mt-3 rounded-lg bg-[#FFF8E6] px-3 py-2 text-xs leading-snug text-[#7A5A00] sm:mx-6">{note}</p>
          )}
          <div className="flex min-h-0 flex-1 flex-col p-4 sm:p-8">
            {plan
              ? <PlanPanel plan={plan} li={level} setLi={setLi} tall />
              : <img src={foto} alt="Plano de la propiedad" className="m-auto min-h-0 max-h-full max-w-full object-contain" />}
          </div>
          {!auto && <p className="px-4 pb-3 text-center text-[11px] text-[#8A8A8A] sm:px-6">{note}</p>}
        </div>
      )}
    </LookCtx.Provider>
  );
}
