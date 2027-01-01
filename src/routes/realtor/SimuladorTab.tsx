import { useEffect, useMemo, useRef, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, ResponsiveContainer,
} from "recharts";
import { Link } from "@tanstack/react-router";
import { useBarriosComunas, useBarriosPorComuna } from "@/hooks/useBarrios";
import type { SimulacionRequest, SimulacionResponse, FlujoCajaDesglose } from "@/hooks/useCalculadora";
import { useListingSimuladorData } from "@/hooks/useCalculadora";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { C, fmtCOP, fmtCOPd, Card, Segmented, InfoDot } from "./_kit";
import { useCrearVista, useMisListings } from "@/hooks/useRealtorDashboard";
import { VistasTabla } from "./-VistasTabla";
import { modelar, type Supuestos } from "./-simFinanzas";
import { InmueblesCumplen } from "./-SimInmuebles";

// Simulador de inversión (realtor). Se recalcula solo al mover cualquier valor: pide
// las 3 modalidades en paralelo con los MISMOS costos (cambiar de modalidad es
// instantáneo y la comparación cuadra). La API da ingreso, costos y valorización del
// barrio; crédito, TIR y proyección se modelan en el cliente (-simFinanzas.ts).

const PRESETS = [200, 350, 500, 800, 1200];
type Modalidad = "airbnb" | "renta_media" | "renta_larga";
const MODS: { v: Modalidad; label: string; corto: string }[] = [
  { v: "airbnb", label: "Airbnb", corto: "Airbnb" },
  { v: "renta_media", label: "Renta media (amoblado, meses)", corto: "Renta media" },
  { v: "renta_larga", label: "Renta larga", corto: "Renta larga" },
];
// Defaults de costos por modalidad (los mismos que usa la API si no se envían).
const VAC: Record<Modalidad, number> = { airbnb: 25, renta_media: 15, renta_larga: 5 };
const MANT: Record<Modalidad, number> = { airbnb: 1.5, renta_media: 1, renta_larga: 1 };

// Vacancia que el backend aplicó de verdad (0% cuando el ingreso es real de Airbnb).
const vacAplicada = (r: SimulacionResponse | undefined, fallback: number) => {
  const f = r?.flujo_caja_desglose;
  return f && f.ingreso_bruto > 0 ? Math.round((-f.vacancia / f.ingreso_bruto) * 100) : fallback;
};

type Costos = {
  // predialAnual: null = lo estima el backend con el catastro y la tarifa oficial de Medellín.
  admin: number; vacancia: number | null; mant: number | null; seguro: number; predialAnual: number | null;
  fee: number; retencion: boolean;
};
const COSTOS0: Costos = { admin: 0, vacancia: null, mant: null, seguro: 0.3, predialAnual: null, fee: 15, retencion: false };
const SUP0: Omit<Supuestos, "valorizacionPct" | "horizonte"> & { valorizacionPct: number | null } = {
  conCredito: false, cuotaInicialPct: 30, tasaEA: 13, plazoAnos: 15,
  gastosCompraPct: 2.5, comisionVentaPct: 3, alzaArriendoPct: 4, valorizacionPct: null,
};

function useDebounced<T>(v: T, ms = 450): T {
  const [d, setD] = useState(v);
  useEffect(() => { const h = setTimeout(() => setD(v), ms); return () => clearTimeout(h); }, [v, ms]);
  return d;
}

const pct = (v: number | null | undefined, d = 1) => (v == null || !isFinite(v) ? "Sin dato" : `${v.toFixed(d)}%`);
// Plata con signo: "−$740.000", no "$-740.000".
const cop = (v: number) => (v < 0 ? `−${fmtCOPd(-v)}` : fmtCOPd(v));
const copC = (v: number) => (v < 0 ? `−${fmtCOP(-v)}` : fmtCOP(v));
// barrios_mercado.estado_precio: precio de venta vs lo que justifica el arriendo del barrio.
const ESTADO_PRECIO: Record<string, string> = { SOBRE: "Caro frente al arriendo", BAJO: "Barato frente al arriendo", NORMAL: "En línea con el arriendo" };
const lbl = "text-[11px] font-semibold uppercase tracking-wide";

function Num({ label, value, onChange, suffix, step = 0.1, placeholder, hint }: {
  label: string; value: number | null; onChange: (v: number | null) => void; suffix?: string; step?: number; placeholder?: string; hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] font-semibold" style={{ color: C.sub }}>{label}</span>
      <span className="flex items-center rounded-xl border bg-white px-3" style={{ borderColor: C.line }}>
        <input type="number" inputMode="decimal" step={step} value={value ?? ""} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
          className="min-h-[40px] w-full bg-transparent text-[14px] outline-none tabular-nums" style={{ color: C.ink }} />
        {suffix && <span className="shrink-0 text-[12px]" style={{ color: C.muted }}>{suffix}</span>}
      </span>
      {hint && <span className="text-[10.5px] leading-snug" style={{ color: C.muted }}>{hint}</span>}
    </label>
  );
}

function Kpi({ label, value, sub, tone, info }: { label: string; value: string; sub?: string; tone?: "good" | "bad"; info?: React.ReactNode }) {
  return (
    <div className="flex flex-col justify-center rounded-2xl px-4 py-3.5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}><span>{label}</span>{info && <InfoDot text={info} />}</div>
      <div className="mt-1 text-[22px] font-bold leading-none tabular-nums" style={{ color: C.ink }}>
        {tone && <span className="mr-1 text-[12px]" style={{ color: tone === "good" ? C.good : C.bad }}>{tone === "good" ? "▲" : "▼"}</span>}
        {value}
      </div>
      {sub && <div className="mt-1 text-[11px] leading-snug" style={{ color: C.sub }}>{sub}</div>}
    </div>
  );
}

// ── Flujo de caja mensual: del ingreso bruto a lo que queda en el bolsillo ──
function FlujoCaja({ f, cuota, flujo }: { f: FlujoCajaDesglose; cuota: number; flujo: number }) {
  const base = Math.max(f.ingreso_bruto, 1);
  const outs: [string, number | null | undefined][] = [
    ["Vacancia (meses vacíos)", f.vacancia], ["Comisión plataforma", f.fee_plataforma], ["Retención en la fuente", f.retencion],
    ["Administración", f.administracion], ["Mantenimiento", f.mantenimiento], ["Seguro", f.seguro], ["Predial", f.predial],
  ];
  const Row = ({ label, amount, kind }: { label: string; amount: number; kind: "in" | "out" | "net" }) => (
    <div className="flex items-center gap-3" title={`${label}: ${fmtCOPd(Math.abs(amount))}/mes`}>
      <div className="w-[118px] shrink-0 text-[11.5px] leading-tight sm:w-36" style={{ color: kind === "net" ? C.ink : C.sub, fontWeight: kind === "net" ? 700 : 400 }}>{label}</div>
      <div className="h-4 flex-1 overflow-hidden rounded-[4px]" style={{ background: C.soft }}>
        <div className="h-full rounded-[4px]" style={{ width: `${Math.min(100, Math.max(2, (Math.abs(amount) / base) * 100))}%`, background: kind === "out" ? C.cat[4] : kind === "net" ? C.cat[0] : C.cat[1] }} />
      </div>
      <div className="w-[76px] shrink-0 text-right text-[12px] tabular-nums" style={{ color: C.ink, fontWeight: kind === "net" ? 700 : 500 }}>
        {kind === "out" || amount < 0 ? "−" : ""}{fmtCOPd(Math.abs(amount))}
      </div>
    </div>
  );
  return (
    <Card title="A dónde va la plata cada mes" tour="sim-flujo"
      info="La cascada del arriendo: arriba el ingreso bruto (el arriendo que cobras), luego se van restando los costos uno por uno (vacancia, administración, mantenimiento, seguro, predial…) hasta el ingreso neto, y al final la cuota del banco si hay crédito. Lo último es lo que te queda.">
      <div className="flex flex-col gap-1.5">
        <Row label="Ingreso bruto" amount={f.ingreso_bruto} kind="in" />
        {outs.filter(([, v]) => v != null && v !== 0).map(([l, v]) => <Row key={l} label={l} amount={v as number} kind="out" />)}
        <Row label="= Ingreso neto" amount={f.ingreso_neto} kind="net" />
        {cuota > 0 && <Row label="Cuota del crédito" amount={cuota} kind="out" />}
        {cuota > 0 && <Row label="= Te queda" amount={flujo} kind="net" />}
      </div>
      {cuota > 0 && flujo < 0 && (
        <p className="mt-3 text-[11.5px] leading-snug" style={{ color: C.ink }}>
          <span style={{ color: C.bad }}>▼</span> El arriendo no alcanza a pagar la cuota: hay que poner <strong>{fmtCOPd(-flujo)}</strong> al mes. La ganancia viene de la valorización y de lo que se abona a la deuda.
        </p>
      )}
    </Card>
  );
}

export function SimuladorTab() {
  const [comuna, setComuna] = useState<string | null>(null);
  const [barrioId, setBarrioId] = useState<number | null>(null);
  const [presTxt, setPresTxt] = useState("500");
  const [modalidad, setModalidad] = useState<Modalidad>("renta_larga");
  const [horizonte, setHorizonte] = useState(10);
  const [costos, setCostos] = useState<Costos>(COSTOS0);
  const [sup, setSup] = useState(SUP0);
  const [verCostos, setVerCostos] = useState(false);
  const [verTabla, setVerTabla] = useState(false);

  const { data: comunas } = useBarriosComunas({ soloMapa: true });
  const { data: barrios } = useBarriosPorComuna(comuna);
  const crear = useCrearVista();

  // ── Modo: Por barrio (manual) o Por listing (un inmueble concreto del mapa / mis listings).
  const [modo, setModo] = useState<"barrio" | "listing">(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("listing_id") ? "listing" : "barrio");
  const [listingSel, setListingSel] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const v = new URLSearchParams(window.location.search).get("listing_id");
    return v ? Number(v) : null;
  });
  const { data: lData } = useListingSimuladorData(modo === "listing" ? listingSel : null);
  const { data: misListings = [] } = useMisListings();
  const misPublicados = useMemo(() => misListings.filter((l) => l.estado === "publicado" && l.map_id != null), [misListings]);

  // Al elegir un inmueble, el barrio y el precio del simulador salen de ÉL (no manual).
  useEffect(() => {
    if (modo !== "listing" || !lData) return;
    setBarrioId(lData.barrio_id);
    setPresTxt(String(Math.max(1, Math.round(lData.precio / 1_000_000))));
    if (lData.administracion) setCostos((c) => ({ ...c, admin: Math.round(lData.administracion as number) }));
  }, [modo, lData]);

  const presupuesto = Math.max(0, Number(presTxt.replace(/[^\d]/g, "")) || 0); // millones
  const presDeb = useDebounced(presupuesto);
  const costosDeb = useDebounced(costos);

  const reqFor = (m: Modalidad): SimulacionRequest | null => (barrioId == null || presDeb < 20 ? null : {
    barrio_id: barrioId, presupuesto_cop: presDeb * 1e6, tipo_inversion: m, horizonte_anos: 5,
    // Vacancia vacía → la decide el backend: 0% si el ingreso es real de Airbnb (ya
    // descuenta noches vacías), si no el valor típico de la modalidad.
    administracion_mes: costosDeb.admin, vacancia_pct: costosDeb.vacancia,
    mantenimiento_pct: costosDeb.mant ?? MANT[m], seguro_pct: costosDeb.seguro,
    predial_anual: costosDeb.predialAnual,
    fee_plataforma_pct: costosDeb.fee, retencion_fuente: costosDeb.retencion, con_credito: false,
  });

  const qs = useQueries({
    queries: MODS.map(({ v }) => {
      const req = reqFor(v);
      return {
        queryKey: ["simular", req],
        queryFn: () => apiFetch<SimulacionResponse>(API_ENDPOINTS.calculadora, { method: "POST", body: JSON.stringify(req) }),
        enabled: req != null,
        retry: false,
        staleTime: 10 * 60 * 1000,
        placeholderData: (prev: SimulacionResponse | undefined) => prev,
      };
    }),
  });
  const byMod = Object.fromEntries(MODS.map((m, i) => [m.v, qs[i]])) as Record<Modalidad, (typeof qs)[number]>;
  const q = byMod[modalidad];
  const r = q.data;
  const cargando = qs.some((x) => x.isFetching);
  const airbnbBloqueado = byMod.airbnb.isError;

  // Si Airbnb no está permitido (POT) y estaba elegido, pasar a renta media.
  useEffect(() => { if (modalidad === "airbnb" && airbnbBloqueado) setModalidad("renta_media"); }, [modalidad, airbnbBloqueado]);

  const s: Supuestos = { ...sup, valorizacionPct: sup.valorizacionPct ?? r?.valorizacion.tasa_anual_pct ?? 5, horizonte };
  const netoMes = (x?: SimulacionResponse) => x?.flujo_caja_desglose?.ingreso_neto ?? (x ? (x.yields.neto_pct ?? 0) * x.presupuesto_cop / 100 / 12 : 0);
  const m = useMemo(() => (r ? modelar(r.presupuesto_cop, netoMes(r), s) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r, JSON.stringify(s)]);
  const porMod = MODS.map((mm) => {
    const d = byMod[mm.v].data;
    return { ...mm, d, err: byMod[mm.v].isError, mdl: d ? modelar(d.presupuesto_cop, netoMes(d), { ...s, valorizacionPct: sup.valorizacionPct ?? d.valorizacion.tasa_anual_pct }) : null };
  });

  // Sensibilidad: TIR si el ingreso varía ±20% y la valorización ±2 puntos.
  const sens = useMemo(() => {
    if (!r || !m) return null;
    const f = r.flujo_caja_desglose;
    const variable = f ? f.ingreso_post_vacancia + (f.fee_plataforma ?? 0) + (f.retencion ?? 0) : netoMes(r);
    const dIng = [-20, -10, 0, 10, 20], dVal = [-2, -1, 0, 1, 2];
    return { dIng, dVal, grid: dIng.map((di) => dVal.map((dv) =>
      modelar(r.presupuesto_cop, netoMes(r) + variable * di / 100, { ...s, valorizacionPct: s.valorizacionPct + dv }).tirPct)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, m]);

  // Auto-historial: registra la simulación cuando se estabiliza (2s), sin duplicar.
  const lastSig = useRef("");
  useEffect(() => {
    if (!r || barrioId == null) return;
    const sig = `${barrioId}|${presDeb}|${modalidad}|${s.conCredito}`;
    if (sig === lastSig.current) return;
    const h = setTimeout(() => {
      lastSig.current = sig;
      const bn = (barrios ?? []).find((b) => b.id === barrioId)?.nombre ?? r.barrio;
      crear.mutate({ tipo: "simulador", guardado: false, nombre: `${bn} · ${MODS.find((x) => x.v === modalidad)?.corto} · $${presDeb}M`,
        payload: { comuna, barrio_id: barrioId, barrio_nombre: bn, presupuesto: presDeb, modalidad, horizonte, costos, sup } });
    }, 2000);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r, barrioId, presDeb, modalidad, s.conCredito]);

  const sel = "min-h-[40px] rounded-xl border bg-white px-3 py-2 text-[13px]";
  const setC = (p: Partial<Costos>) => setCostos((c) => ({ ...c, ...p }));
  const setS = (p: Partial<typeof sup>) => setSup((c) => ({ ...c, ...p }));
  const proy = m?.proyeccion.map((p) => ({ ano: `Año ${p.ano}`, patrimonio: Math.round(p.patrimonio), rentas: Math.round(p.flujoAcumulado), capital: Math.round(m.capitalPropio) })) ?? [];

  return (
    <div className="flex flex-col gap-5">
      {/* Por barrio (manual) o Por listing (un inmueble concreto del mapa / mis listings). */}
      <div data-tour="sim-modo">
        <Segmented value={modo} onChange={setModo} options={[{ v: "barrio", label: "Por barrio" }, { v: "listing", label: "Por listing" }]} />
      </div>

      {/* ── Parámetros: todo se recalcula solo ── */}
      <Card tour="sim-parametros">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold tracking-tight" style={{ color: C.ink }}>Parámetros</span>
          <span className="text-[11.5px]" style={{ color: C.muted }}>{cargando ? "Actualizando…" : barrioId == null ? (modo === "listing" ? "Elige un inmueble" : "Elige un barrio para empezar") : "Se actualiza solo"}</span>
        </div>
        <div className="flex flex-col gap-4">
          {modo === "barrio" ? (
          <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className={lbl} style={{ color: C.muted }}>Comuna</span>
              <select className={sel} style={{ borderColor: C.line, color: C.ink }} data-tour="sim-comuna" value={comuna ?? ""}
                onChange={(e) => { setComuna(e.target.value || null); setBarrioId(null); }}>
                <option value="">Elige comuna…</option>
                {(comunas ?? []).map((c) => <option key={c.key} value={c.key}>{c.label} · {c.municipio}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className={lbl} style={{ color: C.muted }}>Barrio</span>
              <select className={sel} style={{ borderColor: C.line, color: C.ink }} data-tour="sim-barrio" disabled={!comuna} value={barrioId ?? ""}
                onChange={(e) => setBarrioId(e.target.value ? Number(e.target.value) : null)}>
                <option value="">Elige barrio…</option>
                {(barrios ?? []).map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
              </select>
            </label>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className={`${lbl} flex items-center gap-1`} style={{ color: C.muted }}>
              <span>Presupuesto (precio del inmueble)</span>
              <InfoDot side="down" text="Es el precio del inmueble que comprarías en este barrio, en millones de pesos. Con ese precio estimamos cuántos m² alcanzas (según el $/m² del barrio) y, de ahí, el arriendo típico de la zona. No es tu cuota inicial: si compras con crédito, eso se activa abajo en Costos y supuestos." />
            </span>
            <div className="flex flex-wrap items-center gap-2" data-tour="sim-presupuesto">
              <span className="flex items-center rounded-xl border bg-white px-3" style={{ borderColor: C.line }}>
                <span className="text-[14px]" style={{ color: C.muted }}>$</span>
                <input inputMode="numeric" value={presTxt} onChange={(e) => setPresTxt(e.target.value.replace(/[^\d]/g, "").slice(0, 5))}
                  aria-label="Presupuesto en millones" className="min-h-[42px] w-20 bg-transparent px-1 text-[16px] font-bold outline-none tabular-nums" style={{ color: C.ink }} />
                <span className="text-[13px] font-semibold" style={{ color: C.muted }}>millones</span>
              </span>
              {PRESETS.map((p) => (
                <button key={p} type="button" onClick={() => setPresTxt(String(p))}
                  className="min-h-[36px] rounded-lg px-3 text-[12.5px] font-semibold"
                  style={presupuesto === p ? { background: C.brand, color: "#fff" } : { background: C.soft, color: C.sub, border: `1px solid ${C.line}` }}>
                  ${p.toLocaleString("es-CO")}M
                </button>
              ))}
            </div>
            {presupuesto > 0 && presupuesto < 20 && <span className="text-[11px]" style={{ color: C.bad }}>Escribe el valor en millones (ej. 450).</span>}
            {r && <span className="text-[11.5px]" style={{ color: C.muted }}>Con eso compras ~{Math.round(r.area_comprable_m2)} m² en {r.barrio}.</span>}
          </div>
          </>
          ) : listingSel && lData ? (
            /* Inmueble elegido: el barrio y el precio salen de él. */
            <div className="flex items-center justify-between gap-3 rounded-xl px-3 py-3" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold capitalize" style={{ color: C.ink }}>{(lData.tipo_inmueble ?? "inmueble")} en {lData.barrio_nombre ?? "un barrio sin nombre"}</div>
                <div className="mt-0.5 text-[13px]" style={{ color: C.sub }}>
                  <span className="font-bold tabular-nums" style={{ color: C.ink }}>{fmtCOP(lData.precio)}</span>
                  {lData.area_m2 ? ` · ${Math.round(lData.area_m2)} m²` : ""}{lData.municipio ? ` · ${lData.municipio}` : ""}
                </div>
              </div>
              <button type="button" onClick={() => setListingSel(null)}
                className="min-h-[40px] shrink-0 rounded-lg px-3 text-[12.5px] font-semibold" style={{ color: C.brand }}>Cambiar</button>
            </div>
          ) : (
            /* Elegir el inmueble: mapa o mis listings. */
            <div className="flex flex-col gap-3">
              <Link to="/map" search={{} as never}
                className="flex items-center gap-3 rounded-2xl p-4 text-left transition active:scale-[0.99]"
                style={{ background: C.brand, color: "#fff", boxShadow: "0 10px 24px -12px rgba(15,138,79,.7)" }}>
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-[20px]" style={{ background: "rgba(255,255,255,.18)" }} aria-hidden>🗺️</span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-bold">Elegir en el mapa</span>
                  <span className="block text-[12.5px] leading-snug text-white/85">Abre un inmueble y toca «Simular»; vuelve aquí con sus datos.</span>
                </span>
                <span className="shrink-0 text-[18px]" aria-hidden>→</span>
              </Link>
              {misPublicados.length > 0 && (
                <div>
                  <div className="mb-1.5 px-1 text-[12px] font-semibold" style={{ color: C.muted }}>O uno de tus inmuebles publicados</div>
                  <div className="flex max-h-72 flex-col gap-2 overflow-y-auto">
                    {misPublicados.map((l) => (
                      <button key={l.id} type="button" onClick={() => setListingSel(l.map_id!)}
                        className="flex items-center gap-3 rounded-xl p-2.5 text-left transition hover:opacity-90" style={{ background: C.card, border: `1px solid ${C.line}` }}>
                        <div className="h-12 w-14 shrink-0 overflow-hidden rounded-lg" style={{ background: C.soft }}>
                          {l.cover_url && <img src={l.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-semibold" style={{ color: C.ink }}>{l.titulo}</div>
                          <div className="truncate text-[12px]" style={{ color: C.sub }}>{fmtCOP(l.precio)} · {l.barrio}</div>
                        </div>
                        <span className="shrink-0 text-[12.5px] font-bold" style={{ color: C.brand }}>Simular →</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <span className={lbl} style={{ color: C.muted }}>Modalidad</span>
            <div className="flex flex-wrap gap-2" data-tour="sim-modalidad">
              {MODS.map((mm) => {
                const bloq = mm.v === "airbnb" && airbnbBloqueado;
                const on = modalidad === mm.v;
                return (
                  <button key={mm.v} type="button" disabled={bloq} onClick={() => setModalidad(mm.v)}
                    title={bloq ? "El POT no permite renta corta en este barrio" : undefined}
                    className="min-h-[40px] rounded-xl px-4 text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45"
                    style={on ? { background: C.ink, color: "#fff" } : { background: C.soft, color: C.sub, border: `1px solid ${C.line}` }}>
                    {mm.corto}{bloq ? " · no permitido" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2" data-tour="sim-pago">
            <div className="flex flex-col gap-1.5">
              <span className={lbl} style={{ color: C.muted }}>Cómo lo paga</span>
              <Segmented value={sup.conCredito ? "credito" : "contado"} onChange={(v) => setS({ conCredito: v === "credito" })}
                options={[{ v: "contado", label: "De contado" }, { v: "credito", label: "Con crédito" }]} />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className={lbl} style={{ color: C.muted }}>Horizonte (años)</span>
              {/* Solo el número: con "años" en cada botón no cabían 5 en celular. */}
              <Segmented value={String(horizonte)} onChange={(v) => setHorizonte(Number(v))}
                options={[3, 5, 10, 15, 20].map((a) => ({ v: String(a), label: String(a) }))} />
            </div>
          </div>

          {sup.conCredito && (
            <div className="grid grid-cols-2 gap-3 rounded-xl p-3 sm:grid-cols-3" style={{ background: C.soft }}>
              <Num label="Cuota inicial" value={sup.cuotaInicialPct} onChange={(v) => setS({ cuotaInicialPct: Math.min(100, Math.max(0, v ?? 30)) })} suffix="%" step={1} />
              <Num label="Tasa del crédito" value={sup.tasaEA} onChange={(v) => setS({ tasaEA: Math.max(0, v ?? 13) })} suffix="% E.A." hint="Pon la que cotice el banco." />
              <label className="flex flex-col gap-1">
                <span className="text-[11.5px] font-semibold" style={{ color: C.sub }}>Plazo</span>
                <select className={sel} style={{ borderColor: C.line, color: C.ink }} value={sup.plazoAnos} onChange={(e) => setS({ plazoAnos: Number(e.target.value) })}>
                  {[5, 10, 15, 20, 30].map((p) => <option key={p} value={p}>{p} años</option>)}
                </select>
              </label>
            </div>
          )}

          <div>
            <button type="button" onClick={() => setVerCostos((v) => !v)} aria-expanded={verCostos} data-tour="sim-costos"
              className="min-h-[40px] text-[12.5px] font-semibold" style={{ color: C.brand }}>
              {verCostos ? "▾" : "▸"} Costos y supuestos {verCostos ? "" : "(administración, vacancia, gastos de compra, valorización…)"}
            </button>
            {verCostos && (
              <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl p-3 sm:grid-cols-3 lg:grid-cols-4" style={{ background: C.soft }}>
                <Num label="Administración" value={costos.admin} onChange={(v) => setC({ admin: v ?? 0 })} suffix="$/mes" step={10000} hint="Si la paga el dueño." />
                <Num label="Vacancia" value={costos.vacancia} placeholder="Automático" onChange={(v) => setC({ vacancia: v })} suffix="%" step={1} hint="Tiempo vacío al año. En Airbnb el ingreso ya es real (descuenta noches vacías)." />
                <Num label="Mantenimiento" value={costos.mant} placeholder={String(MANT[modalidad])} onChange={(v) => setC({ mant: v })} suffix="%/año" hint="Del valor del inmueble." />
                <Num label="Seguro" value={costos.seguro} onChange={(v) => setC({ seguro: v ?? 0 })} suffix="%/año" />
                <Num label="Predial" value={costos.predialAnual} placeholder="Automático" onChange={(v) => setC({ predialAnual: v })} suffix="$/año" step={10000} hint="Vacío = lo calculamos con el catastro. Si tienes la factura, pon el valor." />
                {modalidad === "airbnb" && <Num label="Comisión plataforma" value={costos.fee} onChange={(v) => setC({ fee: v ?? 0 })} suffix="%" step={1} />}
                <Num label="Gastos de compra" value={sup.gastosCompraPct} onChange={(v) => setS({ gastosCompraPct: v ?? 0 })} suffix="%" hint="Escritura, registro, beneficencia." />
                <Num label="Comisión al vender" value={sup.comisionVentaPct} onChange={(v) => setS({ comisionVentaPct: v ?? 0 })} suffix="%" />
                <Num label="Alza anual del arriendo" value={sup.alzaArriendoPct} onChange={(v) => setS({ alzaArriendoPct: v ?? 0 })} suffix="%" hint="≈ IPC." />
                <Num label="Valorización anual" value={sup.valorizacionPct} placeholder={r ? r.valorizacion.tasa_anual_pct.toFixed(1) : "auto"} onChange={(v) => setS({ valorizacionPct: v })} suffix="%" hint="Vacío = la del barrio." />
                <label className="col-span-2 flex min-h-[40px] items-center gap-2 text-[12.5px]" style={{ color: C.sub }}>
                  <input type="checkbox" checked={costos.retencion} onChange={(e) => setC({ retencion: e.target.checked })} className="h-4 w-4" />
                  Aplicar retención en la fuente (3,5%)
                </label>
              </div>
            )}
          </div>
        </div>
      </Card>

      {q.isError && modalidad !== "airbnb" && (
        <div className="rounded-xl px-4 py-3 text-[12.5px]" style={{ background: "#FDECEA", color: C.ink }}>
          {(q.error as Error)?.message || "No se pudo simular esa zona. Prueba otro barrio."}
        </div>
      )}
      {airbnbBloqueado && (
        <div className="rounded-xl px-4 py-3 text-[12px] leading-relaxed" style={{ background: "#FFF7E6", color: "#7A5B00", border: "1px solid #F0D98C" }}>
          ⚖️ <strong>Airbnb no está permitido en este barrio</strong> según el POT (solo en zonas de alta o media mixtura). Se compara renta media y larga.
        </div>
      )}

      {r && m && (
        <>
          {(r.datos_insuficientes || r.alertas.length > 0) && (
            <div className="rounded-xl px-4 py-3 text-[12px] leading-relaxed" style={{ background: C.soft, color: C.ink, border: `1px solid ${C.line}` }}>
              {r.alertas.slice(0, 3).map((a, i) => <div key={i}>{a}</div>)}
            </div>
          )}

          {/* ── Lo que el cliente pregunta primero ── */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-tour="sim-kpis">
            <Kpi label="Te queda al mes" value={cop(m.flujoMes)} tone={m.flujoMes >= 0 ? "good" : "bad"}
              sub={s.conCredito ? `neto ${fmtCOPd(m.ingresoNetoMes)} − cuota ${fmtCOPd(m.cuotaMes)}` : `de ${fmtCOPd(r.ingresos.mensual_cop)} brutos`}
              info="La plata que te queda en el bolsillo cada mes. Del arriendo estimado se restan administración, predial, seguro, mantenimiento y los meses vacíos (y comisión/retención si aplica). Si compras con crédito, se resta también la cuota del banco. Si sale negativo, te toca poner de tu bolsillo cada mes (la ganancia vendría de la valorización)." />
            <Kpi label="Plata que necesitas" value={fmtCOP(m.capitalPropio)}
              sub={s.conCredito ? `inicial ${fmtCOP(r.presupuesto_cop - m.montoCredito)} + gastos ${fmtCOP(m.gastosCompra)}` : `precio + gastos de compra ${fmtCOP(m.gastosCompra)}`}
              info="El efectivo que pones de entrada. Sin crédito = el precio del inmueble + gastos de compra (escritura, registro, beneficencia ≈ 2 a 3%). Con crédito = solo la cuota inicial + esos gastos (el resto lo presta el banco)." />
            <Kpi label={`Ganancia en ${horizonte} años`} value={copC(m.gananciaTotal)} tone={m.gananciaTotal >= 0 ? "good" : "bad"}
              sub={m.multiplo != null ? `tu plata × ${m.multiplo.toFixed(2)}, ya vendido` : undefined}
              info={`Lo que ganas en total si vendes al año ${horizonte}: el valor del inmueble ese año, menos la comisión de venta y lo que debas al banco, MÁS todo el arriendo que acumulaste, MENOS la plata que pusiste. Junta renta + valorización + lo que abonaste a la deuda.`} />
            <Kpi label={`Rentabilidad anual (TIR)`} value={pct(m.tirPct)}
              sub={`a ${horizonte} años, con arriendo + venta`}
              info="La rentabilidad REAL por año de toda la inversión, comparable con un CDT o una fiducia. Toma la plata que pones hoy, lo que te queda cada año y la venta al final, y lo resume en un solo % anual. Es la métrica más completa: incluye arriendo Y valorización." />
            <Kpi label="Ganancia anual por arriendo" value={pct(r.yields.neto_pct)} sub={`neta sobre el precio · bruta ${pct(r.yields.bruto_pct)}`}
              info="Cuánto rinde el inmueble SOLO por arrendarlo en un año, como % del precio. Neta = arriendo de un año menos los costos, dividido por el precio. Bruta = sin restar costos. NO incluye la valorización. Renta media y Airbnb rinden más que renta larga porque el arriendo mensual es mayor." />
            <Kpi label="Retorno sobre tu plata" value={pct(m.cashOnCashPct)} sub="flujo del año 1 / plata que pones"
              info="De la plata que pusiste de TU bolsillo, qué % recuperas el primer año solo con lo que te queda del arriendo (lo que te queda al mes × 12 ÷ plata que necesitas). Se diferencia de la 'ganancia por arriendo' en que esa es sobre el PRECIO y esta es sobre TU efectivo: con crédito pones menos plata, así que este número cambia." />
            <Kpi label="Recuperas tu plata en" value={m.recuperoAnos != null ? `${m.recuperoAnos.toFixed(1)} años` : `+${horizonte} años`} sub="solo con el arriendo"
              info="Cuántos años de puro arriendo necesitas para recuperar el efectivo que pusiste, sin contar la venta ni la valorización. Entre menos años, más rápido vuelve tu plata." />
            <Kpi label="Valorización" value={pct(s.valorizacionPct)} sub={sup.valorizacionPct != null ? "tu supuesto" : `por año · ${r.valorizacion.fuente_tasa}`}
              info="Cuánto sube el valor del inmueble por año. Por defecto usamos la del barrio (de datos de mercado); puedes cambiarla en Costos y supuestos si tienes otra idea. No es plata en el bolsillo hasta que vendes." />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* ── Las 3 modalidades lado a lado (toca para cambiar) ── */}
            <Card title="Airbnb vs renta media vs renta larga" tour="sim-modalidades"
              info="El mismo inmueble rentado de 3 formas. De dónde sale el arriendo: Renta larga = arriendo por m² de apartamentos del barrio × los m² que compra tu presupuesto. Renta media (amoblado por meses) = igual pero con la prima de nómadas del barrio. Airbnb = mediana real de la plataforma en el barrio (ya descuenta noches vacías). Por eso Airbnb/renta media dan un ingreso bruto mayor que renta larga.">
              <p className="-mt-1 mb-3 text-[11.5px]" style={{ color: C.muted }}>Mismo inmueble y mismos costos. Toca una para verla en detalle.</p>
              {(() => {
                const max = Math.max(1, ...porMod.map((x) => x.mdl?.ingresoNetoMes ?? 0));
                const mejor = porMod.filter((x) => x.mdl && !x.err).sort((a, b) => (b.mdl!.tirPct ?? -99) - (a.mdl!.tirPct ?? -99))[0]?.v;
                return (
                  <div className="flex flex-col gap-2">
                    {porMod.map((x) => (
                      <button key={x.v} type="button" disabled={x.err || !x.mdl} onClick={() => setModalidad(x.v)}
                        className="rounded-xl p-3 text-left transition disabled:cursor-not-allowed"
                        style={{ background: modalidad === x.v ? C.soft : C.card, border: `1.5px solid ${modalidad === x.v ? C.ink : C.line}`, opacity: x.err ? 0.55 : 1 }}>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[13px] font-bold" style={{ color: C.ink }}>
                            {x.corto}{x.v === mejor && <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: "#EAF5EF", color: "#0A5C36" }}>Mejor rentabilidad</span>}
                          </span>
                          <span className="text-[12px] tabular-nums" style={{ color: C.sub }}>{x.err ? "No permitido (POT)" : x.mdl ? `TIR ${pct(x.mdl.tirPct)}` : "…"}</span>
                        </div>
                        {x.mdl && (
                          <>
                            <div className="mt-2 h-2.5 overflow-hidden rounded-[4px]" style={{ background: C.soft }}>
                              <div className="h-full rounded-[4px]" style={{ width: `${Math.max(2, (x.mdl.ingresoNetoMes / max) * 100)}%`, background: C.cat[MODS.findIndex((mm) => mm.v === x.v)] }} />
                            </div>
                            <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[11.5px] tabular-nums" style={{ color: C.sub }}>
                              <span>Neto <strong style={{ color: C.ink }}>{fmtCOPd(x.mdl.ingresoNetoMes)}</strong>/mes</span>
                              <span>Arriendo {pct(x.d?.yields.neto_pct)}/año</span>
                              <span>Ganancia {horizonte} años {copC(x.mdl.gananciaTotal)}</span>
                            </div>
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                );
              })()}
            </Card>

            {r.flujo_caja_desglose && <FlujoCaja f={r.flujo_caja_desglose} cuota={m.cuotaMes} flujo={m.flujoMes} />}
          </div>

          {/* ── Proyección: cómo crece la plata año a año ── */}
          <Card tour="sim-proyeccion">
            <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-[13px] font-semibold tracking-tight" style={{ color: C.ink }}>Cómo crece tu plata en {horizonte} años</div>
                <div className="text-[11.5px]" style={{ color: C.muted }}>
                  {s.conCredito ? "Lo que vale el inmueble menos lo que debes al banco, más el arriendo acumulado." : "Lo que vale el inmueble más el arriendo neto acumulado."}
                </div>
              </div>
              <div className="flex flex-wrap gap-3 text-[11.5px]" style={{ color: C.sub }}>
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: C.cat[0] }} />{s.conCredito ? "Tu parte del inmueble" : "Valor del inmueble"}</span>
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: C.cat[1] }} />{s.conCredito ? "Arriendo − cuotas, acumulado" : "Arriendo acumulado"}</span>
                <span className="inline-flex items-center gap-1.5"><i className="inline-block h-0.5 w-3.5" style={{ background: C.ink }} />Plata que pusiste</span>
              </div>
            </div>
            <div style={{ height: 260 }}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={proy} margin={{ top: 6, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={C.line} />
                  <XAxis dataKey="ano" tick={{ fontSize: 11, fill: C.sub }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 10, fill: C.muted }} tickLine={false} axisLine={false} width={52} tickFormatter={(v) => fmtCOP(Number(v))} />
                  <RTooltip cursor={{ fill: "rgba(17,20,24,.04)" }}
                    formatter={(v: unknown, n) => [fmtCOP(Number(v)), n === "patrimonio" ? (s.conCredito ? "Tu parte del inmueble" : "Valor del inmueble") : n === "rentas" ? (s.conCredito ? "Arriendo − cuotas, acumulado" : "Arriendo acumulado") : "Plata que pusiste"]}
                    contentStyle={{ background: C.ink, border: "none", borderRadius: 8, color: "#fff", fontSize: 11 }} labelStyle={{ color: "#fff" }} />
                  <Bar dataKey="patrimonio" stackId="a" fill={C.cat[0]} />
                  <Bar dataKey="rentas" stackId="a" fill={C.cat[1]} radius={[4, 4, 0, 0]} />
                  <Line dataKey="capital" stroke={C.ink} strokeWidth={2} strokeDasharray="5 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <button type="button" onClick={() => setVerTabla((v) => !v)} className="mt-2 min-h-[36px] text-[12px] font-semibold" style={{ color: C.brand }}>
              {verTabla ? "▾ Ocultar tabla" : "▸ Ver año por año"}
            </button>
            {verTabla && (
              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[560px] text-[12px] tabular-nums">
                  <thead><tr style={{ color: C.muted }} className="text-left">
                    <th className="py-1.5 pr-3 font-semibold">Año</th><th className="pr-3 font-semibold">Valor</th>
                    {s.conCredito && <th className="pr-3 font-semibold">Debes</th>}
                    <th className="pr-3 font-semibold">Flujo del año</th><th className="pr-3 font-semibold">Flujo acumulado</th><th className="font-semibold">Ganancia</th>
                  </tr></thead>
                  <tbody>
                    {m.proyeccion.map((p) => (
                      <tr key={p.ano} style={{ borderTop: `1px solid ${C.line}`, color: C.ink }}>
                        <td className="py-1.5 pr-3">{p.ano}</td><td className="pr-3">{fmtCOP(p.valor)}</td>
                        {s.conCredito && <td className="pr-3">{fmtCOP(p.saldoDeuda)}</td>}
                        <td className="pr-3">{cop(p.flujoAno)}</td><td className="pr-3">{copC(p.flujoAcumulado)}</td><td>{copC(p.gananciaTotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            {/* ── ¿Y si me equivoco? Sensibilidad de la TIR ── */}
            {sens && (
              <Card title="¿Y si el arriendo o la valorización no dan?" tour="sim-sensibilidad">
                {/* Matriz de sensibilidad: cada casilla = rentabilidad anual (TIR) si el arriendo
                    (fila) y la valorización (columna) salen distinto a lo estimado. */}
                <p className="-mt-1 mb-2 text-[12px] leading-snug" style={{ color: C.sub }}>
                  Cada casilla es la <strong style={{ color: C.ink }}>rentabilidad anual</strong> de la inversión a {horizonte} años
                  si el arriendo (filas) y la valorización (columnas) salen distinto a lo estimado. La casilla con borde es el escenario de arriba.
                </p>
                {(() => {
                  const peor = sens.grid[0][0], base = sens.grid[2][2], mejor = sens.grid[4][4];
                  return peor != null && base != null && mejor != null ? (
                    <p className="mb-3 rounded-lg px-3 py-2 text-[11.5px] leading-snug" style={{ background: C.soft, color: C.ink }}>
                      Ejemplo: si el arriendo sale <strong>20% más bajo</strong> y la zona se valoriza <strong>2 puntos menos</strong>
                      ({(s.valorizacionPct - 2).toFixed(1)}% al año), la rentabilidad pasa de <strong>{base.toFixed(1)}%</strong> a <strong>{peor.toFixed(1)}%</strong>.
                      En el mejor caso sube a {mejor.toFixed(1)}%. {peor > 0 ? "Incluso en el peor caso no se pierde plata." : "En el peor caso se pierde plata: muéstraselo al cliente."}
                    </p>
                  ) : null;
                })()}
                {/* Celular: 3×3 (peor / estimado / mejor) con números más grandes; escritorio: 5×5.
                    Filas/columnas intermedias (índices 1 y 3) se ocultan bajo sm. */}
                <div>
                  <table className="w-full text-center text-[13px] tabular-nums sm:text-[11.5px]">
                    <thead>
                      <tr><th />
                        <th colSpan={5} className="pb-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Valorización por año →</th></tr>
                      <tr><th className="pb-1.5 text-left text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Arriendo ↓</th>
                        {sens.dVal.map((d, j) => <th key={d} className={`pb-1.5 font-semibold ${j % 2 === 1 ? "hidden sm:table-cell" : ""}`} style={{ color: d === 0 ? C.ink : C.sub }}>{(s.valorizacionPct + d).toFixed(1)}%</th>)}</tr>
                    </thead>
                    <tbody>
                      {sens.dIng.map((di, i) => (
                        <tr key={di} className={i % 2 === 1 ? "hidden sm:table-row" : undefined}>
                          <td className="py-0.5 pr-2 text-left font-semibold whitespace-nowrap" style={{ color: di === 0 ? C.ink : C.sub }}>{di === 0 ? "Estimado" : `${di > 0 ? "+" : "−"}${Math.abs(di)}%`}</td>
                          {sens.grid[i].map((v, j) => {
                            const base = sens.grid[2][2] ?? 0;
                            const d = v == null ? 0 : v - base;
                            const a = Math.min(1, Math.abs(d) / 4);
                            const bg = v == null ? C.soft : d > 0.05 ? `rgba(42,120,214,${0.12 + a * 0.45})` : d < -0.05 ? `rgba(235,104,52,${0.12 + a * 0.45})` : "#ECEBE6";
                            return (
                              <td key={j} className={`p-0.5 ${j % 2 === 1 ? "hidden sm:table-cell" : ""}`}>
                                <div className="rounded-md py-2.5 sm:py-1.5" style={{ background: bg, color: C.ink, fontWeight: i === 2 && j === 2 ? 800 : 500, outline: i === 2 && j === 2 ? `2px solid ${C.ink}` : undefined }}
                                  title={`Arriendo ${di}% · valorización ${s.valorizacionPct + sens.dVal[j]}%: TIR ${pct(v)}`}>
                                  {pct(v)}
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[11px]" style={{ color: C.muted }}>
                  Azul = rinde más que el escenario de arriba · naranja = rinde menos. Entre más intenso, más diferencia.
                  <span className="sm:hidden"> En el celular se ven los extremos (±20% y ±2 puntos); en el computador, todos los casos.</span>
                </p>
              </Card>
            )}

            {/* ── La zona y de dónde salen los datos ── */}
            <Card title={`La zona: ${r.barrio}`} tour="sim-zona">
              <div className="grid grid-cols-2 gap-3 text-[12px]">
                {([
                  ["Rentabilidad del barrio", r.rating_oportunidad ? r.rating_oportunidad.toLowerCase() : "Sin dato"],
                  ["Precio en el barrio", r.estado_precio ? (ESTADO_PRECIO[r.estado_precio] ?? r.estado_precio.toLowerCase()) : "Sin dato"],
                  ["Seguridad", r.seguridad_score != null ? `${Math.round(r.seguridad_score)}/100` : "Sin dato"],
                  ["Qué tan fácil se vende", r.liquidez_score != null ? `${Math.round(r.liquidez_score)}/100` : "Sin dato"],
                  ["Precio/m² usado", fmtCOPd(r.presupuesto_cop / Math.max(1, r.area_comprable_m2))],
                  ["Valor en 5 años", fmtCOP(r.valorizacion.valor_5anos_cop)],
                ] as const).map(([k, v]) => (
                  <div key={k} className="rounded-xl px-3 py-2" style={{ background: C.soft }}>
                    <div className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>{k}</div>
                    <div className="mt-0.5 font-semibold capitalize" style={{ color: C.ink }}>{v}</div>
                  </div>
                ))}
              </div>
              <details className="mt-3 text-[11.5px] leading-relaxed" style={{ color: C.sub }}>
                <summary className="cursor-pointer font-semibold" style={{ color: C.ink }}>Supuestos del cálculo</summary>
                <ul className="mt-1.5 list-disc pl-4">
                  <li>Ingreso: {modalidad === "airbnb"
                    ? "mediana de Airbnb del barrio (datos reales de la plataforma)"
                    : <>arriendo por m² de apartamentos del barrio × los m² que compra tu presupuesto{modalidad === "renta_media" ? ", con la prima de renta para nómadas del barrio" : ""}</>}.</li>
                  <li>Vacancia {vacAplicada(r, costos.vacancia ?? VAC[modalidad])}%, mantenimiento {costos.mant ?? MANT[modalidad]}%/año, seguro {costos.seguro}%, predial {costos.predialAnual != null ? `${fmtCOPd(costos.predialAnual)}/año` : "según el catastro y la tarifa oficial de Medellín"}{costos.admin ? `, administración ${fmtCOPd(costos.admin)}/mes` : ", sin administración"}.</li>
                  <li>Valorización {pct(s.valorizacionPct)}/año ({sup.valorizacionPct != null ? "tu supuesto" : r.valorizacion.fuente_tasa}); el arriendo sube {s.alzaArriendoPct}%/año.</li>
                  <li>Gastos de compra {s.gastosCompraPct}% y comisión al vender {s.comisionVentaPct}%.</li>
                  {s.conCredito && <li>Crédito: {100 - s.cuotaInicialPct}% del precio a {s.tasaEA}% E.A. y {s.plazoAnos} años, cuota fija de {fmtCOPd(m.cuotaMes)}/mes.</li>}
                  <li>Es un estimado para orientar al cliente, no una oferta ni asesoría financiera.</li>
                </ul>
              </details>
            </Card>
          </div>

          {/* Al final: inmuebles reales que cumplen esta simulación, y de quién son */}
          <InmueblesCumplen r={r} barrioId={barrioId} sup={s} tirBase={m.tirPct}
            factorModalidad={byMod.renta_larga.data && byMod.renta_larga.data.ingresos.mensual_cop > 0
              ? r.ingresos.mensual_cop / byMod.renta_larga.data.ingresos.mensual_cop : 1}
            modalidadLabel={MODS.find((x) => x.v === modalidad)?.corto ?? ""}
            costos={{
              admin: costos.admin, vac: vacAplicada(r, costos.vacancia ?? VAC[modalidad]), mant: costos.mant ?? MANT[modalidad],
              // Tasa efectiva del predial de la simulación (backend: catastro + tarifa
              // oficial, o el valor que puso el realtor) para aplicarla a cada inmueble.
              seguro: costos.seguro,
              predialPct: r.flujo_caja_desglose?.predial
                ? (-r.flujo_caja_desglose.predial * 12) / r.presupuesto_cop * 100 : 0,
              fee: costos.fee, retencion: costos.retencion, airbnb: modalidad === "airbnb",
            }} />
        </>
      )}

      <div data-tour="sim-historial">
      <VistasTabla tipo="simulador" onOpen={(v) => {
        const p = v.payload as { comuna?: string | null; barrio_id?: number; presupuesto?: number; modalidad?: Modalidad; horizonte?: number; costos?: Costos; sup?: typeof SUP0 };
        setComuna(p.comuna ?? null);
        if (p.barrio_id != null) setBarrioId(p.barrio_id);
        if (p.presupuesto != null) setPresTxt(String(p.presupuesto));
        if (p.modalidad) setModalidad(p.modalidad);
        if (p.horizonte) setHorizonte(p.horizonte);
        if (p.costos) setCostos({ ...COSTOS0, ...p.costos });
        if (p.sup) setSup({ ...SUP0, ...p.sup });
      }} />
      </div>
    </div>
  );
}
