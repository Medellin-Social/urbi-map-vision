// Realismo de circulación: se recorre el plano desde la puerta principal por puertas y aberturas.
import { describe, it, expect } from "vitest";
import { seedFromListing, groupInfo, type Room } from "./floorplan";
import { carveL, overlapping, uncovered, dropTarget, applyDrop, reflowTarget, reflowMove } from "./floorplanEdit";
import { circulation, hasBedSpace } from "../components/FloorplanSvg";

const CASES = [
  [60, 2, 1, "apartamento", 1], [93, 3, 3, "apartamento", 1], [45, 1, 1, "apartamento", 1],
  [93, 3, 3, "casa", 1], [155, 3, 4, "casa", 2], [220, 4, 5, "casa", 2],
] as const;

describe("circulación realista", () => {
  for (const [a, b, ba, tipo, niveles] of CASES) {
    it(`${tipo} ${a} m² · ${b} alc · ${niveles} nivel(es)`, () => {
      const p = seedFromListing(a, b, ba, { tipo, niveles });
      const g = p.levels[0].rooms;
      const c = circulation(g, p.W, p.H);
      expect(c.entry).toBeGreaterThanOrEqual(0);                         // hay puerta principal
      expect(c.kindOf(c.entry)).not.toBe("kitchen");
      const interior = g.map((r, i) => ({ r, i })).filter(({ r }) => r.t !== "garden");
      // desde la entrada se llega a todos los espacios
      for (const { r, i } of interior) expect(c.reach.has(i), `no se llega a ${r.n}`).toBe(true);
      // a la sala (y al resto, salvo lo que está detrás de la cocina) se llega SIN cruzar la cocina
      for (const { r, i } of interior) {
        if (r.t === "social") expect(c.reachNoKitchen.has(i), `para llegar a ${r.n} hay que cruzar la cocina`).toBe(true);
      }
    });
  }

  it("upper floors are reachable from the stairs (no front door there)", () => {
    const p = seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 });
    expect(circulation(p.levels[1].rooms, p.W, p.H).entry).toBe(-1);
  });
});

// Reglas del generador sobre muchas combinaciones de ficha (no casos sueltos).
describe("reglas del generador (barrido de fichas)", () => {
  const fichas: [string, number, number, number, number][] = [];
  for (const tipo of ["apartamento", "casa"])
    for (const a of [40, 50, 60, 75, 90, 110, 130, 160, 200, 250])
      for (let nb = 1; nb <= 5; nb++)
        for (let ba = 1; ba <= 4; ba++)
          for (const nl of tipo === "casa" ? [0, 1, 2] : [0]) {
            if (a / nb < 15 || ba > nb + 2) continue;   // fichas irreales
            fichas.push([tipo, a, nb, ba, nl]);
          }

  it(`${fichas.length} fichas: circulación, camas, vestier, baños`, () => {
    const fallas: string[] = [];
    for (const [tipo, a, nb, ba, nl] of fichas) {
      const p = seedFromListing(a, nb, ba, { tipo, niveles: nl || null });
      const tag = `${tipo} ${a}m² ${nb}alc ${ba}b ${p.levels.length}niv`;
      p.levels.forEach((l, li) => {
        const c = circulation(l.rooms, p.W, p.H);
        if (li === 0 && c.entry < 0) fallas.push(`${tag}: sin puerta principal`);
        l.rooms.forEach((r, i) => {
          if (r.t === "garden") return;
          if (!c.reach.has(i)) fallas.push(`${tag} piso ${li + 1}: no se llega a ${r.n}`);
          if (r.t === "social" && !c.reachNoKitchen.has(i)) fallas.push(`${tag}: a ${r.n} se llega por la cocina`);
        });
        const info = groupInfo(l.rooms);
        l.rooms.forEach((r, i) => {
          if (r.t === "alc" && info[i].primary && info[i].area >= 6 && !hasBedSpace(r)) fallas.push(`${tag}: ${r.n} (${info[i].area.toFixed(1)} m²) sin cama`);
          if (r.n === "Vestier" && a / nb < 26) fallas.push(`${tag}: vestier sin espacio`);
          if (r.n === "Baño de visitas" && r.w * r.h > 5) fallas.push(`${tag}: baño de visitas de ${(r.w * r.h).toFixed(1)} m²`);
        });
      });
      if (p.levels.length >= 2 && ba >= 2 && !p.levels[0].rooms.some((r) => r.t === "wet"))
        fallas.push(`${tag}: sin baño en el primer piso`);
    }
    expect(fallas, fallas.slice(0, 15).join("\n")).toEqual([]);
  });
});

describe("mover con reacomodo", () => {
  const p = seedFromListing(93, 3, 3, { tipo: "apartamento" });
  const rs = p.levels[0].rooms.filter((r) => r.t !== "garden");
  const at = (n: string) => rs.findIndex((r) => r.n === n);
  const centre = (r: Room) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const area = (x: Room[]) => x.reduce((s, r) => s + r.w * r.h, 0);

  it("drop on the centre of another room swaps them; plan stays tiled", () => {
    const i = at("Alcoba 2"), j = at("Alcoba 3");
    const d = dropTarget(rs, i, centre(rs[j]))!;
    expect(d.mode).toBe("swap");
    const out = applyDrop(rs, i, d);
    expect(out[i]).toMatchObject({ n: "Alcoba 2", x: rs[j].x, w: rs[j].w });
    expect(out[j]).toMatchObject({ n: "Alcoba 3", x: rs[i].x });
    expect(overlapping(out).size).toBe(0);
    expect(uncovered(out, p.W, p.H)).toBeLessThan(0.3);
  });

  it("drop near an edge inserts there; the target shrinks and a neighbour absorbs the hole", () => {
    const i = at("Baño"), j = at("Alcoba principal");
    const t = rs[j];
    const d = dropTarget(rs, i, { x: t.x + 0.1, y: t.y + t.h / 2 })!;
    expect(d).toMatchObject({ mode: "insert", side: "l" });
    const out = applyDrop(rs, i, d);
    expect(out[i].x).toBeCloseTo(t.x, 2);                 // el baño quedó en el borde izq. de la alcoba
    expect(out[j].w).toBeLessThan(t.w);                   // la alcoba se encogió para hacerle espacio
    expect(overlapping(out).size).toBe(0);
    expect(uncovered(out, p.W, p.H)).toBeLessThan(0.3);   // el hueco lo absorbió un vecino
    expect(area(out)).toBeCloseTo(area(rs), 1);
  });

  it("realism: a small room dropped on a big one is inserted (keeps its size), never swapped", () => {
    const i = at("Baño"), j = at("Alcoba principal");
    const d = dropTarget(rs, i, centre(rs[j]))!;
    expect(d.mode).toBe("insert");
    const out = applyDrop(rs, i, d);
    expect(out[i].w * out[i].h).toBeLessThan(rs[i].w * rs[i].h * 1.5);   // el baño no se volvió gigante
    expect(out[j].w * out[j].h).toBeGreaterThan(rs[j].w * rs[j].h * 0.6); // la alcoba conserva casi todo
    expect(overlapping(out).size).toBe(0);
  });

  it("realism: a big room can't be dropped on a much smaller one", () => {
    expect(dropTarget(rs, at("Alcoba principal"), centre(rs[at("Clóset")]))).toBeNull();
  });

  it("dropping on itself or outside does nothing", () => {
    const i = at("Cocina");
    expect(dropTarget(rs, i, centre(rs[i]))).toBeNull();
    expect(dropTarget(rs, i, { x: -5, y: -5 })).toBeNull();
  });
});

describe("reacomodo conservando áreas (mover la sala a donde está la cocina)", () => {
  const p = seedFromListing(60, 2, 1, { tipo: "apartamento" });     // sala-comedor rectangular
  const rs = p.levels[0].rooms;
  const at = (n: string) => rs.findIndex((r) => r.n === n);
  const centre = (r: Room) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
  const inside = (x: Room[]) => x.filter((r) => r.t !== "garden");

  it("sala dropped on the kitchen takes its place; EVERY room keeps its area", () => {
    const i = at("Sala-comedor"), j = at("Cocina");
    const d = reflowTarget(rs, i, centre(rs[j]))!;
    expect(d.mode).toBe("swap");
    const out = reflowMove(rs, i, d, p.W, p.H)!;
    expect(out).not.toBeNull();
    rs.forEach((r, k) => { if (r.t !== "garden") expect(out[k].w * out[k].h).toBeCloseTo(r.w * r.h, 0); });
    expect(out[i].x).toBeGreaterThan(rs[i].x);                 // la sala se corrió hacia donde estaba la cocina
    expect(out[j].x).toBeLessThan(rs[j].x);                    // y la cocina hacia el otro lado
    expect(overlapping(inside(out)).size).toBe(0);
    expect(uncovered(inside(out), p.W, p.H)).toBeLessThan(0.3);
  });

  it("inserting next to another room reorders the band, areas preserved", () => {
    const i = at("Alcoba 2"), j = at("Alcoba principal");
    const t = rs[j];
    const out = reflowMove(rs, i, { j, mode: "insert", side: "r" }, p.W, p.H)!;
    expect(out[i].x).toBeGreaterThan(out[j].x);                // ahora queda a la derecha de la principal
    rs.forEach((r, k) => { if (r.t !== "garden") expect(out[k].w * out[k].h).toBeCloseTo(r.w * r.h, 0); });
    expect(overlapping(inside(out)).size).toBe(0);
    void t;
  });

  it("works on L-shaped sala-comedor too (93 m²): sala moves, comedor stays as its own room", () => {
    const q = seedFromListing(93, 3, 3, { tipo: "apartamento" });
    const r2 = q.levels[0].rooms;
    const i = r2.findIndex((r) => r.n === "Sala-comedor" && r.w * r.h > 10), j = r2.findIndex((r) => r.n === "Cocina");
    const out = reflowMove(r2, i, { j, mode: "swap" }, q.W, q.H);
    expect(out).not.toBeNull();
    r2.forEach((r, k) => { if (r.t !== "garden") expect(out![k].w * out![k].h).toBeCloseTo(r.w * r.h, 0); });
    expect(overlapping(inside(out!)).size).toBe(0);
  });
});

describe("forma en L", () => {
  it("carveL keeps the area, tiles without overlaps and groups the L", () => {
    const p = seedFromListing(93, 3, 3, { tipo: "apartamento" });
    const rs = p.levels[0].rooms.filter((r) => r.t !== "garden");
    const i = rs.findIndex((r) => r.n === "Alcoba 2");
    const area = (x: Room[]) => x.reduce((s, r) => s + r.w * r.h, 0);
    for (const corner of ["tl", "tr", "bl", "br"] as const) {
      const out = carveL(rs, i, corner);
      expect(out).toHaveLength(rs.length + 2);
      expect(area(out)).toBeCloseTo(area(rs), 1);
      expect(overlapping(out).size).toBe(0);
      expect(uncovered(out, p.W, p.H)).toBeLessThan(0.3);
      expect(out[i].g).toBeTruthy();
      expect(out[i + 1].g).toBe(out[i].g);           // las dos piezas de la L son un solo espacio
      expect(out[i + 1].n).toBe("Alcoba 2");
      expect(out[i + 2].g).toBeUndefined();          // la esquina es un espacio aparte
      expect(out[i + 2].n).toBe("Clóset");
    }
  });
});
