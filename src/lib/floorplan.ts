// Plano esquemático editable de un listing. Datos en METROS, sin px.
// Se guarda en caracteristicas.floorplan. Cero dependencias, cero backend-IA:
// el seed es matemática determinista desde área/alcobas/baños.

export type RoomType = "social" | "serv" | "alc" | "wet" | "hall" | "closet";

export interface Room {
  t: RoomType;
  n: string;        // nombre visible
  x: number; y: number; w: number; h: number;  // metros
}

export interface FloorPlan {
  v: 1;
  W: number; H: number;   // huella en metros
  rooms: Room[];
}

// Zonas: color (claro) + etiqueta. Alineado a la paleta del demo/app.
export const ZONE: Record<RoomType, { fill: string; label: string }> = {
  social: { fill: "#ECE7DB", label: "Social" },
  serv:   { fill: "#E3DAC7", label: "Servicio" },
  alc:    { fill: "#E7EAE2", label: "Alcoba" },
  wet:    { fill: "#CFE6DB", label: "Baño" },
  hall:   { fill: "#F1EDE4", label: "Circulación" },
  closet: { fill: "#E3DAC7", label: "Clóset" },
};
export const ROOM_TYPES = Object.keys(ZONE) as RoomType[];

export const WALL = "#2A332E";
export const PAPER = "#F7F5F0";
export const ACCENT = "#0F8A4F";
export const GRID = 0.25;          // snap (m)
export const MIN_SIDE = 0.8;       // lado mínimo de cuarto (m)

export const snap = (v: number, g = GRID) => Math.round(v / g) * g;
export const roomArea = (r: Room) => r.w * r.h;
export const totalArea = (p: FloorPlan) => p.rooms.reduce((s, r) => s + r.w * r.h, 0);

// Mantiene un cuarto dentro de la huella y con lado mínimo.
export function clampRoom(r: Room, W: number, H: number): Room {
  const w = Math.max(MIN_SIDE, Math.min(r.w, W));
  const h = Math.max(MIN_SIDE, Math.min(r.h, H));
  const x = Math.max(0, Math.min(r.x, W - w));
  const y = Math.max(0, Math.min(r.y, H - h));
  return { ...r, x: snap(x), y: snap(y), w: snap(w), h: snap(h) };
}

// --- seed: planta auto desde área + alcobas + baños (1 nivel) ---
interface BandItem { t: RoomType; n: string; wt: number; }

function band(items: BandItem[], y: number, h: number, W: number): Room[] {
  const tot = items.reduce((s, it) => s + it.wt, 0) || 1;
  const out: Room[] = [];
  let x = 0;
  items.forEach((it, i) => {
    const w = i === items.length - 1 ? W - x : (W * it.wt) / tot;
    out.push({ t: it.t, n: it.n, x: +x.toFixed(2), y: +y.toFixed(2), w: +w.toFixed(2), h: +h.toFixed(2) });
    x += w;
  });
  return out;
}

export function seedFromListing(area?: number | null, beds?: number | null, baths?: number | null): FloorPlan {
  const A = area && area > 12 ? area : 60;
  const nb = Math.max(1, Math.min(5, beds ?? 2));
  const ba = Math.max(0, Math.min(5, baths ?? 1));
  const W = +Math.sqrt(A * 1.3).toFixed(1);
  const H = +(A / W).toFixed(1);
  const hSoc = +(H * 0.42).toFixed(2);
  const hCorr = +Math.max(0.9, Math.min(1.3, H * 0.11)).toFixed(2);
  const hNight = +(H - hSoc - hCorr).toFixed(2);

  // Banda noche (arriba): alcobas + baños extra (1 baño va al social).
  const bedItems: BandItem[] = [];
  for (let i = 0; i < nb; i++) {
    bedItems.push(i === 0
      ? { t: "alc", n: "Alcoba principal", wt: 1.6 }
      : { t: "alc", n: `Alcoba ${i + 1}`, wt: 1.15 });
  }
  const extraBaths = Math.max(0, ba - 1);
  for (let i = 0; i < extraBaths; i++) bedItems.push({ t: "wet", n: extraBaths > 1 ? `Baño ${i + 2}` : "Baño", wt: 0.55 });
  const night = band(bedItems, 0, hNight, W);

  // Corredor
  const corr: Room = { t: "hall", n: "Circulación", x: 0, y: hNight, w: W, h: hCorr };

  // Banda social (abajo): sala-comedor + cocina + (baño social) + acceso.
  const socItems: BandItem[] = [
    { t: "social", n: "Sala-comedor", wt: 2.6 },
    { t: "serv", n: "Cocina", wt: 1.0 },
  ];
  if (ba >= 1) socItems.push({ t: "wet", n: "Baño social", wt: 0.5 });
  socItems.push({ t: "hall", n: "Acceso", wt: 0.7 });
  const social = band(socItems, H - hSoc, hSoc, W);

  return { v: 1, W, H, rooms: [...night, corr, ...social] };
}

// Lee/valida un floorplan guardado en caracteristicas (unknown → FloorPlan | null).
export function readFloorPlan(c: unknown): FloorPlan | null {
  if (!c || typeof c !== "object") return null;
  const fp = (c as Record<string, unknown>).floorplan;
  if (!fp || typeof fp !== "object") return null;
  const o = fp as Record<string, unknown>;
  if (typeof o.W !== "number" || typeof o.H !== "number" || !Array.isArray(o.rooms)) return null;
  const rooms: Room[] = [];
  for (const r of o.rooms as unknown[]) {
    if (!r || typeof r !== "object") continue;
    const q = r as Record<string, unknown>;
    if (typeof q.x === "number" && typeof q.y === "number" && typeof q.w === "number" && typeof q.h === "number") {
      const t = (ROOM_TYPES as string[]).includes(String(q.t)) ? (q.t as RoomType) : "social";
      rooms.push({ t, n: typeof q.n === "string" ? q.n : "", x: q.x, y: q.y, w: q.w, h: q.h });
    }
  }
  if (!rooms.length) return null;
  return { v: 1, W: o.W, H: o.H, rooms };
}
