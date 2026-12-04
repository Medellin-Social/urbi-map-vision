import { describe, it, expect } from "vitest";
import { seedFromListing, clampRoom, readFloorPlan, totalArea, type Room } from "./floorplan";

describe("floorplan", () => {
  it("seed tiles the footprint (areas sum ≈ built area)", () => {
    for (const [a, b, ba] of [[93, 3, 3], [60, 2, 1], [155, 4, 2], [40, 1, 1]] as const) {
      const p = seedFromListing(a, b, ba);
      expect(Math.abs(p.W * p.H - a) / a).toBeLessThan(0.05);  // footprint ≈ area (±5%, rounded to 0.1m)
      expect(Math.abs(totalArea(p) - p.W * p.H)).toBeLessThan(0.5); // rooms tile the footprint (coords rounded to cm)
      expect(p.rooms.length).toBeGreaterThanOrEqual(b + 2);
    }
  });

  it("clampRoom keeps rooms inside the footprint", () => {
    const r = clampRoom({ t: "alc", n: "x", x: 50, y: -3, w: 99, h: 99 }, 10, 8);
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + r.w).toBeLessThanOrEqual(10 + 1e-9);
    expect(r.y + r.h).toBeLessThanOrEqual(8 + 1e-9);
  });

  it("readFloorPlan round-trips a saved plan and rejects junk", () => {
    const p = seedFromListing(80, 2, 1);
    expect(readFloorPlan({ floorplan: p })?.rooms.length).toBe(p.rooms.length);
    expect(readFloorPlan({})).toBeNull();
    expect(readFloorPlan({ floorplan: { W: 1 } })).toBeNull();
    expect(readFloorPlan(null)).toBeNull();
  });
});
