// Vista 3D del plano: convierte un nivel del FloorPlan (el mismo que dibuja FloorplanSvg) en
// cajas (piso, muros con sus vanos, vidrio, muebles) y puntos tocables por espacio.
// Es geometría pura (sin three.js ni DOM) para poder probarla; la pinta Floorplan3D.tsx.
import { ALT_DEFAULT, winHeights, type FloorPlan, type Room, type RoomType } from "@/lib/floorplan";
import { isEntry, planOpenings, planWindows } from "@/components/FloorplanSvg";

export type Mat3D =
  | "slab" | "floor" | "tile" | "deck" | "wall" | "ext" | "glass" | "frame"
  | "wood" | "white" | "sofa" | "linen" | "dark" | "steel" | "water" | "leaf" | "rug";

/** Caja alineada a los ejes: x/z = esquina mínima en planta (metros del plano), y = base. */
export interface Box3D { x: number; y: number; z: number; w: number; h: number; d: number; m: Mat3D }
/** Punto tocable de un espacio. `key` es estable frente a ediciones del plano (nombre normalizado). */
export interface Spot3D { key: string; name: string; type: RoomType; x: number; z: number }
/** Rótulo de orientación (no tocable): la puerta principal y los pasillos. */
export interface Mark3D { key: string; kind: "entry" | "hall"; name: string; x: number; z: number }
export interface Scene3D {
  minX: number; minZ: number; maxX: number; maxZ: number; alt: number;
  boxes: Box3D[]; spots: Spot3D[]; marks: Mark3D[];
  /** Losa de cubierta (una por pieza construida): la vista la levanta al entrar. */
  roof: Box3D[];
}

const EPS = 0.03;
const T_EXT = 0.2, T_INT = 0.1, DOOR_H = 2.05;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const isSolid = (r: Room) => r.t !== "garden";
const low = (r: Room) => r.n.toLowerCase();
const isKitchen = (r: Room) => r.t === "serv" && /cocin/.test(low(r));
const isLaundry = (r: Room) => r.t === "serv" && /lavand|ropa/.test(low(r));

/** Clave estable de cada espacio del nivel: nombre normalizado (+ sufijo si se repite). */
export function roomKeys(rooms: Room[]): string[] {
  // "exterior" y "plan" son las vistas de cámara: un espacio con ese nombre no puede tomar su id
  const used = new Set<string>(["exterior", "plan"]);
  return rooms.map((r) => {
    const base = r.n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || r.t;
    // única de verdad: "Baño", "Baño" y "Baño 2" daban bano, bano-2 y bano-2 (dos espacios, una foto)
    let key = base;
    for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
    used.add(key);
    return key;
  });
}

/** Claves de un nivel: las del primer piso van solas; las demás llevan el piso ("p2--bano"),
 *  para que el baño del segundo piso no comparta foto/video con el del primero. El doble guion
 *  no puede salir de un nombre (roomKeys colapsa los separadores), así que no choca con un
 *  espacio del primer piso que se llame "P2 Baño". */
export function levelKeys(rooms: Room[], levelIndex: number): string[] {
  const ks = roomKeys(rooms);
  return levelIndex === 0 ? ks : ks.map((k) => `p${levelIndex + 1}--${k}`);
}

/** Todos los espacios con punto tocable del plano, en orden: lo que el realtor llena con fotos. */
export function planSpots(plan: FloorPlan): { key: string; name: string; level: string }[] {
  return plan.levels.flatMap((lv, li) => {
    const ks = levelKeys(lv.rooms, li);
    return spotRooms(lv.rooms).map((i) => ({ key: ks[i], name: lv.rooms[i].n, level: lv.n }));
  });
}

/** Espacios que llevan punto tocable (los de paso y los vacíos no). Un grupo (L, T…) lleva uno solo. */
export function spotRooms(rooms: Room[]): number[] {
  const groups = new Set<string>();
  const out: number[] = [];
  const order = rooms.map((_, i) => i).sort((a, b) => rooms[b].w * rooms[b].h - rooms[a].w * rooms[a].h);
  for (const i of order) {
    const r = rooms[i];
    if (r.t === "hall" || r.t === "closet" || r.t === "void" || r.t === "stairs") continue;
    if (r.g) { if (groups.has(r.g)) continue; groups.add(r.g); }
    out.push(i);
  }
  return out.sort((a, b) => a - b);
}

type Line = { o: "v" | "h"; at: number; from: number; to: number; ext: boolean };
type Cut = { from: number; to: number; sill: number; top: number; glass: boolean };

/** Muros del nivel: borde entre dos piezas construidas (interior) o entre pieza y vacío (fachada). */
function wallLines(rooms: Room[]): Line[] {
  const solid = rooms.filter(isSolid);
  if (!solid.length) return [];
  const uniq = (a: number[]) => [...new Set(a.map(r3))].sort((p, q) => p - q);
  const xs = uniq(solid.flatMap((r) => [r.x, r.x + r.w])), ys = uniq(solid.flatMap((r) => [r.y, r.y + r.h]));
  const occ = (i: number, j: number): Room | null => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return null;
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    return solid.find((r) => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h) ?? null;
  };
  const lines: Line[] = [];
  const push = (l: Line) => {
    const last = lines[lines.length - 1];
    if (last && last.o === l.o && Math.abs(last.at - l.at) < EPS && last.ext === l.ext && Math.abs(last.to - l.from) < EPS) last.to = l.to;
    else lines.push(l);
  };
  const wallBetween = (a: Room | null, b: Room | null): boolean | null => {   // null = sin muro; true = fachada
    if (!a && !b) return null;
    if (a === b) return null;
    if (a && b) return a.g && a.g === b.g ? null : false;
    return true;
  };
  for (let i = 0; i < xs.length; i++) for (let j = 0; j < ys.length - 1; j++) {
    const k = wallBetween(occ(i - 1, j), occ(i, j));
    if (k !== null) push({ o: "v", at: xs[i], from: ys[j], to: ys[j + 1], ext: k });
  }
  for (let j = 0; j < ys.length; j++) for (let i = 0; i < xs.length - 1; i++) {
    const k = wallBetween(occ(i, j - 1), occ(i, j));
    if (k !== null) push({ o: "h", at: ys[j], from: xs[i], to: xs[i + 1], ext: k });
  }
  return lines;
}

/** Baranda de vidrio en los bordes libres de balcones y patios. */
function railLines(rooms: Room[]): Line[] {
  const out: Line[] = [];
  rooms.forEach((g) => {
    if (g.t !== "garden") return;
    const sides: Line[] = [
      { o: "v", at: g.x, from: g.y, to: g.y + g.h, ext: true }, { o: "v", at: g.x + g.w, from: g.y, to: g.y + g.h, ext: true },
      { o: "h", at: g.y, from: g.x, to: g.x + g.w, ext: true }, { o: "h", at: g.y + g.h, from: g.x, to: g.x + g.w, ext: true },
    ];
    for (const s of sides) {
      // tramos del lado que no tocan otra pieza (construida u otro patio)
      let free: [number, number][] = [[s.from, s.to]];
      for (const b of rooms) {
        if (b === g) continue;
        const touches = s.o === "v"
          ? Math.abs(b.x - s.at) < EPS || Math.abs(b.x + b.w - s.at) < EPS
          : Math.abs(b.y - s.at) < EPS || Math.abs(b.y + b.h - s.at) < EPS;
        if (!touches) continue;
        const [b0, b1] = s.o === "v" ? [b.y, b.y + b.h] : [b.x, b.x + b.w];
        free = free.flatMap(([f0, f1]) => {
          const parts: [number, number][] = [];
          if (b0 > f0 + EPS) parts.push([f0, Math.min(f1, b0)]);
          if (b1 < f1 - EPS) parts.push([Math.max(f0, b1), f1]);
          return b1 <= f0 + EPS || b0 >= f1 - EPS ? [[f0, f1]] : parts;
        });
      }
      for (const [f0, f1] of free) if (f1 - f0 > 0.2) out.push({ ...s, from: f0, to: f1 });
    }
  });
  return out;
}

export function buildScene3D(plan: FloorPlan, levelIndex = 0): Scene3D {
  const level = plan.levels[Math.min(levelIndex, plan.levels.length - 1)];
  const rooms = level?.rooms ?? [];
  const alt = plan.alt ?? ALT_DEFAULT;
  const boxes: Box3D[] = [];
  const add = (x: number, z: number, w: number, d: number, y: number, h: number, m: Mat3D) => {
    if (w > 0.005 && d > 0.005 && h > 0.005) boxes.push({ x: r3(x), y: r3(y), z: r3(z), w: r3(w), h: r3(h), d: r3(d), m });
  };
  if (!rooms.length) return { minX: 0, minZ: 0, maxX: plan.W, maxZ: plan.H, alt, boxes, spots: [], marks: [], roof: [] };

  const minX = Math.min(...rooms.map((r) => r.x)), maxX = Math.max(...rooms.map((r) => r.x + r.w));
  const minZ = Math.min(...rooms.map((r) => r.y)), maxZ = Math.max(...rooms.map((r) => r.y + r.h));

  // losa + pisos
  rooms.forEach((r) => {
    add(r.x - 0.12, r.y - 0.12, r.w + 0.24, r.h + 0.24, -0.4, 0.34, "slab");
    const m: Mat3D = r.t === "garden" ? "deck" : r.t === "wet" || isLaundry(r) ? "tile" : "floor";
    add(r.x, r.y, r.w, r.h, -0.06, 0.06, m);
  });

  // vanos: puertas/aperturas + ventanas, sobre la línea de muro donde caen
  const cuts = new Map<string, Cut[]>();
  const keyOf = (o: string, at: number) => `${o}${Math.round(at * 20)}`;
  const cut = (o: "v" | "h", at: number, c: Cut) => { const k = keyOf(o, at); cuts.set(k, [...(cuts.get(k) ?? []), c]); };
  for (const op of planOpenings(rooms, plan.W, plan.H)) {
    if (op.k === "open") cut(op.o, op.at, { from: op.from, to: op.to, sill: 0, top: alt, glass: false });
    else if (op.k === "slide") cut(op.o, op.at, { from: op.from, to: op.to, sill: 0, top: alt - 0.3, glass: true });
    else cut(op.o, op.at, { from: op.from, to: op.to, sill: 0, top: Math.min(DOOR_H, alt - 0.2), glass: false });
  }
  for (const w of planWindows(rooms, plan.W, plan.H)) {
    const { antepecho, alto } = winHeights(w.k, alt);
    cut(w.o, w.at, { from: w.from, to: w.to, sill: antepecho, top: Math.min(alt - 0.05, antepecho + alto), glass: true });
  }

  const wallBox = (l: Line, from: number, to: number, y: number, h: number, m: Mat3D, t: number) =>
    l.o === "v" ? add(l.at - t / 2, from, t, to - from, y, h, m) : add(from, l.at - t / 2, to - from, t, y, h, m);
  for (const l of wallLines(rooms)) {
    const t = l.ext ? T_EXT : T_INT, m: Mat3D = l.ext ? "ext" : "wall";
    // los muros se alargan medio grosor en cada punta para cerrar las esquinas
    const a = l.from - t / 2, b = l.to + t / 2;
    const cs = (cuts.get(keyOf(l.o, l.at)) ?? [])
      .map((c) => ({ ...c, from: Math.max(c.from, l.from), to: Math.min(c.to, l.to) }))
      .filter((c) => c.to - c.from > 0.1).sort((p, q) => p.from - q.from);
    let pos = a;
    for (const c of cs) {
      if (c.from < pos) continue;                       // vanos solapados: gana el primero
      wallBox(l, pos, c.from, 0, alt, m, t);
      if (c.sill > 0) wallBox(l, c.from, c.to, 0, c.sill, m, t);
      if (c.top < alt) wallBox(l, c.from, c.to, c.top, alt - c.top, m, t);
      if (c.glass) wallBox(l, c.from, c.to, c.sill, c.top - c.sill, "glass", 0.04);
      pos = c.to;
    }
    wallBox(l, pos, b, 0, alt, m, t);
  }
  for (const l of railLines(rooms)) {
    wallBox(l, l.from, l.to, 0, 1.05, "glass", 0.03);
    wallBox(l, l.from, l.to, 1.05, 0.05, "frame", 0.07);
  }

  rooms.forEach((r) => furnish(r, add));

  const keys = levelKeys(rooms, levelIndex);
  const spots = spotRooms(rooms).map((i) => {
    const r = rooms[i];
    return { key: keys[i], name: r.n, type: r.t, x: r3(r.x + r.w / 2), z: r3(r.y + r.h / 2) };
  });
  // Orientación: por dónde se entra (con tapete en la puerta) y dónde están los pasillos.
  const marks: Mark3D[] = [];
  const inside = (x: number, z: number) => rooms.some((r) => isSolid(r) && x > r.x && x < r.x + r.w && z > r.y && z < r.y + r.h);
  for (const op of planOpenings(rooms, plan.W, plan.H)) {
    if (op.k !== "main") continue;
    const mid = (op.from + op.to) / 2, len = op.to - op.from;
    const out = op.o === "v" ? (inside(op.at - 0.3, mid) ? 1 : -1) : (inside(mid, op.at - 0.3) ? 1 : -1);
    // tapete por dentro de la puerta (nada se sale de la huella); el rótulo va por fuera
    if (op.o === "v") add(out > 0 ? op.at - 0.82 : op.at + 0.12, op.from, 0.7, len, -0.06, 0.07, "frame");
    else add(op.from, out > 0 ? op.at - 0.82 : op.at + 0.12, len, 0.7, -0.06, 0.07, "frame");
    marks.push({ key: "entry", kind: "entry", name: "Entrada", x: r3(op.o === "v" ? op.at + out * 0.75 : mid), z: r3(op.o === "v" ? mid : op.at + out * 0.75) });
  }
  rooms.forEach((r, i) => {
    if (r.t === "hall" && !isEntry(r)) marks.push({ key: `hall-${i}`, kind: "hall", name: r.n, x: r3(r.x + r.w / 2), z: r3(r.y + r.h / 2) });
  });
  const roof: Box3D[] = rooms.filter(isSolid).map((r) => ({ x: r3(r.x - 0.2), z: r3(r.y - 0.2), w: r3(r.w + 0.4), d: r3(r.h + 0.4), y: r3(alt), h: 0.25, m: "slab" as Mat3D }));
  return { minX: r3(minX), minZ: r3(minZ), maxX: r3(maxX), maxZ: r3(maxZ), alt, boxes, spots, marks, roof };
}

// ---------- mobiliario (volúmenes simples, dentro del cuarto) ----------
type Add = (x: number, z: number, w: number, d: number, y: number, h: number, m: Mat3D) => void;

function furnish(r: Room, add: Add) {
  const { x, y: z, w, h: d } = r;
  const pad = 0.12;
  // caja en coordenadas locales del cuarto; si el cuarto es más hondo que ancho se trabaja girado
  const wide = w >= d;
  const L = wide ? w : d, S = wide ? d : w;             // largo y corto
  const put = (u: number, v: number, lu: number, lv: number, y0: number, hh: number, m: Mat3D) => {
    if (u < 0 || v < 0 || u + lu > L + 0.001 || v + lv > S + 0.001) return;   // nunca fuera del cuarto
    if (wide) add(x + u, z + v, lu, lv, y0, hh, m); else add(x + v, z + u, lv, lu, y0, hh, m);
  };
  if (L < 1.2 || S < 0.9) return;

  if (r.t === "alc") {
    const bw = S >= 2.9 ? 1.6 : S >= 2.3 ? 1.4 : 1.0, bl = 2.0;
    if (L < bl + 0.4) return;
    const v0 = Math.max(pad, (S - bw) / 2);
    put(pad, v0, bl, bw, 0, 0.3, "wood"); put(pad + 0.05, v0 + 0.04, bl - 0.08, bw - 0.08, 0.3, 0.2, "linen");
    put(pad + 0.12, v0 + 0.1, 0.4, bw - 0.2, 0.5, 0.1, "white");
    put(pad, v0, 0.08, bw, 0, 1.0, "wood");
    if (v0 - 0.5 > pad) put(pad, v0 - 0.5, 0.4, 0.4, 0, 0.45, "wood");
    if (v0 + bw + 0.5 < S - pad) put(pad, v0 + bw + 0.1, 0.4, 0.4, 0, 0.45, "wood");
  } else if (r.t === "social") {
    const dining = /comedor/.test(low(r)) && !/sala/.test(low(r));
    if (dining) {
      const tl = Math.min(1.8, L - 1.6), tw = 0.9;
      if (tl < 0.9 || S < 2.2) return;
      const u0 = (L - tl) / 2, v0 = (S - tw) / 2;
      put(u0, v0, tl, tw, 0.7, 0.05, "wood"); put(u0 + tl / 2 - 0.06, v0 + tw / 2 - 0.06, 0.12, 0.12, 0, 0.7, "dark");
      for (const cu of [u0 + 0.15, u0 + tl - 0.55]) { put(cu, v0 - 0.5, 0.4, 0.4, 0, 0.45, "dark"); put(cu, v0 + tw + 0.1, 0.4, 0.4, 0, 0.45, "dark"); }
      return;
    }
    const sl = Math.min(2.6, L - 1.4);
    if (sl < 1.4 || S < 2.2) return;
    const u0 = (L - sl) / 2;
    put(u0 - 0.3, pad + 0.2, sl + 0.6, Math.min(2.2, S - 0.6), 0, 0.02, "rug");
    put(u0, pad, sl, 0.9, 0, 0.42, "sofa"); put(u0, pad, sl, 0.22, 0.42, 0.36, "sofa");
    if (S >= 3) put(u0, pad + 0.9, 0.9, 0.9, 0, 0.42, "sofa");
    put(u0 + sl / 2 - 0.1, pad + 1.4, 0.9, 0.55, 0.3, 0.05, "dark");
    if (S >= 3.2) put(u0 + sl / 2 - 0.6, S - pad - 0.35, 1.4, 0.35, 0, 0.45, "wood");
  } else if (isKitchen(r)) {
    put(pad, pad, L - 2 * pad, 0.6, 0, 0.9, "wood"); put(pad - 0.02, pad - 0.02, L - 2 * pad + 0.04, 0.64, 0.9, 0.04, "white");
    put(L - pad - 0.75, pad, 0.75, 0.7, 0, 1.9, "steel");
    if (S >= 2.8 && L >= 2.6) {
      const il = Math.min(2.2, L - 1.6);
      put((L - il) / 2, S - pad - 1.2, il, 0.8, 0, 0.92, "wood"); put((L - il) / 2 - 0.05, S - pad - 1.25, il + 0.1, 0.9, 0.92, 0.05, "white");
    }
  } else if (r.t === "wet") {
    put(pad, pad, Math.min(0.9, L * 0.4), Math.min(0.9, S - 2 * pad), 0, 0.06, "white");
    put(pad + Math.min(0.9, L * 0.4), pad, 0.03, Math.min(0.9, S - 2 * pad), 0, 1.9, "glass");
    put(L - pad - 0.8, pad, 0.8, 0.5, 0, 0.85, "wood"); put(L - pad - 0.82, pad - 0.02, 0.84, 0.54, 0.85, 0.04, "white");
    if (S >= 1.5) put(L - pad - 0.45, S - pad - 0.6, 0.4, 0.55, 0, 0.4, "white");
  } else if (isLaundry(r)) {
    put(pad, pad, 0.6, 0.6, 0, 0.85, "white"); if (L >= 1.6) put(pad + 0.65, pad, 0.6, 0.6, 0, 0.85, "white");
  } else if (r.t === "study") {
    const dl = Math.min(1.4, L - 0.6);
    put((L - dl) / 2, pad, dl, 0.6, 0.72, 0.04, "wood"); put((L - dl) / 2 + 0.05, pad + 0.05, 0.05, 0.5, 0, 0.72, "dark"); put((L + dl) / 2 - 0.1, pad + 0.05, 0.05, 0.5, 0, 0.72, "dark");
    put(L / 2 - 0.22, pad + 0.75, 0.44, 0.44, 0, 0.46, "dark");
  } else if (r.t === "closet") {
    put(pad, pad, L - 2 * pad, Math.min(0.55, S - 0.7), 0, 2.1, "wood");
  } else if (r.t === "garden") {
    const jac = /jacuzzi|piscina/.test(low(r));
    if (jac && L >= 2.4 && S >= 1.6) {
      put(pad + 0.1, (S - 1.5) / 2, 2.2, 1.5, 0, 0.55, "deck"); put(pad + 0.25, (S - 1.5) / 2 + 0.15, 1.9, 1.2, 0.55, 0.07, "white"); put(pad + 0.4, (S - 1.5) / 2 + 0.3, 1.6, 0.9, 0.57, 0.07, "water");
    } else if (L >= 3 && S >= 1.4) {
      const sl = Math.min(2.0, L - 1.6);
      put((L - sl) / 2, S - pad - 0.8, sl, 0.8, 0, 0.4, "sofa"); put((L - sl) / 2, S - pad - 0.22, sl, 0.22, 0.4, 0.32, "sofa");
    }
    put(L - pad - 0.4, pad, 0.4, 0.4, 0, 0.4, "frame"); put(L - pad - 0.5, pad - 0.02, 0.6, 0.6, 0.4, 0.75, "leaf");
  } else if (r.t === "stairs") {
    const n = Math.max(3, Math.min(8, Math.floor(L / 0.28)));
    for (let i = 0; i < n; i++) put(pad + i * ((L - 2 * pad) / n), pad, (L - 2 * pad) / n, Math.min(1.0, S - 2 * pad), 0, 0.18 * (i + 1), "wood");
  }
}
