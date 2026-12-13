// Bandeja › Propietarios (captación): lista y detalle del lead.
// Extraído tal cual de dashboard.tsx (dic 2026, refactor mecánico).
import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, Inbox, MapPin, Bed, Bath, Maximize2, Search, Users, Lock } from "@/lib/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { PoolAbiertoDetail, etapaAbierto } from "./-PoolAbierto";
import { FichaInmueble, filasDeclaradas } from "@/components/FichaInmueble";
import { C } from "./_kit";
import { Avatar, FilterTabs, IconChip, Pill, Steps, TONE, inputCls, type Tone } from "./-ui";
import { formatCOP } from "@/lib/format";
import { datosMinimosCompletos, type ItemAbierto, type ItemAsignado, type ItemPool, type MiListing } from "@/lib/realtorApi";
import { useAbiertos, useAceptarAsignado, useFichaLead, usePublicarAsignado, useRealtorAsignados, useRealtorPool, useTomarDelPool } from "@/hooks/useRealtorDashboard";
import { DDChecklistSection, DeclaradoItem, EditorFichaModal } from "./-EditorFicha";
import { CerrarVendidoModal } from "./-ListingsTab";
import { SectionError, SkeletonRows, relativeTime } from "./-atoms";

// ══ Propietarios (captación) — lista | detalle ══════════════════════════════════

type LeadItem =
  | { kind: "asignado"; id: string; data: ItemAsignado }
  | { kind: "pool"; id: string; data: ItemPool }
  | { kind: "abierto"; id: string; data: ItemAbierto };

type LeadFilter = "pool" | "mios" | "descartados";

// Aún sin realtor, lo esté contactando o no (pool) · ya es mío · dije que no o lo lleva otro.
function leadGrupo(l: LeadItem): LeadFilter {
  if (l.kind === "abierto") return l.data.mi_estado === "mio" ? "mios" : l.data.mi_estado === "descartado" || l.data.mi_estado === "tomado" ? "descartados" : "pool";
  return l.kind === "pool" || l.data.estado === "asignado" ? "pool" : "mios";
}
const leadNuevo = (l: LeadItem) => (l.kind === "abierto" ? l.data.mi_estado === null : l.kind === "asignado" && l.data.estado === "asignado");
const leadPrecio = (l: LeadItem) => (l.kind === "abierto" ? l.data.precio ?? 0 : l.data.precio_esperado);

// El editor y el cierre trabajan con MiListing: la ficha del pool trae los mismos campos.
function abiertoComoListing(d: ItemAbierto): MiListing {
  return {
    ...d, id: d.listing_id, titulo: d.titulo ?? "", precio: d.precio ?? 0, estado: d.listing_estado,
    updated_at: d.created_at, vistas_total: 0, vistas_30d: 0, favoritos: 0, es_propio: false, intake_id: d.id,
    cover_url: d.fotos?.[0] ?? null, direccion_aprox: d.direccion, amenidades: d.amenidades ?? [],
    caracteristicas: d.caracteristicas ?? {},
  };
}

// Etapas del flujo de captación — el stepper del detalle y la barrita de la lista.
// "Documentos" (DD) NO es un paso bloqueante: es opcional (da el sello Verificada),
// por eso no está en la secuencia.
const LEAD_STEPS = ["Aceptar", "Ficha", "Publicar"];

function leadEtapa(lead: LeadItem): { step: number; tone: Tone; txt: string } {
  if (lead.kind === "abierto") return etapaAbierto(lead.data);
  if (lead.kind === "pool") return { step: 0, tone: "info", txt: "Disponible en pool" };
  const a = lead.data;
  if (a.estado === "asignado") return { step: 0, tone: "brand", txt: "Nuevo · requiere respuesta" };
  if (a.listing?.estado === "publicado") return { step: 2, tone: "brand", txt: "Publicado" };
  if (a.listing?.estado === "en_revision") return { step: 2, tone: "info", txt: "En revisión" };
  const c = a.listing ? datosMinimosCompletos(a.listing) : null;
  if (c && !c.ok) return { step: 1, tone: "warn", txt: "Ficha incompleta" };
  return { step: 2, tone: "brand", txt: "Listo para publicar" };
}

export function InboxTab() {
  const { data: asignados, isLoading: loadA, isError: errA } = useRealtorAsignados();
  const { data: pool, isLoading: loadP } = useRealtorPool();
  const { data: abiertos, isLoading: loadAb, isError: errAb } = useAbiertos();

  const [elegido, setFiltro] = useState<LeadFilter | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const leads = useMemo<LeadItem[]>(() => {
    const a: LeadItem[] = (asignados ?? []).map((x) => ({ kind: "asignado", id: x.id, data: x }));
    const p: LeadItem[] = (pool ?? []).map((x) => ({ kind: "pool", id: x.id, data: x }));
    const ab: LeadItem[] = (abiertos ?? []).map((x) => ({ kind: "abierto", id: x.id, data: x }));
    // Primero los que ya estoy contactando (otro se los puede quedar), luego los nuevos;
    // en los míos, lo que falta publicar antes que lo publicado.
    const rank = (l: LeadItem) =>
      l.kind === "abierto" ? (l.data.mi_estado === "contactando" ? 0 : l.data.mi_estado === "mio" ? 2 : 1) : 1;
    return [...a, ...p, ...ab].sort((x, y) =>
      rank(x) !== rank(y) ? rank(x) - rank(y) : y.data.created_at.localeCompare(x.data.created_at),
    );
  }, [asignados, pool, abiertos]);

  const cuenta = useMemo(() => {
    const n = (g: LeadFilter) => leads.filter((l) => leadGrupo(l) === g).length;
    return { pool: n("pool"), mios: n("mios"), descartados: n("descartados") };
  }, [leads]);
  // Abre en los que buscan realtor; si no hay, en los míos.
  const filtro: LeadFilter = elegido ?? (cuenta.pool === 0 && cuenta.mios > 0 ? "mios" : "pool");

  const visibles = useMemo(() => {
    let out = leads.filter((l) => leadGrupo(l) === filtro);
    const q = busqueda.trim().toLowerCase();
    if (q) {
      out = out.filter((l) => {
        const d = l.data;
        const owner = l.kind === "asignado" ? l.data.owner_nombre : l.kind === "abierto" ? l.data.titulo ?? "" : "";
        return `${d.barrio} ${d.municipio} ${d.tipo_inmueble} ${owner}`.toLowerCase().includes(q);
      });
    }
    return out;
  }, [leads, filtro, busqueda]);

  // Sobre TODOS (no solo los visibles): al quedárselo, el inmueble cambia de filtro y
  // el detalle debe seguir abierto.
  const selected = leads.find((l) => l.id === selectedId) ?? null;
  const loading = loadA || loadP || loadAb;

  if (loading) {
    return (
      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <SkeletonRows n={5} />
        <Skeleton className="hidden h-96 rounded-2xl lg:block" />
      </div>
    );
  }

  if (errA || errAb) return <SectionError title="No pudimos cargar tus asignados" msg="Parece un corte momentáneo de conexión — tus propietarios y leads están a salvo. Vuelve a intentar en un segundo." onRetry={() => location.reload()} />;

  return (
    <div>
      <p className="mb-4 hidden text-[13px] sm:block" style={{ color: C.sub }}>
        Propietarios de tu zona que buscan un agente inmobiliario. Llama al que te interese: si te da permiso, el inmueble queda solo a tu nombre.
      </p>
      {/* grid-cols-1 + min-w-0: sin esto la columna única crecía al ancho de su
          contenido (filtros/filas sin salto) y la lista se salía de la pantalla. */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
        {/* Lista */}
        <div className={`min-w-0 ${selected ? "hidden lg:block" : ""}`}>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por barrio o tipo"
              className={`${inputCls} rounded-xl pl-9`}
              aria-label="Buscar leads"
            />
          </div>
          <div className="mt-3" data-tour="bandeja-filtros">
            <FilterTabs
              label="Filtrar propietarios"
              value={filtro}
              onChange={setFiltro}
              options={[
                { v: "pool", label: "Pool", n: cuenta.pool },
                { v: "mios", label: "Míos", n: cuenta.mios },
                { v: "descartados", label: "Descartados", n: cuenta.descartados },
              ]}
            />
          </div>

          <div className="mt-3 overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            {visibles.length === 0 && (
              <div className="px-4 py-12 text-center">
                <Inbox className="mx-auto h-5 w-5" style={{ color: C.muted, opacity: 0.5 }} />
                <p className="mx-auto mt-2 max-w-[240px] text-sm" style={{ color: C.muted }}>
                  {filtro === "pool"
                    ? "Nadie busca un agente inmobiliario por ahora. Cuando alguien de tu zona pida uno, aparecerá aquí."
                    : filtro === "descartados" ? "Aquí quedan los que no te interesan y los que ya lleva otro agente inmobiliario."
                    : "Aún no tienes inmuebles de propietarios. Mira los del Pool."}
                </p>
              </div>
            )}
            {visibles.map((l, i) => (
              <LeadListRow
                key={l.id}
                lead={l}
                active={l.id === selectedId}
                first={i === 0}
                onClick={() => setSelectedId(l.id)}
              />
            ))}
          </div>
        </div>

        {/* Detalle */}
        <div className={`min-w-0 ${selected ? "" : "hidden lg:block"}`}>
          {selected?.kind === "abierto" ? (
            <AbiertoDetail key={selected.id} item={selected.data} onBack={() => setSelectedId(null)} />
          ) : selected ? (
            <LeadDetail lead={selected} onBack={() => setSelectedId(null)} />
          ) : (
            <div className="grid h-full min-h-[360px] place-items-center rounded-2xl border border-dashed" style={{ borderColor: C.line, background: C.card }}>
              <div className="max-w-xs px-6 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl" style={{ background: C.soft, color: C.muted }}>
                  <Inbox className="h-5 w-5" />
                </span>
                <p className="mt-3 text-[14px] font-semibold" style={{ color: C.ink }}>Selecciona un propietario</p>
                <p className="mt-1 text-[12.5px]" style={{ color: C.muted }}>Verás toda la ficha de su inmueble para decidir si te interesa.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function AbiertoDetail({ item, onBack }: { item: ItemAbierto; onBack: () => void }) {
  const [modal, setModal] = useState<"editar" | "vendido" | null>(null);
  return (
    <>
      <PoolAbiertoDetail item={item} onBack={onBack} onEditar={() => setModal("editar")} onVendido={() => setModal("vendido")}
        documentos={<DDChecklistSection intakeId={item.id} />} />
      {modal === "editar" && <EditorFichaModal listing={abiertoComoListing(item)} onClose={() => setModal(null)} />}
      {modal === "vendido" && <CerrarVendidoModal listing={abiertoComoListing(item)} onClose={() => setModal(null)} />}
    </>
  );
}

function LeadListRow({
  lead,
  active,
  first,
  onClick,
}: {
  lead: LeadItem;
  active: boolean;
  first: boolean;
  onClick: () => void;
}) {
  const d = lead.data;
  const esNuevo = leadNuevo(lead);
  const titulo = lead.kind === "asignado" ? lead.data.owner_nombre
    : lead.kind === "abierto" ? `${lead.data.tipo_inmueble} en ${lead.data.operacion}` : "Solicitud sin asignar";
  const foto = lead.kind === "abierto" ? lead.data.fotos?.[0] : null;
  const et = leadEtapa(lead);

  return (
    <button
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={`flex w-full gap-3 border-l-[3px] px-4 py-3.5 text-left transition ${active ? "" : "hover:bg-black/[0.02]"}`}
      style={{
        borderTop: first ? undefined : `1px solid ${C.line}`,
        borderLeftColor: active ? C.brand : "transparent",
        background: active ? TONE.brand.bg : esNuevo ? "#FBFDFB" : undefined,
      }}
    >
      {foto ? <img src={foto} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
        : lead.kind === "asignado" ? <Avatar name={lead.data.owner_nombre} size={36} />
        : <IconChip icon={Users} tone="info" size={36} />}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className={`truncate text-[14px] first-letter:uppercase ${esNuevo ? "font-bold" : "font-semibold"}`} style={{ color: C.ink }}>{titulo}</span>
          <span className="shrink-0 text-[11px]" style={{ color: C.muted }}>{relativeTime(d.created_at)}</span>
        </span>
        <span className="mt-0.5 block truncate text-[12.5px]" style={{ color: C.sub }}>
          {lead.kind === "abierto" ? d.barrio : <><span className="capitalize">{d.tipo_inmueble}</span> en {d.barrio}</>} · <span className="font-semibold tabular-nums" style={{ color: C.ink }}>{formatCOP(leadPrecio(lead))}</span>
        </span>
        <span className="mt-2 flex items-center gap-2">
          <span className="flex flex-1 gap-1" aria-hidden>
            {LEAD_STEPS.map((s, i) => (
              <span key={s} className="h-1 flex-1 rounded-full"
                style={{ background: lead.kind === "pool" ? C.soft : i < et.step ? C.brand : i === et.step ? TONE[et.tone].solid : C.soft }} />
            ))}
          </span>
          <span className="shrink-0 text-[11px] font-semibold" style={{ color: TONE[et.tone].fg }}>{et.txt}</span>
        </span>
      </span>
    </button>
  );
}

// Estado como pill con tono.
function LeadStatus({ lead }: { lead: LeadItem }) {
  const et = leadEtapa(lead);
  return <Pill tone={et.tone} dot>{et.txt}</Pill>;
}

// ── Detalle del lead ───────────────────────────────────────────────────────────

function LeadDetail({ lead, onBack }: { lead: Exclude<LeadItem, { kind: "abierto" }>; onBack: () => void }) {
  const publicar = usePublicarAsignado();
  const aceptar  = useAceptarAsignado();
  const tomar    = useTomarDelPool();
  const [editandoFicha, setEditandoFicha] = useState(false);

  const d = lead.data;
  const asignado = lead.kind === "asignado" ? lead.data : null;
  const esNuevo = asignado?.estado === "asignado";
  const ddOk = asignado?.due_diligence.documentos_completos ?? false;
  const completeness = asignado?.listing ? datosMinimosCompletos(asignado.listing) : null;
  const et = leadEtapa(lead);

  let nextStep: { titulo: string; texto: string; accion?: { label: string; run: () => void; pending: boolean } };
  if (lead.kind === "pool") {
    nextStep = {
      titulo: "Tómalo antes que otro agente",
      // Alineado con asignador_service: llega al Pool porque el asignado no aceptó en
      // 24 h (o no había a quién asignarlo); lo ven solo patrocinadores de la zona.
      texto: "Quedó libre porque el agente asignado no lo aceptó en 24 horas (o no había a quién asignárselo). Lo ven solo los agentes de esta zona y el primero que lo tome se lo queda. Al tomarlo tienes 24 horas para aceptarlo; si no, vuelve al Pool.",
      accion: { label: tomar.isPending ? "Tomando…" : "Tomar inmueble", run: () => tomar.mutate(d.id), pending: tomar.isPending },
    };
  } else if (esNuevo) {
    nextStep = {
      titulo: "Acepta al propietario",
      texto: "Acepta este inmueble para completar la ficha y publicarlo.",
      accion: { label: aceptar.isPending ? "Aceptando…" : "Aceptar inmueble", run: () => aceptar.mutate(d.id), pending: aceptar.isPending },
    };
  } else if (asignado?.listing?.estado === "publicado") {
    nextStep = {
      titulo: "Publicado en el mapa",
      texto: ddOk
        ? "Listo. Tu aviso está publicado y con el sello «Verificada»."
        : "Tu aviso ya está en el mapa. Verifica los documentos para ganar el sello «Verificada».",
    };
  } else if (asignado?.listing?.estado === "en_revision") {
    nextStep = {
      titulo: "En revisión",
      texto: "Este aviso está en revisión por un administrador. No requiere acción de tu parte por ahora.",
    };
  } else if (completeness && !completeness.ok) {
    nextStep = {
      titulo: "Completa la ficha",
      texto: "Completa los datos mínimos del aviso para poder publicar.",
      accion: { label: "Completar ficha", run: () => setEditandoFicha(true), pending: false },
    };
  } else {
    // Los documentos (DD) NO bloquean la publicación: muchas veces no se tiene
    // todo al inicio. Verificarlos da el sello «Verificada», no es requisito.
    nextStep = {
      titulo: "Listo para publicar",
      texto: ddOk
        ? "Todo listo. Al publicar, aparece en el mapa al instante."
        : "Puedes publicar ya. Verifica los documentos cuando los tengas para ganar el sello «Verificada».",
      accion: { label: publicar.isPending ? "Publicando…" : "Publicar listing", run: () => publicar.mutate(d.id), pending: publicar.isPending },
    };
  }

  const specs = asignado
    ? [
        asignado.declarado.area_m2 && { icon: Maximize2, txt: `${asignado.declarado.area_m2} m²` },
        asignado.declarado.habitaciones != null && { icon: Bed, txt: `${asignado.declarado.habitaciones} hab` },
        asignado.declarado.banos != null && { icon: Bath, txt: `${asignado.declarado.banos} baños` },
      ].filter(Boolean) as { icon: typeof Bed; txt: string }[]
    : [];

  // Toda la ficha (descripción, fotos, características…) para decidir con información.
  const ficha = useFichaLead(d.id);
  // Aún decide (nuevo asignado o libre en el Pool): primero ve todo y decide al final.
  const decidiendo = lead.kind === "pool" || esNuevo;

  const siguientePaso = (
    <div className="space-y-4 px-5 py-4" style={{ borderBottom: decidiendo ? undefined : `1px solid ${C.line}`, background: "#FCFBF8" }}>
      {lead.kind === "asignado" && <Steps steps={LEAD_STEPS} current={et.step} />}
      <div
        className="flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
        style={{ background: TONE[et.tone].bg, boxShadow: `inset 0 0 0 1px ${TONE[et.tone].line}` }}
      >
        <div className="min-w-0">
          <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: TONE[et.tone].fg }}>Siguiente paso</div>
          <div className="mt-0.5 text-[14px] font-semibold" style={{ color: C.ink }}>{nextStep.titulo}</div>
          <p className="text-[12.5px]" style={{ color: C.sub }}>{nextStep.texto}</p>
        </div>
        {nextStep.accion && (
          <button
            onClick={nextStep.accion.run}
            disabled={nextStep.accion.pending}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-50"
            style={{ background: C.brand }}
          >
            {nextStep.accion.label} <ArrowRight className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 1px 2px rgba(17,20,24,0.04)" }}>
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4" style={{ borderBottom: `1px solid ${C.line}` }}>
        <div className="flex min-w-0 items-center gap-3">
          <button
            onClick={onBack}
            className="shrink-0 rounded-xl p-1.5 transition hover:opacity-70 lg:hidden"
            style={{ border: `1px solid ${C.line}`, color: C.muted }}
            aria-label="Volver a la lista"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          {asignado ? <Avatar name={asignado.owner_nombre} size={44} /> : <IconChip icon={Users} tone="info" size={44} />}
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-bold" style={{ color: C.ink }}>
              {asignado ? asignado.owner_nombre : "Inmueble del pool"}
            </h2>
            <p className="text-[12px]" style={{ color: C.muted }}>
              {lead.kind === "pool" ? "Libre en el Pool de tu zona" : "Asignado por tu zona"} · recibido {relativeTime(d.created_at)}
            </p>
          </div>
        </div>
        <LeadStatus lead={lead} />
      </div>

      {/* Ya lo aceptó: su siguiente paso va arriba. Si aún decide, va al final (tras ver todo). */}
      {!decidiendo && siguientePaso}

      <div className="grid gap-5 px-5 py-5 md:grid-cols-2">
        {/* Propiedad */}
        <section className="rounded-xl p-4" style={{ background: C.soft }}>
          <h3 className="text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Propiedad</h3>
          <div className="mt-2 text-[24px] font-bold tabular-nums tracking-tight" style={{ color: C.ink }}>
            {formatCOP(d.precio_esperado)}
          </div>
          <p className="text-[12px] capitalize" style={{ color: C.muted }}>{d.operacion}</p>
          {d.comision_pct != null && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] font-bold"
              style={{ background: "rgba(15,138,79,0.1)", color: C.brand }}
              title="Comisión que ofrece el propietario al agente inmobiliario que cierre">
              Comisión {d.comision_pct}% {d.operacion === "venta" ? "del precio" : "del canon"}
            </div>
          )}
          <p className="mt-2 flex items-center gap-1 text-[13px]" style={{ color: C.ink }}>
            <MapPin className="h-3.5 w-3.5" style={{ color: C.muted }} />
            <span><span className="capitalize">{d.tipo_inmueble}</span> en {d.barrio}, {d.municipio}</span>
          </p>
          {asignado && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {specs.length === 0 && <span className="text-[12px]" style={{ color: C.muted }}>Sin características declaradas</span>}
              {specs.map(({ icon: Icon, txt }) => (
                <span key={txt} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium" style={{ background: C.card, color: C.ink }}>
                  <Icon className="h-3.5 w-3.5" style={{ color: C.muted }} />{txt}
                </span>
              ))}
            </div>
          )}
        </section>

        {/* Declarado por el propietario */}
        <section className="rounded-xl p-4" style={{ border: `1px solid ${C.line}` }}>
          <h3 className="text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Declarado por el propietario</h3>
          {asignado || ficha.data ? (
            <>
              <ul className="mt-2 divide-y" style={{ borderColor: C.line }}>
                {filasDeclaradas(d.operacion, ficha.data?.declaraciones ?? asignado?.declarado).map(([label, v]) => (
                  typeof v === "string"
                    ? <li key={label} className="flex items-center justify-between gap-2 py-2 text-[13px]" style={{ borderColor: C.line }}>
                        <span style={{ color: C.ink }}>{label}</span><span className="font-semibold" style={{ color: C.ink }}>{v}</span>
                      </li>
                    : <DeclaradoItem key={label} label={label} value={v} />
                ))}
              </ul>
              {typeof ficha.data?.declaraciones?.notas_owner === "string" && ficha.data.declaraciones.notas_owner.trim() && (
                <p className="mt-2 break-words text-[12.5px] italic" style={{ color: C.sub }}>“{ficha.data.declaraciones.notas_owner}”</p>
              )}
            </>
          ) : (
            <p className="mt-3 flex items-start gap-2 text-[13px]" style={{ color: C.sub }}>
              <Lock className="mt-0.5 h-4 w-4 shrink-0" style={{ color: C.muted }} />
              Los datos del propietario se revelan al tomar el inmueble.
            </p>
          )}
        </section>

        {/* Ficha COMPLETA: fotos, características, descripción, cómo se entra, ubicación. */}
        <section className="md:col-span-2">
          {ficha.isLoading && <Skeleton className="h-64 rounded-xl" />}
          {ficha.isError && <p className="text-[13px]" style={{ color: C.muted }}>No pudimos cargar la ficha completa del inmueble.</p>}
          {ficha.data && <FichaInmueble data={ficha.data} ubicacionAproximada={ficha.data.ubicacion_aproximada} sinDeclaraciones />}
        </section>

        {/* Due diligence interactiva: el realtor verifica item por item */}
        {asignado && !esNuevo && !ddOk && (
          <DDChecklistSection intakeId={asignado.id} />
        )}

        {asignado && ddOk && completeness && !completeness.ok && asignado.listing && (
          <section className="md:col-span-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Campos de la ficha por completar</h3>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {completeness.faltan.map((f) => (
                <Pill key={f} tone="warn">{f}</Pill>
              ))}
            </div>
          </section>
        )}
      </div>

      {decidiendo && <div style={{ borderTop: `1px solid ${C.line}` }}>{siguientePaso}</div>}

      {editandoFicha && asignado?.listing && (
        <EditorFichaModal
          listing={{
            id: asignado.listing.id,
            titulo: asignado.listing.titulo ?? "",
            tipo_inmueble: asignado.listing.tipo_inmueble ?? "apartamento",
            operacion: asignado.listing.operacion ?? "venta",
            precio: asignado.listing.precio ?? 0,
            barrio: asignado.listing.barrio ?? "",
            estado: "borrador",
            updated_at: new Date().toISOString(),
            vistas_total: 0, vistas_30d: 0, favoritos: 0,
            es_propio: false, cover_url: null,
            descripcion: null,
            area_m2: asignado.listing.area_m2,
            habitaciones: asignado.listing.habitaciones,
            banos: asignado.listing.banos,
            parqueaderos: null, estrato: null, antiguedad_anios: null,
            direccion_aprox: null, nombre_edificio: null, administracion: null,
            amenidades: [], lat: null, lon: null,
            area_lote_m2: null, amoblado: null, mascotas: null, permite_airbnb: null,
            tour_url: null, video_url: null, caracteristicas: {},
            matricula_inmobiliaria: null, cedula_catastral: null,
          }}
          onClose={() => setEditandoFicha(false)}
        />
      )}
    </div>
  );
}
