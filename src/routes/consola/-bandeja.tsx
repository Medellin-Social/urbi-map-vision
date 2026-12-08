// Bandeja — la pantalla de inicio de la consola. No es un dashboard de métricas:
// es la lista de lo que espera tu decisión hoy, con aprobar/rechazar en el sitio.
// Cada cola trae a lo sumo las primeras filas; el resto se limpia en su sección.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import {
  ShieldCheck, Building2, Store, Star, Check, X, ArrowRight, BookOpen, Inbox,
} from "@/lib/icons";
import { Name } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { formatMoney } from "@/lib/format";
import { toast } from "sonner";
import { K } from "@/design/tokens";
import { usePasswordPrompt } from "./-sections";

const MAX_INLINE = 6; // cuántas filas mostrar en la bandeja antes de mandar a la sección

type AgentePend = { id: string; nombre: string; email: string; telefono: string | null; created_at: string };
type ListingPend = { id: string; tipo_operacion: string; tipo_inmueble: string; precio_cop: number; barrio: string | null; municipio: string | null; nombre_contacto: string | null; created_at: string };
type PostPend = { id: number; titulo: string; autor_nombre: string | null; autor_email: string | null; barrio: string | null; municipio: string | null };
type EventoPend = { id: number; titulo: string; categoria: string | null; fecha_inicio: string | null; barrio: string | null; subido_por_email: string | null };
type NegocioPend = { id: number; nombre: string; categoria: string | null; barrio: string | null; subido_por_email: string | null };

const fmtCOP = (n: number) => formatMoney(n, "COP", "es", { suffix: false });
const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleDateString("es-CO", { day: "numeric", month: "short" }) : "");

export function usePendientes() {
  const realtors = useQuery<AgentePend[]>({ queryKey: ["pend", "realtors"], queryFn: () => apiFetch(`${API_ENDPOINTS.adminAgentes}?estado=pendiente`) });
  const listings = useQuery<ListingPend[]>({ queryKey: ["pend", "listings"], queryFn: () => apiFetch(API_ENDPOINTS.adminListingsEnRevision) });
  const posts = useQuery<PostPend[]>({ queryKey: ["pend", "posts"], queryFn: () => apiFetch(API_ENDPOINTS.adminPostsPendientes) });
  const eventos = useQuery<EventoPend[]>({ queryKey: ["pend", "eventos"], queryFn: () => apiFetch(API_ENDPOINTS.adminEventosPendientes) });
  const negocios = useQuery<NegocioPend[]>({ queryKey: ["pend", "negocios"], queryFn: () => apiFetch(API_ENDPOINTS.adminTiendasPendientes) });
  const counts = {
    realtors: realtors.data?.length ?? 0,
    listings: listings.data?.length ?? 0,
    posts: posts.data?.length ?? 0,
    eventos: eventos.data?.length ?? 0,
    negocios: negocios.data?.length ?? 0,
  };
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  return { realtors, listings, posts, eventos, negocios, counts, total };
}

// ── Átomos de UI ──────────────────────────────────────────────────────────────
function PrimaryBtn({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-50"
      style={{ background: K.teal }}>
      {children}
    </button>
  );
}
function GhostBtn({ children, onClick, disabled, tone = "muted" }: { children: React.ReactNode; onClick: () => void; disabled?: boolean; tone?: "muted" | "coral" }) {
  const color = tone === "coral" ? K.coral : K.muted;
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50"
      style={{ borderColor: tone === "coral" ? K.coral : K.line, color }}>
      {children}
    </button>
  );
}

function QueueCard({ icon, label, count, accent, onOpen, children }: {
  icon: React.ReactNode; label: string; count: number; accent: string; onOpen?: () => void; children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3" style={{ borderColor: K.line }}>
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg" style={{ background: K.tealLight, color: accent }}>{icon}</span>
          <h3 className="text-sm font-semibold" style={{ color: K.ink }}>{label}</h3>
          {count > 0 && (
            <span className="rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ background: accent, color: "#fff" }}>{count}</span>
          )}
        </div>
        {onOpen && (
          <button onClick={onOpen} className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: K.tealDeep }}>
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

function MoreRow({ n, onOpen }: { n: number; onOpen: () => void }) {
  if (n <= 0) return null;
  return (
    <button onClick={onOpen} className="w-full border-t px-4 py-2.5 text-left text-xs font-medium" style={{ borderColor: K.line, color: K.tealDeep }}>
      +{n} más — revisar en la sección →
    </button>
  );
}

function Row({ title, meta, actions }: { title: React.ReactNode; meta?: React.ReactNode; actions: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 last:border-0" style={{ borderColor: K.line }}>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium" style={{ color: K.ink }}>{title}</div>
        {meta && <div className="mt-0.5 text-xs" style={{ color: K.muted }}>{meta}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">{actions}</div>
    </div>
  );
}

// ── Bandeja ─────────────────────────────────────────────────────────────────
export function Bandeja({ onGoto }: { onGoto: (section: string) => void }) {
  const qc = useQueryClient();
  const p = usePendientes();
  const { ask, modal } = usePasswordPrompt();
  const [rechazoListing, setRechazoListing] = useState<{ id: string; motivo: string } | null>(null);

  const refresh = (key: string) => {
    qc.invalidateQueries({ queryKey: ["pend", key] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
  };
  const run = useMutation({
    mutationFn: ({ url, method = "POST", body }: { url: string; method?: string; body?: unknown }) =>
      apiFetch<void>(url, { method, body: body ? JSON.stringify(body) : undefined }),
  });

  const aprobarRealtor = async (a: AgentePend) => {
    try {
      const password = await ask(`Aprobar a ${a.nombre} le da acceso pagado a zonas patrocinadas.`);
      await run.mutateAsync({ url: API_ENDPOINTS.adminAgenteAprobar(a.id), body: { password } });
      refresh("realtors"); qc.invalidateQueries({ queryKey: ["admin", "agentes"] }); toast.success("Realtor aprobado");
    } catch (e) { if (e) toast.error((e as Error).message || "No se pudo aprobar"); }
  };
  const rechazarRealtor = async (a: AgentePend) => {
    try {
      await run.mutateAsync({ url: API_ENDPOINTS.adminAgenteRechazar(a.id), body: { motivo: "Rechazado desde la bandeja" } });
      refresh("realtors"); qc.invalidateQueries({ queryKey: ["admin", "agentes"] }); toast.success("Realtor rechazado");
    } catch { toast.error("No se pudo rechazar"); }
  };

  const simple = async (key: string, url: string, ok: string, body?: unknown) => {
    try { await run.mutateAsync({ url, body }); refresh(key); toast.success(ok); }
    catch (e) { toast.error((e as Error).message || "No se pudo completar"); }
  };

  const confirmarRechazoListing = async () => {
    if (!rechazoListing?.motivo.trim()) return;
    await simple("listings", API_ENDPOINTS.adminListingRechazar(rechazoListing.id), "Listing rechazado", { motivo: rechazoListing.motivo.trim() });
    qc.invalidateQueries({ queryKey: ["admin", "listings-revision"] });
    setRechazoListing(null);
  };

  const anyLoading = [p.realtors, p.listings, p.posts, p.eventos, p.negocios].some((q) => q.isLoading);
  const anyError = [p.realtors, p.listings, p.posts, p.eventos, p.negocios].find((q) => q.error) as UseQueryResult | undefined;

  return (
    <div className="space-y-5">
      {modal}

      {/* Hero: trabajo por limpiar, no métrica de vanidad */}
      <div className="rounded-2xl border p-5" style={{ borderColor: K.line, background: "#FFFFFF" }}>
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl" style={{ background: p.total ? K.tealDeep : K.surface, color: p.total ? "#fff" : K.muted }}>
            <Inbox className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-bold leading-none" style={{ color: K.ink, fontFamily: K.serif }}>{anyLoading ? "…" : p.total}</span>
              <span className="text-sm" style={{ color: K.muted }}>
                {anyLoading ? "revisando colas…" : p.total === 0 ? "nada pendiente — todo al día" : p.total === 1 ? "cosa espera tu decisión" : "cosas esperan tu decisión"}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {([
                ["realtors", "Realtors", p.counts.realtors],
                ["listings", "Listings", p.counts.listings],
                ["posts", "Publicaciones", p.counts.posts],
                ["eventos", "Eventos", p.counts.eventos],
                ["negocios", "Negocios", p.counts.negocios],
              ] as const).map(([key, label, n]) => (
                <span key={key} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium"
                  style={n > 0 ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
                  {label} <span className="font-bold">{n}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>

      {anyError && (
        <p role="alert" className="rounded-xl px-4 py-3 text-sm" style={{ background: K.coralLight, color: K.coral }}>
          Una de las colas no cargó. Recarga la página; si persiste, revisa tu sesión de admin.
        </p>
      )}

      {/* Realtors */}
      <QueueCard icon={<ShieldCheck className="h-4 w-4" />} label="Realtors por aprobar" count={p.counts.realtors} accent={K.tealDeep} onOpen={() => onGoto("realtors")}>
        {p.counts.realtors === 0 ? <AllClear label="Sin realtors esperando aprobación." /> : (
          <>
            {p.realtors.data!.slice(0, MAX_INLINE).map((a) => (
              <Row key={a.id}
                title={<Name>{a.nombre}</Name>}
                meta={<>{a.email}{a.telefono ? ` · ${a.telefono}` : ""} · {fmtDate(a.created_at)}</>}
                actions={<>
                  <PrimaryBtn onClick={() => aprobarRealtor(a)} disabled={run.isPending}><Check className="h-3.5 w-3.5" /> Aprobar</PrimaryBtn>
                  <GhostBtn tone="coral" onClick={() => rechazarRealtor(a)} disabled={run.isPending}><X className="h-3.5 w-3.5" /> Rechazar</GhostBtn>
                </>} />
            ))}
            <MoreRow n={p.counts.realtors - MAX_INLINE} onOpen={() => onGoto("realtors")} />
          </>
        )}
      </QueueCard>

      {/* Listings */}
      <QueueCard icon={<Building2 className="h-4 w-4" />} label="Listings en revisión" count={p.counts.listings} accent={K.tealDeep} onOpen={() => onGoto("listings")}>
        {p.counts.listings === 0 ? <AllClear label="Sin listings en revisión." /> : (
          <>
            {p.listings.data!.slice(0, MAX_INLINE).map((l) => (
              <div key={l.id}>
                <Row
                  title={<span className="capitalize">{l.tipo_inmueble} en {l.tipo_operacion} · {fmtCOP(l.precio_cop)}</span>}
                  meta={<>{[l.barrio, l.municipio].filter(Boolean).join(", ") || "—"}{l.nombre_contacto ? ` · ${l.nombre_contacto}` : ""}</>}
                  actions={<>
                    <PrimaryBtn onClick={() => simple("listings", API_ENDPOINTS.adminListingAprobar(l.id), "Listing publicado").then(() => qc.invalidateQueries({ queryKey: ["admin", "listings-revision"] }))} disabled={run.isPending}><Check className="h-3.5 w-3.5" /> Aprobar</PrimaryBtn>
                    <GhostBtn tone="coral" onClick={() => setRechazoListing({ id: l.id, motivo: "" })} disabled={run.isPending}><X className="h-3.5 w-3.5" /> Rechazar</GhostBtn>
                  </>} />
                {rechazoListing?.id === l.id && (
                  <div className="flex flex-col gap-2 px-4 pb-3" style={{ background: K.surface }}>
                    <textarea autoFocus value={rechazoListing.motivo} onChange={(e) => setRechazoListing({ id: l.id, motivo: e.target.value })}
                      rows={2} placeholder="Motivo del rechazo (se lo verá el dueño)…"
                      className="rounded-lg border px-2.5 py-2 text-xs outline-none focus-visible:ring-2" style={{ borderColor: K.coral, color: K.ink, resize: "none" }} />
                    <div className="flex gap-2">
                      <GhostBtn tone="coral" onClick={confirmarRechazoListing} disabled={!rechazoListing.motivo.trim() || run.isPending}><X className="h-3.5 w-3.5" /> Confirmar rechazo</GhostBtn>
                      <button onClick={() => setRechazoListing(null)} className="text-xs" style={{ color: K.muted }}>Cancelar</button>
                    </div>
                  </div>
                )}
              </div>
            ))}
            <MoreRow n={p.counts.listings - MAX_INLINE} onOpen={() => onGoto("listings")} />
          </>
        )}
      </QueueCard>

      {/* Publicaciones (posts de comunidad) */}
      <QueueCard icon={<BookOpen className="h-4 w-4" />} label="Publicaciones de la comunidad" count={p.counts.posts} accent={K.tealDeep}>
        {p.counts.posts === 0 ? <AllClear label="Sin publicaciones por moderar." /> : (
          <>
            {p.posts.data!.slice(0, MAX_INLINE).map((post) => (
              <Row key={post.id}
                title={post.titulo}
                meta={<>{post.autor_nombre || post.autor_email || "Anónimo"}{[post.barrio, post.municipio].filter(Boolean).length ? ` · ${[post.barrio, post.municipio].filter(Boolean).join(", ")}` : ""}</>}
                actions={<>
                  <PrimaryBtn onClick={() => simple("posts", API_ENDPOINTS.adminPostAprobar(post.id), "Publicación aprobada")} disabled={run.isPending}><Check className="h-3.5 w-3.5" /> Aprobar</PrimaryBtn>
                  <GhostBtn tone="coral" onClick={() => simple("posts", API_ENDPOINTS.adminPostRechazar(post.id), "Publicación rechazada")} disabled={run.isPending}><X className="h-3.5 w-3.5" /> Rechazar</GhostBtn>
                </>} />
            ))}
            <MoreRow n={p.counts.posts - MAX_INLINE} onOpen={() => { /* no hay sección de posts: la bandeja es el único lugar */ }} />
          </>
        )}
      </QueueCard>

      {/* Eventos */}
      <QueueCard icon={<Star className="h-4 w-4" />} label="Eventos propuestos" count={p.counts.eventos} accent={K.tealDeep} onOpen={() => onGoto("contenido")}>
        {p.counts.eventos === 0 ? <AllClear label="Sin eventos propuestos." /> : (
          <>
            {p.eventos.data!.slice(0, MAX_INLINE).map((ev) => (
              <Row key={ev.id}
                title={ev.titulo}
                meta={<>{[ev.categoria, ev.barrio, fmtDate(ev.fecha_inicio)].filter(Boolean).join(" · ")}{ev.subido_por_email ? ` · ${ev.subido_por_email}` : ""}</>}
                actions={<PrimaryBtn onClick={() => simple("eventos", API_ENDPOINTS.adminEventoAprobar(ev.id), "Evento publicado").then(() => qc.invalidateQueries({ queryKey: ["admin", "eventos"] }))} disabled={run.isPending}><Check className="h-3.5 w-3.5" /> Publicar</PrimaryBtn>} />
            ))}
            <MoreRow n={p.counts.eventos - MAX_INLINE} onOpen={() => onGoto("contenido")} />
          </>
        )}
      </QueueCard>

      {/* Negocios */}
      <QueueCard icon={<Store className="h-4 w-4" />} label="Negocios propuestos" count={p.counts.negocios} accent={K.tealDeep} onOpen={() => onGoto("contenido")}>
        {p.counts.negocios === 0 ? <AllClear label="Sin negocios propuestos." /> : (
          <>
            {p.negocios.data!.slice(0, MAX_INLINE).map((ng) => (
              <Row key={ng.id}
                title={<Name>{ng.nombre}</Name>}
                meta={<>{[ng.categoria, ng.barrio].filter(Boolean).join(" · ")}{ng.subido_por_email ? ` · ${ng.subido_por_email}` : ""}</>}
                actions={<PrimaryBtn onClick={() => simple("negocios", API_ENDPOINTS.adminTiendaAprobar(ng.id), "Negocio publicado").then(() => qc.invalidateQueries({ queryKey: ["admin", "tiendas"] }))} disabled={run.isPending}><Check className="h-3.5 w-3.5" /> Publicar</PrimaryBtn>} />
            ))}
            <MoreRow n={p.counts.negocios - MAX_INLINE} onOpen={() => onGoto("contenido")} />
          </>
        )}
      </QueueCard>
    </div>
  );
}
