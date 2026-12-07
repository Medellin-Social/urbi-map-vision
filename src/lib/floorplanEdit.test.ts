import { describe, it, expect } from "vitest";
import { seedFromListing, type Room } from "./floorplan";
import {
  wallGroup, moveWall, resizeRoom, splitRoom, mergeable, mergeRooms, scalePlan,
  overlapping, uncovered, snapLine, rotatePlan, mirrorPlan, rotateRoom, joinable, joinRooms, ungroupRooms,
} from "./floorplanEdit";

const area = (rs: Room[]) => rs.reduce((s, r) => s + r.w * r.h, 0);

describe("floorplanEdit", () => {
  const p = seedFromListing(93, 3, 3, { tipo: "apartamento" });
  const rooms = p.levels[0].rooms.filter((r) => r.t !== "garden");
  const idx = (n: string) => rooms.findIndex((r) => r.n === n);

  it("moving a shared wall keeps the plan tiled (no gaps, no overlaps)", () => {
    const i = idx("Alcoba 2");
    const g = wallGroup(rooms, i, "r", p.W, p.H)!;
    expect(g).not.toBeNull();
    const out = moveWall(rooms, g, g.line + 0.6);
    expect(out[i].w).toBeCloseTo(rooms[i].w + 0.6, 2);
    expect(overlapping(out).size).toBe(0);
    expect(uncovered(out, p.W, p.H)).toBeLessThan(0.3);
    expect(area(out)).toBeCloseTo(area(rooms), 0);
  });

  it("the corridor wall moves the whole band together", () => {
    const i = idx("Alcoba 2");
    const g = wallGroup(rooms, i, "b", p.W, p.H)!;
    // todas las piezas de la banda noche + la circulación
    expect(g.neg.length).toBeGreaterThanOrEqual(4);
    expect(g.pos).toContain(idx("Circulación"));
    const out = moveWall(rooms, g, g.line - 0.4);
    expect(overlapping(out).size).toBe(0);
  });

  it("façade walls are fixed; walls clamp to MIN_SIDE", () => {
    expect(wallGroup(rooms, idx("Alcoba 2"), "l", p.W, p.H)).toBeNull();
    const g = wallGroup(rooms, idx("Alcoba 2"), "r", p.W, p.H)!;
    const out = moveWall(rooms, g, -50);
    expect(out[idx("Alcoba 2")].w).toBeGreaterThanOrEqual(0.8 - 1e-9);
  });

  it("resizeRoom uses whichever wall is movable", () => {
    const i = idx("Alcoba 2");
    const out = resizeRoom(rooms, i, "w", rooms[i].w + 0.5, p.W, p.H);
    expect(out[i].w).toBeCloseTo(rooms[i].w + 0.5, 2);
    expect(overlapping(out).size).toBe(0);
  });

  it("split then merge returns the original rectangle", () => {
    const i = idx("Sala-comedor");
    const s = splitRoom(rooms, i, "v");
    expect(s.length).toBe(rooms.length + 1);
    expect(mergeable(s, i)).toContain(i + 1);
    const m = mergeRooms(s, i, i + 1);
    expect(m[i]).toMatchObject({ x: rooms[i].x, y: rooms[i].y, w: rooms[i].w, h: rooms[i].h });
  });

  it("scalePlan rescales every level and keeps gardens attached", () => {
    const h = seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 });
    const s = scalePlan(h, h.W * 1.1, h.H * 0.9);
    const g = s.levels[0].rooms.find((r) => r.t === "garden")!;
    expect(g.y).toBeCloseTo(s.H, 2);
    expect(uncovered(s.levels[1].rooms, s.W, s.H)).toBeLessThan(0.3);
  });

  it("rotatePlan: 4 quarter turns return the same plan; tiling and doors preserved", () => {
    const h = seedFromListing(93, 3, 3, { tipo: "casa" });
    h.levels[0].rooms[0] = { ...h.levels[0].rooms[0], d: "b", dp: 0.3 };
    const once = rotatePlan(h);
    expect(once.W).toBe(h.H);
    expect(once.H).toBe(h.W);
    const inside = once.levels[0].rooms.filter((r) => r.y < once.H - 0.01);
    expect(overlapping(inside).size).toBe(0);
    expect(uncovered(inside, once.W, once.H)).toBeLessThan(0.3);
    const g = once.levels[0].rooms.find((r) => r.t === "garden")!;
    expect(g.y).toBeCloseTo(once.H, 2);                 // el patio sigue pegado abajo
    expect(once.levels[0].rooms[0].d).toBe("l");
    const four = rotatePlan(rotatePlan(rotatePlan(once)));
    const a = h.levels[0].rooms.filter((r) => r.t !== "garden"), b = four.levels[0].rooms.filter((r) => r.t !== "garden");
    a.forEach((r, i) => expect(b[i]).toMatchObject({ x: r.x, y: r.y, w: r.w, h: r.h }));
    expect(b[0]).toMatchObject({ d: "b", dp: 0.3 });
  });

  it("mirrorPlan twice is identity; mirror flips door sides", () => {
    const h = seedFromListing(93, 3, 3, { tipo: "apartamento" });
    h.levels[0].rooms[0] = { ...h.levels[0].rooms[0], d: "l" };
    const m = mirrorPlan(h);
    expect(m.levels[0].rooms[0].d).toBe("r");
    expect(overlapping(m.levels[0].rooms).size).toBe(0);
    const back = mirrorPlan(m);
    h.levels[0].rooms.forEach((r, i) => {
      expect(back.levels[0].rooms[i]).toMatchObject({ x: r.x, y: r.y, w: r.w, h: r.h });
      expect(back.levels[0].rooms[i].d).toBe(r.d);
    });
  });

  it("rotateRoom swaps width and height around the centre", () => {
    const rs = [{ t: "alc" as const, n: "A", x: 2, y: 2, w: 4, h: 2 }];
    const out = rotateRoom(rs, 0, 10, 10);
    expect(out[0]).toMatchObject({ w: 2, h: 4, x: 3, y: 1 });
  });

  it("master suite: the bedroom opens to the corridor; bath and walk-in sit behind it", () => {
    for (const p of [seedFromListing(93, 3, 3, { tipo: "apartamento" }), seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 })]) {
      const rs = p.levels[p.levels.length - 1].rooms;
      const corr = rs.find((r) => r.n === "Circulación")!;
      const touches = (a: Room) => Math.abs(a.y + a.h - corr.y) < 0.02 || Math.abs(corr.y + corr.h - a.y) < 0.02;
      expect(touches(rs.find((r) => r.n === "Alcoba principal")!)).toBe(true);
      expect(touches(rs.find((r) => r.n === "Baño principal")!)).toBe(false);
      expect(touches(rs.find((r) => r.n === "Vestier")!)).toBe(false);
    }
  });

  it("generator makes an L-shaped sala-comedor (two pieces, one space)", () => {
    const rs = seedFromListing(93, 3, 3, { tipo: "apartamento" }).levels[0].rooms;
    const sc = rs.filter((r) => r.n === "Sala-comedor");
    expect(sc).toHaveLength(2);
    expect(sc[0].g).toBeTruthy();
    expect(sc[0].g).toBe(sc[1].g);
  });

  it("joinRooms makes an L when sides don't match, ungroupRooms splits it back", () => {
    const i = idx("Alcoba 2"), corr = idx("Circulación");
    const opts = joinable(rooms, i);
    const c = opts.find((o) => o.j === corr)!;
    expect(c.rect).toBe(false);
    const joined = joinRooms(rooms, i, corr);
    expect(joined).toHaveLength(rooms.length);                    // misma geometría, nada se mueve
    expect(joined[corr].g).toBe(joined[i].g);
    expect(joined[corr].n).toBe("Alcoba 2");
    const back = ungroupRooms(joined, i);
    expect(back.every((r) => !r.g || r.n === "Sala-comedor")).toBe(true);
  });

  it("snapLine pulls to nearby walls", () => {
    expect(snapLine(3.08, [3.0, 5])).toBe(3.0);
    expect(snapLine(3.47, [3.0, 5])).toBeCloseTo(3.45, 5);
  });
});
