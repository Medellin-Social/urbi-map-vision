// Plano esquemático editable de un listing. Datos en METROS, sin px.
// Se guarda en caracteristicas.floorplan. Cero dependencias, cero backend-IA:
// el seed es matemática determinista desde área/alcobas/baños/niveles/tipo.
//
// v2: varios niveles (casas de 2-3 pisos) + franja exterior (patio/balcón).
// v1 ({W,H,rooms}) se sigue leyendo: readFloorPlan lo normaliza a 1 nivel.

export type RoomType =
  | "social" | "serv" | "alc" | "wet" | "hall" | "closet"
  | "study" | "stairs" | "garden" | "void";

export type Side = "l" | "r" | "t" | "b";
export type Corner = "tl" | "tr" | "bl" | "br";

// ---------------------------------------------------------------------------
// Datos para el 3D (etapa 2): ventanas guardadas, esquinas en diagonal, altura y norte.
// Todo opcional: un plano sin estos campos se sigue viendo igual que antes.
// ---------------------------------------------------------------------------

/** v = ventana normal · p = ventanal de piso a techo · a = ventana alta (baños, cocinas). */
export type WinKind = "v" | "p" | "a";

/** Ventana sobre un muro de fachada del cuarto. */
export interface Win {
  s: Side;          // muro
  p: number;        // centro a lo largo del muro (0..1, de izquierda a derecha / de arriba a abajo)
  w: number;        // ancho (m)
  k?: WinKind;      // sin k = ventana normal
}

export const WIN_KIND: Record<WinKind, { label: string; ancho: number; antepecho: number; alto: number | null }> = {
  v: { label: "Ventana", ancho: 1.2, antepecho: 0.9, alto: 1.2 },
  p: { label: "Ventanal", ancho: 2.0, antepecho: 0, alto: null },     // null = hasta el dintel (altura − 0,3)
  a: { label: "Alta", ancho: 0.6, antepecho: 1.6, alto: 0.5 },
};

/** Altura libre piso-techo cuando el realtor no la dio (típica de apartamento en Medellín). */
export const ALT_DEFAULT = 2.4;

/** Antepecho y alto de una ventana en metros (para levantarla en 3D). */
export function winHeights(k: WinKind | undefined, alt = ALT_DEFAULT): { antepecho: number; alto: number } {
  const s = WIN_KIND[k ?? "v"];
  const alto = s.alto ?? Math.max(1.8, alt - 0.3);
  return { antepecho: s.antepecho, alto: Math.min(alto, Math.max(0.3, alt - s.antepecho - 0.2)) };
}

export interface Room {
  t: RoomType;
  n: string;        // nombre visible (también decide el mobiliario: "Cocina", "Lavandería"…)
  x: number; y: number; w: number; h: number;  // metros
  // Puerta (todo opcional; sin nada = automática):
  d?: Side;         // muro donde va su puerta
  dp?: number;      // posición del centro de la puerta a lo largo del muro (0..1)
  dh?: boolean;     // bisagra al otro extremo
  dout?: boolean;   // abre hacia afuera (hacia el vecino) en vez de hacia adentro
  vano?: boolean;   // abertura sin hoja (vano)
  o?: 1 | 2 | 3;    // giro del mobiliario en cuartos de vuelta (90°, 180°, 270°)
  g?: string;       // grupo: varias piezas rectangulares forman UN espacio (L, T, U…)
  // Ventanas: sin `win` = automáticas (se derivan de la fachada); con `win` (aunque sea [])
  // = exactamente las que puso el realtor.
  win?: Win[];
  // Esquinas cortadas en diagonal (tamaño del corte en m, sobre cada muro). Solo valen en
  // esquinas que dan a la fachada: ver chamfersOf.
  ch?: Partial<Record<Corner, number>>;
}

/** Índices de las piezas que forman el mismo espacio que la pieza i (incluida). */
export function groupMembers(rooms: Room[], i: number): number[] {
  const g = rooms[i]?.g;
  if (!g) return [i];
  return rooms.flatMap((r, j) => (r.g === g ? [j] : []));
}

/** Pieza principal de cada espacio (la más grande) y área total del espacio. */
export function groupInfo(rooms: Room[]): { primary: boolean; area: number; rank: number; size: number }[] {
  const areas = rooms.map((_, j) => pieceArea(rooms, j));
  return rooms.map((r, i) => {
    const m = groupMembers(rooms, i);
    const sorted = [...m].sort((a, b) => areas[b] - areas[a] || a - b);
    return { primary: sorted[0] === i, area: m.reduce((s, j) => s + areas[j], 0), rank: sorted.indexOf(i), size: m.length };
  });
}

/** Campos de puerta/mobiliario/ventanas/diagonales que no se heredan al dividir. */
export const stripExtras = (r: Room): Room => {
  const { d: _d, dp: _dp, dh: _dh, dout: _do, vano: _v, o: _o, win: _w, ch: _c, ...base } = r;
  return base;
};

// ---------- esquinas en diagonal ----------
export const CORNERS: Corner[] = ["tl", "tr", "bl", "br"];
const CH_MIN = 0.3;          // corte mínimo (m)
const CH_CLEAR = 0.3;        // franja exterior que debe estar libre junto a la esquina (m)

/** Corte más grande que admite la esquina (deja al menos 40 cm de muro recto). */
export const maxChamfer = (r: Room) => Math.max(0, Math.min(r.w, r.h) - 0.4);

/** ¿La esquina c del cuarto i da a la fachada? (ningún otro espacio pegado a ella en `size` m). */
export function cornerFree(rooms: Room[], i: number, c: Corner, size = CH_MIN): boolean {
  const r = rooms[i];
  const left = c === "tl" || c === "bl", top = c === "tl" || c === "tr";
  const x0 = left ? r.x - CH_CLEAR : r.x + r.w - size, x1 = left ? r.x + size : r.x + r.w + CH_CLEAR;
  const y0 = top ? r.y - CH_CLEAR : r.y + r.h - size, y1 = top ? r.y + size : r.y + r.h + CH_CLEAR;
  return !rooms.some((b, j) => {
    if (j === i) return false;
    const w = Math.min(x1, b.x + b.w) - Math.max(x0, b.x), h = Math.min(y1, b.y + b.h) - Math.max(y0, b.y);
    return w > 0.01 && h > 0.01;
  });
}

/** Diagonales que de verdad aplican al cuarto i: esquina libre y tamaño dentro de límites
 *  (dos cortes en el mismo muro nunca se cruzan). Lo inválido se ignora, no se borra. */
export function chamfersOf(rooms: Room[], i: number): { c: Corner; s: number }[] {
  const r = rooms[i];
  if (!r?.ch || r.t === "garden") return [];
  const max = maxChamfer(r);
  const out = CORNERS.flatMap((c) => {
    const v = r.ch![c];
    if (typeof v !== "number" || v < CH_MIN) return [];
    const s = Math.min(v, max);
    return s >= CH_MIN && cornerFree(rooms, i, c, s) ? [{ c, s }] : [];
  });
  // dos cortes sobre el mismo muro: se reparten el largo
  const along = (a: Corner, b: Corner, len: number) => {
    const A = out.find((q) => q.c === a), B = out.find((q) => q.c === b);
    if (A && B && A.s + B.s > len - 0.2) { const f = (len - 0.2) / (A.s + B.s); A.s *= f; B.s *= f; }
  };
  along("tl", "tr", r.w); along("bl", "br", r.w); along("tl", "bl", r.h); along("tr", "br", r.h);
  return out.filter((q) => q.s >= CH_MIN * 0.5);
}

/** m² reales de la pieza i (descuenta las esquinas cortadas en diagonal). */
export function pieceArea(rooms: Room[], i: number): number {
  const r = rooms[i];
  return r.w * r.h - chamfersOf(rooms, i).reduce((s, q) => s + (q.s * q.s) / 2, 0);
}

export interface Level { n: string; rooms: Room[] }

export interface FloorPlan {
  v: 2;
  W: number; H: number;   // huella en metros (igual en todos los niveles)
  ext: number;            // fondo de la franja exterior bajo la huella (patio/balcón), 0 = no hay
  levels: Level[];
  /** Altura libre piso-techo en m (para el 3D). Sin dato = ALT_DEFAULT, pero sin confirmar. */
  alt?: number;
  /** Hacia dónde queda el norte, en grados horarios desde "arriba" del plano (0 = arriba). */
  norte?: number;
  /** Generado automáticamente desde la ficha y aún no revisado por el realtor → se
   *  muestra como "Distribución estimada". Se quita en cuanto el realtor lo edita o confirma. */
  auto?: true;
}

/** El realtor revisó/editó el plano: deja de ser estimado. */
export const confirmPlan = (p: FloorPlan): FloorPlan => {
  const { auto: _a, ...rest } = p;
  return rest;
};

// Zonas: color (claro) + etiqueta. Alineado a la paleta del demo/app.
export const ZONE: Record<RoomType, { fill: string; label: string }> = {
  // Paleta cálida y sobria: madera clara (social/alcobas), piedra (servicio), agua suave (baños).
  social: { fill: "#F1EADC", label: "Social" },
  serv:   { fill: "#EAE6DE", label: "Servicio" },
  alc:    { fill: "#EEEAE0", label: "Alcoba" },
  wet:    { fill: "#DDEBE6", label: "Baño" },
  hall:   { fill: "#F5F2EB", label: "Circulación" },
  closet: { fill: "#ECE6D9", label: "Clóset" },
  study:  { fill: "#EDE7D8", label: "Estudio" },
  stairs: { fill: "#F2EFE8", label: "Escalera" },
  garden: { fill: "#E4ECD8", label: "Terraza / patio" },
  void:   { fill: "#EFEDE7", label: "Doble altura" },
};
export const ROOM_TYPES = Object.keys(ZONE) as RoomType[];

export const WALL = "#2A332E";
export const PAPER = "#F7F5F0";
export const ACCENT = "#0F8A4F";
export const GRID = 0.25;          // snap (m)
export const MIN_SIDE = 0.8;       // lado mínimo de cuarto (m)

export const snap = (v: number, g = GRID) => Math.round(v / g) * g;
export const isInterior = (r: Room) => r.t !== "garden" && r.t !== "void";
export const roomArea = (r: Room) => r.w * r.h;
/** m² construidos: cuartos interiores de todos los niveles (sin patio/balcón ni doble altura). */
export const levelArea = (rooms: Room[]) =>
  rooms.reduce((a, r, i) => a + (isInterior(r) ? pieceArea(rooms, i) : 0), 0);
export const totalArea = (p: FloorPlan) => p.levels.reduce((s, l) => s + levelArea(l.rooms), 0);

/** Lo que le falta al plano para poder levantarlo en 3D (vacío = listo). */
export function faltante3D(p: FloorPlan): string[] {
  const out: string[] = [];
  if (p.auto) out.push("Revisar el plano (aún es el estimado)");
  if (p.alt == null) out.push("Altura piso a techo");
  if (p.norte == null) out.push("Dónde queda el norte");
  return out;
}

// Mantiene un cuarto dentro de la huella (o de la franja exterior si es patio) y con lado mínimo.
export function clampRoom(r: Room, W: number, H: number, ext = 0): Room {
  const maxH = r.t === "garden" ? H + ext : H;
  const w = Math.max(MIN_SIDE, Math.min(r.w, W));
  const h = Math.max(MIN_SIDE, Math.min(r.h, maxH));
  const x = Math.max(0, Math.min(r.x, W - w));
  const y = Math.max(0, Math.min(r.y, maxH - h));
  return { ...r, x: snap(x), y: snap(y), w: snap(w), h: snap(h) };
}

// ---------------------------------------------------------------------------
// Seed: árbol de particiones. h = lado a lado (x), v = apilado (y).
// Los cortes se redondean a cm acumulados → los cuartos teselan la huella exacto.
// ---------------------------------------------------------------------------
type Leaf = { t: RoomType; n: string; g?: string };
type Split = { d: "h" | "v"; k: [number, Node][] };
type Node = Leaf | Split;

const L = (t: RoomType, n: string, g?: string): Leaf => (g ? { t, n, g } : { t, n });
const H_ = (...k: [number, Node][]): Split => ({ d: "h", k });
const V_ = (...k: [number, Node][]): Split => ({ d: "v", k });
const r2 = (v: number) => Math.round(v * 100) / 100;

function lay(node: Node, x: number, y: number, w: number, h: number, out: Room[]) {
  if ("t" in node) {
    const r: Room = { t: node.t, n: node.n, x: r2(x), y: r2(y), w: r2(w), h: r2(h) };
    if (node.g) r.g = node.g;
    out.push(r);
    return;
  }
  const tot = node.k.reduce((s, [wt]) => s + wt, 0) || 1;
  const len = node.d === "h" ? w : h;
  const start = node.d === "h" ? x : y;
  let cum = 0;
  let prev = r2(start);
  node.k.forEach(([wt, child], i) => {
    cum += wt;
    const next = i === node.k.length - 1 ? r2(start + len) : r2(start + (len * cum) / tot);
    if (node.d === "h") lay(child, prev, y, next - prev, h, out);
    else lay(child, x, prev, w, next - prev, out);
    prev = next;
  });
}

export interface SeedOpts { niveles?: number | null; tipo?: string | null }

const clampInt = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));
const PISO = ["Primer piso", "Segundo piso", "Tercer piso"];

// Suite principal (con el pasillo ABAJO): la alcoba toca el pasillo —por ahí se entra—
// y el baño (+ vestier si hay espacio) queda al fondo, hacia la fachada.
// Sin espacio para vestier, la alcoba queda en L alrededor del baño (no pierde área).
const suite = (ensuite: boolean, vestier = true): Node => {
  if (!ensuite) return L("alc", "Alcoba principal");
  if (vestier) return V_([0.34, H_([0.55, L("wet", "Baño principal")], [0.45, L("closet", "Vestier")])], [0.66, L("alc", "Alcoba principal")]);
  return V_([0.34, H_([0.5, L("wet", "Baño principal")], [0.5, L("alc", "Alcoba principal", "mp")])], [0.66, L("alc", "Alcoba principal", "mp")]);
};
// Vestier solo si el inmueble da para eso (≈26 m² o más por alcoba).
const VESTIER_M2_POR_ALCOBA = 26;
// Alcoba secundaria, opcionalmente con su baño privado al fondo (lejos del pasillo).
const alcoba = (n: string, conBano: boolean, pasillo: "abajo" | "arriba" = "abajo"): [number, Node] => {
  if (!conBano) return [1.15, L("alc", n)];
  const bano: [number, Node] = [0.32, L("wet", `Baño ${n.toLowerCase()}`)];
  const alc: [number, Node] = [0.68, L("alc", n)];
  return [1.3, pasillo === "abajo" ? V_(bano, alc) : V_(alc, bano)];
};

export function seedFromListing(
  area?: number | null, beds?: number | null, baths?: number | null, opts: SeedOpts = {},
): FloorPlan {
  const tipo = (opts.tipo ?? "").toLowerCase();
  const A = area && area > 12 ? area : 60;
  const ba = clampInt(baths ?? 1, 1, 6);

  if (tipo === "local" || tipo === "oficina") return seedComercial(A, tipo);

  const casa = tipo === "casa" || tipo === "finca";
  const nb = clampInt(beds ?? 2, 1, 6);
  let nl = clampInt(Number(opts.niveles) || 0, 0, 3);
  if (!nl) nl = casa && A >= 120 ? 2 : 1;

  // Reparto de baños (como se ve en Medellín):
  // Un nivel:  1 → compartido junto a las alcobas · 2 → + baño de la principal · 3 → + social
  // Varios:    1 → compartido arriba · 2 → + baño de visitas ABAJO · 3 → + baño de la principal
  // 4+ → baños privados en alcobas secundarias.
  let rest = ba;
  let ensuite: boolean, shared: boolean, social: boolean;
  if (nl >= 2) {
    shared = rest >= 1 ? (rest--, true) : false;
    social = rest >= 1 ? (rest--, true) : false;
    ensuite = rest >= 1 ? (rest--, true) : false;
  } else {
    ensuite = rest >= 2 ? (rest--, true) : false;
    shared = nb >= 2 || !ensuite ? (rest--, true) : false;
    social = rest >= 1 ? (rest--, true) : false;
  }
  const privados = Math.max(0, Math.min(rest, nb - 1));
  const vestier = A / nb >= VESTIER_M2_POR_ALCOBA;

  const Af = A / nl;
  const W = +Math.sqrt(Af * 1.3).toFixed(1);
  const H = +(Af / W).toFixed(1);

  const banos = { ensuite, shared, social, privados, vestier };
  return nl === 1 ? seedUnNivel(A, W, H, nb, banos, casa) : seedVariosNiveles(W, H, nl, nb, banos);
}

interface Banos { ensuite: boolean; shared: boolean; social: boolean; privados: number; vestier: boolean }

function seedUnNivel(A: number, W: number, H: number, nb: number, b: Banos, casa: boolean): FloorPlan {
  const hNight = H * 0.42;
  const hCorr = Math.max(0.9, Math.min(1.2, H * 0.11));
  const hSoc = H - hNight - hCorr;

  // Banda noche: alcobas secundarias · clóset+baño compartido · suite principal.
  const night: [number, Node][] = [];
  for (let i = 2; i <= nb; i++) night.push(alcoba(`Alcoba ${i}`, i - 2 < b.privados));
  if (b.shared) night.push([0.6, V_([0.38, L("closet", "Clóset")], [0.62, L("wet", "Baño")])]);
  night.push([b.ensuite ? 2.0 : 1.45, suite(b.ensuite, b.vestier)]);

  // Banda social: sala-comedor · cocina · (baño social + lavandería) · entrada.
  // Desde 75 m² la sala-comedor es en L: el comedor sube junto a la cocina (abierta a él).
  // Más chico, la L deja una cocina mínima → sala-comedor rectangular.
  const enL = A >= 75;
  const soc: [number, Node][] = enL
    ? [[2.1, L("social", "Sala-comedor", "sc")], [1.25, V_([0.5, L("social", "Sala-comedor", "sc")], [0.5, L("serv", "Cocina")])]]
    : [[2.5, L("social", "Sala-comedor")]];
  if (enL) {
    soc.push([0.6, b.social ? V_([0.45, L("wet", "Baño social")], [0.55, L("serv", "Lavandería")]) : L("serv", "Lavandería")]);
  } else if (A < 55) {
    soc.push([1.0, V_([0.68, L("serv", "Cocina")], [0.32, L("serv", "Lavandería")])]);
    if (b.social) soc.push([0.5, L("wet", "Baño social")]);
  } else {
    soc.push([0.95, L("serv", "Cocina")]);
    soc.push([0.6, b.social ? V_([0.45, L("wet", "Baño social")], [0.55, L("serv", "Lavandería")]) : L("serv", "Lavandería")]);
  }
  // La entrada va al lado de la sala: se entra a la zona social (no por cocina ni servicios).
  soc.unshift([0.6, L("hall", "Entrada")]);

  const rooms: Room[] = [];
  lay(V_([hNight, H_(...night)], [hCorr, L("hall", "Circulación")], [hSoc, H_(...soc)]), 0, 0, W, H, rooms);

  // Exterior: patio en casas, balcón en apartamentos medianos+, bajo la sala.
  let ext = 0;
  const sala = rooms.find((r) => r.n === "Sala-comedor");
  if (sala && (casa || A >= 55)) {
    ext = casa ? 2.5 : 1.3;
    const w = casa ? sala.w : Math.min(sala.w, Math.max(2.5, sala.w * 0.7));
    rooms.push({ t: "garden", n: casa ? "Patio / jardín" : "Balcón", x: sala.x, y: H, w: r2(w), h: ext });
  }
  return { v: 2, W, H, ext, levels: [{ n: "Planta", rooms }] };
}

function seedVariosNiveles(W: number, H: number, nl: number, nb: number, b: Banos): FloorPlan {
  // Columna derecha con la escalera, alineada en todos los pisos (misma x, mismo ancho).
  const LW = 4.2, RC = 0.62;
  const guest = nb >= 4;                 // 4+ alcobas → una de huéspedes abajo
  const upBeds = nb - (guest ? 1 : 0);   // incluye la principal

  // Primer piso, como una casa real:
  //   frente (arriba, fachada): estudio / huéspedes · recibidor
  //   fondo: cocina + lavandería (izq.) · sala-comedor (der., al patio, bajo el recibidor)
  //   columna derecha: recibidor (en L con el del frente) · baño de visitas · escalera.
  // Se entra al recibidor → de ahí a la sala, al baño de visitas o a la escalera. Nunca por la cocina.
  // Frente: estudio (o alcoba de huéspedes) junto al recibidor → abre al recibidor, no a la sala.
  // El baño de visitas va en la columna del recibidor: sale de él y tiene tamaño de baño
  // de visitas (no de alcoba), en casas chicas y grandes.
  const ground = H_(
    [LW, V_(
      [0.3, H_(
        [1.6, guest ? L("alc", "Alcoba de huéspedes") : L("study", "Estudio / TV")],
        [1.0, L("hall", "Entrada", "rec")],
      )],
      // la sala-comedor queda justo bajo el recibidor (se entra directo a ella) y la
      // cocina al otro lado del comedor, con la lavandería detrás.
      [0.7, H_(
        [1.1, V_([0.62, L("serv", "Cocina")], [0.38, L("serv", "Lavandería")])],
        [2.5, L("social", "Sala-comedor")],
      )],
    )],
    [RC, V_(
      [0.3, L("hall", "Entrada", "rec")],
      [0.3, b.social ? L("wet", "Baño de visitas") : L("closet", "Depósito")],
      [0.4, L("stairs", "Escalera")],
    )],
  );
  const g: Room[] = [];
  lay(ground, 0, 0, W, H, g);
  const sala = g.find((r) => r.n === "Sala-comedor")!;
  const ext = 2.5;
  g.push({ t: "garden", n: "Patio / jardín", x: sala.x, y: H, w: sala.w, h: ext });

  // Segundo piso: fila de alcobas · circulación · fila inferior + escalera.
  const sec = upBeds - 1;
  const row1: [number, Node][] = [[b.ensuite ? 2.1 : 1.6, suite(b.ensuite, b.vestier)]];
  const row2: [number, Node][] = [];
  for (let i = 0; i < sec; i++) {
    const n = `Alcoba ${i + 2}`;
    const enFila1 = i < 2 || sec <= 2;   // fila 1: pasillo abajo · fila 2: pasillo arriba
    (enFila1 ? row1 : row2).push(alcoba(n, i < b.privados, enFila1 ? "abajo" : "arriba"));
  }
  // Sin alcobas abajo: estudio + sala de TV familiar (típico en casas de 2 pisos).
  if (!row2.length) row2.push([1, L("study", "Estudio")], [1.4, L("social", "Sala de TV")]);
  else if (row2.length === 1) row2.push([0.9, L("study", "Estudio")]);
  const twoRows = row2.some(([, n]) => "t" in n ? n.t === "alc" : true);
  const r1 = twoRows ? 0.45 : 0.6;
  const cor = 0.13;
  const up = V_(
    [r1, H_([LW, H_(...row1)], [RC, b.shared ? L("wet", "Baño") : L("closet", "Clóset de lencería")])],
    [cor, L("hall", "Circulación")],
    [1 - r1 - cor, H_([LW, H_(...row2)], [RC, L("stairs", "Escalera")])],
  );
  const u: Room[] = [];
  lay(up, 0, 0, W, H, u);

  const levels: Level[] = [{ n: PISO[0], rooms: g }, { n: PISO[1], rooms: u }];
  if (nl >= 3) {
    const t: Room[] = [];
    lay(H_(
      [LW, H_([1.3, L("study", "Estudio")], [1.7, L("garden", "Terraza")])],
      [RC, V_([0.6, L("closet", "Depósito")], [0.4, L("stairs", "Escalera")])],
    ), 0, 0, W, H, t);
    levels.push({ n: PISO[2], rooms: t });
  }
  return { v: 2, W, H, ext, levels };
}

function seedComercial(A: number, tipo: string): FloorPlan {
  const W = +Math.sqrt(A * 1.4).toFixed(1);
  const H = +(A / W).toFixed(1);
  const rooms: Room[] = [];
  const side = tipo === "oficina" && A >= 60
    ? V_([0.45, L("study", "Sala de juntas")], [0.3, L("serv", "Cocineta")], [0.25, L("wet", "Baño")])
    : V_([0.55, L("serv", "Cocineta")], [0.45, L("wet", "Baño")]);
  lay(H_([3, L("social", tipo === "oficina" ? "Espacio de trabajo" : "Área de venta")], [1, side]), 0, 0, W, H, rooms);
  return { v: 2, W, H, ext: 0, levels: [{ n: "Planta", rooms }] };
}

// ---------------------------------------------------------------------------
// Lectura / validación de lo guardado (unknown → FloorPlan | null). Acepta v1.
// ---------------------------------------------------------------------------
function readWins(arr: unknown[]): Win[] {
  const out: Win[] = [];
  for (const v of arr.slice(0, 12)) {
    if (!v || typeof v !== "object") continue;
    const q = v as Record<string, unknown>;
    if ((q.s !== "l" && q.s !== "r" && q.s !== "t" && q.s !== "b") || typeof q.p !== "number" || typeof q.w !== "number") continue;
    if (!(q.w > 0 && q.w < 20)) continue;
    const win: Win = { s: q.s, p: Math.max(0, Math.min(1, q.p)), w: q.w };
    if (q.k === "p" || q.k === "a") win.k = q.k;
    out.push(win);
  }
  return out;
}

function readRooms(arr: unknown): Room[] {
  if (!Array.isArray(arr)) return [];
  const rooms: Room[] = [];
  for (const r of arr) {
    if (!r || typeof r !== "object") continue;
    const q = r as Record<string, unknown>;
    if (typeof q.x === "number" && typeof q.y === "number" && typeof q.w === "number" && typeof q.h === "number") {
      const t = (ROOM_TYPES as string[]).includes(String(q.t)) ? (q.t as RoomType) : "social";
      const room: Room = { t, n: typeof q.n === "string" ? q.n : "", x: q.x, y: q.y, w: q.w, h: q.h };
      if (q.d === "l" || q.d === "r" || q.d === "t" || q.d === "b") room.d = q.d;
      if (typeof q.dp === "number" && q.dp >= 0 && q.dp <= 1) room.dp = q.dp;
      if (q.dh === true) room.dh = true;
      if (q.dout === true) room.dout = true;
      if (q.vano === true) room.vano = true;
      if (q.o === 1 || q.o === 2 || q.o === 3) room.o = q.o;
      if (typeof q.g === "string" && q.g) room.g = q.g.slice(0, 16);
      if (Array.isArray(q.win)) room.win = readWins(q.win);
      if (q.ch && typeof q.ch === "object") {
        const ch: Partial<Record<Corner, number>> = {};
        for (const c of CORNERS) { const v = (q.ch as Record<string, unknown>)[c]; if (typeof v === "number" && v > 0 && v < 30) ch[c] = v; }
        if (Object.keys(ch).length) room.ch = ch;
      }
      rooms.push(room);
    }
  }
  return rooms;
}

export function readFloorPlan(c: unknown): FloorPlan | null {
  if (!c || typeof c !== "object") return null;
  const fp = (c as Record<string, unknown>).floorplan;
  if (!fp || typeof fp !== "object") return null;
  const o = fp as Record<string, unknown>;
  if (typeof o.W !== "number" || typeof o.H !== "number") return null;
  const ext = typeof o.ext === "number" && o.ext > 0 ? o.ext : 0;

  let levels: Level[] = [];
  if (Array.isArray(o.levels)) {
    levels = (o.levels as unknown[]).map((l, i) => {
      const q = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
      return { n: typeof q.n === "string" ? q.n : PISO[i] ?? `Nivel ${i + 1}`, rooms: readRooms(q.rooms) };
    }).filter((l) => l.rooms.length);
  } else {
    const rooms = readRooms(o.rooms);           // v1
    if (rooms.length) levels = [{ n: "Planta", rooms }];
  }
  if (!levels.length) return null;
  const plan: FloorPlan = { v: 2, W: o.W, H: o.H, ext, levels };
  if (typeof o.alt === "number" && o.alt >= 1.8 && o.alt <= 8) plan.alt = o.alt;
  if (typeof o.norte === "number" && isFinite(o.norte)) plan.norte = ((Math.round(o.norte) % 360) + 360) % 360;
  if (o.auto === true) plan.auto = true;
  return plan;
}

/** Foto del plano que subió el realtor (caracteristicas.plano_url). */
export function readPlanoFoto(c: unknown): string | null {
  const u = c && typeof c === "object" ? (c as Record<string, unknown>).plano_url : null;
  return typeof u === "string" && /^https?:\/\//.test(u) ? u : null;
}

/** Lo que ve el público: SOLO si el realtor marcó "Mostrar" (caracteristicas.mostrar_plano).
 *  La foto subida manda sobre el dibujo. Sin la llave (avisos de antes de la casilla) se
 *  respeta el dibujo que el realtor ya había confirmado; el estimado (auto) no se muestra.
 *  Misma regla en el backend: api/utils/plano.py. */
export function planoPublico(c: unknown): { foto: string; plan: null } | { foto: null; plan: FloorPlan } | null {
  const foto = readPlanoFoto(c);
  const plan = readFloorPlan(c);
  const flag = c && typeof c === "object" ? (c as Record<string, unknown>).mostrar_plano : undefined;
  const mostrar = typeof flag === "boolean" ? flag : !foto && !!plan && !plan.auto;
  if (!mostrar) return null;
  if (foto) return { foto, plan: null };
  return plan ? { foto: null, plan } : null;
}
