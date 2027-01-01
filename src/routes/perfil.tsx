import { seo } from "@/lib/seo";
import { createFileRoute, Link, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { rutaDeRetorno } from "@/hooks/useAuthSearch";
import { useEffect, useRef, useState } from "react";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { Building2, Calendar, Clock, Heart, History, Home, MapPin, Search, Settings, Star, Store, Tag, Trash2, User as UserIcon } from "@/lib/icons";
import type { UrbiUser } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { useFavoritos, useHistorial } from "@/hooks/useUser";
import { useCuentaResumen } from "@/hooks/useCuentaResumen";
import { destinoPerfil, personasDe, TABS_LOCALES, type PersonaLocal, type TabPerfil } from "@/lib/personas";
import { formatCOP } from "@/lib/format";
import { getSearches, removeSearch, describeSearch, type SavedSearch } from "@/lib/searchHistory";
import { ResumenCuenta } from "@/components/perfil/ResumenCuenta";
import { NegocioPanel } from "@/components/perfil/NegocioPanel";
import { FichaPanel, OfertasPanel } from "@/components/perfil/NegocioGestion";
import { EventosPanel, HoyEnTuCuenta, PlanPanel, ViviendaPanel } from "@/components/perfil/MiembroPaneles";
import { VisitasRecibidas } from "@/components/perfil/VisitasRecibidas";
import { PropietarioPanel } from "@/components/perfil/PropietarioPanel";
import { PersonaSwitcher, useSesion } from "@/components/perfil/PersonaSwitcher";
import { SumarPerfil } from "@/components/perfil/SumarPerfil";
import { CuentaTab, FavoritosTab, SectionTitle } from "@/components/perfil/account-tabs";

export const Route = createFileRoute("/perfil")({
  head: () => seo({ title: "Mi perfil · Medellín Social", description: "Tu cuenta en Medellín Social.", noindex: true }),
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("medellin-social.user");
    if (!raw) throw redirect({ to: "/login", search: { redirect: rutaDeRetorno(location.pathname, location.searchStr) } as never });
  },
  component: PerfilRoute,
});

// Mismo navbar/footer que el home (ComunidadLayout sin compact: masthead + barra
// + ticker), no la versión slim.
function PerfilRoute() {
  return (
    <ComunidadLayout initialSlug="todos">
      <PerfilPage />
    </ComunidadLayout>
  );
}

const TAB_INFO: Record<TabPerfil, { es: string; en: string; Icon: typeof UserIcon }> = {
  resumen: { es: "Resumen", en: "Overview", Icon: Star },
  plan: { es: "Mi plan", en: "My plan", Icon: MapPin },
  vivienda: { es: "Busco vivienda", en: "Home search", Icon: Home },
  eventos: { es: "Mis eventos", en: "My events", Icon: Calendar },
  negocios: { es: "Mi negocio", en: "My business", Icon: Store },
  ofertas: { es: "Ofertas", en: "Deals", Icon: Tag },
  ficha: { es: "Editar ficha", en: "Edit listing", Icon: Settings },
  inmuebles: { es: "Mis inmuebles", en: "My properties", Icon: Building2 },
  visitas: { es: "Visitas", en: "Viewings", Icon: Clock },
  favoritos: { es: "Inmuebles guardados", en: "Saved homes", Icon: Heart },
  historial: { es: "Historial", en: "History", Icon: History },
  cuenta: { es: "Mis datos", en: "My details", Icon: UserIcon },
};

// La franja de arriba dice de quién es la pantalla antes de leer nada (embajador: verde, afiliado: azul).
const BANDA: Record<PersonaLocal, { fondo: string; texto: string; borde: string }> = {
  negocio: { fondo: "#FCD116", texto: "#111418", borde: "#111418" },
  propietario: { fondo: "#111418", texto: "#FAF8F3", borde: "#FCD116" },
  miembro: { fondo: "#F3F0E8", texto: "#111418", borde: "#E5E0D5" },
};

// El negocio elegido viaja en la URL para no perderlo al cambiar de pestaña.
const negocioEnUrl = (persona: PersonaLocal) => {
  const id = Number(new URLSearchParams(window.location.search).get("negocio"));
  return persona === "negocio" && id ? { negocio: id } : {};
};

// Cada persona tiene su pantalla (regla en @/lib/personas). Agente, embajador y afiliado no se ven
// aquí: /perfil los lleva a su propio espacio.
function PerfilPage() {
  const t = useT();
  const navigate = useNavigate();
  const user = useSesion();
  // Seguir la URL, no solo leerla al montar: el menú enlaza a /perfil?tab=… también estando ya aquí.
  const busqueda = useRouterState({ select: (s) => s.location.searchStr });
  const { data, isError } = useCuentaResumen(user?.email);
  const params = new URLSearchParams(busqueda);
  // Si el resumen falla, la pantalla personal sigue sirviendo (guardados, historial y datos).
  const destino = data || isError
    ? destinoPerfil(data ? personasDe(data) : ["miembro"], params.get("como"), params.get("tab"))
    : null;
  const ir = destino && "ir" in destino ? destino.ir : null;
  useEffect(() => {
    if (ir) void navigate({ href: ir, replace: true });
  }, [ir, navigate]);

  // En el celular las pestañas van en una fila que se desliza: la activa siempre queda a la vista.
  const barra = useRef<HTMLElement>(null);
  const activa = destino && "tab" in destino ? destino.tab : null;
  useEffect(() => {
    const nav = barra.current, el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (nav && el) nav.scrollLeft = el.offsetLeft - nav.offsetLeft - (nav.clientWidth - el.offsetWidth) / 2;
  }, [activa]);

  if (!user) return null;
  if (!destino || "ir" in destino) {
    return <p role="status" className="mx-auto max-w-6xl px-4 py-24 text-center text-sm text-[#5B5F5C]">{t("Abriendo tu perfil…", "Opening your profile…")}</p>;
  }
  const { persona, tab } = destino;
  const titulo = {
    negocio: t("Perfil de negocio", "Business profile"),
    propietario: t("Perfil de propietario", "Property owner profile"),
    miembro: t("Mi perfil", "My profile"),
  }[persona];
  const bajada = {
    negocio: t("Tu ficha, tus ofertas y cuánta gente te ve y te contacta.", "Your listing, your deals and how many people see and contact you."),
    propietario: t("Cómo va cada inmueble que publicaste y quién pidió visitarlo.", "How each property you listed is doing and its viewing requests."),
    miembro: t("Tu plan en la ciudad, tu búsqueda de vivienda y tus eventos.", "Your city plan, your home search and your events."),
  }[persona];
  const banda = BANDA[persona];

  return (
    <div data-testid={`perfil-${persona}`}>
      <header style={{ background: banda.fondo, color: banda.texto, borderBottom: `4px solid ${banda.borde}` }} data-i18n-skip>
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">{titulo}</h1>
          <p className="mt-2 max-w-xl text-[15px] leading-relaxed">{bajada}</p>
        </div>
      </header>
      <div className="perfil-light mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <PersonaSwitcher actual={persona} />

      {persona === "miembro" && tab !== "resumen" && <ProfileHeader user={user} />}

      <div className="mt-6 grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
        <nav ref={barra} aria-label={titulo} className="flex flex-row gap-2 overflow-x-auto md:flex-col md:overflow-visible" data-i18n-skip>
          {TABS_LOCALES[persona].map((id) => {
            const { es, en, Icon } = TAB_INFO[id];
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => void navigate({ to: "/perfil", search: { como: persona, tab: id, ...negocioEnUrl(persona) } as never, replace: true, resetScroll: false })}
                className={`flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl px-3 text-sm transition ${
                  active ? "bg-[#E7F4EC] font-semibold text-[#0A5C36]" : "text-[#5B5F5C] hover:bg-[#F3F0E8] hover:text-[#111418]"
                }`}
              >
                <Icon className="h-4 w-4" />
                {t(es, en)}
              </button>
            );
          })}
        </nav>

        <section className="min-w-0 rounded-2xl p-5 sm:p-6" style={{ background: "#FFFFFF", border: "1px solid #E5E0D5" }}>
          {tab === "resumen" && <><ResumenCuenta user={user} vista="miembro" /><HoyEnTuCuenta />{data && <SumarPerfil data={data} />}</>}
          {tab === "plan" && <PlanPanel />}
          {tab === "vivienda" && <ViviendaPanel busquedas={<SavedSearches />} />}
          {tab === "eventos" && <EventosPanel />}
          {tab === "ofertas" && <OfertasPanel user={user} />}
          {tab === "ficha" && <FichaPanel user={user} />}
          {tab === "visitas" && <VisitasRecibidas />}
          {tab === "negocios" && <NegocioPanel user={user} />}
          {tab === "inmuebles" && <PropietarioPanel user={user} />}
          {tab === "favoritos" && <FavoritosTab user={user} />}
          {tab === "historial" && <HistorialTab user={user} />}
          {tab === "cuenta" && <CuentaTab user={user} />}
        </section>
      </div>
      </div>
    </div>
  );
}

/* ---------------- Header ---------------- */

const PLAN_LABEL: Record<string, string> = { pro: "Pro", agente: "Agente" };

// Agrupa favoritos por comuna (o municipio si la comuna no aplica, p.ej. otros
// municipios del Valle) — el "huella" es literalmente un eco comprimido del mapa,
// construido con la actividad real del usuario, no un contador genérico.
function zonaFootprint(favs: { comuna?: string | null; municipio?: string | null }[]) {
  const counts = new Map<string, number>();
  for (const f of favs) {
    const key = f.comuna || f.municipio || "Otra zona";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

function ProfileHeader({ user }: { user: UrbiUser }) {
  const { data: favs } = useFavoritos();
  const { data: hist } = useHistorial();
  const initials = user.name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  const footprint = zonaFootprint(favs ?? []);
  const maxCount = footprint[0]?.[1] ?? 1;

  return (
    <div
      className="mt-6 overflow-hidden rounded-2xl"
      style={{ background: "#FFFFFF", border: "0.5px solid #E5E0D5", boxShadow: "0 1px 3px rgba(26,18,8,0.05)" }}
    >
      <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#0F8A4F] to-[#0A5C36] text-xl font-bold text-[#E7F4EC] ring-2 ring-[#0F8A4F]/30">
            {user.avatar ? <img src={user.avatar} alt="avatar" className="h-full w-full object-cover" /> : initials || "U"}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-[#111418]">{user.name}</h2>
              {user.plan && PLAN_LABEL[user.plan] && (
                <span className="rounded-full bg-[#FFF4D6] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#8A6D1D]">
                  {PLAN_LABEL[user.plan]}
                </span>
              )}
            </div>
            <div className="text-xs text-[#5B5F5C]">{user.email}</div>
          </div>
        </div>

        <div className="flex gap-6 sm:gap-8">
          <StatBlock label="Barrios guardados" value={favs?.length ?? 0} />
          <StatBlock label="Actividad reciente" value={hist?.length ?? 0} />
        </div>
      </div>

      {/* Huella en el Valle de Aburrá — un eco del mapa, no una estadística genérica */}
      <div className="border-t px-6 py-3.5" style={{ borderColor: "#F3F0E8", background: "#FDFBF7" }}>
        {footprint.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold uppercase tracking-widest text-[#6E726E]">
              Tu huella en el Valle de Aburrá
            </span>
            <div className="flex flex-wrap gap-1.5">
              {footprint.slice(0, 8).map(([zona, count]) => (
                <span
                  key={zona}
                  className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                  style={{
                    // Capped at alpha 0.5 so #0A5C36 text stays WCAG AA (4.5:1+) at every intensity.
                    background: `rgba(29,158,117,${0.12 + 0.38 * (count / maxCount)})`,
                    color: "#0A5C36",
                  }}
                >
                  {zona} · {count}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 text-[11px] text-[#6E726E]">
            <span>Aún no guardas zonas. Toca ⭐ en un barrio del mapa para empezar tu huella.</span>
            <Link to="/map" className="shrink-0 font-semibold text-[#0F8A4F] hover:underline">
              Ir al mapa →
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}

function StatBlock({ label, value }: { label: string; value: number }) {
  return (
    <div className="text-center sm:text-right">
      <div className="font-display text-2xl font-bold text-[#111418]">{value}</div>
      <div className="text-[10px] uppercase tracking-widest text-[#5B5F5C]">{label}</div>
    </div>
  );
}

/* ---------------- Historial ---------------- */

const HISTORIAL_ICON: Record<string, string> = {
  simulacion: "💰",
  vista_barrio: "👁",
  comparacion: "↔️",
  favorito: "⭐",
};

function SavedSearches() {
  const [searches, setSearches] = useState<SavedSearch[]>([]);
  useEffect(() => {
    const sync = () => setSearches(getSearches());
    sync();
    window.addEventListener("search-history-changed", sync);
    window.addEventListener("medellin-social:user", sync);  // al cambiar de sesión, leer el historial del usuario actual
    return () => {
      window.removeEventListener("search-history-changed", sync);
      window.removeEventListener("medellin-social:user", sync);
    };
  }, []);

  if (searches.length === 0) return null;

  return (
    <div className="space-y-3">
      <SectionTitle title="Búsquedas guardadas" hint="Los filtros que aplicaste en el mapa. Toca para retomarlos." />
      <div className="space-y-2">
        {searches.map((s) => (
          <div key={s.id} className="flex items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] bg-white px-3.5 py-2.5 transition hover:border-[#0F8A4F]/30">
            <a href={`/map?restore=${s.id}`} className="flex min-w-0 flex-1 items-center gap-3">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E7F4EC] text-sm">🔍</span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium text-[#111418]">{describeSearch(s.filters)}</span>
                <span className="block text-[11px] text-[#6E726E]">{relativeTime(s.createdAt)}</span>
              </span>
            </a>
            <button
              onClick={() => removeSearch(s.id)}
              title="Quitar búsqueda"
              className="shrink-0 text-[#6E726E] transition hover:text-[#CE1126]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

function HistorialTab({ user: _user }: { user: UrbiUser }) {
  const { data: items = [], isLoading, isError } = useHistorial();

  return (
    <div className="space-y-8">
      <div className="space-y-5">
      <SectionTitle title="Actividad reciente" hint="Tus últimas simulaciones y vistas (últimas 20)." />
      {isLoading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Cargando historial...</div>
      ) : isError ? (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
          Error al cargar historial. Verifica tu conexión.
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
          Todavía no hay actividad. Cuando simules o veas un barrio, aparece aquí.
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((h) => {
            const label =
              h.tipo === "simulacion"
                ? `Simuló ${h.barrio_nombre ?? `barrio ${h.barrio_id}`}`
                : h.tipo === "comparacion"
                ? "Comparó barrios"
                : `Vio ${h.barrio_nombre ?? `barrio ${h.barrio_id}`}`;
            return (
              <div
                key={h.id}
                className="flex items-center justify-between rounded-xl border border-[#E5E0D5] bg-white px-3.5 py-2.5 text-sm text-[#111418] transition hover:border-[#0F8A4F]/30"
              >
                <div className="flex items-center gap-3">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E7F4EC] text-sm">
                    {HISTORIAL_ICON[h.tipo] ?? "📋"}
                  </span>
                  <span className="font-medium">{label}</span>
                </div>
                <time className="shrink-0 text-[11px] text-[#6E726E]">
                  {relativeTime(new Date(h.created_at).getTime())}
                </time>
              </div>
            );
          })}
        </div>
      )}
      </div>
    </div>
  );
}

function relativeTime(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
}

/* ---------------- Atoms ---------------- */

function Pill({ active, onClick, children }: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-md border px-3 py-2 text-xs font-medium transition ${
        active ? "border-[#0F8A4F] bg-[#E7F4EC] text-[#0A5C36] font-semibold" : "border-[#E5E0D5] bg-[#FAF8F3] text-[#5B5F5C] hover:bg-[#F3F0E8] hover:text-[#111418]"
      }`}
    >
      {children}
    </button>
  );
}


// Use formatCOP elsewhere to satisfy any future budget displays
void formatCOP;
