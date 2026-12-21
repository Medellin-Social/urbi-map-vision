import { describe, expect, it } from "vitest";
import { seedFromListing, type FloorPlan } from "@/lib/floorplan";
import { buildScene3D, planSpots, roomKeys, spotRooms } from "@/lib/floorplan3d";
import { planOpenings } from "@/components/FloorplanSvg";

const seeds: [number, number, number, string][] = [[70, 2, 2, "apartamento"], [45, 1, 1, "apartaestudio"], [180, 4, 3, "casa"], [260, 4, 4, "apartamento"]];

describe("buildScene3D", () => {
  it.each(seeds)("levanta el plano estimado de %i m² · %i hab · %i baños (%s)", (area, hab, banos, tipo) => {
    const plan = seedFromListing(area, hab, banos, { tipo });
    plan.levels.forEach((lv, li) => {
      const s = buildScene3D(plan, li);
      expect(s.boxes.length).toBeGreaterThan(lv.rooms.length * 2);
      expect(s.boxes.some((b) => b.m === "ext")).toBe(true);
      for (const b of s.boxes) {
        expect(Number.isFinite(b.x + b.y + b.z + b.w + b.h + b.d)).toBe(true);
        expect(b.w).toBeGreaterThan(0); expect(b.h).toBeGreaterThan(0); expect(b.d).toBeGreaterThan(0);
        // nada se sale de la huella (con el margen de la losa y los muros)
        expect(b.x).toBeGreaterThanOrEqual(s.minX - 0.35); expect(b.x + b.w).toBeLessThanOrEqual(s.maxX + 0.35);
        expect(b.z).toBeGreaterThanOrEqual(s.minZ - 0.35); expect(b.z + b.d).toBeLessThanOrEqual(s.maxZ + 0.35);
        expect(b.y + b.h).toBeLessThanOrEqual(s.alt + 0.01);
      }
      // orientación: la planta baja marca la entrada por fuera de la fachada; los rótulos no chocan en clave
      const entradas = s.marks.filter((m) => m.kind === "entry");
      if (li === 0) {
        expect(entradas.length).toBe(1);
        const e = entradas[0];
        expect(lv.rooms.some((r) => e.x > r.x && e.x < r.x + r.w && e.z > r.y && e.z < r.y + r.h && r.t !== "garden")).toBe(false);
      }
      expect(new Set(s.marks.map((m) => m.key)).size).toBe(s.marks.length);
      expect(s.spots.length).toBe(spotRooms(lv.rooms).length);
      expect(new Set(s.spots.map((p) => p.key)).size).toBe(s.spots.length);
    });
  });

  it("deja libre el paso de cada puerta y apertura (ningún muro macizo a la altura de una persona)", () => {
    const plan = seedFromListing(70, 2, 2, { tipo: "apartamento" });
    const rooms = plan.levels[0].rooms;
    const s = buildScene3D(plan, 0);
    const walls = s.boxes.filter((b) => b.m === "wall" || b.m === "ext");
    const ops = planOpenings(rooms, plan.W, plan.H);
    expect(ops.length).toBeGreaterThan(0);
    for (const op of ops) {
      const c = (op.from + op.to) / 2;
      const [px, pz] = op.o === "v" ? [op.at, c] : [c, op.at];
      const blocked = walls.some((b) => px > b.x && px < b.x + b.w && pz > b.z && pz < b.z + b.d && b.y < 1.0 && b.y + b.h > 1.0);
      expect(blocked, `vano ${op.k} en ${op.o}@${op.at}`).toBe(false);
    }
  });

  it("las claves de espacio son estables y únicas aunque se repita el nombre", () => {
    const rooms = [
      { t: "alc", n: "Alcoba", x: 0, y: 0, w: 3, h: 3 }, { t: "alc", n: "Alcoba", x: 3, y: 0, w: 3, h: 3 },
      { t: "wet", n: "Baño principal", x: 6, y: 0, w: 2, h: 3 },
    ] as FloorPlan["levels"][0]["rooms"];
    expect(roomKeys(rooms)).toEqual(["alcoba", "alcoba-2", "bano-principal"]);
  });

  it("los muebles quedan dentro de su cuarto", () => {
    const plan = seedFromListing(120, 3, 2, { tipo: "apartamento" });
    const rooms = plan.levels[0].rooms;
    const s = buildScene3D(plan, 0);
    const furniture = s.boxes.filter((b) => !["slab", "floor", "tile", "deck", "wall", "ext", "glass", "frame"].includes(b.m));
    expect(furniture.length).toBeGreaterThan(5);
    for (const f of furniture) {
      const inside = rooms.some((r) => f.x >= r.x - 0.03 && f.x + f.w <= r.x + r.w + 0.03 && f.z >= r.y - 0.03 && f.z + f.d <= r.y + r.h + 0.03);
      expect(inside, `${f.m} en ${f.x},${f.z}`).toBe(true);
    }
  });

  it("los espacios de pisos distintos no comparten clave", () => {
    const room = (n: string) => ({ t: "wet" as const, n, x: 0, y: 0, w: 2, h: 2 });
    const plan = { W: 6, H: 6, ext: 0, levels: [{ n: "Primer piso", rooms: [room("Baño")] }, { n: "Segundo piso", rooms: [room("Baño")] }] } as unknown as FloorPlan;
    expect(planSpots(plan).map((s) => s.key)).toEqual(["bano", "p2--bano"]);
    expect(buildScene3D(plan, 1).spots[0].key).toBe("p2--bano");
  });

  it("nombres repetidos o parecidos nunca comparten clave", () => {
    const room = (n: string) => ({ t: "wet" as const, n, x: 0, y: 0, w: 2, h: 2 });
    const ks = roomKeys(["Baño", "Baño", "Baño 2", "P2 Baño"].map(room) as never);
    expect(new Set(ks).size).toBe(4);
    expect(ks.slice(0, 2)).toEqual(["bano", "bano-2"]);
    expect(ks.every((k) => /^[a-z0-9-]+$/.test(k) && !k.includes("--"))).toBe(true);
  });

  it("un espacio llamado Exterior o Plan no toma el id de una vista de cámara", () => {
    const room = (n: string) => ({ t: "social" as const, n, x: 0, y: 0, w: 2, h: 2 });
    expect(roomKeys(["Exterior", "Plan"].map(room) as never)).toEqual(["exterior-2", "plan-2"]);
  });
});
