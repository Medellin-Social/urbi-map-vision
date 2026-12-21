// Preview dev-only del editor de planta — sin login ni backend. Borrable.
// Abrir en: /dev/floorplan (solo con `npm run dev`).
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { FloorplanEditorModal } from "@/components/FloorplanEditor";
import { FloorplanViewer, FloorplanSvg } from "@/components/FloorplanSvg";
import { seedFromListing, type FloorPlan } from "@/lib/floorplan";
import { Floorplan3D, type Tour3DMedia } from "@/components/Floorplan3D";
import { roomKeys } from "@/lib/floorplan3d";
import { useQueryClient } from "@tanstack/react-query";
import { ListingPopup } from "@/components/listing-popup/ListingPopup";
import type { ApiListing } from "@/lib/adapters";

// Medios de prueba para la vista 3D: ?media=<url base> con sala.mp4/.jpg, cocina.*, balcon.*
function devMedia(plan: FloorPlan): Tour3DMedia {
  const base = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("media");
  if (!base) return {};
  const rooms = plan.levels[0]?.rooms ?? [];
  const keys = roomKeys(rooms);
  const out: Tour3DMedia = {};
  const set = (i: number, f: string) => { if (i >= 0) out[keys[i]] = { video: `${base}/${f}.mp4`, poster: `${base}/${f}.jpg`, foto: `${base}/${f}.jpg` }; };
  set(rooms.findIndex((r) => r.t === "social"), "sala");
  set(rooms.findIndex((r) => r.t === "serv" && /cocin/i.test(r.n)), "cocina");
  set(rooms.findIndex((r) => r.t === "garden"), "balcon");
  return out;
}

export const Route = createFileRoute("/dev/floorplan")({ component: DevFloorplan });

// Pop-up REAL del mapa con un listing de mentira: el detalle se siembra en el caché de
// react-query (misma key que usa el pop-up) → no pega a la API.
const PREVIEW_ID = -999001;
function PopupPreview({ plan, foto, area, beds, baths, tipo, onClose }: {
  plan: FloorPlan; foto?: string; area: number; beds: number; baths: number; tipo: string; onClose: () => void;
}) {
  const qc = useQueryClient();
  const listing = {
    id: PREVIEW_ID, tipo_operacion: "venta", tipo_inmueble: tipo, precio_cop: 480_000_000, area_m2: area,
    habitaciones: beds, banos: baths, barrio_nombre: "PERPETUO SOCORRO", municipio: "MEDELLIN", fuente: "propio",
  } as unknown as ApiListing;
  useState(() => qc.setQueryData(["listing-drawer", PREVIEW_ID], {   // una vez, antes de montar el pop-up
    ...listing, barrio_display: "Perpetuo Socorro", municipio_display: "Medellín", fotos: [],
    caracteristicas: { floorplan: { ...plan, auto: true }, plano_url: foto, mostrar_plano: true },
  }));
  return <ListingPopup listing={listing} onClose={onClose} onViewMore={onClose} />;
}

const PRESETS = [
  { l: "Apto 60 m² · 2 alc · 1 baño", a: 60, b: 2, ba: 1, t: "apartamento", n: 1 },
  { l: "Apto 93 m² · 3 alc · 3 baños", a: 93, b: 3, ba: 3, t: "apartamento", n: 1 },
  { l: "Casa 93 m² · 1 nivel", a: 93, b: 3, ba: 3, t: "casa", n: 1 },
  { l: "Casa 155 m² · 2 niveles", a: 155, b: 3, ba: 4, t: "casa", n: 2 },
  { l: "Casa 220 m² · 4 alc · 2 niveles", a: 220, b: 4, ba: 5, t: "casa", n: 2 },
  { l: "Oficina 80 m²", a: 80, b: 0, ba: 1, t: "oficina", n: 1 },
];

function DevFloorplan() {
  const [area, setArea] = useState(155);
  const [beds, setBeds] = useState(3);
  const [baths, setBaths] = useState(4);
  const [tipo, setTipo] = useState("casa");
  const [niveles, setNiveles] = useState(2);
  const [plan, setPlan] = useState<FloorPlan>(() => seedFromListing(155, 3, 4, { tipo: "casa", niveles: 2 }));
  const [edit, setEdit] = useState(false);
  const [popup, setPopup] = useState<"dibujo" | "foto" | null>(null);

  if (!import.meta.env.DEV) return <div className="p-8 text-sm">Solo disponible en desarrollo.</div>;

  const gen = (a = area, b = beds, ba = baths, t = tipo, n = niveles) => setPlan(seedFromListing(a, b, ba, { tipo: t, niveles: n }));
  const inp = "border border-border rounded-lg px-2 py-1.5 w-24 bg-surface";
  const btn = "rounded-lg px-3 py-2 text-sm font-semibold text-white";
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Preview · generador de planos <span className="text-xs font-normal text-muted-foreground">(dev)</span></h1>
        <p className="mt-1 text-sm text-muted-foreground">Cambia los datos de la ficha y dale <b>Generar plano</b>. Luego <b>Editar planta</b> para mover/redimensionar/agregar cuartos.</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {PRESETS.map((p) => (
          <button key={p.l} onClick={() => { setArea(p.a); setBeds(p.b); setBaths(p.ba); setTipo(p.t); setNiveles(p.n); gen(p.a, p.b, p.ba, p.t, p.n); }}
                  className="rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted/40">{p.l}</button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-muted-foreground">Tipo<br />
          <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={`${inp} w-36`}>
            {["apartamento", "casa", "finca", "oficina", "local"].map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="text-xs font-medium text-muted-foreground">Área m²<br /><input type="number" value={area} onChange={(e) => setArea(+e.target.value)} className={inp} /></label>
        <label className="text-xs font-medium text-muted-foreground">Alcobas<br /><input type="number" value={beds} onChange={(e) => setBeds(+e.target.value)} className={inp} /></label>
        <label className="text-xs font-medium text-muted-foreground">Baños<br /><input type="number" value={baths} onChange={(e) => setBaths(+e.target.value)} className={inp} /></label>
        <label className="text-xs font-medium text-muted-foreground">Niveles<br /><input type="number" min={1} max={3} value={niveles} onChange={(e) => setNiveles(+e.target.value)} className={inp} /></label>
        <button onClick={() => gen()} className={`${btn} bg-slate-600`}>Generar plano</button>
        <button onClick={() => setEdit(true)} className={`${btn} bg-emerald-600`}>Editar planta</button>
        <button onClick={() => setPopup("dibujo")} className={`${btn} bg-amber-600`} data-testid="ver-popup">Ver pop-up del mapa</button>
        <button onClick={() => setPopup("foto")} className={`${btn} bg-amber-600`} data-testid="ver-popup-foto">Pop-up con foto</button>
      </div>

      <div className="space-y-6">
        <div>
          <h2 className="mb-2 text-sm font-semibold">Planta generada</h2>
          <div className="rounded-xl border border-border bg-white p-3"><FloorplanSvg plan={plan} /></div>
        </div>
        <div className="max-w-md">
          <h2 className="mb-2 text-sm font-semibold">Como se ve en el listing público</h2>
          <FloorplanViewer c={{ floorplan: plan }} />
        </div>
        <div className="max-w-3xl">
          <h2 className="mb-2 text-sm font-semibold">Vista 3D (agencias con patrocinio de comuna)</h2>
          <Floorplan3D plan={plan} media={devMedia(plan)} onAgendar={() => {}}
                       info={{ titulo: "Apartamento en Provenza", zona: "Provenza · El Poblado", hab: 2, banos: 2, area: 70, precio: "COP 1.900 M" }} />
        </div>
      </div>

      {edit && <FloorplanEditorModal initial={plan} area={area} onSave={setPlan} onClose={() => setEdit(false)} />}
      {popup && <PopupPreview plan={plan} foto={popup === "foto" ? "https://placehold.co/900x700/png?text=Plano" : undefined} area={area} beds={beds} baths={baths} tipo={tipo} onClose={() => setPopup(null)} />}
    </div>
  );
}
