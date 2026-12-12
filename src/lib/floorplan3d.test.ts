// Datos del plano para la vista 3D: ventanas a mano, esquinas en diagonal, altura y norte.
import { describe, it, expect } from "vitest";
import {
  seedFromListing, readFloorPlan, chamfersOf, pieceArea, totalArea, faltante3D, winHeights, ALT_DEFAULT,
  type FloorPlan, type Room,
} from "./floorplan";
import {
  facadeSpans, windowSides, addWindow, editWindow, chamferableCorners, setChamfer,
  rotatePlan, mirrorPlan, splitRoom, addOutdoor, outdoorSides,
} from "./floorplanEdit";
import { planWindows } from "@/components/FloorplanSvg";

// Dos cuartos lado a lado: A (0..4) y B (4..7), 4 m de fondo.
const two = (): Room[] => [
  { t: "alc", n: "A", x: 0, y: 0, w: 4, h: 4 },
  { t: "social", n: "B", x: 4, y: 0, w: 3, h: 4 },
];

describe("ventanas a mano", () => {
  it("el muro compartido no es fachada; los demás sí", () => {
    const rs = two();
    expect(windowSides(rs, 0)).toEqual(["t", "b", "l"]);
    expect(facadeSpans(rs, 0, "r")).toEqual([]);
    expect(facadeSpans(rs, 0, "t")).toEqual([[0, 4]]);
  });

  it("agregar, mover y borrar; siempre queda dentro de la fachada", () => {
    let rs = addWindow(two(), 0, "v");
    expect(rs[0].win).toHaveLength(1);
    const w = rs[0].win![0];
    expect(w.w).toBeCloseTo(1.2);
    rs = editWindow(rs, 0, 0, { p: 1 });                 // al final del muro: no se sale
    const c = rs[0].win![0].p * 4;
    expect(c + rs[0].win![0].w / 2).toBeLessThanOrEqual(4);
    rs = editWindow(rs, 0, 0, { w: 9 });                 // más ancha que el muro: se ajusta
    expect(rs[0].win![0].w).toBeLessThanOrEqual(4);
    rs = editWindow(rs, 0, 0, { s: "r" });               // muro interior: no se acepta
    expect(rs[0].win![0].s).not.toBe("r");
    rs = editWindow(rs, 0, 0, null);
    expect(rs[0].win).toEqual([]);
  });

  it("una segunda ventana en el mismo muro no se monta sobre la primera", () => {
    // solo el muro de arriba da afuera (A tiene vecinos a izquierda, derecha y abajo)
    const rs: Room[] = [
      { t: "alc", n: "A", x: 2, y: 0, w: 4, h: 3 },
      { t: "hall", n: "L", x: 0, y: 0, w: 2, h: 5 },
      { t: "hall", n: "R", x: 6, y: 0, w: 2, h: 5 },
      { t: "hall", n: "B", x: 2, y: 3, w: 4, h: 2 },
    ];
    let out = addWindow(rs, 0, "v");
    out = addWindow(out, 0, "v");
    const ws = out[0].win!;
    expect(ws).toHaveLength(2);
    const seg = ws.map((w) => [2 + w.p * 4 - w.w / 2, 2 + w.p * 4 + w.w / 2]).sort((a, b) => a[0] - b[0]);
    expect(seg[0][1]).toBeLessThanOrEqual(seg[1][0] + 1e-9);
    // mover la segunda encima de la primera: se queda en el hueco libre
    out = editWindow(out, 0, 1, { p: ws[0].p });
    const ws2 = out[0].win!;
    const s2 = ws2.map((w) => [2 + w.p * 4 - w.w / 2, 2 + w.p * 4 + w.w / 2]).sort((a, b) => a[0] - b[0]);
    expect(s2[0][1]).toBeLessThanOrEqual(s2[1][0] + 1e-9);
  });

  it("con win = [] el cuarto no lleva ventanas; sin win, las automáticas", () => {
    const rs = two();
    expect(planWindows(rs, 7, 4).some((w) => w.i === 0 && w.auto)).toBe(true);
    rs[0] = { ...rs[0], win: [] };
    expect(planWindows(rs, 7, 4).some((w) => w.i === 0)).toBe(false);
    rs[0] = { ...rs[0], win: [{ s: "t", p: 0.5, w: 1, k: "p" }] };
    const mine = planWindows(rs, 7, 4).filter((w) => w.i === 0);
    expect(mine).toEqual([expect.objectContaining({ s: "t", k: "p", auto: false, from: 1.5, to: 2.5 })]);
  });

  it("una ventana que quedó sobre un muro interior no se dibuja (no se pierde el dato)", () => {
    const rs = two();
    rs[0] = { ...rs[0], win: [{ s: "r", p: 0.5, w: 1 }] };
    expect(planWindows(rs, 7, 4).filter((w) => w.i === 0)).toEqual([]);
    expect(rs[0].win).toHaveLength(1);
  });

  it("alturas por tipo, sin pasarse del techo", () => {
    expect(winHeights("v")).toEqual({ antepecho: 0.9, alto: 1.2 });
    expect(winHeights("p", 2.4).antepecho).toBe(0);
    expect(winHeights("p", 2.4).alto).toBeCloseTo(2.1);
    expect(winHeights("a", 2.0).antepecho + winHeights("a", 2.0).alto).toBeLessThanOrEqual(2.0);
  });
});

describe("esquinas en diagonal", () => {
  it("solo en esquinas de fachada, y descuenta el triángulo del área", () => {
    const rs = two();
    expect(chamferableCorners(rs, 0)).toEqual(["tl", "bl"]);
    const out = setChamfer(rs, 0, "tl", 1);
    expect(chamfersOf(out, 0)).toEqual([{ c: "tl", s: 1 }]);
    expect(pieceArea(out, 0)).toBeCloseTo(16 - 0.5);
  });

  it("una diagonal en una esquina que dejó de ser fachada se ignora", () => {
    const rs = two();
    rs[0] = { ...rs[0], ch: { tr: 1 } };                  // tr toca a B
    expect(chamfersOf(rs, 0)).toEqual([]);
    expect(pieceArea(rs, 0)).toBe(16);
  });

  it("el corte no pasa del máximo y dos cortes en el mismo muro no se cruzan", () => {
    const r: Room[] = [{ t: "social", n: "S", x: 0, y: 0, w: 3, h: 3, ch: { tl: 9, tr: 9 } }];
    const cs = chamfersOf(r, 0);
    expect(cs).toHaveLength(2);
    expect(cs[0].s + cs[1].s).toBeLessThanOrEqual(3 - 0.2 + 1e-9);
  });

  it("al dividir, la mitad nueva no hereda ventanas ni diagonales", () => {
    const r: Room[] = [{ t: "social", n: "S", x: 0, y: 0, w: 6, h: 4, ch: { tl: 1 }, win: [{ s: "t", p: 0.2, w: 1 }] }];
    const out = splitRoom(r, 0, "v");
    expect(out[1].ch).toBeUndefined();
    expect(out[1].win).toBeUndefined();
  });
});

describe("balcones y terrazas", () => {
  const plan = (rooms: Room[], W: number, H: number, ext = 0): FloorPlan => ({ v: 2, W, H, ext, levels: [{ n: "Planta", rooms }] });

  it("balcón arriba: la planta crece y todo se corre, en todos los pisos", () => {
    const p: FloorPlan = { ...plan(two(), 7, 4), levels: [{ n: "1", rooms: two() }, { n: "2", rooms: two() }] };
    const res = addOutdoor(p, 1, 1, "balcon", "t")!;
    expect(res).not.toBeNull();
    expect(res.plan.H).toBeCloseTo(5.3);
    expect(res.plan.levels[0].rooms[0].y).toBeCloseTo(1.3);           // el otro piso también se corrió
    const b = res.plan.levels[1].rooms[res.idx];
    expect(b).toMatchObject({ t: "garden", n: "Balcón", x: 4, y: 0, w: 3, h: 1.3 });
    expect(res.plan.levels[1].rooms[1].y).toBeCloseTo(1.3);
  });

  it("primer piso, muro de abajo: usa la franja exterior sin cambiar la planta", () => {
    const res = addOutdoor(plan(two(), 7, 4), 0, 1, "terraza", "b")!;
    expect(res.plan.H).toBe(4);
    expect(res.plan.ext).toBe(2.5);
    expect(res.plan.levels[0].rooms[res.idx]).toMatchObject({ y: 4, h: 2.5 });
  });

  it("muro interior o ya ocupado: no se puede", () => {
    expect(outdoorSides(two(), 0)).not.toContain("r");
    const once = addOutdoor(plan(two(), 7, 4), 0, 1, "balcon", "r")!;
    expect(once.plan.W).toBeCloseTo(8.3);
    expect(addOutdoor(once.plan, 0, 1, "balcon", "r")).toBeNull();
  });
});

describe("girar / voltear conserva lo físico", () => {
  const base = (): FloorPlan => {
    const p = seedFromListing(60, 2, 1, { tipo: "apartamento" });
    const rooms = p.levels[0].rooms.slice();
    const i = rooms.findIndex((r) => r.n === "Alcoba principal");
    rooms[i] = { ...rooms[i], win: [{ s: "t", p: 0.25, w: 1 }], ch: { tl: 0.8 } };
    return { ...p, norte: 30, levels: [{ ...p.levels[0], rooms }] };
  };

  it("girar 4 veces vuelve al mismo plano", () => {
    let p = base();
    for (let k = 0; k < 4; k++) p = rotatePlan(p);
    expect(p.norte).toBe(30);
    const i = p.levels[0].rooms.findIndex((r) => r.n === "Alcoba principal");
    expect(p.levels[0].rooms[i].win).toEqual([{ s: "t", p: 0.25, w: 1 }]);
    expect(p.levels[0].rooms[i].ch).toEqual({ tl: 0.8 });
  });

  it("girar una vez mueve ventana, diagonal y norte con el plano", () => {
    const p = rotatePlan(base());
    const r = p.levels[0].rooms.find((q) => q.n === "Alcoba principal")!;
    expect(r.win![0].s).toBe("r");
    expect(r.ch).toEqual({ tr: 0.8 });
    expect(p.norte).toBe(120);
  });

  it("espejo: izquierda ↔ derecha y norte reflejado", () => {
    const p = mirrorPlan(base());
    const r = p.levels[0].rooms.find((q) => q.n === "Alcoba principal")!;
    expect(r.ch).toEqual({ tr: 0.8 });
    expect(r.win![0]).toEqual({ s: "t", p: 0.75, w: 1 });
    expect(p.norte).toBe(330);
  });
});

describe("guardar y leer", () => {
  it("ventanas, diagonales, altura y norte sobreviven el viaje a la DB", () => {
    const p = seedFromListing(60, 2, 1, { tipo: "apartamento" });
    const rooms = p.levels[0].rooms.slice();
    rooms[0] = { ...rooms[0], win: [{ s: "t", p: 0.5, w: 1.2, k: "a" }], ch: { tl: 1 } };
    const plan: FloorPlan = { ...p, alt: 2.5, norte: 45, levels: [{ ...p.levels[0], rooms }] };
    const back = readFloorPlan(JSON.parse(JSON.stringify({ floorplan: plan })))!;
    expect(back.alt).toBe(2.5);
    expect(back.norte).toBe(45);
    expect(back.levels[0].rooms[0].win).toEqual([{ s: "t", p: 0.5, w: 1.2, k: "a" }]);
    expect(back.levels[0].rooms[0].ch).toEqual({ tl: 1 });
    expect(totalArea(back)).toBeCloseTo(totalArea(plan));
  });

  it("descarta basura sin romper el plano", () => {
    const p = seedFromListing(60, 2, 1, { tipo: "apartamento" });
    const raw = JSON.parse(JSON.stringify(p));
    raw.alt = 99; raw.norte = "x";
    raw.levels[0].rooms[0].win = [{ s: "z", p: 0.5, w: 1 }, { s: "t", p: 3, w: 1 }, "x"];
    raw.levels[0].rooms[0].ch = { tl: -1, zz: 2 };
    const back = readFloorPlan({ floorplan: raw })!;
    expect(back.alt).toBeUndefined();
    expect(back.norte).toBeUndefined();
    expect(back.levels[0].rooms[0].win).toEqual([{ s: "t", p: 1, w: 1 }]);
    expect(back.levels[0].rooms[0].ch).toBeUndefined();
  });

  it("faltante3D: altura y norte (y que no sea el estimado)", () => {
    const p = seedFromListing(60, 2, 1, { tipo: "apartamento" });
    expect(faltante3D({ ...p, auto: true })).toHaveLength(3);
    expect(faltante3D({ ...p, alt: ALT_DEFAULT, norte: 0 })).toEqual([]);
  });
});
