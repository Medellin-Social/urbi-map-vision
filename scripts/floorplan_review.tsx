// Galería local para revisar planos ANTES de subirlos (ver scripts/floorplan_backfill.py --out).
// Pinta cada plano con el MISMO componente de la web (FloorplanSvg, estilo limpio).
// Uso: npx tsx scripts/floorplan_review.tsx planes.json revision.html
import React from "react"; // tsx compila scripts/ con JSX clásico (fuera del tsconfig de la app)
import { readFileSync, writeFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { FloorplanSvg } from "../src/components/FloorplanSvg";
import { readFloorPlan } from "../src/lib/floorplan";

type Row = { id: string; tipo: string | null; area: number | null; hab: number | null; banos: number | null; niveles: number | null };
const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error("uso: floorplan_review.tsx planes.json revision.html");
const data = JSON.parse(readFileSync(src, "utf8")) as { host: string; rows: Row[]; planes: Record<string, unknown> };

const cards = data.rows.map((r, i) => {
  const plan = readFloorPlan({ floorplan: data.planes[r.id] });
  const svg = plan ? renderToStaticMarkup(<FloorplanSvg plan={plan} />) : "<p>sin plano</p>";
  return `<article><header><b>#${i + 1}</b> ${r.tipo ?? "?"} · ${Math.round(r.area ?? 0)} m² · ${r.hab ?? "?"} alc · ${r.banos ?? "?"} baños${r.niveles ? ` · ${r.niveles} niveles` : ""}<small>${r.id}</small></header>${svg}</article>`;
}).join("\n");

writeFileSync(out, `<!doctype html><html lang="es"><meta charset="utf-8"><title>Revisión de planos (${data.rows.length})</title>
<style>
body{font-family:Inter,system-ui,sans-serif;background:#f4f4f2;margin:0;padding:24px;color:#1f1f1f}
h1{font-size:18px;margin:0 0 4px}p.sub{color:#6b6b6b;margin:0 0 20px;font-size:13px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:16px}
article{background:#fff;border:1px solid #e6e6e6;border-radius:12px;padding:12px}
header{font-size:13px;margin-bottom:8px}header small{display:block;color:#9a9a9a;font-size:11px;margin-top:2px}
</style>
<h1>Revisión de planos estimados · ${data.rows.length} listings</h1>
<p class="sub">Base: ${data.host}. Nada de esto está en la base todavía.</p>
<main>${cards}</main></html>`);
console.log(`${out}: ${data.rows.length} planos`);
