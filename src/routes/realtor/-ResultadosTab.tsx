// Resultados y Mercado › Inteligencia. Extraído tal cual de dashboard.tsx (dic 2026, refactor mecánico).
import { useContext, useMemo, useState } from "react";
import { ArrowRight, MapPinned, Eye, Home, Trophy, TrendingUp, Lock, KeyRound, Sun, ShieldCheck, TrainFront, BarChart2, Sparkles, Briefcase } from "@/lib/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { C } from "./_kit";
import { EmptyBlock, IconChip, MetricCell, PageHeader, Panel, Pill, TONE, type Tone } from "./-ui";
import { formatCOP } from "@/lib/format";
import { type RoiZona, type ZonaNivel } from "@/lib/realtorApi";
import { useDesempeno, useInteligenciaBarrio, useMisListings, useRealtorPerfil, useComparables } from "@/hooks/useRealtorDashboard";
import { GoToSection, SectionError, SkeletonRows } from "./-atoms";

// ══ Mercado › Zonas de interés ═════════════════════════════════════════════════
// Panel client-facing (PDF panel-resultados-realtor.pdf). Reúne /desempeno e
// /inteligencia/{zona} en lenguaje llano. La zona pagada manda: el resumen y el
// mercado hablan de la misma zona (la de mayor patrocinio). El embudo completo de
// la zona vive en Inicio — aquí solo el resumen para no duplicarlo.

const TIER_LABEL: Record<string, string> = {
  agente_premium: "Plan Agente Premium",
  comuna: "Plan Comuna",
  barrio: "Plan Barrio",
};

function planZona(z: RoiZona): string {
  const plan = z.tier ? TIER_LABEL[z.tier] ?? z.tier.replace(/_/g, " ") : "Patrocinio";
  return `${plan} · ${formatCOP(z.precio_mensual)}/mes`;
}

// walk_score (0–100) → etiqueta llana, como en el PDF ("Muy caminable")
function etiquetaCaminable(score: number | null | undefined): string {
  if (score == null) return "—";
  if (score >= 85) return "Muy caminable";
  if (score >= 65) return "Caminable";
  if (score >= 40) return "Algo caminable";
  return "Poco caminable";
}

const signo = (v: number, dec = 1) => `${v > 0 ? "+" : ""}${v.toFixed(dec)}%`;

// Comparables de cierre — incentivo de reciprocidad: gated si no has reportado cierres.
function ComparablesSection() {
  const { data, isLoading } = useComparables();
  const goTo = useContext(GoToSection);
  const necesarios = data?.cierres_necesarios ?? 1;
  const hechos = data?.cierres_reportados ?? 0;

  return (
    <Panel
      icon={data?.acceso ? Trophy : Lock}
      tone={data?.acceso ? "brand" : "neutral"}
      title="Comparables de cierre"
      subtitle="Precios reales de venta, no de aviso"
      count={data?.acceso ? data.comparables.length : undefined}
      flush
      actions={data?.acceso ? <Pill tone="brand" dot>Ya disponible</Pill> : <Pill tone="neutral">Bloqueado</Pill>}
    >
      {isLoading && <div className="p-5"><SkeletonRows n={2} /></div>}

      {!isLoading && data && !data.acceso && (
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold" style={{ color: C.ink }}>Desbloquea los comparables de cierre</p>
            <p className="mt-1 text-[13px]" style={{ color: C.sub }}>{data.motivo}</p>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-2 w-40 overflow-hidden rounded-full" style={{ background: C.soft }}>
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, (hechos / Math.max(necesarios, 1)) * 100)}%`, background: C.brand }} />
              </div>
              <span className="text-[12px] tabular-nums" style={{ color: C.muted }}>{hechos} de {necesarios} cierres reportados</span>
            </div>
          </div>
          <button
            onClick={() => goTo("listings")}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-semibold text-white transition hover:opacity-90"
            style={{ background: C.brand }}
          >
            Reportar un cierre <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {!isLoading && data?.acceso && data.comparables.length === 0 && (
        <p className="px-5 py-8 text-center text-[13px]" style={{ color: C.muted }}>
          Aún no hay cierres reportados para comparar. A medida que los agentes reporten, aparecerán aquí.
        </p>
      )}

      {!isLoading && data?.acceso && data.comparables.length > 0 && (
        <>
          <div className="hidden grid-cols-[1fr_90px_90px_140px_120px] gap-3 px-5 py-2 text-[11px] font-bold uppercase tracking-wide sm:grid"
            style={{ background: C.soft, color: C.muted }}>
            <span>Inmueble</span><span>Área</span><span>Fecha</span><span className="text-right">Precio de cierre</span><span className="text-right">Precio / m²</span>
          </div>
          {data.comparables.map((c, i) => (
            <div key={i} className="grid grid-cols-2 items-center gap-x-3 gap-y-1 px-5 py-3 sm:grid-cols-[1fr_90px_90px_140px_120px]"
              style={{ borderTop: `1px solid ${C.line}` }}>
              <div className="col-span-2 min-w-0 sm:col-span-1">
                <div className="truncate text-[13px] font-semibold capitalize" style={{ color: C.ink }}>{c.tipo_inmueble} · {c.barrio ?? "—"}</div>
                {c.verificado
                  ? <span className="text-[11px] font-semibold" style={{ color: TONE.brand.fg }}>✓ verificado</span>
                  : <span className="text-[11px]" style={{ color: C.muted }}>sin verificar</span>}
              </div>
              <span className="text-[12.5px] tabular-nums" style={{ color: C.sub }}>{c.area_m2 ? `${c.area_m2} m²` : "—"}</span>
              <span className="text-[12.5px]" style={{ color: C.sub }}>{new Date(c.fecha).toLocaleDateString("es-CO", { month: "short", year: "numeric" })}</span>
              <span className="text-right text-[13px] font-bold tabular-nums" style={{ color: C.ink }}>{c.precio != null ? formatCOP(c.precio) : "—"}</span>
              <span className="text-right text-[12.5px] tabular-nums" style={{ color: C.sub }}>{c.precio_m2 != null ? formatCOP(c.precio_m2) : "—"}</span>
            </div>
          ))}
          <p className="px-5 py-3 text-[11.5px]" style={{ color: C.muted, borderTop: `1px solid ${C.line}` }}>
            {data.verificados ?? 0} verificados · {data.autoreportados ?? 0} autoreportados.
            “Sin verificar” = reportado por un agente, aún sin cruzar con el registro (SNR) — tómalo con cautela.
          </p>
        </>
      )}
    </Panel>
  );
}

export function ResultadosTab() {
  const { data, isLoading, isError } = useDesempeno();
  // zonas viene ordenado por precio_mensual DESC → [0] es la zona pagada principal
  const zonaPagada = data?.zonas?.[0] ?? null;
  const { data: intel, isError: intelError } = useInteligenciaBarrio(
    zonaPagada?.zona_codigo ?? null,
    zonaPagada?.nivel,
  );

  if (isLoading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-40 rounded-2xl" />
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    );
  }
  if (isError || !data) return <SectionError title="No pudimos cargar tu panel" msg="Tus métricas están guardadas; esto es temporal. Reintenta para volver a verlas." onRetry={() => location.reload()} />;

  const yieldTxt = intel?.mercado.yield_bruto_pct != null ? `${intel.mercado.yield_bruto_pct.toFixed(1)}%` : "—";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Zonas de interés"
        subtitle="Cómo rinde tu zona pagada, los precios reales de cierre y qué dice el mercado para tus clientes."
      />

      {/* Zona pagada: tarjeta destacada */}
      {!zonaPagada ? (
        <EmptyBlock icon={MapPinned} title="Aún no tienes una zona pagada"
          msg="Cuando actives una zona pagada, aquí verás cuánto te cuesta cada cliente y la información de mercado de esa zona." />
      ) : (
        <section
          className="overflow-hidden rounded-2xl"
          style={{ background: `linear-gradient(135deg, ${TONE.brand.fg} 0%, #0F8A4F 60%, #1baf7a 100%)`, color: "#fff" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider opacity-80">Tu zona pagada</div>
              <h2 className="mt-1 flex items-center gap-2 text-[22px] font-bold capitalize">
                <MapPinned className="h-5 w-5 opacity-90" /> {zonaPagada.zona_nombre}
              </h2>
              <p className="mt-0.5 text-[12.5px] opacity-85"><span className="capitalize">{zonaPagada.nivel}</span> · {planZona(zonaPagada)}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-px sm:grid-cols-3" style={{ background: "rgba(255,255,255,0.18)" }}>
            {[
              { v: zonaPagada.costo_por_intake != null ? formatCOP(zonaPagada.costo_por_intake) : "—", l: "Costo por cada cliente conseguido" },
              { v: zonaPagada.vistas_30d.toLocaleString("es-CO"), l: "Visitas a tus inmuebles este mes" },
              { v: zonaPagada.intakes_mes, l: "Inmuebles nuevos este mes" },
            ].map((k) => (
              <div key={k.l} className="px-5 py-4 sm:px-6" style={{ background: "rgba(8,60,35,0.28)" }}>
                <div className="text-[24px] font-bold tabular-nums leading-tight">{k.v}</div>
                <div className="mt-0.5 text-[12px] opacity-85">{k.l}</div>
              </div>
            ))}
          </div>
        </section>
      )}

      <ComparablesSection />

      {/* Información del mercado */}
      {zonaPagada && (
        <div>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>
              Información del mercado <span className="font-normal" style={{ color: C.muted }}>· {intel?.nombre ?? zonaPagada.zona_nombre}</span>
            </h2>
            <span className="text-[11.5px]" style={{ color: C.muted }}>Se actualiza cada semana o cada mes, no al instante.</span>
          </div>
          {intelError || !intel ? (
            <EmptyBlock icon={BarChart2} msg="Aún no tenemos datos de mercado para esta zona." />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              <MercadoCol icon={Home} tone="brand" titulo="Venta" filas={[
                ["Precio por metro cuadrado", intel.mercado.precio_m2_cop ? formatCOP(intel.mercado.precio_m2_cop) : "—"],
                ["Ganancia anual", yieldTxt],
                ["Facilidad de venta", intel.liquidez.categoria ?? "—"],
                ["Tiempo estimado para vender", intel.liquidez.tiempo_estimado_venta ?? "—"],
              ]} />
              <MercadoCol icon={KeyRound} tone="info" titulo="Arriendo de largo plazo" filas={[
                ["Arriendo típico", intel.mercado.arriendo_p50_cop ? formatCOP(intel.mercado.arriendo_p50_cop) : "—"],
                ["Ganancia anual", yieldTxt],
                ["Años para recuperar la inversión", intel.mercado.anos_recupero != null ? intel.mercado.anos_recupero.toFixed(1) : "—"],
              ]} />
              <MercadoCol icon={Sun} tone="warn" titulo="Alquiler por días (tipo Airbnb)" filas={[
                ["Días ocupado", intel.airbnb.ocupacion_pct != null ? `${Math.round(intel.airbnb.ocupacion_pct)}%` : "—"],
                ["Precio promedio por noche", intel.airbnb.adr_cop ? formatCOP(intel.airbnb.adr_cop) : "—"],
                ["Ganancia anual", intel.airbnb.yield_airbnb_pct != null ? `${intel.airbnb.yield_airbnb_pct.toFixed(1)}%` : "—"],
              ]} />
              <MercadoCol icon={ShieldCheck} tone="violet" titulo="Seguridad" filas={[
                ["Qué tan segura es", intel.seguridad.score != null ? `${intel.seguridad.score} de 100` : "—"],
                ["Cómo va cambiando", intel.seguridad.tendencia ?? "—"],
              ]} />
              <MercadoCol icon={TrainFront} tone="info" titulo="Ubicación" filas={[
                ["Distancia al metro", intel.conectividad.dist_metro_km != null ? `${intel.conectividad.dist_metro_km.toFixed(1)} km` : "—"],
                ["Qué tan caminable es", etiquetaCaminable(intel.conectividad.walk_score)],
                ["Colegios cerca", intel.conectividad.n_colegios_1km ?? "—"],
              ]} />
              <MercadoCol icon={TrendingUp} tone="brand" titulo="Valorización" filas={[
                ["Cuánto subió de precio este año", intel.valorizacion.var_anual_pct != null ? signo(intel.valorizacion.var_anual_pct) : "—"],
                ["Lo que se espera que suba en 5 años", intel.valorizacion.proyeccion_5anos_pct != null ? signo(intel.valorizacion.proyeccion_5anos_pct, 0) : "—"],
              ]} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Tarjeta de mercado: encabezado con ícono + filas [etiqueta, valor] con divisores.
function MercadoCol({ icon, tone, titulo, filas }: { icon: typeof Eye; tone: Tone; titulo: string; filas: [string, string | number][] }) {
  return (
    <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 1px 2px rgba(17,20,24,0.04)" }}>
      <div className="flex items-center gap-2.5 px-4 py-3" style={{ borderBottom: `1px solid ${C.line}`, background: TONE[tone].bg }}>
        <IconChip icon={icon} tone={tone} size={28} />
        <h3 className="text-[13px] font-bold" style={{ color: TONE[tone].fg }}>{titulo}</h3>
      </div>
      <dl className="divide-y px-4" style={{ borderColor: C.line }}>
        {filas.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-3 py-2.5" style={{ borderColor: C.line }}>
            <dt className="text-[12.5px]" style={{ color: C.sub }}>{label}</dt>
            <dd className="shrink-0 text-[14px] font-bold tabular-nums first-letter:uppercase" style={{ color: C.ink }}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// ══ Mercado › Inteligencia ═════════════════════════════════════════════════════
// Regla de visualización: scores y tasas acotados 0–100 (inversión, liquidez,
// seguridad, ocupación, walk/transit) llevan anillo. Dinero, conteos, distancias y
// % no acotados (yields, valorización) van como número — un anillo casi vacío para
// un yield del 6% confundiría más de lo que informa.

export function InteligenciaTab() {
  const { data: perfil } = useRealtorPerfil();
  const { data: listings } = useMisListings();

  const zonas = useMemo(() => {
    const map = new Map<string, { nombre: string; nivel: ZonaNivel; patrocinada: boolean }>();
    // zonas patrocinadas primero: son las que sí tienen datos resolubles
    // (comuna/barrio con cd_comuna/id real), vs. el barrio-texto libre del listing.
    for (const z of perfil?.zonas_patrocinadas ?? []) map.set(z.codigo, { nombre: z.nombre, nivel: z.nivel, patrocinada: true });
    for (const l of listings ?? []) {
      if (l.barrio) {
        const code = l.barrio.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "");
        if (!map.has(code)) map.set(code, { nombre: l.barrio, nivel: "barrio", patrocinada: false });
      }
    }
    return Array.from(map.entries()).map(([codigo, v]) => ({ codigo, ...v }));
  }, [perfil, listings]);

  const [selectedZona, setSelectedZona] = useState<string | null>(null);
  const activeZona = selectedZona ?? zonas[0]?.codigo ?? null;
  const activeNivel = zonas.find((z) => z.codigo === activeZona)?.nivel ?? "barrio";

  const { data: intel, isLoading, isError } = useInteligenciaBarrio(activeZona, activeNivel);
  const pctTxt = (v: number | null | undefined, dec = 1) => (v != null ? `${v.toFixed(dec)}%` : "—");

  return (
    <section>
      <PageHeader
        title="Inteligencia de barrio"
        subtitle="Todo lo que necesitas para asesorar a un inversionista: rentabilidad por modalidad, liquidez, seguridad y valorización."
      />

      {zonas.length === 0 ? (
        <EmptyBlock icon={BarChart2} msg="Agrega listings o patrocina una zona para ver métricas de mercado." />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Seleccionar zona de análisis">
            {zonas.map((z) => {
              const on = z.codigo === activeZona;
              return (
                <button
                  key={z.codigo}
                  data-i18n-skip
                  onClick={() => setSelectedZona(z.codigo)}
                  aria-pressed={on}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition"
                  style={on
                    ? { background: C.ink, color: "#fff" }
                    : { background: C.card, color: C.sub, border: `1px solid ${C.line}` }}
                >
                  {z.patrocinada && <MapPinned className="h-3.5 w-3.5" style={{ color: on ? "#7EE2AE" : C.brand }} />}
                  {z.nombre}
                </button>
              );
            })}
          </div>

          {isLoading && (
            <div className="grid gap-4 md:grid-cols-2">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 rounded-2xl" />)}
            </div>
          )}

          {isError && <SectionError title="No pudimos cargar la inteligencia del barrio" msg="Es un corte momentáneo de datos. Reintenta en un momento." onRetry={() => location.reload()} />}

          {!isLoading && !isError && intel && (
            <div className="space-y-4">
              {/* Hero: score de inversión por horizonte */}
              <section className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
                <div className="h-1.5" style={{ background: intel.color_hex ?? C.brand }} />
                <div className="grid gap-5 p-5 lg:grid-cols-[1fr_auto] lg:items-center">
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Score de inversión por horizonte</div>
                    <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <MetricCell label="Corto plazo" ring={intel.scores.corto} value={`${intel.scores.corto ?? "—"}/100`} hint={intel.scores.cat_corto ?? "Airbnb"} />
                      <MetricCell label="Mediano plazo" ring={intel.scores.mediano} value={`${intel.scores.mediano ?? "—"}/100`} hint={intel.scores.cat_mediano ?? "renta media"} />
                      <MetricCell label="Largo plazo" ring={intel.scores.largo} value={`${intel.scores.largo ?? "—"}/100`} hint={intel.scores.cat_largo ?? "renta larga"} />
                    </div>
                  </div>
                  <div className="rounded-xl px-5 py-4 lg:min-w-[220px]" style={{ background: TONE.brand.bg }}>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: TONE.brand.fg }}>
                      <Sparkles className="h-3.5 w-3.5" /> Perfil recomendado
                    </div>
                    <div className="mt-1 text-[18px] font-bold first-letter:uppercase" style={{ color: C.ink }}>{intel.scores.perfil_recomendado ?? "—"}</div>
                    <div className="text-[11.5px]" style={{ color: C.sub }}>mejor uso de la zona</div>
                  </div>
                </div>
              </section>

              <div className="grid items-start gap-4 md:grid-cols-2">
                <IntelGroup icon={Home} tone="brand" title="Venta">
                  <MetricCell label="Liquidez" ring={intel.liquidez.score} value={`${intel.liquidez.score ?? "—"}/100`} hint={intel.liquidez.categoria ?? "facilidad de venta"} />
                  <MetricCell label="Mediana m² venta" value={intel.mercado.precio_m2_cop ? formatCOP(intel.mercado.precio_m2_cop) : "—"} hint="precio por m²" />
                  <MetricCell label="Tiempo estimado de venta" value={intel.liquidez.tiempo_estimado_venta ?? "—"} hint="en el mercado" />
                </IntelGroup>

                <IntelGroup icon={KeyRound} tone="info" title="Renta larga">
                  <MetricCell label="Canon mediano" value={intel.mercado.arriendo_p50_cop ? formatCOP(intel.mercado.arriendo_p50_cop) : "—"} hint="COP / mes" />
                  <MetricCell label="Yield bruto" value={pctTxt(intel.mercado.yield_bruto_pct)} hint="anual sobre precio" accent={TONE.brand.fg} />
                  <MetricCell label="Años de recupero" value={intel.mercado.anos_recupero != null ? intel.mercado.anos_recupero.toFixed(1) : "—"} hint="capital vía arriendo" />
                </IntelGroup>

                <IntelGroup icon={Briefcase} tone="violet" title="Renta media (nómadas 1-3 meses)">
                  <MetricCell label="Precio mediano" value={intel.mercado.precio_renta_media_p50 ? formatCOP(intel.mercado.precio_renta_media_p50) : "—"} hint="COP / mes" />
                  <MetricCell label="Yield renta media" value={pctTxt(intel.mercado.yield_renta_media_pct)} hint="anual" accent={TONE.brand.fg} />
                  <MetricCell label="Listings activos" value={intel.mercado.n_listings_renta_media ?? "—"} hint="oferta actual" />
                  <MetricCell label="Premium vs renta larga" value={intel.mercado.premium_vs_largo_pct != null ? `+${intel.mercado.premium_vs_largo_pct.toFixed(0)}%` : "—"} hint="sobre canon tradicional" />
                </IntelGroup>

                <IntelGroup icon={Sun} tone="warn" title="Renta corta (Airbnb)">
                  <MetricCell label="Ocupación" ring={intel.airbnb.ocupacion_pct != null ? Math.round(intel.airbnb.ocupacion_pct) : null}
                    value={intel.airbnb.ocupacion_pct != null ? `${Math.round(intel.airbnb.ocupacion_pct)}%` : "—"} hint="promedio zona" />
                  <MetricCell label="Tarifa noche" value={intel.airbnb.adr_cop ? formatCOP(intel.airbnb.adr_cop) : "—"} hint="ADR promedio" />
                  <MetricCell label="Yield Airbnb" value={pctTxt(intel.airbnb.yield_airbnb_pct)} hint="anual" accent={TONE.brand.fg} />
                  <MetricCell label="Listings activos" value={intel.airbnb.n_listings ?? "—"} hint="oferta actual" />
                </IntelGroup>

                <IntelGroup icon={ShieldCheck} tone="violet" title="Seguridad">
                  <MetricCell label="Score seguridad" ring={intel.seguridad.score} value={`${intel.seguridad.score ?? "—"}/100`} hint={intel.seguridad.categoria ?? "percepción residente"} />
                  <MetricCell label="Tendencia" value={intel.seguridad.tendencia ?? "—"} hint="últimos periodos" />
                  {intel.seguridad.nota && (
                    <p className="col-span-full rounded-lg px-3 py-2 text-[12px]" style={{ background: C.soft, color: C.sub }}>{intel.seguridad.nota}</p>
                  )}
                </IntelGroup>

                <IntelGroup icon={TrainFront} tone="info" title="Conectividad">
                  <MetricCell label="Al metro" value={intel.conectividad.dist_metro_km != null ? `${intel.conectividad.dist_metro_km.toFixed(1)} km` : "—"} hint="distancia" />
                  <MetricCell label="Colegios a 1km" value={intel.conectividad.n_colegios_1km ?? "—"} hint="cercanos" />
                  <MetricCell label="Caminabilidad" ring={intel.conectividad.walk_score} value={`${intel.conectividad.walk_score ?? "—"}/100`} hint="walk score" />
                  <MetricCell label="Transporte público" ring={intel.conectividad.transit_score} value={`${intel.conectividad.transit_score ?? "—"}/100`} hint="transit score" />
                </IntelGroup>
              </div>

              <IntelGroup icon={TrendingUp} tone="brand" title="Valorización" wide>
                <MetricCell label="Variación anual" value={intel.valorizacion.var_anual_pct != null ? signo(intel.valorizacion.var_anual_pct) : "—"} hint={intel.valorizacion.tendencia ?? "histórico"} accent={TONE.brand.fg} />
                <MetricCell label="Proyección 3 años" value={intel.valorizacion.proyeccion_3anos_pct != null ? signo(intel.valorizacion.proyeccion_3anos_pct, 0) : "—"} hint="estimado" />
                <MetricCell label="Proyección 5 años" value={intel.valorizacion.proyeccion_5anos_pct != null ? signo(intel.valorizacion.proyeccion_5anos_pct, 0) : "—"} hint="estimado" />
              </IntelGroup>

              <p className="text-[11.5px]" style={{ color: C.muted }}>
                Las medianas son nominales; deflactar con IPC (DANE) antes de comparar períodos.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// Grupo de métricas: un solo panel con encabezado y grid interno (sin cajitas anidadas).
function IntelGroup({ icon, tone, title, wide, children }: {
  icon: typeof Eye; tone: Tone; title: string; wide?: boolean; children: React.ReactNode;
}) {
  return (
    <Panel icon={icon} tone={tone} title={title}>
      <div className={`grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2 ${wide ? "lg:grid-cols-3" : ""}`}>{children}</div>
    </Panel>
  );
}
