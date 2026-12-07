// Genera planos con el MISMO generador del front (src/lib/floorplan.ts).
// stdin:  [{ id, tipo, area, hab, banos, niveles }]
// stdout: { "<id>": FloorPlan (con auto: true) }
// Lo usa scripts/floorplan_backfill.py; no toca la DB.
import { seedFromListing } from "../src/lib/floorplan";

const chunks: Buffer[] = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  const rows = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
    id: string; tipo: string | null; area: number | null; hab: number | null; banos: number | null; niveles: number | null;
  }[];
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    const plan = seedFromListing(r.area, r.hab, r.banos, { tipo: r.tipo ?? "", niveles: r.niveles });
    out[r.id] = { ...plan, auto: true };
  }
  process.stdout.write(JSON.stringify(out));
});
