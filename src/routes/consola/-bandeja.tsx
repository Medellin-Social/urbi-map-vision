// Bandeja — la pantalla de inicio de la consola. No es un dashboard de métricas:
// es la lista de lo que espera tu decisión hoy. Cada tarjeta trae TODO lo que la persona
// envió (datos, contacto, recorrido) y deja aprobar o rechazar —con motivo— en el sitio.
// Cada cola muestra las primeras filas; el resto se abre con «Ver todas» o en su sección.
import { useState, type ReactNode } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import {
  ShieldCheck, Building2, Store, Star, Check, ArrowRight, BookOpen, Inbox, Trophy, Info, Tag,
} from "@/lib/icons";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { K } from "@/design/tokens";
import { AgentePendiente, AvisoCorreo, Nota, useAgenteAcciones, type Agente } from "./-fichas";
import {
  EventoPendiente, FichaPendiente, HotspotPendiente, NegocioPendiente, OfertaPendiente, PostPendiente, ReelPendiente,
  type EventoPend, type FichaPend, type HotspotPend, type NegocioPend, type OfertaPend, type PostPend, type ReelPend,
} from "./-pendientes";
import { ListingRevisionCard, type ListingRevision } from "./-sections";
import { CertCard, RepCard, ReclamoCard, type Cert, type Rep, type Reclamo } from "./-ProgramaTab";

const MAX_INLINE = 5; // cuántas tarjetas mostrar en la bandeja antes de «Ver todas»

type ColaExtra = { clave: string; etiqueta: string; tab: string; pendientes: number; error: string | null };

export function usePendientes() {
  // Un perfil importado sin cuenta no se puede aprobar hasta que su dueño lo reclame: no cuenta como pendiente.
  const realtors = useQuery<Agente[]>({
    queryKey: ["pend", "realtors"],
    queryFn: async () => (await apiFetch<Agente[]>(`${API_ENDPOINTS.adminAgentes}?estado=pendiente`)).filter((a) => a.tiene_cuenta !== false),
  });
  const listings = useQuery<ListingRevision[]>({ queryKey: ["pend", "listings"], queryFn: () => apiFetch(API_ENDPOINTS.adminListingsEnRevision) });
  const posts = useQuery<PostPend[]>({ queryKey: ["pend", "posts"], queryFn: () => apiFetch(API_ENDPOINTS.adminPostsPendientes) });
  const eventos = useQuery<EventoPend[]>({ queryKey: ["pend", "eventos"], queryFn: () => apiFetch(API_ENDPOINTS.adminEventosPendientes) });
  const negocios = useQuery<NegocioPend[]>({ queryKey: ["pend", "negocios"], queryFn: () => apiFetch(API_ENDPOINTS.adminTiendasPendientes) });
  const ofertas = useQuery<OfertaPend[]>({ queryKey: ["pend", "ofertas"], queryFn: () => apiFetch(`${API_ENDPOINTS.adminOfertas}/pendientes`) });
  const hotspots = useQuery<HotspotPend[]>({ queryKey: ["pend", "hotspots"], queryFn: () => apiFetch(`${API_ENDPOINTS.adminHotspots}/pendientes`) });
  const reels = useQuery<ReelPend[]>({ queryKey: ["pend", "reels"], queryFn: () => apiFetch(`${API_ENDPOINTS.adminReels}/pendientes`) });
  const fichas = useQuery<FichaPend[]>({ queryKey: ["pend", "fichas"], queryFn: () => apiFetch(`${API_ENDPOINTS.adminFichas}/pendientes`) });
  // Mismas consultas (y caché) que las pestañas del Programa.
  const certs = useQuery<Cert[]>({ queryKey: ["admin", "prog-cert", "abiertas"], queryFn: () => apiFetch(API_ENDPOINTS.adminCertificaciones("abiertas")) });
  const reps = useQuery<Rep[]>({ queryKey: ["admin", "prog-rep", "solicitado"], queryFn: () => apiFetch(API_ENDPOINTS.adminRepresentaciones("solicitado")) });
  const reclamos = useQuery<Reclamo[]>({ queryKey: ["admin", "prog-recl", "pendiente"], queryFn: () => apiFetch(API_ENDPOINTS.adminReclamos("pendiente")) });
  // Lo demás que también espera acción (aplicaciones, pagos sin zona, leads, fallos de GHL).
  const extra = useQuery<{ total: number; colas: ColaExtra[] }>({
    queryKey: ["admin", "bandeja"], queryFn: () => apiFetch(API_ENDPOINTS.adminBandeja), refetchInterval: 60_000,
  });
  const n = (q: UseQueryResult<unknown[]>) => q.data?.length ?? 0;
  const counts = {
    realtors: n(realtors), listings: n(listings), posts: n(posts), eventos: n(eventos), negocios: n(negocios),
    certs: n(certs), reps: n(reps), reclamos: n(reclamos), ofertas: n(ofertas), fichas: n(fichas), reels: n(reels), hotspots: n(hotspots),
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  // Para los números del menú: cada sección suma sus colas.
  const menu = { ...counts, programa: counts.certs + counts.reps + counts.reclamos, contenido: counts.eventos + counts.negocios + counts.ofertas + counts.fichas + counts.reels + counts.hotspots };
  return { realtors, listings, posts, eventos, negocios, ofertas, fichas, reels, hotspots, certs, reps, reclamos, extra, counts: menu, total };
}

// ── Átomos de UI ──────────────────────────────────────────────────────────────
function QueueCard({ icon, label, ayuda, count, onOpen, children }: {
  icon: ReactNode; label: string; ayuda: string; count: number; onOpen?: () => void; children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <header className="flex items-start justify-between gap-3 border-b px-4 py-3" style={{ borderColor: K.line }}>
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: K.tealLight, color: K.tealDeep }}>{icon}</span>
            <h3 className="text-sm font-semibold" style={{ color: K.ink }}>{label}</h3>
            {count > 0 && (
              <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: K.tealDeep, color: "#fff" }}>{count}</span>
            )}
          </div>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: K.muted }}>{ayuda}</p>
        </div>
        {onOpen && (
          <button onClick={onOpen} className="inline-flex shrink-0 items-center gap-1 text-xs font-medium" style={{ color: K.tealDeep }}>
            Abrir sección <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </header>
      {children}
    </section>
  );
}

function AllClear({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 px-4 py-5 text-xs" style={{ color: K.muted }}>
      <Check className="h-4 w-4" style={{ color: K.teal }} /> {label}
    </div>
  );
}

/** Una cola con sus tarjetas: cargando, vacía o con las primeras N y «Ver todas». */
function Cola<T extends { id: string | number }>({ icon, label, ayuda, query, vacio, onOpen, render }: {
  icon: ReactNode; label: string; ayuda: string; query: UseQueryResult<T[]>; vacio: string; onOpen?: () => void;
  render: (item: T) => ReactNode;
}) {
  const [todas, setTodas] = useState(false);
  const items = query.data ?? [];
  const visibles = todas ? items : items.slice(0, MAX_INLINE);
  return (
    <QueueCard icon={icon} label={label} ayuda={ayuda} count={items.length} onOpen={onOpen}>
      {query.isLoading ? (
        <div className="px-4 py-5 text-xs" style={{ color: K.muted }}>Cargando…</div>
      ) : items.length === 0 ? (
        <AllClear label={vacio} />
      ) : (
        <div className="space-y-3 p-4">
          {visibles.map((it) => <div key={it.id}>{render(it)}</div>)}
          {items.length > MAX_INLINE && (
            <button onClick={() => setTodas(!todas)} className="w-full rounded-lg border px-3 py-2 text-xs font-medium" style={{ borderColor: K.line, color: K.tealDeep }}>
              {todas ? "Ver menos" : `Ver las ${items.length - MAX_INLINE} restantes`}
            </button>
          )}
        </div>
      )}
    </QueueCard>
  );
}

// Lo que no tiene tarjeta propia: qué es, en palabras llanas, y a dónde ir.
const EXTRAS: Record<string, { que: string; ir: string; seccion: string }> = {
  aplicaciones: { que: "Personas que aplicaron para ser embajador, afiliado o pasante y esperan respuesta.", ir: "Ver aplicaciones", seccion: "embajadores" },
  pagos_huerfanos: { que: "Pagos que ya se cobraron pero no se asignaron a ninguna zona: alguien pagó y no recibió lo suyo.", ir: "Ver pagos", seccion: "realtors" },
  leads_sin_agente: { que: "Propietarios que pidieron un agente y todavía no tienen quien los atienda.", ir: "Ver leads", seccion: "leads" },
  fallos_ghl: { que: "Datos que no se pudieron enviar a GoHighLevel y siguen sin resolverse.", ir: "Ver detalle", seccion: "seguridad" },
};

function OtrasCosas({ colas, onGoto }: { colas: ColaExtra[]; onGoto: (s: string) => void }) {
  const activas = colas.filter((c) => EXTRAS[c.clave] && c.pendientes > 0);
  if (!activas.length) return null;
  return (
    <QueueCard icon={<Info className="h-4 w-4" />} label="Otras cosas por atender" ayuda="No necesitan aprobar ni rechazar, pero alguien debe mirarlas."
      count={activas.reduce((a, c) => a + c.pendientes, 0)}>
      <ul>
        {activas.map((c) => (
          <li key={c.clave} className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 last:border-0" style={{ borderColor: K.line }}>
            <div className="min-w-0 text-xs" style={{ color: K.ink }}>
              <div className="text-sm font-medium">{c.etiqueta} · <b>{c.pendientes}</b></div>
              <div style={{ color: K.muted }}>{EXTRAS[c.clave].que}</div>
            </div>
            <button onClick={() => onGoto(EXTRAS[c.clave].seccion)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.tealDeep }}>
              {EXTRAS[c.clave].ir} <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
    </QueueCard>
  );
}

// ── Bandeja ─────────────────────────────────────────────────────────────────
export function Bandeja({ onGoto }: { onGoto: (section: string) => void }) {
  const p = usePendientes();
  const acciones = useAgenteAcciones();

  const queries = [p.realtors, p.listings, p.posts, p.eventos, p.negocios, p.ofertas, p.fichas, p.hotspots, p.certs, p.reps, p.reclamos];
  const anyLoading = queries.some((q) => q.isLoading);
  const anyError = queries.find((q) => q.error) as UseQueryResult | undefined;

  const chips: [string, number, string][] = [
    ["Agentes", p.counts.realtors, "realtors"],
    ["Listings", p.counts.listings, "listings"],
    ["Programa", p.counts.programa, "programa"],
    ["Eventos y negocios", p.counts.contenido, "contenido"],
    ["Publicaciones", p.counts.posts, "bandeja"],
  ];

  return (
    <div className="space-y-5">
      {acciones.modal}
      {/* Hero: trabajo por limpiar, no métrica de vanidad */}
      <div className="rounded-2xl border p-5" style={{ borderColor: K.line, background: "#FFFFFF" }}>
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ background: p.total ? K.tealDeep : K.surface, color: p.total ? "#fff" : K.muted }}>
            <Inbox className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold leading-none" style={{ color: K.ink, fontFamily: K.serif }}>{anyLoading ? "…" : p.total}</span>
              <span className="text-sm" style={{ color: K.muted }}>
                {anyLoading ? "revisando colas…" : p.total === 0 ? "nada pendiente — todo al día" : p.total === 1 ? "cosa espera tu decisión" : "cosas esperan tu decisión"}
              </span>
            </div>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: K.muted }}>
              Aquí llega todo lo que la gente envía y necesita tu aprobación. Cada tarjeta muestra lo que mandó y cómo contactarla:
              abre «Ver datos», verifica y decide sin salir de esta pantalla.
            </p>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {chips.map(([label, n, sec]) => (
                <button key={label} onClick={() => sec !== "bandeja" && onGoto(sec)} disabled={sec === "bandeja"}
                  className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
                  style={n > 0 ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
                  {label} <span className="font-bold">{n}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <AvisoCorreo />

      {anyError && (
        <p role="alert" className="rounded-xl px-4 py-3 text-sm" style={{ background: K.coralLight, color: K.coral }}>
          Una de las colas no cargó. Recarga la página; si persiste, revisa tu sesión de admin.
        </p>
      )}

      <Cola icon={<ShieldCheck className="h-4 w-4" />} label="Agentes inmobiliarios por aprobar" onOpen={() => onGoto("realtors")}
        ayuda="Se registraron como agentes. No pueden operar hasta que los apruebes: revisa lo que declararon y llámalos."
        query={p.realtors} vacio="Sin agentes esperando aprobación."
        render={(a) => <AgentePendiente a={a} acciones={acciones} />} />

      <Cola icon={<Building2 className="h-4 w-4" />} label="Listings en revisión" onOpen={() => onGoto("listings")}
        ayuda="Propiedades de dueños (no de agentes) que nadie más revisa: las de «dueño directo» y las de zonas sin agentes."
        query={p.listings} vacio="Sin listings en revisión."
        render={(l) => <ListingRevisionCard l={l} />} />

      <Cola icon={<Trophy className="h-4 w-4" />} label="Certificaciones de agentes" onOpen={() => onGoto("programa")}
        ayuda="Agentes que piden la insignia de «certificado»: revisa su trayectoria y su examen."
        query={p.certs} vacio="Sin certificaciones por revisar."
        render={(c) => <CertCard c={c} />} />

      <Cola icon={<Trophy className="h-4 w-4" />} label="Vinculaciones de anuncios" onOpen={() => onGoto("programa")}
        ayuda="Agentes que piden aparecer como representantes de un anuncio. Verifica que sí lo representen."
        query={p.reps} vacio="Sin vinculaciones por verificar."
        render={(r) => <RepCard r={r} />} />

      <Cola icon={<Trophy className="h-4 w-4" />} label="Reclamos de inmuebles" onOpen={() => onGoto("programa")}
        ayuda="Personas que dicen que un inmueble publicado es suyo. Comprueba que son el dueño."
        query={p.reclamos} vacio="Sin reclamos pendientes."
        render={(r) => <ReclamoCard r={r} />} />

      <Cola icon={<Star className="h-4 w-4" />} label="Eventos propuestos" onOpen={() => onGoto("contenido")}
        ayuda="Eventos que un usuario subió. No se ven en el sitio hasta que los publiques."
        query={p.eventos} vacio="Sin eventos propuestos."
        render={(e) => <EventoPendiente e={e} />} />

      <Cola icon={<Store className="h-4 w-4" />} label="Negocios propuestos" onOpen={() => onGoto("contenido")}
        ayuda="Negocios que su dueño subió. No salen en el mapa hasta que los publiques."
        query={p.negocios} vacio="Sin negocios propuestos."
        render={(n) => <NegocioPendiente n={n} />} />

      <Cola icon={<Tag className="h-4 w-4" />} label="Ofertas de negocios" onOpen={() => onGoto("contenido")}
        ayuda="Ofertas que un negocio con cupo pagado quiere mostrar en Descubre. No se ven hasta que las publiques."
        query={p.ofertas} vacio="Sin ofertas por revisar."
        render={(o) => <OfertaPendiente o={o} />} />

      <Cola icon={<Star className="h-4 w-4" />} label="Hot Spots: lo mejor del barrio" onOpen={() => onGoto("contenido")}
        ayuda="Un negocio con plan Hot Spot pide salir en una categoría de Descubre. No se ve hasta que lo publiques."
        query={p.hotspots} vacio="Sin Hot Spots por revisar."
        render={(h) => <HotspotPendiente h={h} />} />

      <Cola icon={<Store className="h-4 w-4" />} label="Cambios en la ficha de un negocio" onOpen={() => onGoto("contenido")}
        ayuda="Un dueño cambió lo que se ve en su ficha. El sitio sigue mostrando lo anterior hasta que lo apruebes."
        query={p.fichas} vacio="Sin cambios de ficha por revisar."
        render={(f) => <FichaPendiente f={f} />} />

      <Cola icon={<Star className="h-4 w-4" />} label="Videos de creadores" onOpen={() => onGoto("contenido")}
        ayuda="Videos que embajadores y negocios quieren mostrar en Descubre y en su barrio. No se ven hasta que los publiques."
        query={p.reels} vacio="Sin videos por revisar."
        render={(r) => <ReelPendiente r={r} />} />

      <Cola icon={<BookOpen className="h-4 w-4" />} label="Publicaciones de la comunidad"
        ayuda="Textos de vecinos para la comunidad. Léelos antes de publicar."
        query={p.posts} vacio="Sin publicaciones por moderar."
        render={(post) => <PostPendiente p={post} />} />

      {p.extra.data && <OtrasCosas colas={p.extra.data.colas} onGoto={onGoto} />}

      {p.total > 0 && (
        <Nota titulo="¿Y si no quiero decidir ahora?">
          No pasa nada: lo pendiente espera aquí. Los contadores del menú de la izquierda te dicen cuánto hay en cada sección.
        </Nota>
      )}
    </div>
  );
}
