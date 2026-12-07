import { describe, it, expect } from "vitest";
import { seedFromListing, clampRoom, readFloorPlan, totalArea, isInterior } from "./floorplan";

const interiorArea = (rooms: { t: string; w: number; h: number }[]) =>
  rooms.filter((r) => isInterior(r as never)).reduce((s, r) => s + r.w * r.h, 0);

describe("floorplan", () => {
  it("seed tiles the footprint on every level (areas sum ≈ built area)", () => {
    const cases = [
      [93, 3, 3, "apartamento", 1], [60, 2, 1, "apartamento", 1], [40, 1, 1, "apartamento", 1],
      [93, 3, 3, "casa", 1], [155, 3, 4, "casa", 2], [220, 4, 5, "casa", 2], [250, 4, 4, "casa", 3],
      [80, 0, 1, "oficina", 1],
    ] as const;
    for (const [a, b, ba, tipo, niveles] of cases) {
      const p = seedFromListing(a, b, ba, { tipo, niveles });
      expect(p.levels.length).toBe(niveles);
      expect(Math.abs(p.W * p.H * niveles - a) / a).toBeLessThan(0.06);
      for (const l of p.levels) {
        // la terraza del 3er piso es "garden" pero vive dentro de la huella → cuenta para teselar
        const inside = l.rooms.filter((r) => r.y < p.H - 0.01).reduce((s, r) => s + r.w * r.h, 0);
        expect(Math.abs(inside - p.W * p.H)).toBeLessThan(0.5);
      }
      expect(totalArea(p)).toBeLessThanOrEqual(p.W * p.H * niveles + 0.5);
    }
  });

  it("realistic program: suite, baths per count, kitchen, laundry, entry", () => {
    const p = seedFromListing(93, 3, 3, { tipo: "apartamento" });
    const names = p.levels[0].rooms.map((r) => r.n);
    expect(names).toEqual(expect.arrayContaining(["Alcoba principal", "Baño principal", "Vestier", "Baño", "Baño social", "Cocina", "Lavandería", "Entrada", "Balcón"]));
    expect(p.levels[0].rooms.filter((r) => r.t === "alc")).toHaveLength(3);
    expect(p.levels[0].rooms.filter((r) => r.t === "wet")).toHaveLength(3);

    const one = seedFromListing(60, 2, 1, { tipo: "apartamento" });
    expect(one.levels[0].rooms.filter((r) => r.t === "wet").map((r) => r.n)).toEqual(["Baño"]);
  });

  it("two-level house: social below, bedrooms above, stairs aligned", () => {
    const p = seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 });
    const [g, u] = p.levels;
    expect(g.rooms.some((r) => r.t === "alc")).toBe(false);
    expect(u.rooms.filter((r) => r.t === "alc")).toHaveLength(3);
    const sg = g.rooms.find((r) => r.t === "stairs")!, su = u.rooms.find((r) => r.t === "stairs")!;
    expect(sg.x).toBe(su.x);
    expect(sg.w).toBe(su.w);
    expect(g.rooms.some((r) => r.t === "garden" && r.y >= p.H)).toBe(true);
    expect(interiorArea(g.rooms)).toBeGreaterThan(0);
  });

  it("clampRoom keeps rooms inside the footprint (gardens may use the exterior strip)", () => {
    const r = clampRoom({ t: "alc", n: "x", x: 50, y: -3, w: 99, h: 99 }, 10, 8);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(10 + 1e-9);
    expect(r.y + r.h).toBeLessThanOrEqual(8 + 1e-9);
    const g = clampRoom({ t: "garden", n: "p", x: 0, y: 9, w: 3, h: 2 }, 10, 8, 2.5);
    expect(g.y + g.h).toBeLessThanOrEqual(10.5 + 1e-9);
    expect(g.y).toBeGreaterThanOrEqual(8);
  });

  it("readFloorPlan round-trips v2, upgrades v1 and rejects junk", () => {
    const p = seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 });
    const back = readFloorPlan(JSON.parse(JSON.stringify({ floorplan: p })));
    expect(back?.levels.length).toBe(2);
    expect(back?.levels[1].rooms.length).toBe(p.levels[1].rooms.length);
    expect(back?.ext).toBe(p.ext);

    const v1 = { v: 1, W: 10, H: 8, rooms: [{ t: "alc", n: "A", x: 0, y: 0, w: 4, h: 4 }] };
    const up = readFloorPlan({ floorplan: v1 });
    expect(up?.v).toBe(2);
    expect(up?.levels).toHaveLength(1);
    expect(up?.ext).toBe(0);

    expect(readFloorPlan({})).toBeNull();
    expect(readFloorPlan({ floorplan: { W: 1 } })).toBeNull();
    expect(readFloorPlan(null)).toBeNull();
  });
});
