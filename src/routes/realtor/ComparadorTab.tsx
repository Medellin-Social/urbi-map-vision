import { useState, useEffect, useRef, useMemo, Fragment } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBarriosComunas, useBarriosPorComuna, useComparar, useBarriosRaw, useListings } from "@/hooks/useBarrios";
import { barrioToOption, type ApiListing, type BarrioOption } from "@/lib/adapters";
import { localMatches } from "@/lib/barrioSearch";
import { Link } from "@tanstack/react-router";
import { track } from "@/lib/tracking";
import { useMisListings, useCrearVista } from "@/hooks/useRealtorDashboard";
import { useComparadorStore } from "@/hooks/useComparadorStore";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { TabInmuebles, ComparisonTable, TableRow, SectionHeader, type ComparadorListing } from "@/routes/comparador";
import type { Neighborhood } from "@/lib/adapters";
import { C, fmtCOP, fmtCOPd, Card } from "./_kit";
import { VistasTabla } from "./-VistasTabla";

type Metric = {
  key: string; label: string; grupo: "negocio" | "zona"; get: (n: Neighborhood) => number | null;
  fmtVal: (v: number) => string; higherBetter: boolean;
};
const km = (v: number) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1)} km`);
const METRICS: Metric[] = [
  // 💰 Negocio (lo que el realtor vende al inversionista)
  { key: "yield", label: "Yield bruto", grupo: "negocio", get: (n) => n.yield ?? null, fmtVal: (v) => `${v.toFixed(1)}%`, higherBetter: true },
  { key: "yieldrm", label: "Yield renta media", grupo: "negocio", get: (n) => n.yield_renta_media_pct ?? null, fmtVal: (v) => `${v.toFixed(1)}%`, higherBetter: true },
  { key: "recupero", label: "Años de recupero", grupo: "negocio", get: (n) => n.anos_recupero ?? null, fmtVal: (v) => `${v.toFixed(0)} años`, higherBetter: false },
  { key: "valanual", label: "Valorización anual", grupo: "negocio", get: (n) => n.valorizacion_api?.var_anual_pct ?? null, fmtVal: (v) => `+${v.toFixed(1)}%`, higherBetter: true },
  { key: "val5", label: "Proyección 5 años", grupo: "negocio", get: (n) => n.valorizacion_api?.proyeccion_5anos_pct ?? null, fmtVal: (v) => `+${v.toFixed(0)}%`, higherBetter: true },
  { key: "liq", label: "Liquidez", grupo: "negocio", get: (n) => n.liquidez_api?.score ?? null, fmtVal: (v) => `${Math.round(v)}/100`, higherBetter: true },
  { key: "yab", label: "Yield Airbnb", grupo: "negocio", get: (n) => n.airbnb_data?.yield_airbnb_real_pct ?? n.airbnb_data?.yield_airbnb_pct ?? null, fmtVal: (v) => `${v.toFixed(1)}%`, higherBetter: true },
  { key: "ocup", label: "Ocupación Airbnb", grupo: "negocio", get: (n) => n.airbnb_data?.ocupacion_pct ?? null, fmtVal: (v) => `${Math.round(v)}%`, higherBetter: true },
  { key: "nomada", label: "Demanda nómada", grupo: "negocio", get: (n) => n.indice_nomada ?? null, fmtVal: (v) => `${Math.round(v)}/100`, higherBetter: true },
  { key: "inv", label: "Meses de inventario", grupo: "negocio", get: (n) => n.mercado_real?.meses_inventario ?? null, fmtVal: (v) => `${v.toFixed(1)} meses`, higherBetter: false },
  { key: "varreal", label: "Variación real (ventas)", grupo: "negocio", get: (n) => n.mercado_real?.var_anual_pct ?? null, fmtVal: (v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`, higherBetter: true },
  // 📍 Precio & zona (público — lo que ya ven todos)
  { key: "precio", label: "Precio / m²", grupo: "zona", get: (n) => n.precio_m2 ?? null, fmtVal: (v) => fmtCOPd(v), higherBetter: false },
  { key: "arr", label: "Arriendo típico", grupo: "zona", get: (n) => n.arriendo ?? null, fmtVal: (v) => fmtCOPd(v), higherBetter: false },
  { key: "avaluo", label: "Avalúo catastral / m²", grupo: "zona", get: (n) => n.catastro_comuna?.avaluo_m2 ?? null, fmtVal: (v) => fmtCOPd(v), higherBetter: false },
  { key: "seg", label: "Seguridad", grupo: "zona", get: (n) => n.seguridad_score ?? null, fmtVal: (v) => `${Math.round(v)}/100`, higherBetter: true },
  { key: "verde", label: "Zonas verdes", grupo: "zona", get: (n) => n.verde_pct ?? null, fmtVal: (v) => `${v.toFixed(1)}%`, higherBetter: true },
  { key: "cafes", label: "Cafés a 500 m", grupo: "zona", get: (n) => n.n_cafes_500m ?? null, fmtVal: (v) => `${Math.round(v)}`, higherBetter: true },
  { key: "cowork", label: "Coworkings a 1 km", grupo: "zona", get: (n) => n.n_coworking_1km ?? null, fmtVal: (v) => `${Math.round(v)}`, higherBetter: true },
  { key: "metro", label: "Dist. al metro", grupo: "zona", get: (n) => n.dist_metro ?? null, fmtVal: km, higherBetter: false },
  { key: "estrato", label: "Estrato", grupo: "zona", get: (n) => n.estrato ?? null, fmtVal: (v) => `${v}`, higherBetter: true },
];
const GRUPOS: { id: "negocio" | "zona"; label: string }[] = [
  { id: "negocio", label: "💰 Rentabilidad & negocio" },
  { id: "zona", label: "📍 Precio & zona" },
];

// Comparación por barrio en la MISMA tabla que "Por listing" (reusa TableRow /
// SectionHeader de comparador.tsx): columna de métrica fija a la izquierda, una
// columna por barrio, resaltado de "mejor valor". Filas = métricas de barrio.
// Misma tabla en celular y escritorio (decisión: se ve mejor que tarjetas por dato);
// en celular se compacta con clases sm: igual que ComparisonTable.
function BarrioComparisonTable({ sel, comp }: {
  sel: { id: number; nombre: string }[];
  comp: Neighborhood[];
}) {
  const n = sel.length;
  const nFor = (id: number) => comp.find((x) => x.id === id) ?? null;

  return (
    <div className="rounded-2xl" style={{ border: "1px solid #E7E2D6", background: "#FFFFFF", boxShadow: "0 18px 40px -16px rgba(17,20,24,.28), 0 3px 10px rgba(17,20,24,.06)" }}>
      <div className="overflow-x-auto rounded-2xl">
        <table className="w-full text-sm sm:min-w-[520px] sm:table-fixed" style={{ background: "#FFFFFF" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #EFEADF" }}>
              <th className="sticky left-0 z-[2] min-w-[104px] py-3 pl-3 pr-2 text-left align-middle sm:w-[210px] sm:min-w-0 sm:pl-4 sm:pr-4" style={{ background: "#FBFAF6", boxShadow: "1px 0 0 0 #EFEADF" }}>
                <div className="text-[13px] font-bold" style={{ color: "#111418" }}>Comparativa</div>
                <div className="mt-0.5 text-[11px]" style={{ color: "#6E726E" }}>{n} barrio{n !== 1 ? "s" : ""}</div>
                <div className="mt-2 inline-flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: "#0A5C36" }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: "#0F8A4F" }} /> Mejor valor
                </div>
              </th>
              {sel.map((s, i) => (
                <th key={s.id} className="w-[120px] px-2 pb-3 pt-3 text-left align-top font-normal sm:w-auto sm:px-3">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: C.cat[i % C.cat.length] }} />
                    <span className="truncate text-[12.5px] font-bold" style={{ color: "#111418" }} title={s.nombre}>{s.nombre}</span>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {GRUPOS.map((g) => {
              // No mostrar vacío (AGENTS.md): oculta métricas sin dato en NINGÚN barrio
              // comparado, y el grupo entero si quedó sin filas.
              const filas = METRICS.filter((m) => m.grupo === g.id)
                .map((m) => ({ m, vals: sel.map((s) => { const nb = nFor(s.id); return nb ? m.get(nb) : null; }) }))
                .filter(({ vals }) => vals.some((v) => v != null));
              if (filas.length === 0) return null;
              return (
                <Fragment key={g.id}>
                  <SectionHeader label={g.label} colSpan={n + 1} />
                  {filas.map(({ m, vals }) => (
                    <TableRow key={m.key} label={m.label} dir={m.higherBetter ? "↑" : "↓"} fmt={m.fmtVal} vals={vals} />
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Pills<T extends string>({ value, onChange, items, tour }: {
  value: T; onChange: (v: T) => void; items: readonly (readonly [T, string])[];
  /** data-tour: el grupo = `tour`, cada botón = `tour-<id>` (tutoriales). */
  tour?: string;
}) {
  return (
    <div data-tour={tour} className="flex w-full gap-1 rounded-xl p-1 sm:inline-flex sm:w-auto sm:self-start" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
      {items.map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)} data-tour={tour ? `${tour}-${id}` : undefined}
          className="min-h-[40px] flex-1 rounded-lg px-3 py-2 text-[13px] font-semibold transition sm:flex-none sm:px-6"
          style={value === id ? { background: C.brand, color: "#fff", boxShadow: "0 3px 10px -2px rgba(15,138,79,.35)" } : { color: C.sub }}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function ComparadorTab() {
  // Si vienen listings seleccionados del mapa (store), abrir directo en Por listing.
  const fromMap = useComparadorStore().listings.length > 0;
  const [modo, setModo] = useState<"barrio" | "listing">(fromMap ? "listing" : "barrio");
  return (
    <div className="flex flex-col gap-5">
      <Pills value={modo} onChange={setModo} items={[["barrio", "Por barrio"], ["listing", "Por listing"]] as const} tour="comp-modo" />
      {modo === "barrio" ? <BarrioCompare /> : <ListingCompare />}
    </div>
  );
}

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");

function BarrioCompare() {
  const [comuna, setComuna] = useState<string | null>(null);
  const [sel, setSel] = useState<{ id: number; nombre: string }[]>([]);
  const [q, setQ] = useState("");
  const { data: comunas } = useBarriosComunas({ soloMapa: true });
  const { data: barrios } = useBarriosPorComuna(comuna);
  const { data: comp } = useComparar(sel.map((s) => s.id));

  // Auto-historial: registra la comparación cuando la selección se estabiliza (2s),
  // deduplicada por firma para no loguear cada barrio que se agrega.
  const crear = useCrearVista();
  const lastSig = useRef("");
  useEffect(() => {
    if (sel.length < 2 || !comp || comp.length < 2) return;
    const sig = [...sel.map((s) => s.id)].sort((a, b) => a - b).join(",");
    if (sig === lastSig.current) return;
    const h = setTimeout(() => {
      lastSig.current = sig;
      crear.mutate({ tipo: "comparador", guardado: false, nombre: sel.map((s) => s.nombre).join(" vs ").slice(0, 120), payload: { modo: "barrio", barrios: sel } });
    }, 2000);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel, comp]);

  const add = (id: number, nombre: string) => {
    if (sel.length >= 4 || sel.some((s) => s.id === id)) return;
    setSel([...sel, { id, nombre }]);
  };
  const remove = (id: number) => setSel(sel.filter((s) => s.id !== id));

  // Fuera polígonos-placeholder que no son barrios reales ("AREA EN DESARROLLO",
  // "AREAS SIN DESARROLLAR", "SIN NOMBRE") — ruido para el realtor.
  const all = (barrios ?? []).filter((b) => !/desarroll|sin nombre/i.test(b.nombre));
  const shown = q.trim() ? all.filter((b) => norm(b.nombre).includes(norm(q))) : all;

  return (
    <div className="flex flex-col gap-5">
      <Card title="Compara barrios (hasta 4)">
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Comuna</span>
            <select className="w-full rounded-xl border bg-white px-3 py-2.5 text-[13px] sm:w-80" style={{ borderColor: C.line, color: C.ink }}
              data-tour="comp-comuna"
              value={comuna ?? ""} onChange={(e) => { setComuna(e.target.value || null); setQ(""); }}>
              <option value="">Elige comuna…</option>
              {(comunas ?? []).map((c) => <option key={c.key} value={c.key}>{c.label} · {c.municipio}</option>)}
            </select>
          </label>

          {comuna && (
            <div className="flex flex-col gap-2">
              <span data-i18n-skip className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>
                Toca los barrios a comparar {sel.length > 0 && `· ${sel.length}/4`}
              </span>
              {all.length > 12 && (
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar barrio…"
                  className="w-full rounded-lg border bg-white px-3 py-2 text-[13px] sm:w-72"
                  style={{ borderColor: C.line, color: C.ink }} />
              )}
              <div className="flex max-h-56 flex-wrap gap-2 overflow-y-auto" data-tour="comp-barrios" data-seleccionados={sel.length}>
                {shown.map((b) => {
                  const i = sel.findIndex((s) => s.id === b.id);
                  const on = i >= 0;
                  const dis = !on && sel.length >= 4;
                  const col = on ? C.cat[i % C.cat.length] : null;
                  return (
                    <button key={b.id} type="button" disabled={dis}
                      onClick={() => (on ? remove(b.id) : add(b.id, b.nombre))}
                      className="inline-flex h-fit items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-semibold transition disabled:cursor-not-allowed"
                      style={on
                        ? { background: col!, color: "#fff", boxShadow: `0 3px 10px -3px ${col}66` }
                        : { background: C.soft, color: C.sub, border: `1px solid ${C.line}`, opacity: dis ? 0.4 : 1 }}>
                      {on && <span className="grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold" style={{ background: "rgba(255,255,255,.3)" }}>{i + 1}</span>}
                      {b.nombre}
                    </button>
                  );
                })}
                {all.length === 0 && (
                  <span className="text-[12px]" style={{ color: C.muted }}>Cargando barrios…</span>
                )}
                {all.length > 0 && shown.length === 0 && (
                  <span className="text-[12px]" style={{ color: C.muted }}>Sin resultados para “{q}”.</span>
                )}
              </div>
            </div>
          )}

          {sel.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t pt-3" style={{ borderColor: C.line }}>
              <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Comparando</span>
              <div className="flex flex-wrap gap-2">
                {sel.map((s, i) => (
                  <span key={s.id} className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-semibold text-white"
                    style={{ background: C.cat[i % C.cat.length] }}>
                    {s.nombre}
                    <button type="button" onClick={() => remove(s.id)} className="opacity-80 transition hover:opacity-100" aria-label={`Quitar ${s.nombre}`}>✕</button>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {sel.length < 2 ? (
        <div className="rounded-2xl px-5 py-10 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
          Agrega al menos 2 barrios para comparar.
        </div>
      ) : comp && comp.length > 0 ? (
        <div className="flex flex-col gap-6">
          <RentaCortaPotCard sel={sel} comp={comp} />
          {/* Misma tabla que "Por listing" (ComparisonTable): columna de métrica fija,
              una columna por barrio, "mejor valor" resaltado. Las métricas son las de
              barrio (yield/seguridad/verde…), no las de inmueble. */}
          <div data-tour="comp-tabla-barrios"><BarrioComparisonTable sel={sel} comp={comp} /></div>
        </div>
      ) : (
        <div className="py-10 text-center text-[13px]" style={{ color: C.muted }}>Cargando comparación…</div>
      )}

      <div data-tour="comp-historial">
      <VistasTabla tipo="comparador" filterModo="barrio" onOpen={(v) => {
        const b = (v.payload as { barrios?: { id: number; nombre: string }[] }).barrios ?? [];
        lastSig.current = [...b.map((x) => x.id)].sort((a, z) => a - z).join(",");
        setSel(b);
      }} />
      </div>
    </div>
  );
}

// Renta corta (Airbnb) según nuevo POT: permitido solo en barrios con suelo de
// alta/media mixtura (Medellín). Grano legal real es por predio — de ahí el caveat.
function RentaCortaPotCard({ sel, comp }: {
  sel: { id: number; nombre: string }[];
  comp: Neighborhood[];
}) {
  const verdict = (apto?: boolean | null) =>
    apto === true ? { txt: "✓ Permitido", col: C.brand }
    : apto === false ? { txt: "✗ No permitido", col: C.bad }
    : { txt: "— Sin dato POT", col: C.muted };
  return (
    <Card title="⚖️ Renta corta / Airbnb — nuevo POT" tour="comp-pot">
      <div className="flex flex-col gap-1.5">
        {sel.map((s, i) => {
          const n = comp.find((x) => x.id === s.id);
          const v = verdict(n?.apto_renta_corta);
          return (
            <div key={s.id} className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: C.cat[i % C.cat.length] }} />
              <span className="flex-1 truncate text-[12.5px]" style={{ color: C.sub }}>{s.nombre}</span>
              <span className="shrink-0 text-[12px] font-semibold tabular-nums" style={{ color: v.col }}>{v.txt}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[11px] leading-relaxed" style={{ color: C.muted }}>
        El POT solo permite renta corta en predios de alta/media mixtura, no en todo el barrio.
        "Permitido" = el barrio tiene zonas aptas; confirma la dirección exacta + RNT + autorización
        de la copropiedad (PH).
      </p>
    </Card>
  );
}

function ListingCompare() {
  // "se pregunta": mis listings vs cualquier listing (este último vía mapa → store).
  const fromMap = useComparadorStore().listings.length > 0;
  const [fuente, setFuente] = useState<"mios" | "cualquiera">(fromMap ? "cualquiera" : "mios");
  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="mb-2 text-[13px]" style={{ color: C.sub }}>¿Qué listings quieres comparar?</p>
        <Pills value={fuente} onChange={setFuente} tour="comp-fuente"
          items={[["mios", "Mis listings"], ["cualquiera", "Cualquier listing"]] as const} />
      </div>
      {fuente === "mios" ? <MisListingsCompare /> : <CualquierListingCompare />}
    </div>
  );
}

// ── "Cualquier listing": elegir AQUÍ (sin mandar al mapa) ──────────────────────
// Antes el vacío decía "Ir al mapa →" y el realtor perdía el hilo. Ahora: busca un
// barrio → tarjetas con "+ Comparar" → se acumulan en una bandeja fija abajo →
// "Comparar (n)". Usa el MISMO store global que el mapa/drawer (lo agregado allá
// aparece acá y viceversa). La tabla (TabInmuebles) re-pide los datos por id.

function CualquierListingCompare() {
  const { listings: sel, addListing, removeListing, isSelected, canAdd, max } = useComparadorStore();
  const [vista, setVista] = useState<"elegir" | "comparar">(() => (sel.length >= 2 ? "comparar" : "elegir"));
  const [barrio, setBarrio] = useState<BarrioOption | null>(null);
  const [op, setOp] = useState<"venta" | "arriendo">("venta");
  const [q, setQ] = useState("");
  const [verLista, setVerLista] = useState(false);
  const { data: barriosRaw } = useBarriosRaw();
  const opciones = useMemo(() => (barriosRaw ?? []).map(barrioToOption), [barriosRaw]);
  const sugerencias = q.trim().length >= 2 ? localMatches(opciones, q, 6) : [];
  const { data: resp, isFetching } = useListings(barrio?.id ?? null, 30, 0, op);
  const resultados = resp?.listings ?? [];

  // Con <2 no hay qué comparar → de vuelta a elegir (p.ej. tras quitar uno).
  useEffect(() => { if (sel.length < 2 && vista === "comparar") setVista("elegir"); }, [sel.length, vista]);

  const toggle = (l: ApiListing) => {
    if (isSelected(l.id)) removeListing(l.id);
    else if (canAdd) addListing(l);
  };

  if (vista === "comparar") {
    return (
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => setVista("elegir")}
          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 self-start rounded-xl px-4 text-[13px] font-semibold"
          style={{ background: C.card, color: C.brand, border: `1px solid ${C.line}` }}>
          + Agregar más inmuebles
        </button>
        <div data-tour="comp-tabla-listings"><TabInmuebles /></div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 pb-24 sm:pb-0">
      {/* Camino principal: el MAPA, con paso guiado al llegar (?comparar=1). */}
      <Link
        to="/map"
        search={{ comparar: 1 } as never}
        data-testid="comp-ir-mapa"
        data-tour="comp-ir-mapa"
        onClick={() => track("comparar_ir_mapa", { metadata: { seleccionados: sel.length } })}
        className="flex items-center gap-3 rounded-2xl p-4 text-left transition active:scale-[0.99]"
        style={{ background: C.brand, color: "#fff", boxShadow: "0 10px 24px -12px rgba(15,138,79,.7)" }}
      >
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[20px]" style={{ background: "rgba(255,255,255,.18)" }} aria-hidden>🗺️</span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-bold">Elegir en el mapa</span>
          <span className="block text-[12.5px] leading-snug text-white/85">Te preguntamos venta o arriendo y el barrio, y te dejamos ahí con «+ Comparar» en cada inmueble.</span>
        </span>
        <span className="shrink-0 text-[18px]" aria-hidden>→</span>
      </Link>

      {/* Alternativa: buscar en una lista aquí mismo. */}
      {!verLista && !barrio ? (
        <button type="button" onClick={() => setVerLista(true)} data-testid="comp-ver-lista" data-tour="comp-ver-lista"
          className="flex min-h-[52px] items-center justify-between rounded-2xl px-4 text-left"
          style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
          <span>
            <span className="block text-[14px] font-semibold">O buscar en una lista aquí</span>
            <span className="block text-[12px]" style={{ color: C.muted }}>Sin salir del dashboard</span>
          </span>
          <span className="text-[16px]" style={{ color: C.muted }} aria-hidden>⌄</span>
        </button>
      ) : (
      <Card title="1. ¿En qué barrio buscas?" tour="comp-buscar">
        <div className="flex flex-col gap-3">
          {barrio ? (
            <div className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold" style={{ color: C.ink }}>{barrio.nombre}</div>
                <div className="truncate text-[11.5px]" style={{ color: C.muted }}>{[barrio.comuna, barrio.municipio].filter(Boolean).join(" · ")}</div>
              </div>
              <button type="button" onClick={() => { setBarrio(null); setQ(""); }}
                className="min-h-[40px] shrink-0 rounded-lg px-3 text-[12.5px] font-semibold" style={{ color: C.brand }}>
                Cambiar
              </button>
            </div>
          ) : (
            <div className="relative">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe un barrio (ej. Laureles)" autoComplete="off"
                className="w-full rounded-xl border bg-white px-3 py-3 text-[15px] sm:text-[13px]" style={{ borderColor: C.line, color: C.ink }}
                aria-label="Buscar barrio" data-testid="comp-buscar-barrio" />
              {sugerencias.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl bg-white shadow-lg" style={{ border: `1px solid ${C.line}` }}>
                  {sugerencias.map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => { setBarrio(s); setQ(""); }}
                        className="flex min-h-[48px] w-full flex-col justify-center px-3 py-2 text-left hover:bg-[#F3F0E8]">
                        <span className="text-[14px] font-semibold" style={{ color: C.ink }}>{s.label}</span>
                        <span className="text-[11.5px]" style={{ color: C.muted }}>{[s.comuna, s.municipio].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <Pills value={op} onChange={setOp} items={[["venta", "Venta"], ["arriendo", "Arriendo"]] as const} />
        </div>
      </Card>
      )}

      {barrio && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-baseline justify-between px-1">
            <span className="text-[13px] font-semibold" style={{ color: C.ink }}>2. Toca «+ Comparar» en los que quieras</span>
            {!isFetching && <span className="text-[11.5px]" style={{ color: C.muted }}>{resultados.length} inmuebles</span>}
          </div>
          {isFetching && resultados.length === 0 && (
            <div className="py-8 text-center text-[13px]" style={{ color: C.muted }}>Buscando inmuebles…</div>
          )}
          {!isFetching && resultados.length === 0 && (
            <div className="rounded-2xl px-5 py-8 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
              No hay inmuebles en {op} en {barrio.nombre}. Prueba {op === "venta" ? "Arriendo" : "Venta"} u otro barrio.
            </div>
          )}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2" data-tour="comp-resultados">
            {resultados.map((l) => (
              <PickCard key={l.id} l={l} on={isSelected(l.id)} lleno={!canAdd} onToggle={() => toggle(l)} />
            ))}
          </div>
        </div>
      )}


      {/* Bandeja de selección: fija abajo en celular (sobre la barra de secciones). */}
      {sel.length > 0 && (
        <div
          data-testid="comp-bandeja"
          data-tour="comp-bandeja"
          data-seleccionados={sel.length}
          className="fixed inset-x-3 z-30 rounded-2xl p-2.5 shadow-2xl sm:sticky sm:inset-x-auto sm:bottom-4"
          style={{ bottom: "calc(74px + env(safe-area-inset-bottom))", background: "#111418" }}
        >
          <div className="flex items-center gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto" style={{ scrollbarWidth: "none" }}>
              {sel.map((l) => (
                <button key={l.id} type="button" onClick={() => removeListing(l.id)} aria-label="Quitar de la comparación"
                  className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg" style={{ border: "1.5px solid rgba(255,255,255,.3)" }}>
                  {l.foto_principal
                    ? <img src={l.foto_principal} alt="" className="h-full w-full object-cover" />
                    : <span className="grid h-full w-full place-items-center text-[12px]" style={{ background: C.brand }}>🏠</span>}
                  <span className="absolute right-0 top-0 grid h-4 w-4 place-items-center rounded-bl-md text-[10px] font-bold text-white" style={{ background: "rgba(0,0,0,.55)" }}>×</span>
                </button>
              ))}
            </div>
            <button type="button" disabled={sel.length < 2} onClick={() => setVista("comparar")} data-testid="comp-comparar" data-tour="comp-comparar"
              className="min-h-[44px] shrink-0 rounded-xl px-4 text-[14px] font-bold text-white transition disabled:opacity-60"
              style={{ background: C.brand }}>
              {sel.length < 2 ? `Agrega ${2 - sel.length} más` : `Comparar (${sel.length})`}
            </button>
          </div>
          <div className="mt-1 px-0.5 text-[10.5px]" style={{ color: "rgba(255,255,255,.6)" }}>
            {sel.length}/{max} · toca una foto para quitarla
          </div>
        </div>
      )}
    </div>
  );
}

function PickCard({ l, on, lleno, onToggle }: { l: ApiListing; on: boolean; lleno: boolean; onToggle: () => void }) {
  const datos = [
    l.habitaciones ? `${l.habitaciones} hab` : null,
    l.banos ? `${l.banos} baños` : null,
    l.area_m2 ? `${Math.round(l.area_m2)} m²` : null,
  ].filter(Boolean).join(" · ");
  return (
    <div className="flex gap-3 rounded-2xl p-2.5" data-testid="comp-pick-card"
      style={{ background: C.card, border: `1.5px solid ${on ? C.brand : C.line}`, boxShadow: on ? "0 6px 16px -8px rgba(15,138,79,.45)" : "none" }}>
      <div className="h-[84px] w-[96px] shrink-0 overflow-hidden rounded-xl" style={{ background: C.soft }}>
        {l.foto_principal
          ? <img src={l.foto_principal} alt="" loading="lazy" className="h-full w-full object-cover" />
          : <div className="grid h-full w-full place-items-center text-xl">🏠</div>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="truncate text-[15px] font-bold tabular-nums" style={{ color: C.ink }}>
          {l.precio_cop ? fmtCOP(l.precio_cop) : "Precio a consultar"}{l.tipo_operacion === "arriendo" ? "/mes" : ""}
        </div>
        <div className="truncate text-[12px] capitalize" style={{ color: C.sub }}>{l.tipo_inmueble ?? "Inmueble"}{datos ? ` · ${datos}` : ""}</div>
        <div className="truncate text-[11.5px]" style={{ color: C.muted }}>{l.barrio_display ?? l.barrio_nombre ?? ""}</div>
        <button type="button" onClick={onToggle} disabled={!on && lleno}
          className="mt-auto min-h-[40px] rounded-xl px-3 text-[13px] font-bold transition disabled:opacity-50"
          style={on ? { background: "#E7F4EC", color: "#0A5C36", border: `1px solid ${C.brand}` } : { background: C.brand, color: "#fff" }}>
          {on ? "✓ Agregado" : lleno ? "Máximo alcanzado" : "+ Comparar"}
        </button>
      </div>
    </div>
  );
}

function MisListingsCompare() {
  const { data: all = [], isLoading } = useMisListings();
  // Solo publicados: son los que viven en staging y por tanto tienen las métricas
  // enriquecidas (yield/seguridad/%mediana). Un borrador/pausado no está en el mapa.
  const listings = all.filter((l) => l.estado === "publicado");
  const [selIds, setSelIds] = useState<string[]>([]);
  const toggle = (id: string) =>
    setSelIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 5 ? prev : [...prev, id]);
  const sel = listings.filter((l) => selIds.includes(l.id));

  // Misma tabla enriquecida que "Cualquier listing": el backend resuelve los UUID
  // propios por url (= id del listing). Sin Ver/Quitar — el id es hash del url, no abre
  // /listing/$id, y la selección se maneja arriba con las tarjetas.
  const { data: enriched = [], isFetching } = useQuery<ComparadorListing[]>({
    queryKey: ["mis-listings-comparar", selIds],
    queryFn: () => apiFetch(API_ENDPOINTS.comparadorListings(selIds.join(","))),
    enabled: selIds.length >= 2,
    staleTime: 120_000,
    placeholderData: (p) => p,
  });
  // Mismo orden que las tarjetas (por selección): el backend devuelve en orden
  // arbitrario; para un propio, su `url` === el UUID seleccionado.
  const ordered = selIds.map((id) => enriched.find((e) => e.url === id)).filter(Boolean) as ComparadorListing[];

  // Auto-historial: registra la comparación de listings cuando se estabiliza (2s).
  const crear = useCrearVista();
  const lastSig = useRef("");
  useEffect(() => {
    if (selIds.length < 2 || ordered.length < 2) return;
    const sig = [...selIds].sort().join(",");
    if (sig === lastSig.current) return;
    const h = setTimeout(() => {
      lastSig.current = sig;
      crear.mutate({ tipo: "comparador", guardado: false, nombre: sel.map((l) => l.titulo).join(" vs ").slice(0, 120), payload: { modo: "listing", ids: selIds } });
    }, 2000);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selIds, ordered.length]);

  if (isLoading) return <div className="py-10 text-center text-[13px]" style={{ color: C.muted }}>Cargando tus listings…</div>;
  if (listings.length === 0)
    return (
      <div className="rounded-2xl px-5 py-10 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
        Aún no tienes listings publicados para comparar.
      </div>
    );

  return (
    <div className="flex flex-col gap-5">
      <Card title={`Elige tus listings (2 a 5)${sel.length > 0 ? ` · ${sel.length}/5` : ""}`}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {listings.map((l) => {
            const i = sel.findIndex((s) => s.id === l.id);
            const on = i >= 0;
            const dis = !on && selIds.length >= 5;
            const col = on ? C.cat[i % C.cat.length] : null;
            return (
              <button key={l.id} type="button" onClick={() => toggle(l.id)} disabled={dis}
                className="relative flex items-center gap-2.5 rounded-xl p-2 text-left transition disabled:cursor-not-allowed"
                style={{
                  background: C.card,
                  border: `1.5px solid ${on ? col! : C.line}`,
                  opacity: dis ? 0.45 : 1,
                  boxShadow: on ? `0 6px 16px -8px ${col}66` : "0 1px 2px rgba(17,20,24,.05)",
                }}
                title={l.titulo}>
                <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" style={{ background: C.soft }}>
                  {l.cover_url
                    ? <img src={l.cover_url} alt="" className="h-full w-full object-cover" />
                    : <div className="grid h-full w-full place-items-center text-base">🏠</div>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-semibold leading-tight" style={{ color: C.ink }}>{l.titulo}</div>
                  <div className="mt-0.5 truncate text-[11px] font-semibold tabular-nums" style={{ color: on ? col! : C.sub }}>
                    {fmtCOP(l.precio)}{l.operacion === "arriendo" ? "/mes" : ""}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[10.5px]" style={{ color: C.muted }}>
                    <span className="shrink-0 rounded px-1 py-px text-[9px] font-bold uppercase tracking-wide" style={{ background: C.soft, color: C.sub }}>
                      {l.operacion === "arriendo" ? "Arriendo" : "Venta"}
                    </span>
                    <span className="truncate">{l.barrio}</span>
                  </div>
                </div>
                {on && (
                  <span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: col!, boxShadow: "0 1px 3px rgba(0,0,0,.25)" }}>
                    {i + 1}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      {sel.length < 2 ? (
        <div className="rounded-2xl px-5 py-10 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
          Selecciona al menos 2 de tus listings para comparar.
        </div>
      ) : ordered.length >= 2 ? (
        <ComparisonTable listings={ordered} />
      ) : isFetching ? (
        <div className="py-10 text-center text-[13px]" style={{ color: C.muted }}>Cargando comparación…</div>
      ) : (
        <div className="rounded-2xl px-5 py-10 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
          Estos listings aún no aparecen en el mapa para comparar. Espera unos minutos tras publicar e inténtalo de nuevo.
        </div>
      )}

      <VistasTabla tipo="comparador" filterModo="listing" onOpen={(v) => {
        const ids = (v.payload as { ids?: string[] }).ids ?? [];
        lastSig.current = [...ids].sort().join(",");
        setSelIds(ids);
      }} />
    </div>
  );
}
