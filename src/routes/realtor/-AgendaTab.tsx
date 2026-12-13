// Bandeja › Visitas e Interesados. Extraído tal cual de dashboard.tsx (dic 2026, refactor mecánico).
import { useContext, useEffect, useState } from "react";
import { ArrowRight, Plus, Heart, Home, MapPin, X, ClipboardList, Trophy, TrendingUp, CalendarClock, Calendar, CheckCircle, Flame, Clock, Phone, Mail, Check, ChevronDown } from "@/lib/icons";
import { CalendarDateTimePicker } from "@/components/CalendarDatePicker";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { CalendarioVisitas, googleCalendarUrl } from "./-CalendarioVisitas";
import { AccesoInfo } from "@/components/FichaInmueble";
import { C } from "./_kit";
import { Avatar, EmptyBlock, Panel, Pill, Steps, TONE, useModalA11y, type Tone } from "./-ui";
import { formatCOP } from "@/lib/format";
import { Name } from "@/lib/i18n";
import { type Agenda, type MiListing, type VisitaSolicitud } from "@/lib/realtorApi";
import { useActualizarVisita, useCrearVisitaManual, useAgenda, useMisListings } from "@/hooks/useRealtorDashboard";
import { Field, edInputCls } from "./-EditorFicha";
import { CerrarVendidoModal } from "./-ListingsTab";
import { GoToSection, SectionError, SkeletonRows, horaVisita, relativeTime, slaVencido } from "./-atoms";

// ══ Visitas — 1 por confirmar → 2 agendadas → 3 en seguimiento → terminadas ════

export function AgendaTab() {
  const { data, isLoading, isError } = useAgenda();
  const actualizar = useActualizarVisita();

  if (isLoading) {
    return (
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-2xl" />
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    );
  }
  if (isError || !data) return <SectionError title="No pudimos cargar tu agenda" msg="Tus visitas y solicitudes están guardadas. Suele ser un corte momentáneo; reintenta en un segundo." onRetry={() => location.reload()} />;

  return <AgendaBody data={data} actualizar={actualizar} />;
}

// Etiqueta de día relativa: Hoy / Mañana / "jue 17 jul".
function etiquetaDia(ms: number): string {
  if (!Number.isFinite(ms)) return "Sin fecha acordada";
  const d = new Date(ms);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const dia = new Date(d); dia.setHours(0, 0, 0, 0);
  const diff = Math.round((dia.getTime() - hoy.getTime()) / 86_400_000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Mañana";
  return d.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "short" });
}

// Visitas = UN flujo por comprador, no paneles sueltos. Cada visita vive en una
// etapa numerada; arriba se ven las 4 con su contador y abajo solo la elegida.
//   1 Por confirmar (pendiente) → 2 Agendadas (confirmada) → 3 En seguimiento
//   (realizada + interesado/oferta: oportunidad VIVA) → Terminadas (no siguen).
// Antes "Historial" mezclaba lo vivo (interesado/oferta) con lo muerto → se partió.
type EtapaVisita = "confirmar" | "agendadas" | "seguimiento" | "terminadas";

const ETAPAS_VISITA: { id: EtapaVisita; n: string; label: string; hint: string; tone: Tone }[] = [
  { id: "confirmar",   n: "1", label: "Por confirmar",  hint: "Pidieron visita: confírmala",       tone: "warn" },
  { id: "agendadas",   n: "2", label: "Agendadas",      hint: "Tienen fecha: marca cómo terminó",  tone: "info" },
  { id: "seguimiento", n: "3", label: "En seguimiento", hint: "Ya visitaron: llévalos a oferta",   tone: "brand" },
  { id: "terminadas",  n: "✓", label: "Terminadas",     hint: "No siguen: canceladas o perdidas",  tone: "neutral" },
];

function etapaVisita(estado: VisitaSolicitud["estado"], resultado?: VisitaSolicitud["resultado"] | null): EtapaVisita {
  if (estado === "pendiente") return "confirmar";
  if (estado === "confirmada") return "agendadas";
  if (estado === "realizada" && resultado !== "descartado") return "seguimiento";
  return "terminadas";
}

// Recorrido completo del comprador (barrita de progreso en "En seguimiento").
const VISITA_PASOS = ["Pidió visita", "Agendada", "Visitó", "Oferta"];
const pasoVisita = (v: VisitaSolicitud) => (v.resultado === "oferta" ? 3 : 2);

function EtapasVisitaNav({ value, onChange, cuenta, alerta, vertical = false }: {
  value: EtapaVisita; onChange: (e: EtapaVisita) => void; cuenta: Record<EtapaVisita, number>; alerta: boolean;
  /** Escritorio: columna angosta a la izquierda en vez de 4 cajas a todo lo ancho. */
  vertical?: boolean;
}) {
  return (
    <div role="group" aria-label="Etapas de la visita" data-tour="visitas-etapas" className={vertical ? "flex flex-col gap-1.5" : "grid grid-cols-2 gap-2 sm:grid-cols-4"}>
      {ETAPAS_VISITA.map((e) => {
        const on = value === e.id;
        const t = TONE[e.tone];
        const urgente = e.id === "confirmar" && alerta;
        return (
          <button
            key={e.id}
            type="button"
            aria-pressed={on}
            data-testid={`etapa-${e.id}`}
            onClick={() => onChange(e.id)}
            className="flex min-h-[56px] items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            style={on
              ? { background: t.bg, borderColor: t.solid, boxShadow: `inset 0 0 0 1px ${t.solid}` }
              : { background: C.card, borderColor: C.line }}
          >
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold"
              style={on ? { background: t.solid, color: "#fff" } : { background: C.soft, color: C.sub }}>
              {e.n}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-[13px] font-semibold" style={{ color: on ? t.fg : C.ink }}>{e.label}</span>
                {urgente && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE.bad.solid }} aria-label="hay visitas fuera de tiempo" />}
              </span>
              <span className={`truncate text-[11px] ${vertical ? "block" : "hidden sm:block"}`} style={{ color: C.muted }}>{e.hint}</span>
            </span>
            <span className="shrink-0 text-[18px] font-bold tabular-nums" style={{ color: cuenta[e.id] > 0 ? (on ? t.fg : C.ink) : C.muted }}>
              {cuenta[e.id]}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function AgendaBody({ data, actualizar }: { data: Agenda; actualizar: ReturnType<typeof useActualizarVisita> }) {
  const [elegida, setElegida] = useState<EtapaVisita | null>(null);
  const [verTodas, setVerTodas] = useState<Partial<Record<EtapaVisita, boolean>>>({});
  // Celular (acordeón): etapas desplegadas. null = aún no tocó → abre la que pide acción.
  const [abiertasSel, setAbiertasSel] = useState<EtapaVisita[] | null>(null);
  const isMobile = useIsMobile();
  // Lista (por etapas) o Calendario (como Google Calendar). Se recuerda.
  const [vista, setVistaRaw] = useState<"lista" | "calendario">(() =>
    typeof window !== "undefined" && localStorage.getItem("visitas_vista") === "calendario" ? "calendario" : "lista");
  const setVista = (v: "lista" | "calendario") => { setVistaRaw(v); try { localStorage.setItem("visitas_vista", v); } catch { /* modo privado */ } };
  const [movida, setMovida] = useState<{ nombre: string; etapa: EtapaVisita } | null>(null);
  const [registrarInit, setRegistrarInit] = useState<RegistrarInit | null>(null);
  const [cerrandoListing, setCerrandoListing] = useState<MiListing | null>(null);
  const { data: misListings = [] } = useMisListings();
  const goTo = useContext(GoToSection);
  const visitas = data.visitas;

  // Pasos siguientes tras el resultado de una visita:
  const agendarSeguimiento = (v: VisitaSolicitud) =>
    setRegistrarInit({ listingId: v.listing_url, nombre: v.nombre, telefono: v.telefono ?? undefined });
  const reportarCierre = (v: VisitaSolicitud) => {
    const ml = misListings.find((l) => l.id === v.listing_url);
    if (ml) setCerrandoListing(ml);
  };
  const puedeCerrarDesdeVisita = (v: VisitaSolicitud) => misListings.some((l) => l.id === v.listing_url && l.estado !== "cerrado");

  // Toda acción pasa por aquí: si la visita cambia de etapa, se avisa con un atajo
  // a donde quedó (antes "desaparecía" de la lista y no se sabía a dónde se fue).
  const mover = (
    v: VisitaSolicitud,
    estado: "confirmada" | "realizada" | "cancelada" | "no_asistio",
    opts?: { resultado?: "interesado" | "oferta" | "descartado"; fecha_visita?: string; nota?: string },
  ) => {
    const antes = etapaVisita(v.estado, v.resultado);
    const despues = etapaVisita(estado, opts?.resultado ?? (estado === "realizada" ? v.resultado : null));
    actualizar.mutate({ id: v.id, estado, ...opts }, {
      onSuccess: () => { if (despues !== antes) setMovida({ nombre: v.nombre, etapa: despues }); },
    });
  };

  const porEtapa: Record<EtapaVisita, VisitaSolicitud[]> = { confirmar: [], agendadas: [], seguimiento: [], terminadas: [] };
  for (const v of visitas) porEtapa[etapaVisita(v.estado, v.resultado)].push(v);
  // Por confirmar: primero las vencidas, luego Pro, luego las más antiguas.
  porEtapa.confirmar.sort((a, b) =>
    Number(slaVencido(b)) - Number(slaVencido(a)) || Number(b.es_pro) - Number(a.es_pro) || a.created_at.localeCompare(b.created_at));
  porEtapa.agendadas.sort((a, b) => horaVisita(a) - horaVisita(b));
  // Seguimiento: las que van a oferta arriba (más cerca del cierre), luego lo más reciente.
  const reciente = (a: VisitaSolicitud, b: VisitaSolicitud) => (b.fecha_visita ?? b.created_at).localeCompare(a.fecha_visita ?? a.created_at);
  porEtapa.seguimiento.sort((a, b) => Number(b.resultado === "oferta") - Number(a.resultado === "oferta") || reciente(a, b));
  porEtapa.terminadas.sort(reciente);
  const cuenta = {
    confirmar: porEtapa.confirmar.length, agendadas: porEtapa.agendadas.length,
    seguimiento: porEtapa.seguimiento.length, terminadas: porEtapa.terminadas.length,
  };

  // Abre en la primera etapa que pide acción; el realtor puede cambiarla.
  const etapa: EtapaVisita = elegida
    ?? (["confirmar", "agendadas", "seguimiento"] as const).find((e) => cuenta[e] > 0)
    ?? "terminadas";
  const abiertas = abiertasSel ?? [etapa];
  const alternar = (e: EtapaVisita) =>
    setAbiertasSel(abiertas.includes(e) ? abiertas.filter((x) => x !== e) : [...abiertas, e]);
  const irA = (e: EtapaVisita) => {
    setElegida(e); setMovida(null);
    if (!abiertas.includes(e)) setAbiertasSel([...abiertas, e]);
  };

  const porDia = new Map<string, VisitaSolicitud[]>();
  for (const v of porEtapa.agendadas) {
    const k = etiquetaDia(horaVisita(v));
    porDia.set(k, [...(porDia.get(k) ?? []), v]);
  }

  const props = (v: VisitaSolicitud) => ({
    visita: v,
    pending: actualizar.isPending && actualizar.variables?.id === v.id,
    onEstado: (estado: "confirmada" | "realizada" | "cancelada" | "no_asistio", opts?: { resultado?: "interesado" | "oferta" | "descartado"; fecha_visita?: string; nota?: string }) =>
      mover(v, estado, opts),
  });

  const registrarBtn = (
    <button
      type="button"
      onClick={() => setRegistrarInit({})}
      className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-semibold transition hover:bg-black/[0.03]"
      style={{ borderColor: C.line, color: C.sub }}
    >
      <Plus className="h-4 w-4" style={{ color: C.brand }} /> Registrar visita
    </button>
  );

  if (visitas.length === 0) {
    return (
      <>
        <div className="mb-4 flex justify-end">{registrarBtn}</div>
        <EmptyBlock
          icon={Calendar}
          title="Aún no tienes solicitudes de visita"
          msg="Cuando alguien agende una visita a uno de tus inmuebles desde el mapa, aparecerá aquí. También puedes registrar a mano una visita que agendaste por fuera."
        />
        {registrarInit && <RegistrarVisitaModal initial={registrarInit} onClose={() => setRegistrarInit(null)} />}
      </>
    );
  }

  const LIMIT = 8;
  const vacio: Record<EtapaVisita, string> = {
    confirmar: "Todo confirmado. No hay solicitudes esperando respuesta.",
    agendadas: "No tienes visitas agendadas por ahora.",
    seguimiento: "Nadie en seguimiento. Cuando una visita termine con «Interesado» o «Hará oferta», sigue aquí hasta el cierre.",
    terminadas: "Aquí quedan las visitas canceladas, las que no asistieron y las que no siguieron.",
  };

  // Lista de una etapa. Celular (acordeón): filas una debajo de otra.
  // Escritorio (grid): cada visita es una tarjeta, en 2 columnas si hay ancho.
  const contenido = (e: EtapaVisita, grid = false) => {
    const lista = porEtapa[e];
    const todas = !!verTodas[e];
    const vis = todas ? lista : lista.slice(0, LIMIT);
    const verMas = lista.length > LIMIT && (
      <button onClick={() => setVerTodas((x) => ({ ...x, [e]: !todas }))}
        className={`min-h-[44px] px-5 py-3 text-left text-[12.5px] font-semibold hover:underline ${grid ? "col-span-full" : "w-full"}`}
        style={{ color: TONE.brand.fg, borderTop: grid ? undefined : `1px solid ${C.line}` }}>
        {todas ? "Ver menos" : `Ver ${lista.length - LIMIT} más`}
      </button>
    );
    if (lista.length === 0) {
      return (
        <p className={`flex items-center gap-2 px-5 py-6 text-[13px] ${grid ? "rounded-2xl" : ""}`}
          style={{ color: C.muted, ...(grid ? { background: C.card, border: `1px solid ${C.line}` } : {}) }}>
          <CheckCircle className="h-4 w-4 shrink-0" style={{ color: C.good }} /> {vacio[e]}
        </p>
      );
    }
    // En grid cada fila va en su propia tarjeta (sin el borde superior de "lista").
    const fila = (v: VisitaSolicitud, i: number) => {
      const first = grid || i === 0;
      const nodo = e === "seguimiento" ? (
        <SeguimientoRow
          v={v}
          first={first}
          pending={actualizar.isPending && actualizar.variables?.id === v.id}
          puedeCerrar={puedeCerrarDesdeVisita(v)}
          onOferta={() => mover(v, "realizada", { resultado: "oferta" })}
          onPerdido={() => mover(v, "realizada", { resultado: "descartado" })}
          onOtraVisita={() => agendarSeguimiento(v)}
          onCierre={() => reportarCierre(v)}
        />
      ) : e === "terminadas" ? (
        <TerminadaRow v={v} first={first} onReagendar={() => agendarSeguimiento(v)} />
      ) : (
        <VisitaCard {...props(v)} first={first} />
      );
      return grid
        ? <div key={v.id} className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>{nodo}</div>
        : <div key={v.id}>{nodo}</div>;
    };
    const caja = grid ? "grid items-start gap-3 xl:grid-cols-2" : "";

    if (e === "agendadas") {
      return (
        <div className={caja}>
          {[...porDia.entries()].map(([dia, items], di) => (
            <div key={dia} className={grid ? "contents" : ""}>
              <div className={`px-5 py-2 text-[11px] font-bold uppercase tracking-wide ${grid ? "col-span-full px-1 pb-0" : ""}`}
                style={{ color: dia === "Hoy" ? TONE.brand.fg : C.muted, borderTop: grid || di === 0 ? undefined : `1px solid ${C.line}` }}>
                {dia}
              </div>
              {items.map((v) => fila(v, 1))}
            </div>
          ))}
        </div>
      );
    }
    return <div className={caja}>{vis.map(fila)}{verMas}</div>;
  };

  const alerta = porEtapa.confirmar.some(slaVencido);
  const avisoMovida = movida && (isMobile ? !abiertas.includes(movida.etapa) : movida.etapa !== etapa) && (
    <div role="status" className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-[13px]"
      style={{ background: TONE.brand.bg, border: `1px solid ${TONE.brand.line}`, color: TONE.brand.fg }}>
      <CheckCircle className="h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">
        La visita de <b><Name>{movida.nombre}</Name></b> pasó a <b>{ETAPAS_VISITA.find((e) => e.id === movida.etapa)!.label}</b>
      </span>
      <button onClick={() => irA(movida.etapa)} className="min-h-[36px] shrink-0 font-bold hover:underline">Ver <ArrowRight className="inline h-3.5 w-3.5" /></button>
      <button onClick={() => setMovida(null)} aria-label="Cerrar aviso" className="shrink-0 rounded p-1 hover:bg-black/5"><X className="h-3.5 w-3.5" /></button>
    </div>
  );

  const cambioVista = (
    <div role="group" aria-label="Formato" className="inline-flex rounded-xl p-0.5" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
      {(["lista", "calendario"] as const).map((k) => (
        <button key={k} type="button" aria-pressed={vista === k} onClick={() => setVista(k)} data-tour={`visitas-${k}`}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-semibold transition"
          style={vista === k ? { background: C.card, color: C.ink, boxShadow: "0 1px 2px rgba(0,0,0,0.08)" } : { color: C.muted }}>
          {k === "lista" ? <ClipboardList className="h-3.5 w-3.5" /> : <Calendar className="h-3.5 w-3.5" />}
          {k === "lista" ? "Lista" : "Calendario"}
        </button>
      ))}
    </div>
  );

  if (vista === "calendario") {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">{cambioVista}{registrarBtn}</div>
        {avisoMovida}
        <CalendarioVisitas visitas={visitas} isMobile={isMobile} detalle={(v) => <VisitaCard {...props(v)} first />} />
        {registrarInit && <RegistrarVisitaModal initial={registrarInit} onClose={() => setRegistrarInit(null)} />}
        {cerrandoListing && <CerrarVendidoModal listing={cerrandoListing} onClose={() => setCerrandoListing(null)} onDone={() => goTo("listings")} />}
      </div>
    );
  }

  // Celular: acordeón. Cada etapa se despliega o se compacta con un toque; abre
  // desplegada la primera que pide acción. Así no hay que bajar por todas.
  if (isMobile) {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">{cambioVista}{registrarBtn}</div>
        {avisoMovida}
        <div className="space-y-3" data-tour="visitas-etapas">
        {ETAPAS_VISITA.map((e) => {
          const abierta = abiertas.includes(e.id);
          const t = TONE[e.tone];
          const urgente = e.id === "confirmar" && alerta;
          return (
            <section key={e.id} className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${abierta ? t.line : C.line}` }}>
              <button
                type="button"
                aria-expanded={abierta}
                data-testid={`etapa-${e.id}`}
                onClick={() => alternar(e.id)}
                className="flex min-h-[56px] w-full items-center gap-3 px-4 py-2 text-left"
                style={{ background: abierta ? t.bg : C.card }}
              >
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-bold"
                  style={abierta ? { background: t.solid, color: "#fff" } : { background: C.soft, color: C.sub }}>{e.n}</span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[14px] font-semibold" style={{ color: abierta ? t.fg : C.ink }}>{e.label}</span>
                    {urgente && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE.bad.solid }} aria-label="hay visitas fuera de tiempo" />}
                  </span>
                  <span className="block truncate text-[11.5px]" style={{ color: C.muted }}>{e.hint}</span>
                </span>
                <span className="shrink-0 text-[17px] font-bold tabular-nums" style={{ color: cuenta[e.id] > 0 ? C.ink : C.muted }}>{cuenta[e.id]}</span>
                <ChevronDown className="h-4 w-4 shrink-0 transition-transform" style={{ color: C.muted, transform: abierta ? "rotate(180deg)" : undefined }} />
              </button>
              {abierta && <div style={{ borderTop: `1px solid ${C.line}` }}>{contenido(e.id)}</div>}
            </section>
          );
        })}
        </div>
        {registrarInit && <RegistrarVisitaModal initial={registrarInit} onClose={() => setRegistrarInit(null)} />}
        {cerrandoListing && <CerrarVendidoModal listing={cerrandoListing} onClose={() => setCerrandoListing(null)} onDone={() => goTo("listings")} />}
      </div>
    );
  }

  // Escritorio: etapas en una columna angosta a la izquierda (no 4 cajas a todo lo
  // ancho) y las visitas como tarjetas en 2 columnas → se aprovecha el espacio.
  const info = ETAPAS_VISITA.find((e) => e.id === etapa)!;
  return (
    <div className="grid items-start gap-5 md:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="space-y-3 md:sticky md:top-4">
        <div className="[&>div]:flex [&>div]:w-full [&_button]:flex-1 [&_button]:justify-center">{cambioVista}</div>
        <EtapasVisitaNav value={etapa} onChange={irA} cuenta={cuenta} alerta={alerta} vertical />
        <div className="[&>button]:w-full [&>button]:justify-center">{registrarBtn}</div>
        <p className="px-1 text-[11.5px] leading-snug" style={{ color: C.muted }}>Cada comprador avanza de arriba hacia abajo hasta la oferta.</p>
      </aside>

      <section className="min-w-0 space-y-3">
        {avisoMovida}
        <header className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1">
          <h3 className="text-[16px] font-bold" style={{ color: C.ink }}>{info.label} <span className="tabular-nums" style={{ color: C.muted }}>({cuenta[etapa]})</span></h3>
          <span className="text-[12.5px]" style={{ color: C.muted }}>{info.hint}</span>
          {etapa === "confirmar" && <span className="ml-auto text-[11.5px]" style={{ color: C.muted }}>Pro en menos de 4 h, el resto en menos de 24 h</span>}
        </header>
        {contenido(etapa, true)}
      </section>

      {registrarInit && <RegistrarVisitaModal initial={registrarInit} onClose={() => setRegistrarInit(null)} />}
      {cerrandoListing && <CerrarVendidoModal listing={cerrandoListing} onClose={() => setCerrandoListing(null)} onDone={() => goTo("listings")} />}
    </div>
  );
}

// Etapa 3: comprador que ya visitó y sigue vivo. Se ve su recorrido completo,
// cómo contactarlo y el siguiente paso en un toque.
function SeguimientoRow({ v, first, pending, puedeCerrar, onOferta, onPerdido, onOtraVisita, onCierre }: {
  v: VisitaSolicitud; first: boolean; pending: boolean; puedeCerrar: boolean;
  onOferta: () => void; onPerdido: () => void; onOtraVisita: () => void; onCierre: () => void;
}) {
  const btn = "inline-flex min-h-[40px] items-center rounded-lg border px-3 text-[12.5px] font-semibold transition hover:opacity-85 disabled:opacity-50";
  const ghost = { background: C.card, borderColor: C.line, color: C.ink };
  const oferta = v.resultado === "oferta";
  return (
    <div className="px-5 py-4" style={first ? undefined : { borderTop: `1px solid ${C.line}` }}>
      <div className="flex items-start gap-3">
        <Avatar name={v.nombre} size={36} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[14px] font-semibold" style={{ color: C.ink }}><Name>{v.nombre}</Name></span>
            <Pill tone={oferta ? "brand" : "info"}>{oferta ? "Hará oferta" : "Interesado"}</Pill>
            {v.origen === "manual" && <Pill tone="neutral" title="Visita registrada por ti a mano">Manual</Pill>}
          </div>
          <div className="mt-0.5 flex items-center gap-1 truncate text-[12.5px]" style={{ color: C.sub }}>
            <Home className="h-3.5 w-3.5 shrink-0" style={{ color: C.brand }} />
            <span className="truncate">{v.listing_titulo}</span>
            {v.fecha_visita && <span className="shrink-0" style={{ color: C.muted }}>· visitó el {new Date(v.fecha_visita).toLocaleDateString("es-CO", { day: "numeric", month: "short" })}</span>}
          </div>
          {(v.telefono || v.email) && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px]">
              {v.telefono && <a href={`tel:${v.telefono}`} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}><Phone className="h-3.5 w-3.5" />{v.telefono}</a>}
              {v.email && <a href={`mailto:${v.email}`} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}><Mail className="h-3.5 w-3.5" />{v.email}</a>}
            </div>
          )}
        </div>
      </div>
      <div className="mt-3"><Steps steps={VISITA_PASOS} current={pasoVisita(v)} /></div>
      {v.nota_realtor && (
        <p className="mt-2.5 rounded-lg px-3 py-1.5 text-[12.5px] leading-snug" style={{ background: C.soft, color: C.sub }}>{v.nota_realtor}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {oferta && puedeCerrar && (
          <button onClick={onCierre} className={btn} style={{ background: C.brand, color: "#fff", borderColor: C.brand }}>
            <Trophy className="mr-1 h-3.5 w-3.5" /> Reportar cierre
          </button>
        )}
        {!oferta && (
          <button onClick={onOferta} disabled={pending} className={btn} style={{ background: C.brand, color: "#fff", borderColor: C.brand }}>
            <TrendingUp className="mr-1 h-3.5 w-3.5" /> Pasó a oferta
          </button>
        )}
        <button onClick={onOtraVisita} className={btn} style={ghost}>
          <Calendar className="mr-1 h-3.5 w-3.5" /> Agendar otra visita
        </button>
        <button onClick={onPerdido} disabled={pending} className={btn} style={{ ...ghost, color: C.muted }}>
          Marcar perdido
        </button>
      </div>
    </div>
  );
}

// Terminadas: lo que ya no sigue. Compacto; solo "Reagendar" si no asistió.
function TerminadaRow({ v, first, onReagendar }: { v: VisitaSolicitud; first: boolean; onReagendar: () => void }) {
  const motivo = v.estado === "cancelada" ? "Cancelada" : v.estado === "no_asistio" ? "No asistió" : "No le interesó";
  return (
    <div className="px-5 py-3" style={first ? undefined : { borderTop: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-3">
        <Avatar name={v.nombre} size={30} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold" style={{ color: C.ink }}><Name>{v.nombre}</Name></div>
          <div className="truncate text-[12px]" style={{ color: C.sub }}>
            {v.listing_titulo}
            {v.fecha_visita && ` · ${new Date(v.fecha_visita).toLocaleDateString("es-CO", { day: "numeric", month: "short" })}`}
          </div>
        </div>
        <Pill tone={v.estado === "no_asistio" ? "bad" : "neutral"} dot>{motivo}</Pill>
      </div>
      {v.nota_realtor && (
        <p className="mt-1.5 rounded-lg px-3 py-1.5 text-[12px] leading-snug" style={{ background: C.soft, color: C.sub }}>{v.nota_realtor}</p>
      )}
      {v.estado === "no_asistio" && (
        <button onClick={onReagendar} className="mt-2 inline-flex min-h-[36px] items-center rounded-lg border px-3 text-[12px] font-semibold transition hover:opacity-85"
          style={{ background: C.card, borderColor: C.line, color: C.ink }}>
          <Calendar className="mr-1 h-3.5 w-3.5" /> Reagendar
        </button>
      )}
    </div>
  );
}

// Modal: el realtor registra a mano una visita que agendó por fuera del mapa.
// initial: pre-llena para "Agendar 2da visita" (mismo comprador + inmueble).
type RegistrarInit = { listingId?: string; nombre?: string; telefono?: string };
function RegistrarVisitaModal({ onClose, initial }: { onClose: () => void; initial?: RegistrarInit }) {
  const dialogRef = useModalA11y(onClose);
  const crear = useCrearVisitaManual();
  const { data: listings = [] } = useMisListings();
  // Registrable = cualquier listing del realtor no cerrado. NO filtramos es_propio:
  // el backend solo valida propiedad (agent_id), así que los listings que vienen de
  // un lead (es_propio=false) también son válidos — antes quedaban fuera del combo.
  const editables = listings.filter((l) => l.estado !== "cerrado");
  const esSeguimiento = !!(initial?.nombre || initial?.listingId);
  // Preselección bloqueada: "Agendar otra visita" ya sabe el inmueble. Solo se fija
  // si es uno de los listings propios registrables; si el lead era de zona scrapeada
  // (no es un inmueble propio) no se puede registrar visita manual → se limpia para
  // que el realtor elija uno válido (evita mandar un id inválido al backend).
  const preListing = editables.find((l) => l.id === initial?.listingId);
  const [listingId, setListingId] = useState(initial?.listingId ?? "");
  const [nombre, setNombre] = useState(initial?.nombre ?? "");
  const [telefono, setTelefono] = useState(initial?.telefono ?? "");
  const [fecha, setFecha] = useState("");  // ISO (datetime) del picker
  const [estado, setEstado] = useState<"confirmada" | "realizada">("confirmada");
  const [resultado, setResultado] = useState<"interesado" | "oferta" | "descartado" | "">("");
  const [nota, setNota] = useState("");
  const [err, setErr] = useState<string | null>(null);

  // Al cargar mis listings: si el id preseleccionado no es un propio registrable, límpialo.
  useEffect(() => {
    if (listingId && listings.length && !editables.some((l) => l.id === listingId)) setListingId("");
  }, [listings.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // Solo deja enviar con un inmueble propio válido → nunca manda un id scrapeado/ajeno.
  const puedeEnviar = editables.some((l) => l.id === listingId) && nombre.trim().length > 0 && !crear.isPending;

  async function enviar() {
    if (!editables.some((l) => l.id === listingId)) { setErr("Elige a cuál de tus inmuebles."); return; }
    if (!nombre.trim()) { setErr("Escribe el nombre del comprador."); return; }
    setErr(null);
    try {
      await crear.mutateAsync({
        listing_id: listingId,
        nombre: nombre.trim(),
        telefono: telefono.trim() || undefined,
        fecha_visita: fecha || undefined,
        estado,
        resultado: estado === "realizada" && resultado ? resultado : undefined,
        nota: nota.trim() || undefined,
      });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo registrar");
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Registrar visita"
        className="paper-theme relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(15,138,79,0.12)" }}>
            <CalendarClock className="h-5 w-5" style={{ color: C.brand }} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>{esSeguimiento ? "Agendar otra visita" : "Registrar visita"}</h3>
            <p className="mt-0.5 text-xs" style={{ color: C.muted }}>{esSeguimiento ? "Seguimiento del mismo comprador" : "Una visita que agendaste por fuera del mapa"}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: C.muted }}><X className="h-5 w-5" /></button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto px-6 py-5" style={{ background: C.soft }}>
          <div className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
            <div className="grid gap-3">
              <Field label="Inmueble">
                {preListing ? (
                  /* Seguimiento: el inmueble ya se conoce (misma visita) → fijo, no se elige. */
                  <div className="flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm" style={{ borderColor: C.line, background: C.soft, color: C.ink }}>
                    <Home className="h-4 w-4 shrink-0" style={{ color: C.brand }} />
                    <span className="truncate">{preListing.titulo}{preListing.barrio ? ` · ${preListing.barrio}` : ""}</span>
                    <span className="ml-auto shrink-0 text-[11px]" style={{ color: C.muted }}>mismo inmueble</span>
                  </div>
                ) : (
                  <select value={listingId} onChange={(e) => setListingId(e.target.value)} className={edInputCls}>
                    <option value="">Elige uno de tus inmuebles…</option>
                    {editables.map((l) => <option key={l.id} value={l.id}>{l.titulo}{l.barrio ? ` · ${l.barrio}` : ""}</option>)}
                  </select>
                )}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Nombre del comprador"><input value={nombre} maxLength={120} onChange={(e) => setNombre(e.target.value)} className={edInputCls} placeholder="Ej: Andrés Gómez" /></Field>
                <Field label="Teléfono" hint="(opc.)"><input value={telefono} inputMode="tel" maxLength={40} onChange={(e) => setTelefono(e.target.value)} className={edInputCls} placeholder="300 000 0000" /></Field>
              </div>
              <Field label="Fecha y hora" hint="(opc.)"><CalendarDateTimePicker value={fecha} onChange={setFecha} /></Field>
              <Field label="Estado">
                <SegGroup value={estado} onChange={(v) => setEstado(v as "confirmada" | "realizada")} options={[{ v: "confirmada", l: "Agendada" }, { v: "realizada", l: "Ya la hice" }]} />
              </Field>
              {estado === "realizada" && (
                <Field label="¿Cómo terminó?">
                  <SegGroup value={resultado} onChange={(v) => setResultado(v as typeof resultado)} options={[{ v: "oferta", l: "Hará oferta" }, { v: "interesado", l: "Interesado" }, { v: "descartado", l: "No le interesó" }]} />
                </Field>
              )}
              <Field label="Nota" hint="(opc.)">
                <textarea value={nota} rows={2} maxLength={500} onChange={(e) => setNota(e.target.value)} className={`${edInputCls} resize-y`} placeholder="Ej: ofrece $440M, pide 2 parqueaderos…" />
              </Field>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          {err ? <p className="text-sm font-medium" style={{ color: C.bad }}>{err}</p> : <span className="hidden text-xs sm:inline" style={{ color: C.muted }}>Se marca como registrada por ti.</span>}
          <div className="flex shrink-0 gap-2">
            <button onClick={onClose} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5" style={{ borderColor: C.line, color: C.sub }}>Cancelar</button>
            <button onClick={enviar} disabled={!puedeEnviar} className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50" style={{ background: C.brand }}>
              {crear.isPending ? "Registrando…" : "Registrar visita"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// Segmento genérico (1 selección) reusado por el modal de registrar visita.
function SegGroup({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value === o.v;
        return (
          <button key={o.v} type="button" aria-pressed={on} onClick={() => onChange(o.v)}
            className="min-h-[40px] rounded-lg border px-4 text-sm font-semibold transition"
            style={on ? { background: C.brand, borderColor: C.brand, color: "#fff" } : { background: C.card, borderColor: C.line, color: C.sub }}>
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

// Calificación del lead (Zillow paso 2) — etiquetas legibles por campo.
const LEAD_LABELS = {
  intencion:   { vivir: "Para vivir", invertir: "Inversión" },
  presupuesto: { "<200M": "Hasta $200M", "200-500M": "$200–500M", "500-1000M": "$500M–1.000M", ">1000M": "+$1.000M" },
  plazo:       { ya: "Compra ya", "1-3m": "1–3 meses", "3-6m": "3–6 meses", explorando: "Explorando" },
  credito:     { contado: "De contado", aprobado: "Crédito aprobado", en_tramite: "Crédito en trámite", no: "Sin crédito" },
} as const;

function leadPills(v: VisitaSolicitud): string[] {
  const out: string[] = [];
  if (v.intencion)   out.push(LEAD_LABELS.intencion[v.intencion]);
  if (v.presupuesto) out.push(LEAD_LABELS.presupuesto[v.presupuesto]);
  if (v.plazo)       out.push(LEAD_LABELS.plazo[v.plazo]);
  if (v.credito)     out.push(LEAD_LABELS.credito[v.credito]);
  return out;
}

function VisitaCard({
  visita: v,
  first,
  pending,
  onEstado,
}: {
  visita: VisitaSolicitud;
  first: boolean;
  pending: boolean;
  onEstado: (estado: "confirmada" | "realizada" | "cancelada" | "no_asistio", opts?: { resultado?: "interesado" | "oferta" | "descartado"; fecha_visita?: string; nota?: string }) => void;
}) {
  const [nota, setNota] = useState("");                               // #4: nota opcional del resultado
  const [fechaEdit, setFechaEdit] = useState(() => v.fecha_visita ?? ""); // #3: fecha acordada (ISO)
  const vencido = slaVencido(v);
  const fecha = v.fecha_visita
    ? new Date(v.fecha_visita).toLocaleString("es-CO", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })
    : "Sin fecha propuesta";
  const hora = v.fecha_visita
    ? new Date(v.fecha_visita).toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" })
    : null;

  const btn = "inline-flex min-h-[34px] items-center rounded-lg px-3 text-[12px] font-semibold transition hover:opacity-85 disabled:opacity-50";
  const ghost = { border: `1px solid ${C.line}`, color: C.ink, background: C.card };

  return (
    <div
      className="px-5 py-4"
      style={{
        borderTop: first ? undefined : `1px solid ${C.line}`,
        boxShadow: vencido ? `inset 3px 0 0 ${TONE.bad.solid}` : v.es_pro ? `inset 3px 0 0 #FCD116` : undefined,
      }}
    >
      <div className="flex items-start gap-3">
        {v.estado === "confirmada" && hora ? (
          <div className="w-[72px] shrink-0 rounded-lg px-1 py-2 text-center" style={{ background: TONE.info.bg }}>
            <div className="whitespace-nowrap text-[12px] font-bold tabular-nums leading-tight" style={{ color: TONE.info.fg }}>{hora}</div>
          </div>
        ) : (
          <Avatar name={v.nombre} size={36} />
        )}
        <div className="min-w-0 flex-1">
          {/* Ficha del inmueble: a cuál es la visita y a dónde ir — lo primero y claro. */}
          <div className="mb-2 flex items-start gap-2.5 rounded-xl p-2.5" style={{ background: TONE.brand.bg, border: `1px solid ${TONE.brand.line}` }}>
            {v.cover_url ? (
              <img src={v.cover_url} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded-lg object-cover" />
            ) : (
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg" style={{ background: C.card }}>
                <Home className="h-5 w-5" style={{ color: C.brand }} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-bold" style={{ color: TONE.brand.fg }} title={v.listing_titulo}>{v.listing_titulo}</div>
              <div className="flex items-center gap-1 truncate text-[11.5px]" style={{ color: C.sub }}>
                <MapPin className="h-3 w-3 shrink-0" style={{ color: C.muted }} />
                <span className="truncate">{[v.direccion, v.barrio].filter(Boolean).join(" · ") || "Ubicación no indicada"}</span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]" style={{ color: C.sub }}>
                {v.precio != null && <span className="font-bold tabular-nums" style={{ color: C.ink }}>{formatCOP(v.precio)}{v.operacion === "arriendo" ? "/mes" : ""}</span>}
                {v.tipo_inmueble && <span className="capitalize">{v.tipo_inmueble}</span>}
                {v.area_m2 != null && <span>{v.area_m2} m²</span>}
                {v.habitaciones != null && <span>{v.habitaciones} hab</span>}
                {v.banos != null && <span>{v.banos} baños</span>}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[14px] font-semibold" style={{ color: C.ink }}><Name>{v.nombre}</Name></span>
            {v.es_pro && (
              <span className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                style={{ background: "#FCD116", color: "#111418" }} title="Lead de listing destacado — priorízalo">
                <Flame className="h-3 w-3" /> Pro
              </span>
            )}
            {v.calificado && <Pill tone="brand">✓ Calificado</Pill>}
            {vencido && (
              <Pill tone="bad" title={`Sin responder hace ${v.horas_pendiente}h (SLA ${v.es_pro ? 4 : 24}h)`}>
                <Clock className="h-3 w-3" /> {v.horas_pendiente}h sin responder
              </Pill>
            )}
          </div>
          {v.estado !== "confirmada" && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px]" style={{ color: C.sub }}>
              <span className="inline-flex items-center gap-1" style={{ color: C.ink }}><Calendar className="h-3.5 w-3.5" style={{ color: C.muted }} />{fecha}</span>
            </div>
          )}
          {(v.telefono || v.email) && (
            <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12px]">
              {v.telefono && (
                <a href={`tel:${v.telefono}`} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}>
                  <Phone className="h-3.5 w-3.5" />{v.telefono}
                </a>
              )}
              {v.email && (
                <a href={`mailto:${v.email}`} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}>
                  <Mail className="h-3.5 w-3.5" />{v.email}
                </a>
              )}
            </div>
          )}
          {v.estado === "confirmada" && googleCalendarUrl(v) && (
            <a href={googleCalendarUrl(v)!} target="_blank" rel="noopener noreferrer"
              className="mt-1.5 inline-flex min-h-[32px] items-center gap-1 text-[12px] font-semibold hover:underline" style={{ color: TONE.info.fg }}>
              <Calendar className="h-3.5 w-3.5" /> Agregar a Google Calendar
            </a>
          )}
          {v.acceso && (v.estado === "pendiente" || v.estado === "confirmada") && (
            <div className="mt-2"><AccesoInfo acceso={v.acceso} compacto /></div>
          )}
          {v.mensaje && (
            <p className="mt-2 rounded-lg px-3 py-2 text-[12.5px] italic leading-snug" style={{ background: C.soft, color: C.sub }}>
              “{v.mensaje}”
            </p>
          )}
          {v.calificado && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {leadPills(v).map((p) => (
                <span key={p} className="inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-medium" style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
                  {p}
                </span>
              ))}
            </div>
          )}

          {v.estado === "pendiente" && (
            <div className="mt-3">
              {/* #3: fija/ajusta la fecha acordada al confirmar (prellena la propuesta) */}
              <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Fecha y hora acordada</label>
              <div className="flex flex-col gap-2">
                <CalendarDateTimePicker value={fechaEdit} onChange={setFechaEdit} />
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => onEstado("confirmada", { fecha_visita: fechaEdit || undefined })} disabled={pending} className={`${btn} font-bold text-white`} style={{ background: C.brand }}>
                    <Check className="mr-1 h-3.5 w-3.5" /> Confirmar visita
                  </button>
                  <button onClick={() => onEstado("cancelada")} disabled={pending} className={btn} style={ghost}>
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          )}

          {v.estado === "confirmada" && (
            <div className="mt-3">
              {/* Resultado en UN tap (sin "Marcar realizada" intermedio) + nota opcional (#4) */}
              <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>¿Cómo terminó la visita?</span>
              <textarea
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Nota (opcional): ej. ofrece $440M, pide 2 parqueaderos…"
                className="mb-2 w-full resize-y rounded-lg border px-3 py-2 text-[13px] outline-none"
                style={{ borderColor: C.line, background: C.card, color: C.ink }}
              />
              <div className="flex flex-wrap gap-2">
                <button onClick={() => onEstado("realizada", { resultado: "oferta", nota: nota.trim() || undefined })} disabled={pending} className={`${btn} font-bold text-white`} style={{ background: C.brand }} title="El comprador hará una oferta">
                  <TrendingUp className="mr-1 h-3.5 w-3.5" /> Hará oferta
                </button>
                <button onClick={() => onEstado("realizada", { resultado: "interesado", nota: nota.trim() || undefined })} disabled={pending} className={`${btn} font-bold`} style={{ background: TONE.info.bg, color: TONE.info.fg, border: `1px solid ${TONE.info.line}` }} title="Interesado, sin oferta aún">
                  <Heart className="mr-1 h-3.5 w-3.5" /> Interesado
                </button>
                <button onClick={() => onEstado("realizada", { resultado: "descartado", nota: nota.trim() || undefined })} disabled={pending} className={btn} style={ghost} title="Hizo la visita pero no le interesó">
                  No le interesó
                </button>
                <button onClick={() => onEstado("no_asistio", { nota: nota.trim() || undefined })} disabled={pending} className={btn} style={ghost} title="No se presentó a la visita">
                  No asistió
                </button>
                <button onClick={() => onEstado("cancelada")} disabled={pending} className={btn} style={{ color: C.muted }}>
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ══ Interesados — agrupados por listing ═══════════════════════════════════════

/** Número para wa.me: solo dígitos; con 10 dígitos (celular CO) antepone 57. */
function waNumero(tel: string): string {
  const d = tel.replace(/\D/g, "");
  return d.length === 10 ? `57${d}` : d;
}

export function InteresadosTab() {
  const { data, isLoading, isError } = useAgenda();
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});

  if (isLoading) return <SkeletonRows n={4} />;
  if (isError || !data) return <SectionError title="No pudimos cargar tu agenda" msg="Tus visitas y solicitudes están guardadas. Suele ser un corte momentáneo; reintenta en un segundo." onRetry={() => location.reload()} />;

  const grupos = new Map<string, Agenda["interesados"]>();
  for (const p of data.interesados) grupos.set(p.listing_titulo, [...(grupos.get(p.listing_titulo) ?? []), p]);
  const ordenados = [...grupos.entries()].sort((a, b) => b[1].length - a[1].length);

  if (ordenados.length === 0) {
    return (
      <EmptyBlock icon={Heart} title="Nadie ha guardado tus listings todavía"
        msg="Cuando un usuario guarde uno de tus inmuebles en favoritos, lo verás aquí para hacerle seguimiento." />
    );
  }

  const LIMIT = 5;
  return (
    <div>
      <p className="mb-4 text-[13px]" style={{ color: C.sub }}>
        Usuarios que guardaron tus inmuebles en favoritos. Son compradores tibios: escríbeles para ofrecer una visita.
      </p>
      <div className="grid items-start gap-5 lg:grid-cols-2" data-tour="interesados-lista">
        {ordenados.map(([titulo, personas]) => {
          const open = abiertos[titulo];
          const vis = open ? personas : personas.slice(0, LIMIT);
          return (
            <Panel key={titulo} icon={Heart} tone="violet" title={<span className="truncate">{titulo}</span>} count={personas.length} flush>
              {vis.map((p, i) => (
                <div key={`${p.email}-${i}`} className="flex items-center gap-3 px-5 py-3" style={i === 0 ? undefined : { borderTop: `1px solid ${C.line}` }}>
                  <Avatar name={p.nombre ?? p.email} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold" style={{ color: C.ink }}>{p.nombre ?? "Usuario"}</div>
                    {p.telefono && (
                      <a href={`tel:${p.telefono.replace(/[^\d+]/g, "")}`} className="inline-flex items-center gap-1 text-[12.5px] font-semibold hover:underline" style={{ color: TONE.brand.fg }}>
                        <Phone className="h-3.5 w-3.5" />{p.telefono}
                      </a>
                    )}
                    <div className="truncate text-[12px]" style={{ color: C.muted }}>{p.email} · {relativeTime(p.created_at)}</div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    {p.telefono && (
                      <a
                        href={`https://wa.me/${waNumero(p.telefono)}?text=${encodeURIComponent(`Hola${p.nombre ? ` ${p.nombre.split(" ")[0]}` : ""}, vi que guardaste "${titulo}". ¿Te gustaría visitarlo?`)}`}
                        target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold text-white transition hover:opacity-90"
                        style={{ background: C.brand }}
                      >
                        <Phone className="h-3.5 w-3.5" /> WhatsApp
                      </a>
                    )}
                    <a
                      href={`mailto:${p.email}?subject=${encodeURIComponent(titulo)}`}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold transition hover:opacity-85"
                      style={{ border: `1px solid ${C.line}`, color: C.ink }}
                    >
                      <Mail className="h-3.5 w-3.5" /> Correo
                    </a>
                  </div>
                </div>
              ))}
              {personas.length > LIMIT && (
                <button
                  onClick={() => setAbiertos((s) => ({ ...s, [titulo]: !open }))}
                  className="w-full px-5 py-2.5 text-left text-[12px] font-semibold hover:underline"
                  style={{ color: TONE.brand.fg, borderTop: `1px solid ${C.line}` }}
                >
                  {open ? "Ver menos" : `Ver ${personas.length - LIMIT} más`}
                </button>
              )}
            </Panel>
          );
        })}
      </div>
    </div>
  );
}
