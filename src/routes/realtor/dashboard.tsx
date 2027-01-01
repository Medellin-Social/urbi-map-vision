import { Enlace } from "@/components/Enlace";
import { llamarA, whatsappDe } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { rutaDeRetorno } from "@/hooks/useAuthSearch";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { useCallback, createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, ArrowRight, Inbox, MapPinned, Plus, Eye, Heart, Home, Building2, Store, MapPin, Camera, X, Bed, Bath, Car, Maximize2,
  Globe2, ClipboardList, Trophy, Search, Info, TrendingUp, UserPlus, CalendarClock, Calendar, Users, Lock, CheckCircle, XCircle,
  Flame, Clock, Phone, Mail, Check, KeyRound, Sun, ShieldCheck, TrainFront, BarChart2, Sparkles, Briefcase, User, AlertTriangle,
  ChevronDown,
} from "@/lib/icons";
// Barra inferior móvil: Phosphor directo (no el alias de @/lib/icons, que es solo
// peso "fill") para alternar trazo fino ↔ relleno según la sección activa.
import { Tray, HouseLine, Toolbox, ChartLineUp, UserCircle, type Icon as PhIcon } from "@phosphor-icons/react";
import { RealtorTourModal } from "@/components/RealtorTourModal";
import { RealtorToolsTourModal } from "@/components/RealtorToolsTourModal";
import { RealtorBandejaTourModal } from "@/components/RealtorBandejaTourModal";
import { RealtorListingsTourModal } from "@/components/RealtorListingsTourModal";
import { RealtorResultadosTourModal } from "@/components/RealtorResultadosTourModal";
import { CalendarDateTimePicker } from "@/components/CalendarDatePicker";
import { LocationPicker } from "@/components/LocationPicker";
import { FloorplanSvg } from "@/components/FloorplanSvg";
import { FloorplanEditorModal } from "@/components/FloorplanEditor";
import { Tour3DFotos } from "@/components/Tour3DFotos";
import { seedFromListing, readFloorPlan, readPlanoFoto, planoPublico, confirmPlan, type FloorPlan } from "@/lib/floorplan";
import { ComunidadNavbar } from "@/components/comunidad/ComunidadNavbar";
import { BarrioProvider } from "@/components/comunidad/BarrioContext";
import { PieChart, Pie, Cell } from "recharts";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS, API_BASE_URL } from "@/config/api";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useIsMobile } from "@/hooks/use-mobile";
import { motion } from "framer-motion";
import { ResumenTab } from "./ResumenTab";
import { RealtorUpsell } from "@/components/agentes/RealtorUpsell";
import { ComparadorTab } from "./ComparadorTab";
import { SimuladorTab } from "./SimuladorTab";
import { tituloInmueble, PoolAbiertoDetail, etapaAbierto } from "./-PoolAbierto";
import { CalendarioVisitas, googleCalendarUrl } from "./-CalendarioVisitas";
import { AccesoInfo, FichaInmueble, filasDeclaradas } from "@/components/FichaInmueble";
import { C } from "./_kit";
import { Avatar, EmptyBlock, FilterTabs, IconChip, KpiCard, KpiGrid, MetricCell, MiniRing, PageHeader, Panel, Pill, Steps, TONE, type Tone } from "./-ui";
import { formatCOP } from "@/lib/format";
import { Name, useT } from "@/lib/i18n";
import { ResumenCuenta } from "@/components/perfil/ResumenCuenta";
import { CuentaTab } from "@/components/perfil/account-tabs";
import { PersonaSwitcher, useSesion } from "@/components/perfil/PersonaSwitcher";
import {
  datosMinimosCompletos,
  realtorApi,
  validarCierre,
  CIERRE_LIMITES,
  validarFicha,
  FICHA_LIMITES,
  type Agenda,
  type EstadoListing,
  type Franja,
  type ItemAbierto,
  type ItemAsignado,
  type ItemPool,
  type MiListing,
  type RoiZona,
  type VisitaSolicitud,
  type ZonaNivel,
} from "@/lib/realtorApi";
import { toast } from "sonner";
import { Tour3DPanel } from "@/components/Tour3DPanel";
import {
  useAbiertos,
  usePropietariosPorDecidir,
  useAceptarAsignado,
  useActualizarVisita,
  useCrearVisitaManual,
  useAgenda,
  useDesempeno,
  useDueDiligence,
  useFichaLead,
  useInteligenciaBarrio,
  useMisListings,
  usePublicarAsignado,
  useRealtorAsignados,
  useRealtorPerfil,
  useRealtorPool,
  useEditarListing,
  useSubirFotosListing,
  useFotosListing,
  useCambiarFoto,
  useTomarDelPool,
  useVerificarDDItem,
  useSubirEvidenciaDD,
  usePlausibilidad,
  useCerrarListing,
  useBajarListing,
  useReabrirListing,
  useCambiarEstadoListing,
  useEliminarListing,
  useComparables,
} from "@/hooks/useRealtorDashboard";

export const Route = createFileRoute("/realtor/dashboard")({
  errorComponent: RouteError,
  pendingComponent: RoutePending,
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("medellin-social.user");
    if (!raw) throw redirect({ to: "/login", search: { redirect: rutaDeRetorno(location.pathname, location.searchStr) } as never });
  },
  component: RealtorDashboardPage,
  head: () => seo({ title: "Panel del agente · Medellín Social", description: "Tus leads, zonas y propiedades.", noindex: true }),
});

// ── Secciones ────────────────────────────────────────────────────────────────
// Reorg 10 tabs → 5 secciones. Las secciones con varias vistas usan sub-nav
// (SubNav) en vez de tabs de primer nivel. Dedup: Desempeño muere (dup de Inicio),
// Resultados/Inteligencia/Comparador → Mercado, Inbox+Agenda → Bandeja.

// Verde oscuro para texto blanco sobre color: C.brand (#0F8A4F) sobre blanco da 4.4:1
// (falla AA texto normal); #0C7A45 da 5.4:1 → pasa AA. Usado en sub-nav/badges activos.
const BRAND_DEEP = "#0C7A45";

type Section = "inicio" | "listings" | "bandeja" | "mercado" | "herramientas" | "cuenta";

// Navegación entre secciones desde cualquier hijo (p.ej. "Reportar un cierre" en
// Mercado lleva a Mis listings).
const GoToSection = createContext<(s: Section) => void>(() => {});

// Orden acción-first (ver AGENTS.md): el realtor abre a diario a RESPONDER, no a
// mirar KPIs. Bandeja (quién te busca hoy) es el landing; los resultados/KPIs van
// al final como consulta periódica. id "inicio" se conserva (deep-links + render
// guard) aunque el label sea "Resultados".
const SECTIONS: { id: Section; label: string }[] = [
  { id: "bandeja",      label: "Bandeja y agenda" },
  { id: "listings",     label: "Mis listings" },
  // Mercado oculto: todo era _BARRIO_SQL público reskineado, sin valor pago propio.
  // Componente (MercadoSection) se deja en el archivo por si se repurposea.
  { id: "herramientas", label: "Herramientas" },
  { id: "inicio",       label: "Resultados" },
  // Perfil del agente: aquí dentro, separado del de suscriptores, negocios y embajadores.
  { id: "cuenta",       label: "Cuenta" },
];

// Barra inferior del celular: ícono + nombre corto (cabe en 1/5 de 390px).
// Íconos Phosphor: trazo fino ("regular") en reposo, relleno ("fill") en el activo
// — el cambio de peso marca la sección sin depender solo del color.
const SECTION_ICON: Record<Section, PhIcon> = {
  bandeja: Tray, listings: HouseLine, herramientas: Toolbox, inicio: ChartLineUp, cuenta: UserCircle, mercado: ChartLineUp,
};
const SECTION_SHORT: Record<Section, string> = {
  bandeja: "Bandeja", listings: "Listings", herramientas: "Herramientas", inicio: "Resultados", cuenta: "Cuenta", mercado: "Mercado",
};
// Paleta de la barra inferior: sobria — grafito neutro en reposo y una tinta verde
// muy oscura (marca, poco saturada) en el activo. AA sobre blanco: idle #5B6470 =
// 6.0:1; activo #0E3B2E = 12.6:1. Píldora casi neutra para no "gritar".
const MNAV = {
  bg: "rgba(255,255,255,0.94)",
  hairline: "rgba(15,23,42,0.07)",
  pill: "#EAF1ED",
  active: "#0E3B2E",
  activeText: "#0E3B2E",
  idle: "#5B6470",
  badge: "#D6404A",
} as const;

// Deep-link: ids viejos de ?tab= → sección nueva (no romper enlaces del navbar/listing).
const TAB_TO_SECTION: Record<string, Section> = {
  resumen: "inicio", desempeno: "inicio",
  listings: "listings",
  inbox: "bandeja", agenda: "bandeja",
  resultados: "inicio", inteligencia: "inicio",  // Mercado oculto → viejos deep-links caen en Inicio
  simulador: "herramientas", comparador: "herramientas",
  config: "cuenta", perfil: "cuenta", horario: "cuenta", servicios: "cuenta",  // viejos deep-links de Servicios → Cuenta
};

// El viejo ?tab= también fija el sub-tab de la sección (p.ej. /realtor/dashboard?tab=comparador
// debe abrir Mercado › Comparador, no la primera sub-vista). Lee el ?tab= actual una vez.
function tabParam(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("tab") ?? "";
}

function RealtorDashboardPage() {
  // Default "bandeja" (landing acción-first, ver AGENTS.md): el realtor aterriza
  // en lo que debe responder hoy, no en el muro de KPIs. SSR y cliente coinciden
  // → sin hydration mismatch. Deep-link ?section= / ?tab= se aplica post-mount.
  const [section, setSection] = useState<Section>("bandeja");
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const raw = p.get("section") ?? p.get("tab") ?? "";
    if (SECTIONS.some((s) => s.id === raw)) setSection(raw as Section);
    else if (TAB_TO_SECTION[raw]) setSection(TAB_TO_SECTION[raw]);
  }, []);
  const { isError, error, isLoading } = useRealtorPerfil();
  const isMobile = useIsMobile();

  // La cuenta logueada existe pero no tiene fila `agent` (backend responde 403
  // en /realtor/me y por extensión en todos los demás endpoints). Sin este
  // check el dashboard se ve "vacío": nav sin perfil + cajas de error sueltas
  // en cada sección, que es indistinguible de "no carga nada".
  const sinAgente = isError && /no es un agente/i.test(String((error as Error)?.message ?? ""));

  if (!isLoading && sinAgente) {
    return (
      <div className="paper-theme grid min-h-screen place-items-center bg-background px-4">
        <div className="max-w-sm text-center">
          <h1 className="text-lg font-semibold text-foreground">Esta cuenta no es un agente</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Este panel es solo para cuentas registradas como agente inmobiliario.
            Entra con tu cuenta de agente o pide el registro.
          </p>
          <Link
            to="/map"
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
          >
            <ArrowLeft className="h-4 w-4" /> Volver al mapa
          </Link>
        </div>
      </div>
    );
  }

  const goTo = (s: Section) => {
    setSection(s);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <BarrioProvider>
    <GoToSection.Provider value={goTo}>
    <div className="paper-theme min-h-screen bg-background">
      <RealtorTourModal onSection={(s) => setSection(s as Section)} />
      {/* Navbar del home (masthead + barra teal sticky top:0 h52), sin la barra de
          noticias (ticker). RealtorNav (tabs) se stickea debajo a top-[55px]; el
          masthead es estático → scrollea fuera y solo queda la barra teal. */}
      {/* Celular: navbar compacto (sin masthead gigante) — la pantalla es para trabajar. */}
      <ComunidadNavbar hideTicker compact={isMobile} />
      <RealtorNav section={section} onSection={goTo} />
      {/* scroll-mt-28: el foco no queda tapado por el header sticky (WCAG 2.2 SC 2.4.11).
          Celular: pb extra para la barra de secciones fija abajo (+ safe area). */}
      <main
        id={`panel-${section}`}
        role="tabpanel"
        aria-labelledby={`tab-${section}`}
        tabIndex={-1}
        className="mx-auto max-w-6xl scroll-mt-28 px-4 pb-[calc(88px+env(safe-area-inset-bottom))] pt-4 outline-none sm:px-6 sm:pb-20 sm:pt-8"
      >
        {section === "inicio"       && <RealtorUpsell variante="banda" origen="panel-realtor" cerrable style={{ marginBottom: 18 }} />}
        {section === "inicio"       && <InicioSection />}
        {section === "listings"     && <ListingsTab />}
        {section === "bandeja"      && <BandejaSection />}
        {section === "herramientas" && <HerramientasSection />}
        {section === "cuenta"       && <CuentaSection />}
      </main>
    </div>
    </GoToSection.Provider>
    </BarrioProvider>
  );
}

// ── Nav principal (tablist WAI-ARIA: flechas navegan, Home/End saltan) ─────────

function RealtorNav({ section, onSection }: { section: Section; onSection: (s: Section) => void }) {
  const { data: perfil } = useRealtorPerfil();
  const { data: agenda } = useAgenda();

  const isMobile = useIsMobile();
  const nuevos = usePropietariosPorDecidir();
  const visitasPendientes = agenda?.visitas.filter((v) => v.estado === "pendiente").length ?? 0;
  const bandejaBadge = nuevos + visitasPendientes;

  const onKeyNav = (e: React.KeyboardEvent, idx: number) => {
    const n = SECTIONS.length;
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % n;
    else if (e.key === "ArrowLeft") next = (idx - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    onSection(SECTIONS[next].id);
    document.getElementById(`tab-${SECTIONS[next].id}`)?.focus();
  };

  return (
    <>
    {/* Celular: secciones abajo, al alcance del pulgar (las barras de arriba se
        comían media pantalla y cortaban "Resultados"/"Cuenta" fuera de vista). */}
    {isMobile && (
      <nav
        aria-label="Secciones del dashboard"
        data-tour="realtor-sections"
        className="fixed inset-x-0 bottom-0 z-40"
        style={{
          background: MNAV.bg,
          backdropFilter: "saturate(180%) blur(14px)",
          WebkitBackdropFilter: "saturate(180%) blur(14px)",
          borderTop: `1px solid ${MNAV.hairline}`,
          paddingBottom: "env(safe-area-inset-bottom)",
          boxShadow: "0 -4px 16px rgba(15,23,42,.04)",
        }}
      >
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 px-1">
          {SECTIONS.map(({ id }) => {
            const active = section === id;
            const Icon = SECTION_ICON[id];
            const badge = id === "bandeja" ? bandejaBadge : 0;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSection(id)}
                aria-current={active ? "page" : undefined}
                aria-label={badge > 0 ? `${SECTION_SHORT[id]}, ${badge} pendientes` : SECTION_SHORT[id]}
                data-testid={`mnav-${id}`}
                data-nav={id}
                className="group relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-xl outline-none transition-transform duration-150 active:scale-[0.94] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0B6B3D]/40"
                style={{ WebkitTapHighlightColor: "transparent" }}
              >
                {/* Píldora del activo (Material 3): se desliza entre secciones. */}
                <span className="relative grid h-8 w-14 place-items-center">
                  {active && (
                    <motion.span
                      layoutId="mnav-pill"
                      className="absolute inset-0 rounded-full"
                      style={{ background: MNAV.pill }}
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                      aria-hidden
                    />
                  )}
                  <Icon
                    size={22}
                    weight={active ? "fill" : "regular"}
                    className="relative transition-colors"
                    style={{ color: active ? MNAV.active : MNAV.idle }}
                    aria-hidden
                  />
                  {badge > 0 && (
                    <span
                      className="absolute right-1.5 top-0 min-w-[17px] -translate-y-1/4 translate-x-1/2 rounded-full px-[5px] text-center text-[10px] font-bold tabular-nums leading-[17px] text-white"
                      style={{ background: MNAV.badge, boxShadow: "0 0 0 2px #FFFFFF" }}
                      aria-hidden
                    >
                      {badge > 99 ? "99+" : badge}
                    </span>
                  )}
                </span>
                <span
                  className="max-w-full truncate text-[11px] leading-none tracking-[0.005em] transition-colors"
                  style={{ color: active ? MNAV.activeText : MNAV.idle, fontWeight: active ? 600 : 500 }}
                >
                  {SECTION_SHORT[id]}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    )}
    <header className={`sticky top-[55px] z-30 border-b border-border bg-background/95 backdrop-blur ${isMobile ? "hidden" : ""}`}>
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <Link
            to="/map"
            className="inline-flex shrink-0 items-center gap-1.5 text-sm text-muted-foreground transition hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" /> Mapa
          </Link>
          <span className="h-5 w-px bg-border" aria-hidden />
          <span className="truncate text-sm font-semibold text-foreground">Centro de agente</span>
        </div>

        {/* Avatar+nombre+zona y el toggle de idioma viven en el navbar global
            (ComunidadNavbar) — no se duplican en esta 2ª barra apilada. */}
        {perfil?.estado === "pendiente" && (
          <span className="hidden shrink-0 text-xs text-warning sm:block">Cuenta pendiente de aprobación</span>
        )}
      </div>

      <nav className="mx-auto max-w-6xl overflow-x-auto px-4 sm:px-6">
        <div data-tour={isMobile ? undefined : "realtor-sections"} role="tablist" aria-label="Secciones del dashboard" className="flex gap-6">
          {SECTIONS.map(({ id, label }, idx) => {
            const active = section === id;
            const badge = id === "bandeja" ? bandejaBadge : 0;
            return (
              <button
                key={id}
                id={`tab-${id}`}
                data-nav={id}
                role="tab"
                aria-selected={active}
                aria-controls={`panel-${id}`}
                tabIndex={active ? 0 : -1}
                onClick={() => onSection(id)}
                onKeyDown={(e) => onKeyNav(e, idx)}
                className={`relative flex min-h-[44px] shrink-0 items-center gap-1.5 border-b-2 pt-1 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
                  active
                    ? "border-primary font-semibold text-foreground"
                    : "border-transparent font-medium text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
                {badge > 0 && (
                  <span
                    className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground"
                    aria-label={`${badge} pendientes`}
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </header>
    </>
  );
}

// ── «Cómo funciona»: abre el tutorial propio de una sección ────────────────────
// Mismo botón en Bandeja, Mis listings y Herramientas. Celular: solo el ícono
// (44px, no empuja el layout); escritorio: ícono + texto.
function TourReplayButton({ event, tourId }: { event: string; tourId: string }) {
  return (
    <button
      type="button"
      data-tour={tourId}
      onClick={() => window.dispatchEvent(new CustomEvent(event))}
      aria-label="Cómo funciona"
      title="Cómo funciona"
      className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition hover:bg-[#F3F0E8] sm:h-auto sm:min-h-[36px] sm:w-auto sm:px-3"
      style={{ background: C.card, color: C.brand, border: `1px solid ${C.line}` }}
    >
      <Info size={16} /> <span className="hidden sm:inline">Cómo funciona</span>
    </button>
  );
}

// ── Sub-nav accesible (tablist secundario dentro de una sección) ──────────────

function SubNav<T extends string>({ value, onChange, items, label }: {
  value: T; onChange: (v: T) => void; items: { id: T; label: string; badge?: number }[]; label: string;
}) {
  const onKeyNav = (e: React.KeyboardEvent, idx: number) => {
    const n = items.length;
    let next = idx;
    if (e.key === "ArrowRight") next = (idx + 1) % n;
    else if (e.key === "ArrowLeft") next = (idx - 1 + n) % n;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else return;
    e.preventDefault();
    onChange(items[next].id);
    document.getElementById(`subtab-${items[next].id}`)?.focus();
  };
  const isMobile = useIsMobile();
  // Celular: control segmentado (fondo gris, activo blanco elevado) — más limpio que
  // 3 botones verdes sólidos compitiendo con la barra inferior. Escritorio: igual que antes.
  if (isMobile) {
    return (
      <div role="tablist" aria-label={label} className="mb-4 flex rounded-[14px] p-1" style={{ background: "#EEF0EE" }}>
        {items.map(({ id, label: lbl, badge }, idx) => {
          const active = value === id;
          return (
            <button
              key={id}
              id={`subtab-${id}`}
              role="tab"
              aria-selected={active}
              aria-controls={`subpanel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(id)}
              onKeyDown={(e) => onKeyNav(e, idx)}
              className="inline-flex min-h-[44px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-2 text-[13.5px] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B6B3D]/40"
              style={active
                ? { background: "#FFFFFF", color: "#111418", fontWeight: 650, boxShadow: "0 1px 2px rgba(17,20,24,.08), 0 2px 8px rgba(17,20,24,.06)" }
                : { color: "#5F6661", fontWeight: 550 }}
            >
              <span className="text-balance leading-tight">{lbl}</span>
              {badge != null && badge > 0 && (
                <span className="min-w-[18px] shrink-0 rounded-full px-1.5 text-center text-[10.5px] font-bold tabular-nums leading-[18px] text-white"
                  style={{ background: MNAV.badge }} aria-label={`${badge} pendientes`}>
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  return (
    <div role="tablist" aria-label={label} className="mb-6 flex flex-wrap gap-2">
      {items.map(({ id, label: lbl, badge }, idx) => {
        const active = value === id;
        return (
          <button
            key={id}
            id={`subtab-${id}`}
            role="tab"
            aria-selected={active}
            aria-controls={`subpanel-${id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(id)}
            onKeyDown={(e) => onKeyNav(e, idx)}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-5 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            style={active
              ? { background: BRAND_DEEP, color: "#fff", boxShadow: "0 3px 10px -2px rgba(12,122,69,.35)" }   // #0C7A45: blanco pasa AA (5.4:1)
              : { background: C.soft, color: C.sub, border: `1px solid ${C.line}` }}
          >
            {lbl}
            {badge != null && badge > 0 && (
              <span
                className="rounded-full px-1.5 text-[10px] font-bold"
                style={active ? { background: "rgba(255,255,255,.25)" } : { background: BRAND_DEEP, color: "#fff" }}
                aria-label={`${badge} pendientes`}
              >
                {badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ── Sección: Inicio (alertas de hoy + resumen) ────────────────────────────────

function InicioSection() {
  return (
    <div className="flex flex-col gap-6">
      <RealtorResultadosTourModal />
      <div className="-mb-2 flex justify-end">
        <TourReplayButton event="replay-resultados" tourId="resultados-tour-replay" />
      </div>
      <AlertasHoy />
      <ResumenTab />
    </div>
  );
}

// "Qué hacer hoy": alertas accionables derivadas de datos ya cargados (sin backend).
// Cada alerta enlaza a la sección donde se resuelve.
function AlertasHoy() {
  const sinResponder = usePropietariosPorDecidir();
  const { data: agenda } = useAgenda();
  const { data: listings } = useMisListings();

  const hoy = new Date().toISOString().slice(0, 10);
  const visitasHoy = agenda?.visitas.filter(
    (v) => v.estado === "pendiente" || (v.fecha_visita?.slice(0, 10) === hoy),
  ).length ?? 0;
  const borradores = listings?.filter((l) => l.estado === "borrador").length ?? 0;
  const rechazados = listings?.filter((l) => l.estado === "rechazado").length ?? 0;

  const alertas: { icon: string; texto: string }[] = [];
  if (sinResponder > 0) alertas.push({ icon: "📩", texto: `${sinResponder} ${sinResponder === 1 ? "propietario busca un agente inmobiliario" : "propietarios buscan un agente inmobiliario"} en tu zona. Mira si te interesa` });
  if (visitasHoy > 0) alertas.push({ icon: "📅", texto: `${visitasHoy} ${visitasHoy === 1 ? "visita por confirmar/atender" : "visitas por confirmar/atender"}` });
  if (borradores > 0) alertas.push({ icon: "✏️", texto: `${borradores} ${borradores === 1 ? "borrador sin publicar" : "borradores sin publicar"}` });
  if (rechazados > 0) alertas.push({ icon: "⚠️", texto: `${rechazados} ${rechazados === 1 ? "listing rechazado" : "listings rechazados"}. Corrígelos y vuelve a publicar` });

  if (alertas.length === 0) {
    return (
      <div className="rounded-2xl p-4 text-[13px]" style={{ background: C.soft, border: `1px solid ${C.line}`, color: C.sub }}>
        ✅ <strong style={{ color: C.ink }}>¡Todo al día!</strong> Hoy no tienes nada urgente.
      </div>
    );
  }
  return (
    <section aria-labelledby="alertas-hoy-h" className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <h2 id="alertas-hoy-h" className="mb-3 text-[13px] font-semibold tracking-tight" style={{ color: C.ink }}>Qué hacer hoy</h2>
      <ul className="flex flex-col gap-2">
        {alertas.map((a, i) => (
          <li key={i} className="flex items-start gap-2.5 text-[13px]" style={{ color: C.ink }}>
            <span aria-hidden className="mt-px">{a.icon}</span>
            <span>{a.texto}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Sección: Bandeja y agenda ─────────────────────────────────────────────────
// Organizada por QUIÉN te busca, no por tipo de dato:
//   · Propietarios — quieren que vendas/arriendes su inmueble (captación).
//   · Visitas      — compradores que pidieron ver un inmueble (agenda).
//   · Interesados  — guardaron tus listings en favoritos (seguimiento).
// Arriba, los pendientes de hoy como KPIs que llevan a cada pestaña.

type BandejaSub = "propietarios" | "visitas" | "interesados";

function horaVisita(v: VisitaSolicitud): number {
  return v.fecha_visita ? new Date(v.fecha_visita).getTime() : Number.POSITIVE_INFINITY;
}
function slaVencido(v: VisitaSolicitud): boolean {
  const limite = v.es_pro ? 4 : 24;
  return v.horas_pendiente != null && v.horas_pendiente >= limite;
}

function BandejaSection() {
  const t = useT();
  const { data: asignados } = useRealtorAsignados();
  const { data: abiertos } = useAbiertos();
  const { data: agenda } = useAgenda();
  const nuevos = usePropietariosPorDecidir();
  const enProceso = (asignados?.filter((a) => a.estado !== "asignado").length ?? 0)
    + (abiertos?.filter((a) => a.mi_estado === "contactando").length ?? 0);
  const visitas = agenda?.visitas ?? [];
  const pendientes = visitas.filter((v) => v.estado === "pendiente");
  const vencidas = pendientes.filter(slaVencido).length;
  const ahora = Date.now();
  const confirmadas = visitas.filter((v) => v.estado === "confirmada");
  const proximas = confirmadas
    .filter((v) => Number.isFinite(horaVisita(v)) && horaVisita(v) >= ahora - 3_600_000)
    .sort((a, b) => horaVisita(a) - horaVisita(b));
  const interesados = agenda?.interesados.length ?? 0;

  // Default fijo (SSR = cliente → sin hydration mismatch); ?tab= se aplica al montar.
  const [sub, setSub] = useState<BandejaSub>("propietarios");
  useEffect(() => {
    const t = tabParam();
    if (t === "agenda") setSub("visitas");
    else if (t === "interesados") setSub("interesados");
  }, []);
  // Celular: lo urgente en UNA línea accionable (en vez de 4 tarjetas que repiten
  // los contadores de las pestañas). Lo más grave primero.
  const urgente: { txt: string; to: BandejaSub; tone: "bad" | "brand" } | null =
    vencidas > 0 ? { txt: t(`${vencidas} ${vencidas === 1 ? "visita lleva" : "visitas llevan"} mucho sin respuesta`, `${vencidas} ${vencidas === 1 ? "viewing has" : "viewings have"} waited too long for a reply`), to: "visitas", tone: "bad" }
    : nuevos > 0 ? { txt: t(`${nuevos} ${nuevos === 1 ? "propietario busca" : "propietarios buscan"} un agente inmobiliario en tu zona`, `${nuevos} ${nuevos === 1 ? "owner in your zone wants" : "owners in your zone want"} an agent`), to: "propietarios", tone: "brand" }
    : pendientes.length > 0 ? { txt: t(`${pendientes.length} ${pendientes.length === 1 ? "visita por confirmar" : "visitas por confirmar"}`, `${pendientes.length} ${pendientes.length === 1 ? "viewing" : "viewings"} to confirm`), to: "visitas", tone: "brand" }
    : null;

  const siguiente = proximas[0]?.fecha_visita
    ? new Date(proximas[0].fecha_visita).toLocaleString("es-CO", { weekday: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <div>
      <RealtorBandejaTourModal />
      <PageHeader
        title="Bandeja y agenda"
        subtitle="Todo lo que espera tu respuesta: propietarios que quieren publicar contigo y compradores que quieren conocer tus inmuebles."
        actions={<TourReplayButton event="replay-bandeja" tourId="bandeja-tour-replay" />}
      />

      {urgente && (
        <button
          type="button"
          onClick={() => setSub(urgente.to)}
          data-testid="bandeja-urgente"
          data-tour="bandeja-resumen"
          className="mb-4 flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left sm:hidden"
          style={{ background: TONE[urgente.tone].bg, border: `1px solid ${TONE[urgente.tone].line}`, color: TONE[urgente.tone].fg }}
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0" aria-hidden>
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-60" style={{ background: TONE[urgente.tone].solid }} />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full" style={{ background: TONE[urgente.tone].solid }} />
          </span>
          <span className="flex-1 text-[14px] font-semibold leading-snug">{urgente.txt}</span>
          <span className="shrink-0 text-[13px] font-bold">{t("Responder", "Reply")} <ArrowRight className="inline h-4 w-4" /></span>
        </button>
      )}

      {/* Escritorio: KPIs-filtro. Celular: los contadores ya viven en las pestañas. */}
      <div className="hidden sm:block" data-tour="bandeja-resumen">
      <KpiGrid>
        <KpiCard icon={UserPlus} tone="brand" label="Propietarios nuevos" value={nuevos}
          hint={nuevos > 0 ? "mira si te interesan" : `${enProceso} en proceso`}
          active={sub === "propietarios"} onClick={() => setSub("propietarios")} />
        <KpiCard icon={CalendarClock} tone={vencidas > 0 ? "bad" : "warn"} label="Visitas por confirmar" value={pendientes.length}
          hint={vencidas > 0 ? `${vencidas} fuera de tiempo de respuesta` : "a tiempo"}
          active={sub === "visitas"} onClick={() => setSub("visitas")} />
        <KpiCard icon={Calendar} tone="info" label="Visitas agendadas" value={confirmadas.length}
          hint={siguiente ? `la siguiente: ${siguiente}` : confirmadas.length > 0 ? "ninguna programada a futuro" : "sin visitas agendadas"}
          onClick={() => setSub("visitas")} />
        <KpiCard icon={Heart} tone="violet" label="Interesados" value={interesados}
          hint="guardaron tus listings"
          active={sub === "interesados"} onClick={() => setSub("interesados")} />
      </KpiGrid>
      </div>

      <SubNav
        label="Bandeja y agenda"
        value={sub}
        onChange={setSub}
        items={[
          { id: "propietarios", label: "Leads por inmueble", badge: nuevos },
          { id: "visitas", label: "Leads por visita", badge: pendientes.length },
          { id: "interesados", label: "Interesados" },
        ]}
      />
      <div id={`subpanel-${sub}`} role="tabpanel" aria-labelledby={`subtab-${sub}`}>
        {sub === "propietarios" && <InboxTab />}
        {sub === "visitas" && <AgendaTab />}
        {sub === "interesados" && <InteresadosTab />}
      </div>
    </div>
  );
}

// ── Sección: Mercado (Zonas de interés + Inteligencia + Comparador) ────────────

function MercadoSection() {
  const [sub, setSub] = useState<"zonas" | "inteligencia">(() => (tabParam() === "inteligencia" ? "inteligencia" : "zonas"));
  return (
    <div>
      <SubNav
        label="Mercado"
        value={sub}
        onChange={setSub}
        items={[
          { id: "zonas", label: "Zonas de interés" },
          { id: "inteligencia", label: "Inteligencia" },
        ]}
      />
      <div id={`subpanel-${sub}`} role="tabpanel" aria-labelledby={`subtab-${sub}`}>
        {sub === "zonas" ? <ResultadosTab /> : <InteligenciaTab />}
      </div>
    </div>
  );
}

// ── Sección: Herramientas (Simulador + Servicios) ─────────────────────────────

function HerramientasSection() {
  // Default fijo (SSR = cliente); ?tab=simulador se aplica al montar.
  const [sub, setSub] = useState<"simulador" | "comparador">("comparador");
  useEffect(() => { if (tabParam() === "simulador") setSub("simulador"); }, []);
  return (
    <div>
      <RealtorToolsTourModal />
      <div className="mb-3 flex items-start gap-2 sm:items-center sm:justify-between sm:gap-3">
        <div className="min-w-0 flex-1 sm:flex-none">
          <SubNav
            label="Herramientas"
            value={sub}
            onChange={setSub}
            items={[
              { id: "comparador", label: "Comparador" },
              { id: "simulador", label: "Simulador" },
            ]}
          />
        </div>
        {/* Un «Cómo funciona» por herramienta: abre la guía de la pestaña abierta. */}
        <TourReplayButton event={sub === "simulador" ? "replay-simulador" : "replay-comparador"} tourId="tools-tour-replay" />
      </div>
      <p className="mb-4 hidden text-[13px] sm:mb-5 sm:block" style={{ color: C.sub }}>
        {sub === "simulador" && "Proyecta la rentabilidad de una inversión en cualquier barrio para mostrársela a tu cliente."}
        {sub === "comparador" && "Pon hasta 4 barrios o listings lado a lado para comparar."}
      </p>
      <div id={`subpanel-${sub}`} role="tabpanel" aria-labelledby={`subtab-${sub}`}>
        {sub === "simulador" && <SimuladorTab />}
        {sub === "comparador" && <ComparadorTab />}
      </div>
    </div>
  );
}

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

function InboxTab() {
  const t = useT();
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

  if (errA || errAb) return <SectionError title="No pudimos cargar tus asignados" msg="Parece un corte de conexión, pero tus propietarios y leads están a salvo. Intenta de nuevo en un segundo." onRetry={() => location.reload()} />;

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
              placeholder={t("Buscar por barrio o tipo", "Search by neighborhood or type")}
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
                    ? "Por ahora nadie busca agente inmobiliario. Cuando alguien de tu zona pida uno, te aparece aquí."
                    : filtro === "descartados" ? "Aquí quedan los que no te interesan y los que ya lleva otro agente inmobiliario."
                    : "Todavía no tienes inmuebles de propietarios. Échale un ojo a los del Pool."}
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
  const t = useT();
  const d = lead.data;
  const esNuevo = leadNuevo(lead);
  const titulo = lead.kind === "asignado" ? lead.data.owner_nombre
    : lead.kind === "abierto" ? tituloInmueble(t, lead.data) : "Solicitud sin asignar";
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
          <span className="shrink-0 text-[11px]" style={{ color: C.muted }}>{t(relativeTime(d.created_at), relativeTime(d.created_at).replace("ahora", "now").replace(/^hace (.+)$/, "$1 ago"))}</span>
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
      titulo: "Tómalo para hablar con el dueño",
      // Tomar = reservarlo (otros ya no lo pueden tomar) y DESBLOQUEAR el contacto del
      // dueño. Sigue en el Pool hasta que hables con él y lo marques como tuyo.
      texto: "Lo ven solo los agentes de esta zona. Al tomarlo lo reservas (otro agente ya no puede) y ves el teléfono del dueño para contactarlo. Sigue en el Pool hasta que hables con él; tienes 24 horas.",
      accion: { label: tomar.isPending ? "Tomando…" : "Tomar inmueble", run: () => tomar.mutate(d.id), pending: tomar.isPending },
    };
  } else if (esNuevo) {
    nextStep = {
      titulo: "¿El dueño te dio permiso?",
      texto: "Llama al dueño (arriba) y pídele permiso para representarlo. Cuando te confirme que sí, márcalo como tuyo: pasa a «Mis listings» para completar la ficha y publicar.",
      accion: { label: aceptar.isPending ? "Guardando…" : "Ya hablé con el dueño, es mío", run: () => aceptar.mutate(d.id), pending: aceptar.isPending },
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
      texto: "Un administrador está revisando este aviso. Por ahora no tienes que hacer nada.",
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
        ? "Todo listo. Al publicar, sale en el mapa ahí mismo."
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

      {/* Contacto del propietario — se revela al tomar/aceptar. Primero contactas y pides
          permiso para representarlo; la ficha se completa después. */}
      {asignado?.owner_telefono && (
        <div className="mx-5 mt-4 flex flex-col gap-2 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between" style={{ background: "rgba(15,138,79,0.08)", border: `1px solid ${TONE.brand.line}` }}>
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: TONE.brand.fg }}>Contacta al propietario</div>
            <div className="mt-0.5 text-[14px] font-semibold" style={{ color: C.ink }}>{asignado.owner_nombre}</div>
            {/* Número VISIBLE (desktop/tablet no pueden click-to-call → hay que verlo); también es tel: para móvil. */}
            <a href={llamarA(asignado.owner_telefono) ?? undefined} className="mt-0.5 inline-flex select-text items-center gap-1.5 text-[15px] font-bold tabular-nums hover:underline" style={{ color: TONE.brand.fg }}>
              <Phone className="h-4 w-4 shrink-0" />{asignado.owner_telefono}
            </a>
            <p className="mt-0.5 text-[12.5px]" style={{ color: C.sub }}>Llámalo y pídele permiso para representarlo antes de completar la ficha.</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Enlace href={llamarA(asignado.owner_telefono)} className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold" style={{ background: C.card, color: TONE.brand.fg, border: `1px solid ${TONE.brand.line}` }}>
              <Phone className="h-4 w-4" /> Llamar
            </Enlace>
            <Enlace
              href={whatsappDe(asignado.owner_telefono, `Hola${asignado.owner_nombre ? ` ${asignado.owner_nombre.split(" ")[0]}` : ""}, soy agente inmobiliario y me interesa ayudarte a ${d.operacion === "arriendo" ? "arrendar" : "vender"} tu inmueble.`)}
              target="_blank" rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold text-white" style={{ background: C.brand }}>
              <Phone className="h-4 w-4" /> WhatsApp
            </Enlace>
          </div>
        </div>
      )}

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

// ── Editor de ficha (modal compartido: inbox + mis listings) ───────────────────

const EDITOR_TIPO_OPTS: { v: string; l: string }[] = [
  { v: "apartamento", l: "Apartamento" }, { v: "casa", l: "Casa" }, { v: "local", l: "Local" },
  { v: "oficina", l: "Oficina" }, { v: "lote", l: "Lote" }, { v: "finca", l: "Finca" },
];
// Vocabulario de amenidades (int + ext) reusado de /publicar. Se duplica aquí a
// propósito: importar desde publicar.tsx arrastraría su módulo mapbox de 1900 líneas.
const EDITOR_AMEN_INT = ["Balcón/terraza", "Depósito", "Cuarto de servicio", "Estudio", "Cocina integral", "Walk-in closet", "Chimenea", "Jacuzzi"];
const EDITOR_AMEN_EXT = ["Piscina", "Gimnasio", "Salón comunal", "Portería 24h", "Vigilancia", "CCTV", "Zonas verdes", "Parque infantil", "BBQ", "Cancha deportiva"];
const EDITOR_ESTADO_OPTS = [{ v: "nuevo", l: "Nuevo" }, { v: "usado", l: "Usado" }, { v: "remodelado", l: "Remodelado" }, { v: "sobre_planos", l: "Sobre planos" }];
const EDITOR_ORIENT_OPTS = [{ v: "norte", l: "Norte" }, { v: "sur", l: "Sur" }, { v: "oriente", l: "Oriente" }, { v: "occidente", l: "Occidente" }];
const EDITOR_VISTA_OPTS = [{ v: "exterior", l: "Exterior" }, { v: "interior", l: "Interior" }, { v: "panoramica", l: "Panorámica" }];

// Editor de ficha COMPLETO: todos los campos que el backend (ListingPatchRequest)
// acepta, pre-llenados con los valores actuales del listing. ponytail: el pin
// (lat/lon) se deja fuera — editar la ubicación exacta necesita el mapa de /publicar;
// aquí se edita la dirección aproximada (texto). Subir pin picker si se pide.
// A11y de modales: Esc para cerrar, focus-trap (Tab cicla dentro), foco al primer
// elemento al abrir y lo devuelve al disparador al cerrar. Un hook, los 3 modales.
// Corre una sola vez (montaje=abrir, desmontaje=cerrar); onClose vía ref para no
// re-disparar el efecto en cada render cuando el callback es un arrow inline.
function useModalA11y(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const focusables = () => {
      const el = ref.current;
      if (!el) return [] as HTMLElement[];
      return Array.from(
        el.querySelectorAll<HTMLElement>(
          'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])',
        ),
      ).filter((x) => x.offsetParent !== null);
    };
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); closeRef.current(); return; }
      if (e.key !== "Tab") return;
      const f = focusables();
      if (f.length === 0) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, []);
  return ref;
}

function EditorFichaModal({ listing, onClose }: { listing: MiListing; onClose: () => void }) {
  const editar = useEditarListing();
  const dialogRef = useModalA11y(onClose);
  const num = (n: number | null | undefined) => (n != null ? String(n) : "");
  const cs = (k: string) => { const v = listing.caracteristicas?.[k]; return v == null ? "" : String(v); };
  const yn = (b: boolean | null) => (b === true ? "si" : b === false ? "no" : "");
  // Columnas
  const [titulo, setTitulo] = useState(listing.titulo ?? "");
  const [tipo, setTipo] = useState<string>(listing.tipo_inmueble ?? "");
  const [precio, setPrecio] = useState(num(listing.precio));
  const [admin, setAdmin] = useState(num(listing.administracion));
  const [area, setArea] = useState(num(listing.area_m2));
  const [areaLote, setAreaLote] = useState(num(listing.area_lote_m2));
  const [hab, setHab] = useState(num(listing.habitaciones));
  const [banos, setBanos] = useState(num(listing.banos));
  const [parqs, setParqs] = useState(num(listing.parqueaderos));
  const [estrato, setEstrato] = useState(num(listing.estrato));
  const [antiguedad, setAntiguedad] = useState(num(listing.antiguedad_anios));
  const [edificio, setEdificio] = useState(listing.nombre_edificio ?? "");
  const [direccion, setDireccion] = useState(listing.direccion_aprox ?? "");
  const [lat, setLat] = useState<number | null>(listing.lat ?? null);
  const [lon, setLon] = useState<number | null>(listing.lon ?? null);
  const [descripcion, setDescripcion] = useState(listing.descripcion ?? "");
  const [amenidades, setAmenidades] = useState<string[]>(listing.amenidades ?? []);
  const [amoblado, setAmoblado] = useState(yn(listing.amoblado));
  const [mascotas, setMascotas] = useState(yn(listing.mascotas));
  const [airbnb, setAirbnb] = useState(yn(listing.permite_airbnb));
  const [tourUrl, setTourUrl] = useState(listing.tour_url ?? "");
  const [videoUrl, setVideoUrl] = useState(listing.video_url ?? "");
  // Ficha rica (caracteristicas JSONB)
  const [anoConstr, setAnoConstr] = useState(cs("ano_construccion"));
  const [areaPriv, setAreaPriv] = useState(cs("area_privada_m2"));
  const [estado, setEstado] = useState(cs("estado"));
  const [piso, setPiso] = useState(cs("piso"));
  const [niveles, setNiveles] = useState(cs("niveles"));
  const [orient, setOrient] = useState(cs("orientacion"));
  const [vista, setVista] = useState(cs("vista"));
  const [closets, setClosets] = useState(cs("closets"));
  // Planta editable (caracteristicas.floorplan)
  const [plano, setPlano] = useState<FloorPlan | null>(() => readFloorPlan(listing.caracteristicas));
  const [editarPlano, setEditarPlano] = useState(false);
  // Foto del plano (caracteristicas.plano_url): si existe, manda sobre el dibujo.
  const [planoUrl, setPlanoUrl] = useState<string | null>(() => readPlanoFoto(listing.caracteristicas));
  const [planoFile, setPlanoFile] = useState<File | null>(null);
  const [planoPreview, setPlanoPreview] = useState<string | null>(null);
  const planoInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!planoFile) { setPlanoPreview(null); return; }
    const u = URL.createObjectURL(planoFile);
    setPlanoPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [planoFile]);
  const hayFotoPlano = !!(planoFile || planoUrl);
  const planoGuardado = readFloorPlan(listing.caracteristicas);   // lo que hay en base de datos
  // Casilla "Mostrar": el público solo ve el plano si el realtor lo aprueba.
  const [mostrarPlano, setMostrarPlano] = useState(() => planoPublico(listing.caracteristicas) != null);
  const elegirFotoPlano = (f: File | undefined) => {
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) { setErr("El plano debe ser una imagen JPG, PNG o WEBP."); return; }
    if (f.size > 10 * 1024 * 1024) { setErr("La foto del plano pesa más de 10 MB."); return; }
    setErr(null);
    setPlanoFile(f);
    setMostrarPlano(true);   // subió su propio plano → se publica (puede desmarcarlo)
  };
  const quitarFotoPlano = () => {
    setPlanoFile(null);
    setPlanoUrl(null);
    // Vuelve a verse el dibujo: si no hay o es el estimado, el realtor aún no lo ha aprobado.
    if (!plano || plano.auto) setMostrarPlano(false);
  };
  const [err, setErr] = useState<string | null>(null);
  const [fieldErrs, setFieldErrs] = useState<Record<string, string>>({});

  const toggleAmen = (a: string) =>
    setAmenidades((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const guardar = async () => {
    const campos: import("@/lib/realtorApi").ListingPatch = {};
    const asNum = (s: string) => (s.trim() === "" ? null : Number(s));
    const diffStr = (val: string, orig: string | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      const v = val.trim();
      if (v !== (orig ?? "")) (campos as Record<string, unknown>)[key] = v;
    };
    const diffNum = (s: string, orig: number | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      const v = asNum(s);
      if (v !== orig && v != null) (campos as Record<string, unknown>)[key] = v;
    };
    // tri-estado: '' = sin selección (no tocar). ponytail: no se puede volver a "null".
    const diffBool = (val: string, orig: boolean | null, key: keyof import("@/lib/realtorApi").ListingPatch) => {
      if (val === "") return;
      const b = val === "si";
      if (b !== orig) (campos as Record<string, unknown>)[key] = b;
    };

    if (titulo.trim() && titulo.trim() !== (listing.titulo ?? "")) campos.titulo = titulo.trim();
    if (tipo && tipo !== listing.tipo_inmueble) campos.tipo_inmueble = tipo;
    if (precio && Number(precio) > 0 && Number(precio) !== listing.precio) campos.precio = Number(precio);
    diffNum(admin, listing.administracion, "administracion");
    diffNum(area, listing.area_m2, "area_m2");
    diffNum(areaLote, listing.area_lote_m2, "area_lote_m2");
    diffNum(hab, listing.habitaciones, "habitaciones");
    diffNum(banos, listing.banos, "banos");
    diffNum(parqs, listing.parqueaderos, "parqueaderos");
    diffNum(estrato, listing.estrato, "estrato");
    diffNum(antiguedad, listing.antiguedad_anios, "antiguedad_anios");
    diffStr(edificio, listing.nombre_edificio, "nombre_edificio");
    diffStr(direccion, listing.direccion_aprox, "direccion_aprox");
    // Ubicación exacta (pin): el backend convierte lat/lon → geom.
    if (lat != null && lon != null && (lat !== listing.lat || lon !== listing.lon)) {
      campos.lat = lat; campos.lon = lon;
    }
    diffStr(descripcion, listing.descripcion, "descripcion");
    diffStr(tourUrl, listing.tour_url, "tour_url");
    diffStr(videoUrl, listing.video_url, "video_url");
    diffBool(amoblado, listing.amoblado, "amoblado");
    diffBool(mascotas, listing.mascotas, "mascotas");
    diffBool(airbnb, listing.permite_airbnb, "permite_airbnb");
    if (JSON.stringify([...amenidades].sort()) !== JSON.stringify([...(listing.amenidades ?? [])].sort()))
      campos.amenidades = amenidades;

    // Ficha rica → caracteristicas (solo llaves cambiadas; el backend las mergea).
    const caracs: Record<string, unknown> = {};
    const origC = listing.caracteristicas ?? {};
    const richNum = (s: string, key: string) => {
      const v = asNum(s);
      const o = origC[key] == null ? null : Number(origC[key]);
      if (v !== o && v != null) caracs[key] = v;
    };
    const richStr = (s: string, key: string) => {
      const v = s.trim();
      const o = origC[key] == null ? "" : String(origC[key]);
      if (v !== o && v !== "") caracs[key] = v;
    };
    richNum(anoConstr, "ano_construccion");
    richNum(areaPriv, "area_privada_m2");
    richNum(piso, "piso");
    richNum(niveles, "niveles");
    richNum(closets, "closets");
    richStr(estado, "estado");
    richStr(orient, "orientacion");
    richStr(vista, "vista");
    // Plano: guarda solo lo que cambió. Marcar "Mostrar" sobre el dibujo estimado = aprobarlo.
    const planoFinal = plano && mostrarPlano && !hayFotoPlano ? confirmPlan(plano) : plano;
    const cambioDibujo = JSON.stringify(planoFinal) !== JSON.stringify(readFloorPlan(origC));
    const quitoFoto = !hayFotoPlano && readPlanoFoto(origC) != null;
    if (cambioDibujo) caracs.floorplan = planoFinal;
    if (quitoFoto) caracs.plano_url = null;
    if (cambioDibujo || quitoFoto || planoFile || mostrarPlano !== (planoPublico(origC) != null))
      caracs.mostrar_plano = mostrarPlano && (hayFotoPlano || !!plano);
    if (Object.keys(caracs).length) campos.caracteristicas = caracs;

    if (Object.keys(campos).length === 0 && !planoFile) {
      setErr("No hay cambios para guardar");
      return;
    }
    // Valida contra las reglas del backend (ListingPatchRequest) → avisa en línea
    // en vez de un 422 genérico. maxLength en los inputs cubre los largos de texto.
    const fe = validarFicha(campos);
    if (Object.keys(fe).length > 0) {
      setFieldErrs(fe);
      setErr("Corrige los campos marcados.");
      return;
    }
    setFieldErrs({});
    setErr(null);
    try {
      await editar.mutateAsync({ listingId: listing.id, campos, planoFoto: planoFile });
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "No se pudo guardar");
    }
  };

  const estadoTone = TONE[listing.estado === "publicado" ? "brand" : listing.estado === "rechazado" ? "bad" : "neutral"];

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="Editar ficha del listing">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        className="paper-theme relative flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Editar ficha</h3>
              <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize" style={{ background: estadoTone.bg, color: estadoTone.fg }}>{listing.estado.replace("_", " ")}</span>
            </div>
            <p className="mt-0.5 truncate text-xs" style={{ color: C.muted }}>
              <span className="capitalize">{listing.operacion}</span> · {listing.barrio || "sin barrio"} · toda la información del inmueble
            </p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: C.muted }}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-5 sm:px-6" style={{ background: C.soft }}>
          <EdSection icon={Camera} title="Fotos" hint="Se publican apenas las eliges. La primera queda como portada." grid={false}>
            <GaleriaFotos listingId={listing.id} />
          </EdSection>

          <EdSection icon={ClipboardList} title="Datos del aviso">
            <Field label="Título del aviso" counter={`${titulo.length}/90`} className="col-span-2 sm:col-span-3">
              <input value={titulo} maxLength={90} onChange={(e) => setTitulo(e.target.value)} className={edInputCls} placeholder="Apartamento en El Poblado con balcón" />
            </Field>
            <Field label="Tipo de inmueble">
              <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={edInputCls}>
                {EDITOR_TIPO_OPTS.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
              </select>
            </Field>
            <Field label={listing.operacion === "arriendo" ? "Canon mensual" : "Precio de venta"}>
              <MoneyInput value={precio} onChange={setPrecio} suffix={listing.operacion === "arriendo" ? "/mes" : undefined} />
              {fieldErrs.precio && <CierreErr msg={fieldErrs.precio} />}
            </Field>
            <Field label="Administración" hint="(opcional)">
              <MoneyInput value={admin} onChange={setAdmin} suffix="/mes" />
              {fieldErrs.administracion && <CierreErr msg={fieldErrs.administracion} />}
            </Field>
          </EdSection>

          <EdSection icon={Maximize2} title="Características">
            <Field label="Área construida"><NumInput value={area} onChange={setArea} icon={Maximize2} suffix="m²" maxLength={7} />{fieldErrs.area_m2 && <CierreErr msg={fieldErrs.area_m2} />}</Field>
            <Field label="Área de lote" hint="(opc.)"><NumInput value={areaLote} onChange={setAreaLote} suffix="m²" maxLength={7} />{fieldErrs.area_lote_m2 && <CierreErr msg={fieldErrs.area_lote_m2} />}</Field>
            <Field label="Antigüedad"><NumInput value={antiguedad} onChange={setAntiguedad} icon={Calendar} suffix="años" maxLength={3} />{fieldErrs.antiguedad_anios && <CierreErr msg={fieldErrs.antiguedad_anios} />}</Field>
            <ChipField label="Habitaciones" icon={Bed} value={hab} onChange={setHab} options={COUNT_0_5} />
            <ChipField label="Baños" icon={Bath} value={banos} onChange={setBanos} options={COUNT_1_5} />
            <ChipField label="Parqueaderos" icon={Car} value={parqs} onChange={setParqs} options={COUNT_0_4} />
            <ChipField label="Estrato" icon={Building2} value={estrato} onChange={setEstrato} options={ESTRATO_OPTS} />
          </EdSection>

          <EdSection icon={Sparkles} title="Ficha detallada" hint="Más detalle = más confianza del comprador">
            <Field label="Año de construcción"><NumInput value={anoConstr} onChange={setAnoConstr} icon={Calendar} maxLength={4} placeholder="2015" /></Field>
            <Field label="Área privada"><NumInput value={areaPriv} onChange={setAreaPriv} suffix="m²" /></Field>
            <Field label="Piso"><NumInput value={piso} onChange={setPiso} icon={Building2} /></Field>
            <Field label="Niveles" hint="(dúplex/casa)"><NumInput value={niveles} onChange={setNiveles} /></Field>
            <Field label="Clósets"><NumInput value={closets} onChange={setClosets} /></Field>
            <ChipField label="Estado del inmueble" icon={Sparkles} value={estado} onChange={setEstado} options={EDITOR_ESTADO_OPTS} />
            <ChipField label="Orientación" icon={Sun} value={orient} onChange={setOrient} options={EDITOR_ORIENT_OPTS} />
            <ChipField label="Vista" icon={Eye} value={vista} onChange={setVista} options={EDITOR_VISTA_OPTS} />
          </EdSection>

          <EdSection icon={Maximize2} title="Plano" hint="Créalo aquí o sube una foto si ya lo tienes" grid={false}>
            <input
              ref={planoInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              aria-label="Foto del plano" data-testid="plano-foto-input"
              onChange={(e) => { elegirFotoPlano(e.target.files?.[0]); e.target.value = ""; }}
            />
            {hayFotoPlano || plano ? (
              <div className="space-y-3">
                <div className={`mx-auto rounded-xl border p-2 ${!hayFotoPlano && plano && plano.levels.length > 1 ? "max-w-2xl" : "max-w-md"}`} style={{ borderColor: C.line, background: "#FFFFFF" }}>
                  {hayFotoPlano
                    ? <img src={planoPreview ?? planoUrl ?? undefined} alt="Plano de la propiedad" className="mx-auto block max-h-[420px] max-w-full object-contain" />
                    : plano && <FloorplanSvg plan={plano} />}
                </div>
                {!hayFotoPlano && plano?.auto && (
                  <p className="mx-auto max-w-md rounded-lg px-3 py-2 text-center text-xs" style={{ background: "#FFF6E0", color: "#7A5A00" }}>
                    Lo armamos automáticamente con los datos del aviso. Si te gusta, marca la casilla; si no, ajústalo o sube el tuyo.
                  </p>
                )}
                <label className="mx-auto flex min-h-[44px] max-w-md cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-2.5" style={{ borderColor: mostrarPlano ? C.brand : C.line, background: C.card }}>
                  <input type="checkbox" checked={mostrarPlano} onChange={(e) => setMostrarPlano(e.target.checked)} className="h-5 w-5 shrink-0 accent-[#0F8A4F]" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold" style={{ color: C.ink }}>Mostrar este plano</span>
                    <span className="block text-xs" style={{ color: C.muted }}>{mostrarPlano ? "Se verá en el mapa y en el aviso." : "Ahora solo lo ves tú."}</span>
                  </span>
                </label>
                <div className="flex flex-wrap justify-center gap-2">
                  {hayFotoPlano ? (
                    <>
                      <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Cambiar foto</button>
                      <button type="button" onClick={quitarFotoPlano} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-medium" style={{ borderColor: C.line, color: C.sub }}>Quitar foto</button>
                    </>
                  ) : (
                    <>
                      <button type="button" onClick={() => setEditarPlano(true)} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Editar plano</button>
                      <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Subir foto del plano</button>
                      <button type="button" onClick={() => { setPlano(null); setMostrarPlano(false); }} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-medium" style={{ borderColor: C.line, color: C.sub }}>Quitar</button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3 py-3 text-center">
                <p className="text-xs" style={{ color: C.muted }}>Aún no tiene plano. Lo armamos con los datos de la ficha y lo ajustas, o subes una foto del tuyo.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPlano(seedFromListing(
                        Number(area) || listing.area_m2, Number(hab) || listing.habitaciones, Number(banos) || listing.banos,
                        { tipo: tipo || listing.tipo_inmueble, niveles: Number(niveles) || null },
                      ));
                      setEditarPlano(true);
                    }}
                    className="inline-flex min-h-[44px] items-center rounded-lg px-4 text-sm font-semibold text-white"
                    style={{ background: C.brand }}
                  >Crear plano</button>
                  <button type="button" onClick={() => planoInputRef.current?.click()} className="inline-flex min-h-[44px] items-center rounded-lg border px-4 text-sm font-semibold" style={{ borderColor: C.line, color: C.brand }}>Subir foto del plano</button>
                </div>
              </div>
            )}
          </EdSection>

          {/* Vista 3D: foto (y luego video) por espacio. Solo con plano dibujado y guardado. */}
          {/* Con el plano GUARDADO, no el que se está editando: si no, guardar fotos dejaba
              claves de espacios que el plano en base de datos todavía no tiene. */}
          {plano && !hayFotoPlano && planoGuardado && (
            <EdSection icon={Camera} title="Vista 3D" hint="Una foto por espacio del plano" grid={false}>
              {JSON.stringify(plano) === JSON.stringify(planoGuardado)
                ? <Tour3DFotos listingId={listing.id} plan={planoGuardado} />
                : <p className="text-[13px] text-[#6B6B6B]">Guarda los cambios del plano para elegir las fotos de cada espacio.</p>}
            </EdSection>
          )}

          <EdSection icon={Sun} title="Condiciones">
            <CondTile label="Amoblado" value={amoblado} onChange={setAmoblado} />
            <CondTile label="Acepta mascotas" value={mascotas} onChange={setMascotas} />
            <CondTile label="Airbnb / renta corta" value={airbnb} onChange={setAirbnb} />
          </EdSection>

          <EdSection icon={MapPin} title="Ubicación">
            <Field label="Nombre del edificio / unidad" className="col-span-2 sm:col-span-1">
              <input value={edificio} maxLength={FICHA_LIMITES.edificioMax} onChange={(e) => setEdificio(e.target.value)} className={edInputCls} placeholder="Torre Alción" />
            </Field>
            <Field label="Dirección aproximada" className="col-span-2">
              <input value={direccion} maxLength={FICHA_LIMITES.direccionMax} onChange={(e) => setDireccion(e.target.value)} className={edInputCls} placeholder="Cra. 34 # 7 Sur" />
            </Field>
            <div className="col-span-2">
              <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>
                Ubicación exacta en el mapa · arrastra el pin
              </p>
              <LocationPicker lat={lat} lon={lon} onChange={(la, lo) => { setLat(la); setLon(lo); }} height={280} />
            </div>
          </EdSection>

          <EdSection icon={Home} title="Amenidades" grid={false}>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Interiores</p>
            <div className="mb-4 flex flex-wrap gap-2">
              {EDITOR_AMEN_INT.map((a) => <AmenChip key={a} label={a} on={amenidades.includes(a)} onClick={() => toggleAmen(a)} />)}
            </div>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>Comunes / exteriores</p>
            <div className="flex flex-wrap gap-2">
              {EDITOR_AMEN_EXT.map((a) => <AmenChip key={a} label={a} on={amenidades.includes(a)} onClick={() => toggleAmen(a)} />)}
            </div>
          </EdSection>

          <EdSection icon={Camera} title="Multimedia" hint="Tour 3D y video embebibles (Matterport, Kuula, YouTube, Vimeo)">
            <Field label="URL tour 3D / 360°" className="col-span-2 sm:col-span-3">
              <EmbedInput value={tourUrl} onChange={setTourUrl} maxLength={FICHA_LIMITES.urlMax} placeholder="https://my.matterport.com/show/?m=…" />
            </Field>
            <Field label="URL video" className="col-span-2 sm:col-span-3">
              <EmbedInput value={videoUrl} onChange={setVideoUrl} maxLength={FICHA_LIMITES.urlMax} placeholder="https://youtube.com/watch?v=…" />
            </Field>
          </EdSection>

          <EdSection icon={ClipboardList} title="Descripción" grid={false}>
            <Field label="Texto del aviso" counter={`${descripcion.length} car.`}>
              <textarea value={descripcion} maxLength={FICHA_LIMITES.descripcionMax} onChange={(e) => setDescripcion(e.target.value)} className={`${edInputCls} min-h-28 resize-y`} placeholder="Describe el inmueble, el sector y lo que lo hace especial." />
            </Field>
          </EdSection>

          {/* Verificación de documentos (DD) — solo si el listing vino de un lead.
              Reabre el checklist tras publicar para ganar/mantener el sello «Verificada». */}
          {listing.intake_id && (
            <section className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
              <DDChecklistSection intakeId={listing.intake_id} />
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          {err ? <p className="text-sm font-medium" style={{ color: C.bad }}>{err}</p> : <span className="hidden text-xs sm:inline" style={{ color: C.muted }}>Los cambios se publican al guardar.</span>}
          <div className="flex shrink-0 gap-2">
            <button onClick={onClose} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5" style={{ borderColor: C.line, color: C.sub }}>
              Cancelar
            </button>
            <button
              onClick={guardar}
              disabled={editar.isPending}
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ background: C.brand }}
            >
              {editar.isPending ? "Guardando…" : "Guardar cambios"}
            </button>
          </div>
        </div>
      </div>
    </div>
    {editarPlano && plano && (
      <FloorplanEditorModal
        initial={plano}
        area={Number(area) || listing.area_m2}
        // Editado por el realtor → deja de ser estimado y queda marcado "Mostrar" (antes
        // quedaba oculto si no marcaba la casilla aparte y el plano no salía en el aviso).
        onSave={(p) => { setPlano(confirmPlan(p)); setMostrarPlano(true); }}
        onClose={() => setEditarPlano(false)}
      />
    )}
    </>
  );
}

// Input refinado del editor: white, borde fino, rounded-lg (estilo dashboard limpio).
const edInputCls = "w-full rounded-lg border border-border bg-surface px-3.5 py-2.5 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20";

// Tarjeta de sección: superficie blanca con borde fino + badge de icono tintado
// (estilo del dashboard de referencia). grid=false para contenido libre.
function EdSection({ icon: Icon, title, hint, grid = true, children }: { icon: typeof Home; title: string; hint?: string; grid?: boolean; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
      <div className="mb-4 flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg" style={{ background: "rgba(15,138,79,0.1)" }}>
          <Icon className="h-4 w-4" style={{ color: C.brand }} />
        </span>
        <div className="min-w-0">
          <h4 className="text-sm font-bold leading-tight" style={{ color: C.ink }}>{title}</h4>
          {hint && <p className="mt-0.5 text-[11px] leading-tight" style={{ color: C.muted }}>{hint}</p>}
        </div>
      </div>
      <div className={grid ? "grid grid-cols-2 gap-3 sm:grid-cols-3" : ""}>{children}</div>
    </section>
  );
}

function SegYesNo({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex w-full rounded-lg border p-0.5" style={{ borderColor: C.line, background: C.soft }}>
      {[{ v: "si", l: "Sí" }, { v: "no", l: "No" }].map((o) => {
        const on = value === o.v;
        return (
          <button
            key={o.v}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? "" : o.v)}
            className="min-h-[40px] flex-1 rounded-md text-sm font-semibold transition"
            style={on ? { background: C.brand, color: "#fff" } : { color: C.sub }}
          >
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

function CondTile({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const set = value !== "";
  return (
    <div className="flex flex-col gap-2 rounded-xl border p-3 transition" style={{ borderColor: set ? C.brand : C.line, background: set ? "rgba(15,138,79,0.06)" : C.soft }}>
      <span className="text-xs font-medium" style={{ color: C.sub }}>{label}</span>
      <SegYesNo value={value} onChange={onChange} />
    </div>
  );
}

function AmenChip({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className="inline-flex min-h-[40px] items-center rounded-full border px-3.5 text-xs font-medium transition"
      style={on
        ? { background: C.brand, borderColor: C.brand, color: "#fff" }
        : { background: C.soft, borderColor: C.line, color: C.sub }}
    >
      {label}
    </button>
  );
}

function Field({ label, hint, counter, className = "", children }: { label: string; hint?: string; counter?: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={`grid gap-1.5 ${className}`}>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: C.sub }}>
          {label}{hint && <span className="ml-1 font-normal" style={{ color: C.muted }}>{hint}</span>}
        </span>
        {counter && <span className="text-[10px] tabular-nums" style={{ color: C.muted }}>{counter}</span>}
      </span>
      {children}
    </label>
  );
}

// Input con "$" vivo: formatea miles es-CO mientras escriben. Guarda dígitos crudos.
function MoneyInput({ value, onChange, placeholder, suffix }: { value: string; onChange: (v: string) => void; placeholder?: string; suffix?: string }) {
  const display = value ? Number(value).toLocaleString("es-CO") : "";
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-bold" style={{ color: C.brand }}>$</span>
      <input inputMode="numeric" value={display} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className={`${edInputCls} pl-7 ${suffix ? "pr-12" : ""} font-semibold tabular-nums`} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium" style={{ color: C.muted }}>{suffix}</span>}
    </div>
  );
}

// Input numérico con icono izq. opcional + unidad der. (m², años…).
function NumInput({ value, onChange, icon: Icon, suffix, placeholder, maxLength }: { value: string; onChange: (v: string) => void; icon?: typeof Home; suffix?: string; placeholder?: string; maxLength?: number }) {
  return (
    <div className="relative">
      {Icon && <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />}
      <input inputMode="numeric" value={value} placeholder={placeholder} maxLength={maxLength}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
        className={`${edInputCls} ${Icon ? "pl-9" : ""} ${suffix ? "pr-10" : ""} tabular-nums`} />
      {suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium" style={{ color: C.muted }}>{suffix}</span>}
    </div>
  );
}

// Selector por chips (tap, no teclear): conteos, estrato y enums cortos. Volver a
// tocar el activo lo deselecciona (queda vacío → el diff no lo toca).
function CountChips({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { v: string; l: string }[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value === o.v;
        return (
          <button key={o.v} type="button" aria-pressed={on} onClick={() => onChange(on ? "" : o.v)}
            className="min-h-[40px] min-w-[44px] rounded-lg border px-3 text-sm font-semibold transition"
            style={on
              ? { background: C.brand, borderColor: C.brand, color: "#fff", boxShadow: "0 1px 2px rgba(15,138,79,0.3)" }
              : { background: C.soft, borderColor: C.line, color: C.sub }}>
            {o.l}
          </button>
        );
      })}
    </div>
  );
}

// Fila label(+icono) sobre chips, ancho completo.
function ChipField({ label, icon: Icon, value, onChange, options, className = "col-span-2 sm:col-span-3" }: { label: string; icon?: typeof Home; value: string; onChange: (v: string) => void; options: { v: string; l: string }[]; className?: string }) {
  return (
    <div className={className}>
      <span className="mb-1.5 flex items-center gap-1.5 text-xs font-medium" style={{ color: C.sub }}>
        {Icon && <Icon className="h-3.5 w-3.5" style={{ color: C.muted }} />}{label}
      </span>
      <CountChips value={value} onChange={onChange} options={options} />
    </div>
  );
}

// Opciones de conteo reutilizables.
const COUNT_0_5 = ["0", "1", "2", "3", "4", "5"].map((v) => ({ v, l: v === "5" ? "5+" : v }));
const COUNT_1_5 = ["1", "2", "3", "4", "5"].map((v) => ({ v, l: v === "5" ? "5+" : v }));
const COUNT_0_4 = ["0", "1", "2", "3", "4"].map((v) => ({ v, l: v === "4" ? "4+" : v }));
const ESTRATO_OPTS = ["1", "2", "3", "4", "5", "6"].map((v) => ({ v, l: v }));

// Whitelist de hosts embebibles (espejo del backend _ALLOWED_EMBED_HOSTS). Solo
// para feedback vivo en el input; el backend re-valida y sanea al guardar.
const EMBED_HOSTS = ["matterport.com", "kuula.co", "cloudpano.com", "istaging.com", "ricoh360.com", "insta360.com", "youtube.com", "youtu.be", "vimeo.com"];
function embedState(url: string): "empty" | "ok" | "bad" {
  if (!url.trim()) return "empty";
  try {
    const h = new URL(url.trim()).hostname.toLowerCase();
    return EMBED_HOSTS.some((d) => h === d || h.endsWith("." + d)) ? "ok" : "bad";
  } catch { return "bad"; }
}

// Input de URL embebible con feedback vivo (✓ válido / ✕ host no soportado).
function EmbedInput({ value, onChange, placeholder, maxLength }: { value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }) {
  const st = embedState(value);
  const ring = st === "ok" ? C.brand : st === "bad" ? C.bad : C.line;
  return (
    <div>
      <div className="relative">
        <input value={value} placeholder={placeholder} maxLength={maxLength} onChange={(e) => onChange(e.target.value)}
          className={`${edInputCls} pr-9`} style={{ borderColor: ring }} />
        {st !== "empty" && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2">
            {st === "ok"
              ? <Check className="h-4 w-4" style={{ color: C.brand }} />
              : <XCircle className="h-4 w-4" style={{ color: C.bad }} />}
          </span>
        )}
      </div>
      {st === "bad" && <p className="mt-1 text-[11px]" style={{ color: C.bad }}>Ese sitio no está soportado, así que se ignora al guardar.</p>}
    </div>
  );
}

// Etiquetas de las casillas VIEJAS (preguntas del cuestionario). Las nuevas son
// documentos y traen su propio texto desde la API (api/schemas/documentos_dd.py).
const DD_LABEL: Record<string, string> = {
  tiene_escritura: "Escritura",
  al_dia_predial: "Predial al día",
  al_dia_administracion: "Administración al día",
  tiene_hipoteca: "Hipoteca",
  en_propiedad_horizontal: "Propiedad horizontal",
  servicios_al_dia: "Servicios al día",
  estado_civil: "Estado civil",
  es_persona_juridica: "Persona jurídica",
};

function PlausibilidadBanner({ intakeId }: { intakeId: string }) {
  const { data: p } = usePlausibilidad(intakeId);
  if (!p) return null;
  const meta = p.estado === "consistente"
    ? { bg: "rgba(12,163,12,0.08)", fg: C.good, icon: "✓", txt: `Consistente con catastro${p.comuna ? ` (${p.comuna})` : ""}: precio/m² en el rango de la zona${p.ratio_precio_catastro ? ` (${p.ratio_precio_catastro}× avalúo)` : ""}.` }
    : p.estado === "revisar"
    ? { bg: "rgba(250,178,25,0.1)", fg: C.warn, icon: "⚠", txt: `Revisar: ${p.problemas?.join("; ") || "fuera del rango catastral"}.` }
    : { bg: C.soft, fg: C.muted, icon: "·", txt: `Cruce con catastro sin datos${p.motivo ? `: ${p.motivo}` : ""}.` };
  return (
    <div className="mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-xs" style={{ background: meta.bg, color: meta.fg }}>
      <span aria-hidden className="mt-px font-bold">{meta.icon}</span>
      <span><strong>Cruce con catastro:</strong> {meta.txt} <span style={{ opacity: 0.7 }}>Es una señal de que el precio cuadra, no una verificación de identidad.</span></span>
    </div>
  );
}

function DDChecklistSection({ intakeId }: { intakeId: string }) {
  const { data, isLoading, isError } = useDueDiligence(intakeId);
  const verificar = useVerificarDDItem(intakeId);
  const subir = useSubirEvidenciaDD(intakeId);
  // Casillas viejas no traen `obligatorio`: todas contaban → se tratan como obligatorias.
  const oblig = data?.items.filter((i) => i.obligatorio !== false) ?? [];
  const opc = data?.items.filter((i) => i.obligatorio === false) ?? [];
  const faltan = oblig.filter((i) => i.estado !== "verificado").length;

  return (
    <section className="md:col-span-2">
      <h3 className="text-sm font-semibold" style={{ color: C.ink }}>Documentos del inmueble</h3>
      <p className="mt-0.5 text-xs" style={{ color: C.muted }}>
        Pídele estos documentos al propietario, revísalos y adjunta una foto o PDF.
        {data && oblig.length > 0 && (faltan === 0
          ? " Ya tiene el sello «Verificada»."
          : ` Te ${faltan === 1 ? "falta 1" : `faltan ${faltan}`} para el sello «Verificada».`)}
      </p>

      <PlausibilidadBanner intakeId={intakeId} />

      {isLoading && <Skeleton className="mt-3 h-32 rounded-lg" />}
      {isError && <p className="mt-3 text-sm" style={{ color: C.bad }}>No se pudieron cargar los documentos.</p>}

      {oblig.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
          {oblig.map((item, i) => (
            <DDItemRow key={item.id} item={item} first={i === 0} verificar={verificar} subir={subir} />
          ))}
        </div>
      )}
      {opc.length > 0 && (
        <>
          <p className="mt-4 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Si aplica (no cuentan para el sello)</p>
          <div className="mt-1.5 overflow-hidden rounded-xl" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
            {opc.map((item, i) => (
              <DDItemRow key={item.id} item={item} first={i === 0} verificar={verificar} subir={subir} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

// "Dijo: escritura sí · hipoteca no" — lo que declaró el propietario, para contrastar.
const DECL_CORTO: Record<string, string> = { tiene_escritura: "escritura", tiene_hipoteca: "hipoteca" };
function declaradoTexto(v: import("@/lib/realtorApi").DDItem["declarado"]): string | null {
  const sn = (b: unknown) => (b === true ? "sí" : b === false ? "no" : null);
  if (v == null) return null;
  if (typeof v === "object") {
    const partes = Object.entries(v).map(([k, b]) => sn(b) && `${DECL_CORTO[k] ?? k.replaceAll("_", " ")} ${sn(b)}`).filter(Boolean);
    return partes.length ? partes.join(" · ") : null;
  }
  return sn(v) ?? String(v);
}

function DDItemRow({ item, first, verificar, subir }: {
  item: import("@/lib/realtorApi").DDItem; first: boolean;
  verificar: ReturnType<typeof useVerificarDDItem>; subir: ReturnType<typeof useSubirEvidenciaDD>;
}) {
  const pend = item.estado === "pendiente";

  // Descarga autenticada del archivo guardado en la DB (bytea) → blob → nueva pestaña.
  const verArchivo = async () => {
    try {
      const { authHeaders } = await import("@/lib/apiClient");
      const r = await fetch(`${API_BASE_URL}/due-diligence/${item.id}/evidencia`, { headers: await authHeaders() });
      if (!r.ok) throw new Error();
      window.open(URL.createObjectURL(await r.blob()), "_blank");
    } catch { toast.error("No se pudo abrir el archivo"); }
  };

  return (
    <div className="flex flex-col gap-2 px-4 py-2.5" style={first ? undefined : { borderTop: `1px solid ${C.line}` }}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <span className="text-sm font-medium" style={{ color: C.ink }}>{item.texto ?? DD_LABEL[item.clave] ?? item.clave.replaceAll("_", " ")}</span>
          {declaradoTexto(item.declarado) && (
            <span className="ml-2 text-xs" style={{ color: C.muted }}>el propietario dijo: {declaradoTexto(item.declarado)}</span>
          )}
          {item.ayuda && <p className="mt-0.5 text-xs leading-snug" style={{ color: C.muted }}>{item.ayuda}</p>}
          {item.nota && <span className="ml-2 text-xs italic" style={{ color: C.muted }}>“{item.nota}”</span>}
        </div>
        {pend ? (
          <div className="flex shrink-0 gap-2">
            <button
              onClick={() => verificar.mutate({ itemId: item.id, estado: "verificado" })}
              disabled={verificar.isPending}
              className="rounded-xl px-3 py-1 text-xs font-bold text-white transition hover:opacity-90 disabled:opacity-50"
              style={{ background: C.brand }}
            >
              Verificado
            </button>
            <button
              onClick={() => verificar.mutate({ itemId: item.id, estado: "rechazado" })}
              disabled={verificar.isPending}
              className="rounded-xl px-3 py-1 text-xs font-semibold transition hover:opacity-80 disabled:opacity-50"
              style={{ border: `1px solid ${C.line}`, color: C.ink }}
            >
              Rechazar
            </button>
          </div>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 text-xs" style={{ color: item.estado === "verificado" ? C.good : C.bad }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: item.estado === "verificado" ? C.good : C.bad }} aria-hidden />
            {item.estado === "verificado" ? "Verificado" : "Rechazado"}
          </span>
        )}
      </div>

      {/* Evidencia: existente (link + archivo) + controles para adjuntar */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {/* Link legado (ya no se crean nuevos): se muestra si un item viejo lo tiene. */}
        {item.evidencia && (
          <a href={item.evidencia} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium underline"
            style={{ color: C.brand }}>🔗 {item.evidencia.length > 32 ? item.evidencia.slice(0, 32) + "…" : item.evidencia}</a>
        )}
        {item.tiene_archivo && (
          <button onClick={verArchivo} className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium underline" style={{ color: C.brand }}>
            📄 {item.evidencia_nombre ?? "archivo"}
          </button>
        )}
        <label className="inline-flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 font-medium" style={{ border: `1px solid ${C.line}`, color: C.sub }}>
          {subir.isPending ? "Subiendo…" : "📎 Adjuntar archivo"}
          <input
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) subir.mutate({ itemId: item.id, archivo: f }); }}
          />
        </label>
      </div>
    </div>
  );
}

function DeclaradoItem({ label, value }: { label: string; value: boolean | null }) {
  return (
    <li className="flex items-center justify-between gap-2 py-2 text-[13px]" style={{ borderColor: C.line }}>
      <span style={{ color: C.ink }}>{label}</span>
      {value === true  && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.brand.fg }}><CheckCircle className="h-4 w-4" /> Sí</span>}
      {value === false && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.bad.fg }}><XCircle className="h-4 w-4" /> No</span>}
      {value == null   && <span style={{ color: C.muted }}>Sin dato</span>}
    </li>
  );
}

// ══ Visitas — 1 por confirmar → 2 agendadas → 3 en seguimiento → terminadas ════

function AgendaTab() {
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
  if (isError || !data) return <SectionError title="No pudimos cargar tu agenda" msg="Tus visitas y solicitudes están guardadas. Suele ser un corte de conexión; intenta de nuevo en un segundo." onRetry={() => location.reload()} />;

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
          msg="Cuando alguien agende una visita a uno de tus inmuebles desde el mapa, te aparece aquí. También puedes registrar a mano una visita que agendaste por fuera."
        />
        {registrarInit && <RegistrarVisitaModal initial={registrarInit} onClose={() => setRegistrarInit(null)} />}
      </>
    );
  }

  const LIMIT = 8;
  const vacio: Record<EtapaVisita, string> = {
    confirmar: "¡Todo confirmado! No tienes solicitudes esperando respuesta.",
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
              {v.telefono && <a href={llamarA(v.telefono) ?? undefined} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}><Phone className="h-3.5 w-3.5" />{v.telefono}</a>}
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
  presupuesto: { "<200M": "Hasta $200M", "200-500M": "De $200M a $500M", "500-1000M": "De $500M a $1.000M", ">1000M": "+$1.000M" },
  plazo:       { ya: "Compra ya", "1-3m": "De 1 a 3 meses", "3-6m": "De 3 a 6 meses", explorando: "Explorando" },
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
                style={{ background: "#FCD116", color: "#111418" }} title="Lead de listing destacado: priorízalo">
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
                <a href={llamarA(v.telefono) ?? undefined} className="inline-flex items-center gap-1 font-medium hover:underline" style={{ color: TONE.brand.fg }}>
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

function InteresadosTab() {
  const { data, isLoading, isError } = useAgenda();
  const { data: misListings = [] } = useMisListings();
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});

  if (isLoading) return <SkeletonRows n={4} />;
  if (isError || !data) return <SectionError title="No pudimos cargar tu agenda" msg="Tus visitas y solicitudes están guardadas. Suele ser un corte de conexión; intenta de nuevo en un segundo." onRetry={() => location.reload()} />;

  // Info del inmueble (foto/precio/specs) por map_id, reusando Mis listings (ya en caché).
  const byMap = new Map<number, MiListing>();
  for (const l of misListings) if (l.map_id != null) byMap.set(l.map_id, l);

  // Agrupa los favoritos por inmueble (map_id si existe, si no por título).
  const grupos = new Map<string, { personas: Agenda["interesados"]; mapId: number | null; titulo: string }>();
  for (const p of data.interesados) {
    const key = p.map_id != null ? `m${p.map_id}` : `t${p.listing_titulo}`;
    const g = grupos.get(key) ?? { personas: [], mapId: p.map_id ?? null, titulo: p.listing_titulo };
    g.personas.push(p);
    grupos.set(key, g);
  }
  const ordenados = [...grupos.entries()].sort((a, b) => b[1].personas.length - a[1].personas.length);

  if (ordenados.length === 0) {
    return (
      <EmptyBlock icon={Heart} title="Nadie ha guardado tus listings todavía"
        msg="Cuando un usuario guarde uno de tus inmuebles en favoritos, lo verás aquí para hacerle seguimiento." />
    );
  }

  return (
    <div>
      <p className="mb-4 text-[13px]" style={{ color: C.sub }}>
        Inmuebles tuyos que alguien guardó en favoritos. Abre la lista de cada uno y escríbeles para ofrecer una visita.
      </p>
      <div className="grid items-start gap-5 lg:grid-cols-2" data-tour="interesados-lista">
        {ordenados.map(([key, { personas, mapId, titulo }]) => {
          const open = abiertos[key];
          const l = mapId != null ? byMap.get(mapId) : undefined;
          const specs = l ? [l.habitaciones != null ? `${l.habitaciones} hab` : null, l.banos != null ? `${l.banos} baños` : null, l.area_m2 ? `${Math.round(l.area_m2)} m²` : null].filter(Boolean).join(" · ") : "";
          return (
            <div key={key} className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
              {/* Inmueble: foto + info básica (en vez del corazón) */}
              <div className="relative">
                {l?.cover_url ? (
                  <img src={l.cover_url} alt="" className="h-36 w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-36 w-full items-center justify-center" style={{ background: C.soft }}><Home className="h-8 w-8" style={{ color: C.muted }} /></div>
                )}
                {mapId != null && (
                  <a href={`/map?listing=${mapId}`} target="_blank" rel="noopener noreferrer"
                    className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold shadow-sm"
                    style={{ background: "rgba(255,255,255,0.93)", color: TONE.brand.fg }} title="Ver este inmueble en el mapa">
                    <MapPinned className="h-3.5 w-3.5" /> Ver en el mapa
                  </a>
                )}
              </div>
              <div className="px-4 pt-3">
                <div className="truncate text-[14px] font-bold" style={{ color: C.ink }}>{l?.titulo || titulo}</div>
                <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 text-[12.5px]" style={{ color: C.sub }}>
                  {l && <span className="text-[15px] font-bold tabular-nums" style={{ color: C.ink }}>{formatCOP(l.precio)}{l.operacion === "arriendo" ? "/mes" : ""}</span>}
                  {l?.barrio && <span>· {l.barrio}</span>}
                </div>
                {specs && <div className="mt-0.5 text-[12px]" style={{ color: C.muted }}>{specs}</div>}
              </div>
              {/* Lista desplegable de personas interesadas */}
              <button onClick={() => setAbiertos((s) => ({ ...s, [key]: !open }))}
                className="mt-3 flex w-full items-center justify-between px-4 py-3 text-[13px] font-semibold"
                style={{ borderTop: `1px solid ${C.line}`, color: C.ink }}>
                <span className="inline-flex items-center gap-2"><Heart className="h-4 w-4" style={{ color: "#7C3AED" }} />{personas.length} interesado{personas.length !== 1 ? "s" : ""}</span>
                <ChevronDown className="h-4 w-4" style={{ transform: open ? "rotate(180deg)" : undefined, color: C.muted, transition: "transform .15s ease" }} />
              </button>
              {open && personas.map((p, i) => (
                <div key={`${p.email}-${i}`} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: `1px solid ${C.line}` }}>
                  <Avatar name={p.nombre ?? p.email} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold" style={{ color: C.ink }}>{p.nombre ?? "Usuario"}</div>
                    {p.telefono && (
                      <a href={llamarA(p.telefono) ?? undefined} className="inline-flex items-center gap-1 text-[12.5px] font-semibold hover:underline" style={{ color: TONE.brand.fg }}>
                        <Phone className="h-3.5 w-3.5" />{p.telefono}
                      </a>
                    )}
                    <div className="truncate text-[12px]" style={{ color: C.muted }}>{p.email} · {relativeTime(p.created_at)}</div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    {p.telefono && (
                      <Enlace
                        href={whatsappDe(p.telefono, `Hola${p.nombre ? ` ${p.nombre.split(" ")[0]}` : ""}, vi que guardaste "${l?.titulo || titulo}". ¿Te gustaría visitarlo?`)}
                        target="_blank" rel="noopener noreferrer"
                        className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold text-white transition hover:opacity-90"
                        style={{ background: C.brand }}
                      >
                        <Phone className="h-3.5 w-3.5" /> WhatsApp
                      </Enlace>
                    )}
                    <a
                      href={`mailto:${p.email}?subject=${encodeURIComponent(l?.titulo || titulo)}`}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1 rounded-lg px-2.5 text-[12px] font-semibold transition hover:opacity-85"
                      style={{ border: `1px solid ${C.line}`, color: C.ink }}
                    >
                      <Mail className="h-3.5 w-3.5" /> Correo
                    </a>
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ══ TAB 3: Mis listings ════════════════════════════════════════════════════════
// Organizado por ciclo de vida: Activos (en el mapa o pausados) → En preparación
// (borrador / revisión / rechazado) → Cerrados. Arriba los KPIs del portafolio
// (son también atajos de filtro); cada tarjeta dice su "próximo paso".

type ListingGrupo = "todos" | "activos" | "pausados" | "preparacion" | "baja" | "cerrados";
type ListingOrden = "recientes" | "vistas" | "precio_desc" | "precio_asc";

// Grupo por ciclo de vida. 'cerrado' se parte por motivo_cierre: una VENTA va a Cerrados
// (cuenta para el perfil del agente); una BAJA va a "Dados de baja" (retirado, no es venta).
// Pausado es su propia sección (en espera), no se mezcla con los activos.
function grupoDe(l: MiListing): Exclude<ListingGrupo, "todos"> {
  switch (l.estado) {
    case "publicado": return "activos";
    case "pausado":   return "pausados";
    case "cerrado":   return l.motivo_cierre === "bajada" ? "baja" : "cerrados";
    default:          return "preparacion"; // borrador / en_revision / rechazado
  }
}
// Los íconos se resuelven en render (no en una constante de módulo): el code-splitting
// de TanStack Router pierde imports referenciados solo desde constantes top-level.
const GRUPO_META: Record<Exclude<ListingGrupo, "todos">, { titulo: string; sub: string; tone: Tone }> = {
  activos:     { titulo: "Activos", sub: "Publicados en el mapa", tone: "brand" },
  pausados:    { titulo: "En pausa", sub: "En espera por decisión del dueño; reactívalos cuando quieras", tone: "info" },
  preparacion: { titulo: "En preparación", sub: "Borradores, en revisión o por corregir", tone: "warn" },
  baja:        { titulo: "Retirados", sub: "Fuera del mapa pero sin borrar; puedes reabrirlos cuando quieras", tone: "neutral" },
  cerrados:    { titulo: "Cerrados", sub: "Ventas y arriendos cerrados, cuentan para tu perfil", tone: "neutral" },
};
function grupoIcon(g: Exclude<ListingGrupo, "todos">) {
  return g === "activos" ? Globe2 : g === "pausados" ? Clock : g === "preparacion" ? ClipboardList : g === "baja" ? XCircle : Trophy;
}

const LISTINGS_PAGE = 12;   // cuántas cards se muestran antes del "Ver más"

function ListingsTab() {
  const { data, isLoading, isError } = useMisListings();
  const [grupo, setGrupo] = useState<ListingGrupo>("todos");
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<ListingOrden>("recientes");
  const [limite, setLimite] = useState(LISTINGS_PAGE);
  const [editando, setEditando] = useState<MiListing | null>(null);
  const [cerrando, setCerrando] = useState<MiListing | null>(null);
  const bajar = useBajarListing();
  const reabrir = useReabrirListing();
  const [destacando, setDestacando] = useState<MiListing | null>(null);
  const [eliminando, setEliminando] = useState<MiListing | null>(null);
  const cambiarEstado = useCambiarEstadoListing();
  const eliminar = useEliminarListing();

  const all = data ?? [];
  const n = (g: Exclude<ListingGrupo, "todos">) => all.filter((l) => grupoDe(l) === g).length;
  const publicados = all.filter((l) => l.estado === "publicado").length;
  const rechazados = all.filter((l) => l.estado === "rechazado").length;
  const vistas30 = all.reduce((s, l) => s + (l.vistas_30d ?? 0), 0);
  const vistasTot = all.reduce((s, l) => s + (l.vistas_total ?? 0), 0);
  const favs = all.reduce((s, l) => s + (l.favoritos ?? 0), 0);

  const visible = useMemo(() => {
    let out = grupo === "todos" ? all : all.filter((l) => grupoDe(l) === grupo);
    const q = busqueda.trim().toLowerCase();
    if (q) out = out.filter((l) => `${l.titulo} ${l.barrio} ${l.tipo_inmueble}`.toLowerCase().includes(q));
    const sorted = [...out];
    if (orden === "recientes") sorted.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (orden === "vistas") sorted.sort((a, b) => b.vistas_30d - a.vistas_30d);
    if (orden === "precio_desc") sorted.sort((a, b) => b.precio - a.precio);
    if (orden === "precio_asc") sorted.sort((a, b) => a.precio - b.precio);
    return sorted;
  }, [all, grupo, busqueda, orden]);

  // Paginación ligera: resetea el límite al cambiar filtro/búsqueda/orden y
  // muestra solo `limite` cards (con "Ver más") — un agente con 44 propios no
  // renderiza 44 cards de una.
  useEffect(() => setLimite(LISTINGS_PAGE), [grupo, busqueda, orden]);
  const shown = visible.slice(0, limite);
  const hayMas = visible.length > limite;

  const onEliminar = (l: MiListing) => setEliminando(l);

  const busy = cambiarEstado.isPending || eliminar.isPending || reabrir.isPending || bajar.isPending;
  const toggleGrupo = (g: ListingGrupo) => setGrupo((cur) => (cur === g ? "todos" : g));

  const renderCards = (items: MiListing[]) => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((l) => (
        <ListingCard
          key={l.id}
          listing={l}
          busy={busy}
          onEditar={() => setEditando(l)}
          onMarcarVendido={() => setCerrando(l)}
          onBajar={() => { if (window.confirm(`¿Retirar "${l.titulo}" del mapa? Deja de mostrarse (no se borra nada); lo puedes reabrir cuando quieras.`)) bajar.mutate(l.id); }}
          onPausar={() => cambiarEstado.mutate({ listingId: l.id, estado: "pausado" })}
          onReactivar={() => cambiarEstado.mutate({ listingId: l.id, estado: "publicado" })}
          onReabrir={() => reabrir.mutate(l.id)}
          onEliminar={() => onEliminar(l)}
          onDestacar={() => setDestacando(l)}
        />
      ))}
    </div>
  );

  return (
    <section>
      <RealtorListingsTourModal />
      <PageHeader
        title="Mis listings"
        subtitle="Tu portafolio de inmuebles: lo que está en el mapa, lo que estás preparando y lo que ya cerraste."
        actions={
          <>
            <TourReplayButton event="replay-listings" tourId="listings-tour-replay" />
            <Link
              to="/publicar"
              data-tour="listings-crear"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
              style={{ background: C.brand }}
            >
              <Plus className="h-4 w-4" /> Crear listing
            </Link>
          </>
        }
      />
      <Tour3DPanel />

      {isLoading && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-80 rounded-2xl" />)}
          </div>
        </div>
      )}

      {isError && <SectionError title="No pudimos cargar tus listings" msg="Tu portafolio está a salvo. Casi siempre es la conexión. Intenta de nuevo." onRetry={() => location.reload()} />}

      {!isLoading && !isError && all.length === 0 && (
        <EmptyBlock
          icon={Building2}
          title="Aún no tienes listings"
          msg="Crea tu primer inmueble o acepta un propietario desde la bandeja para empezar a publicar."
          action={
            <Link to="/publicar" className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white" style={{ background: C.brand }}>
              <Plus className="h-4 w-4" /> Crear listing
            </Link>
          }
        />
      )}

      {!isLoading && !isError && all.length > 0 && (
        <>
          <div data-tour="listings-kpis">
          <KpiGrid>
            <KpiCard icon={Globe2} tone="brand" label="Publicados" value={publicados}
              hint={n("pausados") > 0 ? `${n("pausados")} en pausa` : "en el mapa"}
              active={grupo === "activos"} onClick={() => toggleGrupo("activos")} />
            <KpiCard icon={ClipboardList} tone={rechazados > 0 ? "bad" : "warn"} label="En preparación" value={n("preparacion")}
              hint={rechazados > 0 ? `${rechazados} por corregir` : "borradores y en revisión"}
              active={grupo === "preparacion"} onClick={() => toggleGrupo("preparacion")} />
            <KpiCard icon={Eye} tone="info" label="Aperturas · 30 días" value={vistas30.toLocaleString("es-CO")}
              hint={`${vistasTot.toLocaleString("es-CO")} en total`} />
            <KpiCard icon={Heart} tone="violet" label="Favoritos" value={favs.toLocaleString("es-CO")}
              hint="veces que guardaron tus inmuebles" />
          </KpiGrid>
          </div>

          {/* Barra de herramientas */}
          <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between" data-tour="listings-filtros">
            <FilterTabs
              label="Filtrar por etapa"
              value={grupo}
              onChange={setGrupo}
              options={[
                { v: "todos", label: "Todos", n: all.length },
                { v: "activos", label: "Activos", n: n("activos") },
                { v: "pausados", label: "En pausa", n: n("pausados") },
                { v: "preparacion", label: "En preparación", n: n("preparacion") },
                { v: "baja", label: "Retirados", n: n("baja") },
                { v: "cerrados", label: "Cerrados", n: n("cerrados") },
              ]}
            />
            <div className="flex gap-2">
              <div className="relative min-w-0 flex-1 lg:w-64 lg:flex-none">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />
                <input
                  type="search"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por título o barrio"
                  aria-label="Buscar listings"
                  className={`${inputCls} rounded-xl pl-9`}
                />
              </div>
              <select
                value={orden}
                onChange={(e) => setOrden(e.target.value as ListingOrden)}
                aria-label="Ordenar listings"
                className={`${inputCls} w-auto rounded-xl`}
              >
                <option value="recientes">Más recientes</option>
                <option value="vistas">Más vistos (30d)</option>
                <option value="precio_desc">Mayor precio</option>
                <option value="precio_asc">Menor precio</option>
              </select>
            </div>
          </div>

          {visible.length === 0 ? (
            <EmptyBlock icon={Search} msg="Ningún listing coincide con este filtro o búsqueda." />
          ) : grupo === "todos" ? (
            <div className="space-y-8" data-tour="listings-grupos">
              {(["preparacion", "activos", "pausados", "baja", "cerrados"] as const).map((g) => {
                const total = visible.filter((l) => grupoDe(l) === g).length;
                const items = shown.filter((l) => grupoDe(l) === g);
                if (items.length === 0) return null;
                const m = GRUPO_META[g];
                return (
                  <div key={g}>
                    <div className="mb-3 flex items-center gap-2.5" data-tour="listings-grupo-titulo">
                      <IconChip icon={grupoIcon(g)} tone={m.tone} size={28} />
                      <h2 className="text-[15px] font-semibold" style={{ color: C.ink }}>{m.titulo}</h2>
                      <span className="text-[12px] tabular-nums" style={{ color: C.muted }}>{total}</span>
                      <span className="hidden text-[12px] sm:inline" style={{ color: C.muted }}>· {m.sub}</span>
                    </div>
                    {renderCards(items)}
                  </div>
                );
              })}
            </div>
          ) : (
            renderCards(shown)
          )}

          {hayMas && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={() => setLimite((l) => l + LISTINGS_PAGE)}
                className="inline-flex items-center gap-2 rounded-xl border px-5 py-2.5 text-sm font-semibold transition hover:bg-black/[0.03]"
                style={{ borderColor: C.line, color: C.sub }}
              >
                Ver más <span className="tabular-nums" style={{ color: C.muted }}>({visible.length - limite} restantes)</span>
              </button>
            </div>
          )}
        </>
      )}

      {editando && (
        <EditorFichaModal listing={editando} onClose={() => setEditando(null)} />
      )}

      {cerrando && (
        <CerrarVendidoModal listing={cerrando} onClose={() => setCerrando(null)} />
      )}

      {destacando && (
        <DestacarModal listing={destacando} onClose={() => setDestacando(null)} />
      )}

      {eliminando && (
        <EliminarModal
          listing={eliminando}
          pending={eliminar.isPending}
          onConfirm={() => eliminar.mutate(eliminando.id, { onSuccess: () => setEliminando(null) })}
          onClose={() => setEliminando(null)}
        />
      )}
    </section>
  );
}

// Confirmación de 2 pasos para eliminar: hay que escribir "eliminar". Borra del panel
// (soft-delete, recuperable con soporte); para solo dejar de mostrarlo está «Retirar».
function EliminarModal({ listing, pending, onConfirm, onClose }: {
  listing: MiListing; pending: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const dialogRef = useModalA11y(onClose);
  const [txt, setTxt] = useState("");
  const ok = txt.trim().toLowerCase() === "eliminar";
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Eliminar inmueble"
        className="paper-theme relative flex w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: "rgba(208,59,59,0.06)" }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(208,59,59,0.14)" }}>
            <AlertTriangle className="h-5 w-5" style={{ color: C.bad }} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Eliminar inmueble</h3>
            <p className="mt-0.5 truncate text-xs" style={{ color: C.muted }}>{listing.titulo}</p>
          </div>
        </div>
        <div className="flex flex-col gap-3 px-6 py-5">
          <p className="text-[13.5px] leading-relaxed" style={{ color: C.ink }}>
            Esto <strong>quita el inmueble de tu panel</strong>. Solo deberías hacerlo si de verdad
            no lo quieres. Si solo quieres que deje de mostrarse, cierra esto y usa <strong>«Retirar»</strong>
            {listing.estado === "publicado" && " (seguirá en el mapa público hasta que se actualice)"}.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className="text-[12.5px] font-semibold" style={{ color: C.sub }}>
              Para confirmar, escribe <strong style={{ color: C.ink }}>eliminar</strong>:
            </span>
            <input
              autoFocus
              value={txt}
              onChange={(e) => setTxt(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && ok && !pending) onConfirm(); }}
              placeholder="eliminar"
              aria-label="Escribe eliminar para confirmar"
              className="min-h-[44px] rounded-xl border bg-white px-3 text-[15px] outline-none focus:ring-2"
              style={{ borderColor: ok ? C.bad : C.line, color: C.ink }}
            />
          </label>
          <div className="mt-1 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button onClick={onClose} disabled={pending}
              className="min-h-[44px] rounded-xl px-4 text-[13.5px] font-semibold disabled:opacity-50"
              style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
              Cancelar
            </button>
            <button onClick={onConfirm} disabled={!ok || pending}
              className="min-h-[44px] rounded-xl px-4 text-[13.5px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-45"
              style={{ background: C.bad }}>
              {pending ? "Eliminando…" : "Eliminar definitivamente"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function CierreErr({ msg }: { msg: string }) {
  return <p className="mt-1 flex items-center gap-1 text-[11px]" style={{ color: C.bad }}><XCircle className="h-3 w-3 shrink-0" />{msg}</p>;
}

function CerrarVendidoModal({ listing, onClose, onDone }: { listing: MiListing; onClose: () => void; onDone?: () => void }) {
  const cerrar = useCerrarListing();
  const dialogRef = useModalA11y(onClose);
  const [precio, setPrecio] = useState("");
  // Prellena las llaves que ya trae el listing (de /publicar) → menos tipeo y el
  // reporte sale completo solo, lo que sube el puntaje (ver completitud).
  const [matricula, setMatricula] = useState(listing.matricula_inmobiliaria ?? "");
  const [fecha, setFecha] = useState("");
  const [catastral, setCatastral] = useState(listing.cedula_catastral ?? "");

  const precioNum = Number(precio.replace(/[^\d]/g, ""));
  const hoy = new Date().toISOString().slice(0, 10);
  // Valida contra las reglas del backend (CerrarListingRequest) → avisa en línea
  // en vez de un 422 genérico. Solo mostramos el error si el campo ya tiene algo.
  const errs = validarCierre(
    { precio_cierre: precioNum, matricula_inmobiliaria: matricula, cedula_catastral: catastral, fecha_cierre: fecha },
    hoy,
  );
  const puedeEnviar = Object.keys(errs).length === 0 && !cerrar.isPending;

  // Calidad del reporte: entre más completo, más verificable y más sube el puntaje.
  // La cédula catastral cruza con catastro (dato de más valor) → nudge real al score.
  const checklist = [
    { on: precioNum > 0, label: "Precio de cierre", hint: "obligatorio", boost: false },
    { on: matricula.trim().length > 0, label: "Matrícula inmobiliaria", hint: "verifica con el SNR", boost: false },
    { on: !!fecha, label: "Fecha de cierre", hint: "fija la antigüedad del dato", boost: false },
    { on: catastral.trim().length > 0, label: "Cédula catastral", hint: "cruza con catastro · sube tu puntaje", boost: true },
  ];
  const completos = checklist.filter((c) => c.on).length;
  const pct = Math.round((completos / checklist.length) * 100);
  const nivel = pct >= 100 ? "Excelente" : pct >= 75 ? "Muy bueno" : pct >= 50 ? "Básico" : "Incompleto";

  async function enviar() {
    if (!puedeEnviar) return;
    try {
      await cerrar.mutateAsync({
        listingId: listing.id,
        input: {
          precio_cierre: precioNum,
          matricula_inmobiliaria: matricula.trim(),
          fecha_cierre: fecha || undefined,
          cedula_catastral: catastral.trim() || undefined,
        },
      });
      onClose();
      onDone?.();  // p.ej. desde la agenda: tras reportar la venta, ir a Mis listings
    } catch {
      /* el hook ya hace toast.error */
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Reportar venta"
        className="paper-theme relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(15,138,79,0.12)" }}>
            <Trophy className="h-5 w-5" style={{ color: C.brand }} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Reportar venta</h3>
            <p className="mt-0.5 truncate text-xs" style={{ color: C.muted }}>{listing.titulo}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: C.muted }}>
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-4 overflow-y-auto px-6 py-5" style={{ background: C.soft }}>
          <div className="flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[12px] leading-snug" style={{ borderColor: TONE.brand.line, background: TONE.brand.bg, color: TONE.brand.fg }}>
            <Info className="mt-px h-4 w-4 shrink-0" />
            <span>Al reportar el cierre <strong>ves los comparables de cierre</strong> y <strong>te sube el puntaje</strong>. Entre más completo el reporte, mejor.</span>
          </div>

          <div className="rounded-xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
            <div className="grid gap-3">
              <Field label="Precio de cierre" hint="obligatorio">
                <MoneyInput value={precio.replace(/[^\d]/g, "")} onChange={setPrecio} />
                {errs.precio && precio.trim() && <CierreErr msg={errs.precio} />}
              </Field>
              <Field label="Matrícula inmobiliaria (ORIP)" hint="obligatoria · llave del registro">
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: C.muted }} />
                  <input value={matricula} maxLength={CIERRE_LIMITES.matriculaMax} onChange={(e) => setMatricula(e.target.value)} placeholder="001-123456" className={`${edInputCls} pl-9`} />
                </div>
                {errs.matricula && matricula.trim() && <CierreErr msg={errs.matricula} />}
              </Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Fecha de cierre" hint="(opc.)">
                  <input type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} className={edInputCls} />
                  {errs.fecha && <CierreErr msg={errs.fecha} />}
                </Field>
                <Field label="Cédula catastral" hint="(opc.)">
                  <div className="relative">
                    <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: catastral.trim() ? C.brand : C.muted }} />
                    <input value={catastral} maxLength={CIERRE_LIMITES.catastralMax} onChange={(e) => setCatastral(e.target.value)} placeholder="opcional" className={`${edInputCls} pl-9`} />
                  </div>
                  {errs.catastral && <CierreErr msg={errs.catastral} />}
                </Field>
              </div>
            </div>
          </div>

          {/* Calidad del reporte */}
          <div className="rounded-xl border p-4" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[13px] font-bold" style={{ color: C.ink }}>
                <Sparkles className="h-4 w-4" style={{ color: C.brand }} /> Calidad del reporte
              </span>
              <span className="text-[12px] font-semibold tabular-nums" style={{ color: pct >= 75 ? C.brand : C.sub }}>{nivel} · {pct}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full" style={{ background: C.soft }}>
              <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: C.brand }} />
            </div>
            <ul className="mt-3 grid gap-1.5">
              {checklist.map((c) => (
                <li key={c.label} className="flex items-center gap-2 text-[12px]">
                  {c.on
                    ? <CheckCircle className="h-4 w-4 shrink-0" style={{ color: C.brand }} />
                    : <span className="h-4 w-4 shrink-0 rounded-full border" style={{ borderColor: C.line }} />}
                  <span style={{ color: c.on ? C.ink : C.muted }}>{c.label}</span>
                  <span className="text-[11px]" style={{ color: c.boost ? C.brand : C.muted }}>· {c.hint}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <button onClick={onClose} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5" style={{ borderColor: C.line, color: C.sub }}>
            Cancelar
          </button>
          <button
            onClick={enviar}
            disabled={!puedeEnviar}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
            style={{ background: C.brand }}
          >
            {cerrar.isPending ? "Reportando…" : "Reportar venta"}
          </button>
        </div>
      </div>
    </div>
  );
}

// Botón de acción de fila: target ≥24px (WCAG 2.2 SC 2.5.8), min-h-[34px] real.
function RowAction({ onClick, disabled, variant = "ghost", title, children }: {
  onClick: () => void; disabled?: boolean; variant?: "ghost" | "primary" | "danger" | "gold" | "sold"; title?: string; children: React.ReactNode;
}) {
  const style =
    variant === "primary" ? { background: C.brand, color: "#fff", border: `1px solid ${C.brand}` }
    // Destacar = dorado (mismo dorado del pin destacado en el mapa).
    : variant === "gold" ? { background: "#FCD116", color: "#111418", border: "1px solid #E0B800" }
    // Marcar vendido = azul "cierre", distinto del verde de Editar y del dorado de Destacar.
    // Texto navy fuerte para que las letras se lean claras sobre el azul claro.
    : variant === "sold" ? { background: "#DCE8FD", color: "#0E3A82", border: "1px solid #8FB2E8" }
    : variant === "danger" ? { background: "transparent", color: TONE.bad.fg, border: `1px solid ${TONE.bad.line}` }
    : { background: C.card, color: C.ink, border: `1px solid ${C.line}` };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="inline-flex min-h-[30px] shrink-0 items-center rounded-lg px-2.5 text-[11.5px] font-semibold transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:opacity-50"
      style={style}
    >
      {children}
    </button>
  );
}

// Ícono de portada según el tipo de inmueble (placeholder cuando no hay foto).
function tipoIcon(tipo: string) {
  if (tipo === "casa" || tipo === "finca") return Home;
  if (tipo === "local" || tipo === "oficina" || tipo === "bodega") return Store;
  if (tipo === "lote") return MapPin;
  return Building2;
}

// Próximo paso sugerido para un listing según su estado y su ficha.
function proximoPasoListing(l: MiListing): { tone: Tone; texto: string } | null {
  if (l.estado === "rechazado") return { tone: "bad", texto: "Rechazado: corrige la ficha y vuelve a publicarla." };
  if (l.estado === "borrador") return { tone: "warn", texto: "Borrador: completa la ficha y publícala tú mismo desde Bandeja y agenda." };
  // Sin banner para en_revision: el listing de un dueño normal cae a los agentes de
  // su zona (barrio/comuna) como asignado — el realtor es el revisor, no "el equipo".
  // No mostramos copy de revisión externa al realtor.
  if (l.estado === "pausado") return { tone: "neutral", texto: "Pausado: no aparece en el mapa hasta que lo reactives." };
  if (l.estado === "publicado" && !l.cover_url) return { tone: "warn", texto: "Sin foto: súbela para que el inmueble se vea en el mapa." };
  if (l.estado === "publicado" && !l.descripcion) return { tone: "info", texto: "Agrega una descripción para que los interesados entiendan el inmueble." };
  return null;
}

/** Elegir = subir. Sin "Guardar cambios": antes las fotos elegidas se perdían al cerrar. */
function BotonFotos({ listingId, grande }: { listingId: string; grande?: boolean }) {
  const subir = useSubirFotosListing();
  return (
    <label
      data-testid="subir-fotos"
      className={`pointer-events-auto inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg font-semibold text-white shadow-sm transition hover:opacity-90 focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 ${grande ? "min-h-[44px] w-full px-4 text-sm" : "min-h-[36px] px-3 text-[12px]"} ${subir.isPending ? "pointer-events-none opacity-70" : ""}`}
      style={{ background: C.brand }}
    >
      <Camera className="h-4 w-4" />
      <span aria-live="polite">{subir.isPending ? "Subiendo…" : "Subir fotos"}</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        multiple
        disabled={subir.isPending}
        className="sr-only"
        aria-label="Subir fotos del inmueble"
        onChange={(e) => {
          const fotos = Array.from(e.target.files ?? []);
          e.target.value = ""; // permite reintentar con la misma foto
          if (fotos.length) subir.mutate({ listingId, fotos });
        }}
      />
    </label>
  );
}

/** Fotos actuales del aviso: ver, elegir portada, borrar y agregar. Todo se aplica al instante. */
function GaleriaFotos({ listingId }: { listingId: string }) {
  const { data: fotos = [], isLoading, isError } = useFotosListing(listingId);
  const cambiar = useCambiarFoto(listingId);
  const btn = "inline-flex min-h-[36px] flex-1 items-center justify-center rounded-md px-2 text-[11.5px] font-semibold transition hover:opacity-85 disabled:opacity-50";
  return (
    <div className="space-y-3" data-testid="galeria-fotos">
      {isLoading ? <p className="text-xs" style={{ color: C.muted }}>Cargando…</p>
        : isError ? <p className="text-xs" style={{ color: C.bad }}>No se pudieron cargar las fotos.</p>
        : fotos.length === 0 ? <p className="text-xs" style={{ color: C.muted }}>Este inmueble no tiene fotos todavía.</p>
        : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {fotos.map((f, i) => (
              <li key={f.id} className="overflow-hidden rounded-xl border" style={{ borderColor: f.es_portada ? C.brand : C.line, background: C.card }}>
                <img src={f.url} alt={`Foto ${i + 1}`} loading="lazy" className="h-28 w-full object-cover" />
                <div className="flex items-center gap-1.5 p-1.5">
                  {f.es_portada
                    ? <span className="flex-1 text-center text-[11.5px] font-bold" style={{ color: C.brand }}>Portada</span>
                    : <button type="button" disabled={cambiar.isPending} onClick={() => cambiar.mutate({ fotoId: f.id, accion: "portada" })}
                        className={btn} style={{ background: C.soft, color: C.ink }}>Hacer portada</button>}
                  <button type="button" disabled={cambiar.isPending} aria-label={`Borrar foto ${i + 1}`} title="Borrar foto"
                    onClick={() => { if (window.confirm(document.documentElement.lang === "en" ? "Delete this photo from the listing?" : "¿Borrar esta foto del aviso?")) cambiar.mutate({ fotoId: f.id, accion: "borrar" }); }}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition hover:opacity-80 disabled:opacity-50" style={{ color: C.bad }}>
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      <BotonFotos listingId={listingId} grande />
    </div>
  );
}

function ListingCard({ listing: l, busy, onEditar, onMarcarVendido, onBajar, onPausar, onReactivar, onReabrir, onEliminar, onDestacar }: {
  listing: MiListing; busy?: boolean;
  onEditar: () => void; onMarcarVendido: () => void; onBajar: () => void; onPausar: () => void; onReactivar: () => void; onReabrir: () => void; onEliminar: () => void; onDestacar: () => void;
}) {
  const estado = ESTADO_META[l.estado];
  const puedeCerrar = l.estado === "publicado" || l.estado === "pausado";
  const PlaceIcon = tipoIcon(l.tipo_inmueble);
  const paso = proximoPasoListing(l);

  const spec = (val: number | null, suffix: string, Icon: typeof Bed) =>
    val == null ? null : (
      <span className="inline-flex items-center gap-1 text-[12px]" style={{ color: C.sub }}>
        <Icon className="h-3.5 w-3.5" style={{ color: C.muted }} />{val}{suffix}
      </span>
    );

  return (
    <article
      data-testid="listing-row"
      data-estado={l.estado}
      className="flex flex-col overflow-hidden rounded-2xl transition hover:shadow-md"
      style={{ background: C.card, border: `1px solid ${C.line}`, opacity: l.estado === "cerrado" ? 0.85 : 1 }}
    >
      {/* Portada */}
      <div className={`relative shrink-0 overflow-hidden ${l.cover_url ? "h-32" : "h-32 pt-6"}`} style={{ background: `linear-gradient(135deg, ${C.soft}, #ECE7DA)` }}>
        {l.cover_url && l.estado === "publicado" && l.map_id != null ? (
          // La foto abre la ficha tal como la ve el público (misma ruta que "Ver en el mapa").
          <a
            href={`/map?listing=${l.map_id}`}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="listing-ver-publico"
            title="Ver la ficha como la ve el público"
            aria-label="Ver la ficha como la ve el público"
            className="block h-full w-full focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
          >
            <img src={l.cover_url} alt="" loading="lazy" className="h-full w-full object-cover transition hover:opacity-90" />
          </a>
        ) : l.cover_url ? (
          <img src={l.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <div className="flex flex-col items-center gap-1" style={{ color: C.muted }}>
              <PlaceIcon className="h-6 w-6 opacity-60" />
              {l.estado === "cerrado" ? <span className="text-[10px] font-medium">Sin foto</span> : <BotonFotos listingId={l.id} />}
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-2.5">
          <Pill tone={estado.tone} dot testId="listing-estado">{estado.label}</Pill>
          <span
            className="pointer-events-auto rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-5 backdrop-blur"
            style={{ background: "rgba(255,255,255,0.88)", color: l.es_propio ? TONE.brand.fg : C.sub }}
            title={l.es_propio ? "Creado por ti" : "Asignado de un lead: representas al propietario"}
          >
            {l.es_propio ? "Propio" : "Asignado"}
          </span>
        </div>
        {l.cover_url && l.estado !== "cerrado" && (
          <div className="absolute bottom-2 right-2"><BotonFotos listingId={l.id} /></div>
        )}
      </div>

      {/* Info */}
      <div className="flex flex-1 flex-col p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="line-clamp-1 text-[13.5px] font-semibold leading-snug" style={{ color: C.ink }}>{l.titulo}</h3>
            <p className="mt-0.5 flex items-center gap-1 truncate text-[11.5px] capitalize" style={{ color: C.muted }}>
              <MapPin className="h-3 w-3 shrink-0" />
              {l.tipo_inmueble} · {l.operacion}{l.barrio ? ` · ${l.barrio}` : ""}
            </p>
          </div>
        </div>
        <div className="mt-1 text-[17px] font-bold tabular-nums tracking-tight" style={{ color: C.ink }}>
          {formatCOP(l.precio)}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          {spec(l.area_m2, " m²", Maximize2)}
          {spec(l.habitaciones, " hab", Bed)}
          {spec(l.banos, " baños", Bath)}
          {spec(l.parqueaderos, " parq", Car)}
        </div>

        {l.destacado && l.estado === "publicado" && (
          <div
            data-testid="listing-destacado"
            className="mt-2 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold leading-snug"
            style={{ background: "#FCD116", color: "#1A1A1A" }}
          >
            ★ Destacado{l.destacado_nivel ? ` en ${{ barrio: "tu barrio", comuna: "tu comuna", seccion: "Real Estate" }[l.destacado_nivel]}` : ""}
            {l.destacado_hasta ? ` hasta el ${l.destacado_hasta.slice(0, 10).split("-").reverse().join("/")}` : ""}
          </div>
        )}

        {/* Rendimiento */}
        <dl className="mt-2.5 grid grid-cols-3 overflow-hidden rounded-lg" style={{ background: C.soft }}>
          {[
            { k: "aperturas", v: l.vistas_total.toLocaleString("es-CO"), icon: Eye },
            { k: "30d", v: l.vistas_30d.toLocaleString("es-CO"), icon: TrendingUp },
            { k: "favoritos", v: (l.favoritos ?? 0).toLocaleString("es-CO"), icon: Heart },
          ].map(({ k, v, icon: Icon }, i) => (
            <div key={k} className="px-2.5 py-1.5" style={i > 0 ? { borderLeft: `1px solid ${C.line}` } : undefined}>
              <dd className="flex items-center gap-1 text-[13px] font-bold tabular-nums" style={{ color: C.ink }}>
                <Icon className="h-3 w-3" style={{ color: C.muted }} />{v}
              </dd>
              <dt className="text-[10px]" style={{ color: C.muted }}>{k}</dt>
            </div>
          ))}
        </dl>

        {paso && (
          <div
            className="mt-2 flex items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] leading-snug"
            style={{ background: TONE[paso.tone].bg, color: TONE[paso.tone].fg }}
          >
            <Info className="mt-px h-3 w-3 shrink-0" />
            <span className="line-clamp-2">{paso.texto}</span>
          </div>
        )}

        {/* Acciones */}
        <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-3" data-tour="listing-acciones">
          <span className="mr-auto text-[11px]" style={{ color: C.muted }}>Actualizado {relativeTime(l.updated_at)}</span>
          {l.estado !== "cerrado" && (
            <RowAction onClick={onEditar} disabled={busy} variant="primary" title="Editar la ficha completa">Editar</RowAction>
          )}
          {l.estado === "publicado" && l.map_id != null && (
            <a
              href={`/map?listing=${l.map_id}`}
              title="Ver este listing en el mapa, donde está ubicado"
              className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-lg px-2.5 text-[11.5px] font-semibold transition hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
              style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}
            >
              <MapPinned className="h-3.5 w-3.5" /> Ver en el mapa
            </a>
          )}
          {l.estado === "publicado" && (
            <RowAction onClick={onDestacar} disabled={busy} variant="gold" title={l.destacado ? "Ver tu destacado y sus opciones" : "Destacar en el mapa: dorado y con prioridad en tu zona"}>{l.destacado ? "Ver destacado" : "Destacar"}</RowAction>
          )}
          {l.estado === "publicado" && (
            <RowAction onClick={onPausar} disabled={busy} title="Ocultar temporalmente este listing">Pausar</RowAction>
          )}
          {l.estado === "pausado" && (
            <RowAction onClick={onReactivar} disabled={busy} title="Volver a publicar">Reactivar</RowAction>
          )}
          {puedeCerrar && (
            <RowAction onClick={onMarcarVendido} disabled={busy} variant="sold"
              title="Reportar la venta: así ves los comparables de cierre y te sube el puntaje">
              Lo vendí
            </RowAction>
          )}
          {puedeCerrar && (
            <RowAction onClick={onBajar} disabled={busy}
              title="Retirar del mapa: deja de mostrarse (no se borra nada) y lo puedes reabrir cuando quieras">
              Retirar
            </RowAction>
          )}
          {l.estado === "cerrado" && (
            <RowAction onClick={onReabrir} disabled={busy} variant="primary"
              title="Volver a abrir: la propiedad vuelve a publicarse en el mapa">
              Reabrir
            </RowAction>
          )}
          {/* Eliminar = secundario y aparte: borra del panel (recuperable con soporte).
              Para solo dejar de mostrarlo está «Retirar». */}
          <span className="ml-1 border-l pl-2" style={{ borderColor: C.line }}>
            <button onClick={onEliminar} disabled={busy}
              className="inline-flex min-h-[30px] shrink-0 items-center rounded-lg px-2 text-[11px] font-medium transition hover:opacity-80 disabled:opacity-50"
              style={{ color: C.muted }}
              title="Eliminar de tu panel (recuperable con soporte). Para solo dejar de mostrarlo, usa Retirar.">
              Eliminar
            </button>
          </span>
        </div>
      </div>
    </article>
  );
}

type FeaturedNivelInfo = {
  zona_codigo: string; zona_nombre: string | null; es_preferente: boolean;
  gratis_disponible: boolean; cupo_pago_restante: number; precio_mensual: number; moneda?: string;
  /** ghl_stripe = link real · simulado = DEV · no_disponible = aún no se cobra en línea. */
  modo_pago?: "ghl_stripe" | "simulado" | "no_disponible";
};
type FeaturedOpciones = {
  listing_id: string;
  actual: { nivel: string; zona_codigo: string; tipo: string; fecha_fin: string | null } | null;
  niveles: { barrio?: FeaturedNivelInfo; comuna?: FeaturedNivelInfo; seccion?: FeaturedNivelInfo };
};

type FeaturedNivel = "barrio" | "comuna" | "seccion";
const FEATURED_NIVEL_LABEL: Record<FeaturedNivel, string> = {
  seccion: "Sección Real Estate (toda la ciudad)", comuna: "Comuna", barrio: "Barrio",
};

// Destacar un inmueble en el mapa (barrio/comuna). El preferente tiene 1 gratis por
// zona; el resto se compra. Ver docs/LISTINGS_FEATURED.md.
function DestacarModal({ listing, onClose }: { listing: MiListing; onClose: () => void }) {
  const dialogRef = useModalA11y(onClose);
  const qc = useQueryClient();
  const { data, isLoading, isError } = useQuery<FeaturedOpciones>({
    queryKey: ["featured", "opciones", listing.id],
    queryFn: () => apiFetch<FeaturedOpciones>(API_ENDPOINTS.featuredOpciones(listing.id)),
  });

  const onDone = (msg: string) => {
    qc.invalidateQueries({ queryKey: ["featured", "opciones", listing.id] });
    qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
    toast.success(msg);
  };

  const redimir = useMutation({
    mutationFn: (nivel: "barrio" | "comuna") =>
      apiFetch(API_ENDPOINTS.featuredRedeem, { method: "POST", body: JSON.stringify({ listing_id: listing.id, nivel }) }),
    onSuccess: () => { onDone("¡Destacado! Tu inmueble sale primero en su zona."); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo destacar"),
  });

  const comprar = useMutation({
    mutationFn: async (nivel: FeaturedNivel) => {
      const body = { listing_id: listing.id, nivel, meses: 1 };
      const r = await apiFetch<{ modo: string; checkout_url?: string }>(API_ENDPOINTS.featuredCheckout, { method: "POST", body: JSON.stringify(body) });
      if (r.checkout_url) { window.location.href = r.checkout_url; return "redirigido" as const; }
      await apiFetch(API_ENDPOINTS.featuredConfirmarSimulado, { method: "POST", body: JSON.stringify(body) });
      return "destacado" as const;
    },
    onSuccess: (r) => {
      if (r === "redirigido") return;  // vuelve del pago; el webhook lo destaca
      onDone("¡Inmueble destacado!"); onClose();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo completar la compra"),
  });

  const quitar = useMutation({
    mutationFn: () => apiFetch(API_ENDPOINTS.featuredQuitar(listing.id), { method: "DELETE" }),
    onSuccess: () => { onDone("Destacado quitado."); onClose(); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "No se pudo quitar"),
  });

  const busy = redimir.isPending || comprar.isPending || quitar.isPending;
  const niveles = (["seccion", "comuna", "barrio"] as const)  // de mayor a menor alcance
    .map((nivel) => ({ nivel, info: data?.niveles?.[nivel] }))
    .filter((x): x is { nivel: FeaturedNivel; info: FeaturedNivelInfo } => !!x.info);
  const precioMes = (info: FeaturedNivelInfo) => `$${info.precio_mensual} USD`;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Destacar inmueble"
        className="paper-theme relative flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(252,209,22,0.18)" }}>
            <Sparkles className="h-5 w-5" style={{ color: "#B8860B" }} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Destacar inmueble</h3>
            <p className="mt-0.5 truncate text-xs" style={{ color: C.muted }}>{listing.titulo}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="shrink-0 rounded-lg p-1.5 transition hover:bg-black/5" style={{ color: C.muted }}>
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-col gap-3 overflow-y-auto px-6 py-5" style={{ background: C.soft }}>
          {isLoading && <Skeleton className="h-24 rounded-xl" />}
          {isError && <p className="text-sm" style={{ color: C.muted }}>No se pudieron cargar las opciones.</p>}

          {data?.actual && (
            <div className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3" style={{ borderColor: "#E7C200", background: "rgba(252,209,22,0.10)" }}>
              <p className="text-[12.5px] leading-snug" style={{ color: C.ink }}>
                Destacado en <strong>{FEATURED_NIVEL_LABEL[data.actual.nivel as FeaturedNivel] ?? data.actual.nivel}</strong>
                {data.actual.tipo === "gratis" ? " (gratis · preferente)" : ""}.
              </p>
              <button onClick={() => quitar.mutate()} disabled={busy}
                className="shrink-0 rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-50"
                style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
                Quitar
              </button>
            </div>
          )}

          {!isLoading && !isError && niveles.map(({ nivel, info }) => {
            const esActual = data?.actual?.nivel === nivel;
            return (
              <div key={nivel} className="rounded-xl border p-3.5" style={{ borderColor: C.line, background: C.card }}>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold" style={{ color: C.ink }}>
                    {FEATURED_NIVEL_LABEL[nivel]}{nivel !== "seccion" && info.zona_nombre ? ` · ${info.zona_nombre}` : ""}
                  </span>
                  {info.es_preferente && (
                    <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: TONE.brand.bg, color: TONE.brand.fg }}>
                      Preferente
                    </span>
                  )}
                </div>
                {!esActual && (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {info.gratis_disponible && (
                      <button onClick={() => nivel !== "seccion" && redimir.mutate(nivel)} disabled={busy}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-[12.5px] font-semibold text-white disabled:opacity-50"
                        style={{ background: C.brand }}>
                        <Sparkles className="h-3.5 w-3.5" /> Destacar gratis · {listing.operacion === "arriendo" ? "arriendo" : "venta"}
                      </button>
                    )}
                    {info.cupo_pago_restante > 0 && info.modo_pago === "no_disponible" ? (
                      <span className="text-[11.5px] leading-snug" style={{ color: C.muted }}>
                        Pagar en línea aún no está activo · {precioMes(info)}/mes
                      </span>
                    ) : info.cupo_pago_restante > 0 ? (
                      <button onClick={() => comprar.mutate(nivel)} disabled={busy}
                        className="inline-flex min-h-[36px] items-center rounded-lg px-3 text-[12.5px] font-semibold disabled:opacity-50"
                        style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
                        {info.gratis_disponible ? "Comprar otro" : "Destacar"} · {precioMes(info)}/mes
                      </button>
                    ) : !info.gratis_disponible && (
                      <span className="text-[11.5px]" style={{ color: C.muted }}>Sin cupo disponible en esta zona</span>
                    )}
                  </div>
                )}
                {esActual && <p className="mt-2 text-[11.5px]" style={{ color: C.muted }}>Ya destacado en este nivel.</p>}
              </div>
            );
          })}

          {!isLoading && !isError && niveles.length === 0 && !data?.actual && (
            <p className="text-sm" style={{ color: C.muted }}>Este inmueble aún no se puede ubicar en una zona del Valle de Aburrá.</p>
          )}

          <p className="mt-1 text-[11px] leading-snug" style={{ color: C.muted }}>
            Como agente preferente tienes 1 destacado gratis de venta y 1 de arriendo por zona.
            El destacado sale dorado en el mapa y primero en la lista de su zona, pero
            solo cuando el inmueble coincide con la búsqueda del comprador.
          </p>
        </div>
      </div>
    </div>
  );
}

const ESTADO_META: Record<EstadoListing, { label: string; tone: Tone }> = {
  publicado:   { label: "Publicado",   tone: "brand" },
  en_revision: { label: "En revisión", tone: "info" },
  borrador:    { label: "Borrador",    tone: "warn" },
  pausado:     { label: "Pausado",     tone: "neutral" },
  rechazado:   { label: "Rechazado",   tone: "bad" },
  cerrado:     { label: "Cerrado",     tone: "neutral" },
};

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
  if (score == null) return "Sin dato";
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
            <p className="text-[14px] font-semibold" style={{ color: C.ink }}>Mira los comparables de cierre</p>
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
                <div className="truncate text-[13px] font-semibold capitalize" style={{ color: C.ink }}>{c.tipo_inmueble} · {c.barrio ?? "Sin dato"}</div>
                {c.verificado
                  ? <span className="text-[11px] font-semibold" style={{ color: TONE.brand.fg }}>✓ verificado</span>
                  : <span className="text-[11px]" style={{ color: C.muted }}>sin verificar</span>}
              </div>
              <span className="text-[12.5px] tabular-nums" style={{ color: C.sub }}>{c.area_m2 ? `${c.area_m2} m²` : "Sin dato"}</span>
              <span className="text-[12.5px]" style={{ color: C.sub }}>{new Date(c.fecha).toLocaleDateString("es-CO", { month: "short", year: "numeric" })}</span>
              <span className="text-right text-[13px] font-bold tabular-nums" style={{ color: C.ink }}>{c.precio != null ? formatCOP(c.precio) : "Sin dato"}</span>
              <span className="text-right text-[12.5px] tabular-nums" style={{ color: C.sub }}>{c.precio_m2 != null ? formatCOP(c.precio_m2) : "Sin dato"}</span>
            </div>
          ))}
          <p className="px-5 py-3 text-[11.5px]" style={{ color: C.muted, borderTop: `1px solid ${C.line}` }}>
            {data.verificados ?? 0} verificados · {data.autoreportados ?? 0} autoreportados.
            “Sin verificar” significa que lo reportó un agente y aún no se cruza con el registro (SNR). Tómalo con cautela.
          </p>
        </>
      )}
    </Panel>
  );
}

function ResultadosTab() {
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

  const yieldTxt = intel?.mercado.yield_bruto_pct != null ? `${intel.mercado.yield_bruto_pct.toFixed(1)}%` : "Sin dato";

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
              { v: zonaPagada.costo_por_intake != null ? formatCOP(zonaPagada.costo_por_intake) : "Sin dato", l: "Costo por cada cliente conseguido" },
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
                ["Precio por metro cuadrado", intel.mercado.precio_m2_cop ? formatCOP(intel.mercado.precio_m2_cop) : "Sin dato"],
                ["Ganancia anual", yieldTxt],
                ["Facilidad de venta", intel.liquidez.categoria ?? "Sin dato"],
                ["Tiempo estimado para vender", intel.liquidez.tiempo_estimado_venta ?? "Sin dato"],
              ]} />
              <MercadoCol icon={KeyRound} tone="info" titulo="Arriendo de largo plazo" filas={[
                ["Arriendo típico", intel.mercado.arriendo_p50_cop ? formatCOP(intel.mercado.arriendo_p50_cop) : "Sin dato"],
                ["Ganancia anual", yieldTxt],
                ["Años para recuperar la inversión", intel.mercado.anos_recupero != null ? intel.mercado.anos_recupero.toFixed(1) : "Sin dato"],
              ]} />
              <MercadoCol icon={Sun} tone="warn" titulo="Alquiler por días (tipo Airbnb)" filas={[
                ["Días ocupado", intel.airbnb.ocupacion_pct != null ? `${Math.round(intel.airbnb.ocupacion_pct)}%` : "Sin dato"],
                ["Precio promedio por noche", intel.airbnb.adr_cop ? formatCOP(intel.airbnb.adr_cop) : "Sin dato"],
                ["Ganancia anual", intel.airbnb.yield_airbnb_pct != null ? `${intel.airbnb.yield_airbnb_pct.toFixed(1)}%` : "Sin dato"],
              ]} />
              <MercadoCol icon={ShieldCheck} tone="violet" titulo="Seguridad" filas={[
                ["Qué tan segura es", intel.seguridad.score != null ? `${intel.seguridad.score} de 100` : "Sin dato"],
                ["Cómo va cambiando", intel.seguridad.tendencia ?? "Sin dato"],
              ]} />
              <MercadoCol icon={TrainFront} tone="info" titulo="Ubicación" filas={[
                ["Distancia al metro", intel.conectividad.dist_metro_km != null ? `${intel.conectividad.dist_metro_km.toFixed(1)} km` : "Sin dato"],
                ["Qué tan caminable es", etiquetaCaminable(intel.conectividad.walk_score)],
                ["Colegios cerca", intel.conectividad.n_colegios_1km ?? "Sin dato"],
              ]} />
              <MercadoCol icon={TrendingUp} tone="brand" titulo="Valorización" filas={[
                ["Cuánto subió de precio este año", intel.valorizacion.var_anual_pct != null ? signo(intel.valorizacion.var_anual_pct) : "Sin dato"],
                ["Lo que se espera que suba en 5 años", intel.valorizacion.proyeccion_5anos_pct != null ? signo(intel.valorizacion.proyeccion_5anos_pct, 0) : "Sin dato"],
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

function InteligenciaTab() {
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
  const pctTxt = (v: number | null | undefined, dec = 1) => (v != null ? `${v.toFixed(dec)}%` : "Sin dato");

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
                      <MetricCell label="Corto plazo" ring={intel.scores.corto} value={(intel.scores.corto != null ? `${intel.scores.corto}/100` : "Sin dato")} hint={intel.scores.cat_corto ?? "Airbnb"} />
                      <MetricCell label="Mediano plazo" ring={intel.scores.mediano} value={(intel.scores.mediano != null ? `${intel.scores.mediano}/100` : "Sin dato")} hint={intel.scores.cat_mediano ?? "renta media"} />
                      <MetricCell label="Largo plazo" ring={intel.scores.largo} value={(intel.scores.largo != null ? `${intel.scores.largo}/100` : "Sin dato")} hint={intel.scores.cat_largo ?? "renta larga"} />
                    </div>
                  </div>
                  <div className="rounded-xl px-5 py-4 lg:min-w-[220px]" style={{ background: TONE.brand.bg }}>
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide" style={{ color: TONE.brand.fg }}>
                      <Sparkles className="h-3.5 w-3.5" /> Perfil recomendado
                    </div>
                    <div className="mt-1 text-[18px] font-bold first-letter:uppercase" style={{ color: C.ink }}>{intel.scores.perfil_recomendado ?? "Sin dato"}</div>
                    <div className="text-[11.5px]" style={{ color: C.sub }}>mejor uso de la zona</div>
                  </div>
                </div>
              </section>

              <div className="grid items-start gap-4 md:grid-cols-2">
                <IntelGroup icon={Home} tone="brand" title="Venta">
                  <MetricCell label="Liquidez" ring={intel.liquidez.score} value={(intel.liquidez.score != null ? `${intel.liquidez.score}/100` : "Sin dato")} hint={intel.liquidez.categoria ?? "facilidad de venta"} />
                  <MetricCell label="Mediana m² venta" value={intel.mercado.precio_m2_cop ? formatCOP(intel.mercado.precio_m2_cop) : "Sin dato"} hint="precio por m²" />
                  <MetricCell label="Tiempo estimado de venta" value={intel.liquidez.tiempo_estimado_venta ?? "Sin dato"} hint="en el mercado" />
                </IntelGroup>

                <IntelGroup icon={KeyRound} tone="info" title="Renta larga">
                  <MetricCell label="Canon mediano" value={intel.mercado.arriendo_p50_cop ? formatCOP(intel.mercado.arriendo_p50_cop) : "Sin dato"} hint="COP / mes" />
                  <MetricCell label="Yield bruto" value={pctTxt(intel.mercado.yield_bruto_pct)} hint="anual sobre precio" accent={TONE.brand.fg} />
                  <MetricCell label="Años de recupero" value={intel.mercado.anos_recupero != null ? intel.mercado.anos_recupero.toFixed(1) : "Sin dato"} hint="capital vía arriendo" />
                </IntelGroup>

                <IntelGroup icon={Briefcase} tone="violet" title="Renta media (nómadas 1-3 meses)">
                  <MetricCell label="Precio mediano" value={intel.mercado.precio_renta_media_p50 ? formatCOP(intel.mercado.precio_renta_media_p50) : "Sin dato"} hint="COP / mes" />
                  <MetricCell label="Yield renta media" value={pctTxt(intel.mercado.yield_renta_media_pct)} hint="anual" accent={TONE.brand.fg} />
                  <MetricCell label="Listings activos" value={intel.mercado.n_listings_renta_media ?? "Sin dato"} hint="oferta actual" />
                  <MetricCell label="Premium vs renta larga" value={intel.mercado.premium_vs_largo_pct != null ? `+${intel.mercado.premium_vs_largo_pct.toFixed(0)}%` : "Sin dato"} hint="sobre canon tradicional" />
                </IntelGroup>

                <IntelGroup icon={Sun} tone="warn" title="Renta corta (Airbnb)">
                  <MetricCell label="Ocupación" ring={intel.airbnb.ocupacion_pct != null ? Math.round(intel.airbnb.ocupacion_pct) : null}
                    value={intel.airbnb.ocupacion_pct != null ? `${Math.round(intel.airbnb.ocupacion_pct)}%` : "Sin dato"} hint="promedio zona" />
                  <MetricCell label="Tarifa noche" value={intel.airbnb.adr_cop ? formatCOP(intel.airbnb.adr_cop) : "Sin dato"} hint="ADR promedio" />
                  <MetricCell label="Yield Airbnb" value={pctTxt(intel.airbnb.yield_airbnb_pct)} hint="anual" accent={TONE.brand.fg} />
                  <MetricCell label="Listings activos" value={intel.airbnb.n_listings ?? "Sin dato"} hint="oferta actual" />
                </IntelGroup>

                <IntelGroup icon={ShieldCheck} tone="violet" title="Seguridad">
                  <MetricCell label="Score seguridad" ring={intel.seguridad.score} value={(intel.seguridad.score != null ? `${intel.seguridad.score}/100` : "Sin dato")} hint={intel.seguridad.categoria ?? "percepción residente"} />
                  <MetricCell label="Tendencia" value={intel.seguridad.tendencia ?? "Sin dato"} hint="últimos periodos" />
                  {intel.seguridad.nota && (
                    <p className="col-span-full rounded-lg px-3 py-2 text-[12px]" style={{ background: C.soft, color: C.sub }}>{intel.seguridad.nota}</p>
                  )}
                </IntelGroup>

                <IntelGroup icon={TrainFront} tone="info" title="Conectividad">
                  <MetricCell label="Al metro" value={intel.conectividad.dist_metro_km != null ? `${intel.conectividad.dist_metro_km.toFixed(1)} km` : "Sin dato"} hint="distancia" />
                  <MetricCell label="Colegios a 1km" value={intel.conectividad.n_colegios_1km ?? "Sin dato"} hint="cercanos" />
                  <MetricCell label="Caminabilidad" ring={intel.conectividad.walk_score} value={(intel.conectividad.walk_score != null ? `${intel.conectividad.walk_score}/100` : "Sin dato")} hint="walk score" />
                  <MetricCell label="Transporte público" ring={intel.conectividad.transit_score} value={(intel.conectividad.transit_score != null ? `${intel.conectividad.transit_score}/100` : "Sin dato")} hint="transit score" />
                </IntelGroup>
              </div>

              <IntelGroup icon={TrendingUp} tone="brand" title="Valorización" wide>
                <MetricCell label="Variación anual" value={intel.valorizacion.var_anual_pct != null ? signo(intel.valorizacion.var_anual_pct) : "Sin dato"} hint={intel.valorizacion.tendencia ?? "histórico"} accent={TONE.brand.fg} />
                <MetricCell label="Proyección 3 años" value={intel.valorizacion.proyeccion_3anos_pct != null ? signo(intel.valorizacion.proyeccion_3anos_pct, 0) : "Sin dato"} hint="estimado" />
                <MetricCell label="Proyección 5 años" value={intel.valorizacion.proyeccion_5anos_pct != null ? signo(intel.valorizacion.proyeccion_5anos_pct, 0) : "Sin dato"} hint="estimado" />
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

// ── Atoms ──────────────────────────────────────────────────────────────────────

// Estado de error de sección: card con icono + título + mensaje útil + reintentar.
// Pro y tranquilizador (no "Could not load X" a secas); onRetry si hay refetch.
function SectionError({ title = "No pudimos cargar esta sección", msg, onRetry }: { title?: string; msg: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border px-6 py-10 text-center" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
      <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: TONE.warn.bg, color: TONE.warn.fg }}>
        <AlertTriangle className="h-6 w-6" />
      </span>
      <p className="mt-3 text-[15px] font-semibold" style={{ color: C.ink }}>{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed" style={{ color: C.muted }}>{msg}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-4 inline-flex min-h-[40px] items-center rounded-xl px-5 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: C.brand }}>
          Reintentar
        </button>
      )}
    </div>
  );
}

function SkeletonRows({ n }: { n: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: n }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-lg" />
      ))}
    </div>
  );
}

// ── Utils ──────────────────────────────────────────────────────────────────────

const inputCls =
  "rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground outline-none transition placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 w-full";

function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1)  return "ahora";
  if (min < 60) return `hace ${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24)   return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
}

// ── Sección: Cuenta del agente ────────────────────────────────────────────────
// Solo lo profesional: certificación y zonas (resumen), perfil público, horario y datos de acceso.
// Guardados e historial son de la pantalla personal (/perfil?como=miembro).
type CuentaSub = "resumen" | "perfil" | "horario" | "cuenta";
const CUENTA_SUBS: CuentaSub[] = ["resumen", "perfil", "horario", "cuenta"];

function CuentaSection() {
  const t = useT();
  const [sub, setSub] = useState<CuentaSub>("resumen");
  useEffect(() => {
    // ?tab=perfil / ?tab=horario abren directo su pestaña (se lee tras montar, como la sección).
    const q = CUENTA_SUBS.find((x) => x === tabParam());
    if (q) setSub(q);
  }, []);
  const user = useSesion();
  const { data: perfil } = useRealtorPerfil();
  if (!user) return null;
  // Con la cuenta pendiente la API no deja editar el horario: se explica en vez de mostrar un error.
  const bloqueado = !!perfil && perfil.estado !== "activo" && sub === "horario";

  return (
    <section className="perfil-light" data-testid="perfil-agente">
      <h1 className="mb-4 text-2xl font-bold tracking-tight" style={{ color: C.ink }}>{t("Perfil de agente", "Agent profile")}</h1>
      <PersonaSwitcher actual="agente" />
      <div className="my-5">
        <FilterTabs
          label={t("Perfil de agente", "Agent profile")}
          value={sub}
          onChange={setSub}
          options={[
            { v: "resumen", label: t("Mi carrera", "My career") },
            { v: "perfil", label: t("Perfil público", "Public profile") },
            { v: "horario", label: t("Horario de visitas", "Visit hours") },
            { v: "cuenta", label: t("Mis datos", "My details") },
          ]}
        />
      </div>
      {sub === "resumen" && <ResumenCuenta user={user} vista="agente" />}
      {bloqueado && (
        <p className="max-w-2xl rounded-2xl p-5 text-sm" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
          {t("Podrás editarlo cuando tu cuenta de agente esté activa.", "You can edit this once your agent account is active.")}
        </p>
      )}
      {sub === "perfil" && <PerfilTab />}
      {!bloqueado && sub === "horario" && <DisponibilidadTab />}
      {sub === "cuenta" && <CuentaTab user={user} />}
    </section>
  );
}

const IDIOMAS_AGENTE = ["Español", "Inglés", "Portugués", "Francés"];
const ESPECIALIDADES_AGENTE: [string, string, string][] = [
  ["compra", "Compra", "Buying"], ["venta", "Venta", "Selling"], ["arriendo", "Arriendo", "Rentals"],
  ["inversion", "Inversión", "Investment"], ["extranjeros", "Compradores extranjeros", "Foreign buyers"], ["airbnb", "Airbnb / renta corta", "Airbnb / short-term"],
];
const IDIOMA_EN: Record<string, string> = { "Español": "Spanish", "Inglés": "English", "Portugués": "Portuguese", "Francés": "French" };

function Opciones({ titulo, opciones, valor, onChange }: {
  titulo: string; opciones: { v: string; label: string }[]; valor: string[]; onChange: (v: string[]) => void;
}) {
  return (
    <fieldset className="mt-5">
      <legend className="mb-2 text-[13px] font-semibold" style={{ color: C.ink }}>{titulo}</legend>
      <div className="flex flex-wrap gap-2">
        {opciones.map(({ v, label }) => {
          const on = valor.includes(v);
          return (
            <button key={v} type="button" aria-pressed={on} onClick={() => onChange(on ? valor.filter((x) => x !== v) : [...valor, v])}
              className="min-h-[40px] rounded-xl px-3.5 text-[13px] font-semibold transition"
              style={on ? { background: BRAND_DEEP, color: "#fff" } : { background: C.card, color: C.ink, boxShadow: `inset 0 0 0 1px ${C.line}` }}>
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

// Perfil público que el agente escribe de sí mismo: foto (R2) + descripción.
// Se muestra en el popup del directorio /agentes junto a su actividad auto-agregada.
function PerfilTab() {
  const { data: perfil } = useRealtorPerfil();
  const qc = useQueryClient();
  const t = useT();
  const [bio, setBio] = useState("");
  const [titulo, setTitulo] = useState("");
  const [anios, setAnios] = useState("");
  const [idiomas, setIdiomas] = useState<string[]>([]);
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [initd, setInitd] = useState(false);

  useEffect(() => {
    if (!perfil || initd) return;
    setBio(perfil.bio ?? "");
    setTitulo(perfil.titulo ?? "");
    setAnios(perfil.anios_experiencia != null ? String(perfil.anios_experiencia) : "");
    setIdiomas(perfil.idiomas ?? []);
    setEspecialidades(perfil.especialidades ?? []);
    setInitd(true);
  }, [perfil, initd]);

  async function guardarPerfil() {
    const n = anios.trim() === "" ? null : Number(anios);
    if (n !== null && (!Number.isInteger(n) || n < 0 || n > 70)) {
      toast.error(t("Los años de experiencia van de 0 a 70", "Years of experience must be between 0 and 70"));
      return;
    }
    setSaving(true);
    try {
      await realtorApi.editarPerfil({ bio: bio.trim(), titulo: titulo.trim(), anios_experiencia: n, idiomas, especialidades });
      await qc.invalidateQueries({ queryKey: ["realtor", "perfil"] });
      toast.success("Perfil actualizado");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setSaving(false);
    }
  }

  async function subirFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setSubiendo(true);
    try {
      await realtorApi.subirFotoPerfil(file);
      await qc.invalidateQueries({ queryKey: ["realtor", "perfil"] });
      toast.success("Foto actualizada");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "No se pudo subir la foto");
    } finally {
      setSubiendo(false);
      e.target.value = "";
    }
  }

  const initials = perfil?.nombre.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
      <Panel icon={User} tone="brand" title="Perfil público" subtitle="Así te ven los visitantes en el directorio de agentes.">
        <div className="mb-6 flex items-center gap-4">
          <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl text-lg font-semibold" style={{ background: C.soft, color: C.ink, border: `1px solid ${C.line}` }}>
            {perfil?.avatar
              ? <img src={perfil.avatar} alt={perfil.nombre} className="h-full w-full object-cover" />
              : initials}
          </div>
          <div>
            <label className="relative inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold transition focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[#003893] hover:opacity-85" style={{ border: `1px solid ${C.line}`, color: C.ink }}>
              <Camera className="h-4 w-4" /> {subiendo ? "Subiendo…" : "Cambiar foto"}
              <input type="file" accept="image/*" onChange={subirFoto} disabled={subiendo} className="sr-only" />
            </label>
            <p className="mt-1.5 text-[11.5px]" style={{ color: C.muted }}>Una foto clara de tu rostro genera más confianza.</p>
          </div>
        </div>

        <div className="mb-5 grid gap-4 sm:grid-cols-[1fr_160px]">
          <label className="block text-[13px] font-semibold" style={{ color: C.ink }}>
            {t("Tu cargo o especialidad", "Your title")}
            <input value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={120} className={`${inputCls} mt-1.5 rounded-xl font-normal`}
              placeholder={t("Asesora inmobiliaria en Laureles", "Real estate advisor in Laureles")} />
          </label>
          <label className="block text-[13px] font-semibold" style={{ color: C.ink }}>
            {t("Años de experiencia", "Years of experience")}
            <input value={anios} onChange={(e) => setAnios(e.target.value)} type="number" min={0} max={70} inputMode="numeric" className={`${inputCls} mt-1.5 rounded-xl font-normal`} />
          </label>
        </div>

        <label htmlFor="agente-bio" className="mb-1.5 block text-[13px] font-semibold" style={{ color: C.ink }}>Descripción</label>
        <textarea
          id="agente-bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={2000}
          rows={7}
          placeholder="Cuéntales a los clientes sobre ti: tu experiencia, las zonas que conoces, tu estilo de trabajo."
          className="w-full resize-none rounded-xl border border-border bg-background p-3 text-sm text-foreground outline-none focus:border-primary"
        />
        <span className="mt-1 block text-[11.5px] tabular-nums" style={{ color: C.muted }}>{bio.length}/2000</span>
        <Opciones titulo={t("Idiomas en los que atiendes", "Languages you work in")} valor={idiomas} onChange={setIdiomas}
          opciones={[...new Set([...IDIOMAS_AGENTE, ...idiomas])].map((v) => ({ v, label: t(v, IDIOMA_EN[v] ?? v) }))} />
        <Opciones titulo={t("En qué te especializas", "What you specialize in")} valor={especialidades} onChange={setEspecialidades}
          opciones={ESPECIALIDADES_AGENTE.map(([v, es, en]) => ({ v, label: t(es, en) }))} />
        <div className="mt-6 flex items-center justify-end gap-3">
          {perfil && perfil.estado === "activo" && (
            <Link to="/agentes/$id" params={{ id: perfil.slug || perfil.id }} className="text-[13px] font-semibold underline underline-offset-4" style={{ color: C.ink }}>
              {t("Ver mi perfil público", "View my public profile")}
            </Link>
          )}
          <button
            onClick={guardarPerfil}
            disabled={saving || !initd}
            className="rounded-xl px-5 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
            style={{ background: C.brand }}
          >
            {saving ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </Panel>

      {/* Vista previa */}
      <div className="lg:sticky lg:top-32">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>Vista previa</div>
        <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          <div className="h-16" style={{ background: `linear-gradient(135deg, ${TONE.brand.fg}, #1baf7a)` }} />
          <div className="-mt-8 px-4 pb-4">
            <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-2xl text-base font-bold" style={{ background: C.soft, color: C.ink, border: "3px solid #fff" }}>
              {perfil?.avatar ? <img src={perfil.avatar} alt="" className="h-full w-full object-cover" /> : initials}
            </div>
            <div className="mt-2 text-[15px] font-bold" style={{ color: C.ink }}>{perfil ? <Name>{perfil.nombre}</Name> : "Sin dato"}</div>
            {titulo && <div className="text-[12.5px] font-semibold" style={{ color: C.sub }}>{titulo}</div>}
            {perfil && perfil.zonas_patrocinadas.length > 0 && (
              <div className="mt-0.5 flex items-center gap-1 text-[12px]" style={{ color: C.muted }}>
                <MapPinned className="h-3.5 w-3.5" />{perfil.zonas_patrocinadas.map((z) => z.nombre).join(" · ")}
              </div>
            )}
            <p className="mt-3 line-clamp-6 whitespace-pre-line text-[12.5px] leading-relaxed" style={{ color: bio ? C.sub : C.muted }}>
              {bio || "Tu descripción aparecerá aquí."}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

const DIAS_LABEL = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const HORAS_OPC: string[] = (() => {
  const out: string[] = [];
  for (let h = 6; h <= 21; h++) for (const m of ["00", "30"]) out.push(`${String(h).padStart(2, "0")}:${m}`);
  return out;
})();
type Tramo = { inicio: string; fin: string };
type DiaState = { enabled: boolean; tramos: Tramo[] };
const TRAMO_NUEVO: Tramo = { inicio: "09:00", fin: "18:00" };

/** Un día puede tener varias franjas (mañana y tarde): guardar reemplaza TODO el horario, así que se conservan todas. */
function diasDeFranjas(fr: Franja[]): DiaState[] {
  return Array.from({ length: 7 }, (_, i) => {
    const tramos = fr.filter((f) => f.dia_semana === i).map((f) => ({ inicio: f.hora_inicio, fin: f.hora_fin }));
    return { enabled: tramos.length > 0, tramos: tramos.length ? tramos : [TRAMO_NUEVO] };
  });
}

function franjasDeDias(dias: DiaState[]): Franja[] {
  return dias.flatMap((d, i) => (d.enabled ? d.tramos.map((x) => ({ dia_semana: i, hora_inicio: x.inicio, hora_fin: x.fin })) : []));
}

const minutos = (h: string) => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };

function DisponibilidadTab() {
  const t = useT();
  const [dias, setDias] = useState<DiaState[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [saving, setSaving] = useState(false);

  const cargar = useCallback(() => {
    setFallo(false);
    realtorApi.getDisponibilidad().then((fr) => setDias(diasDeFranjas(fr))).catch(() => setFallo(true));
  }, []);
  useEffect(cargar, [cargar]);

  // Sin el horario real a la vista no se deja guardar: se borraría lo que ya había.
  if (fallo) {
    return (
      <div role="alert" className="max-w-2xl rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <p className="text-sm" style={{ color: C.ink }}>{t("No pudimos cargar tu horario.", "We couldn't load your hours.")}</p>
        <button type="button" onClick={cargar} className="mt-3 rounded-xl px-4 py-2 text-sm font-semibold text-white" style={{ background: C.brand }}>
          {t("Volver a cargar", "Reload")}
        </button>
      </div>
    );
  }
  if (!dias) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const set = (i: number, patch: Partial<DiaState>) =>
    setDias((prev) => prev && prev.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  const setTramo = (i: number, k: number, patch: Partial<Tramo>) =>
    set(i, { tramos: dias[i].tramos.map((x, j) => (j === k ? { ...x, ...patch } : x)) });

  const guardar = async () => {
    for (let i = 0; i < 7; i++) {
      if (!dias[i].enabled) continue;
      const orden = [...dias[i].tramos].sort((a, b) => a.inicio.localeCompare(b.inicio));
      if (orden.some((x) => x.fin <= x.inicio)) {
        toast.error(`${DIAS_LABEL[i]}: la hora de fin debe ser mayor a la de inicio`);
        return;
      }
      if (orden.some((x, k) => k > 0 && x.inicio < orden[k - 1].fin)) {
        toast.error(`${DIAS_LABEL[i]}: ${t("dos franjas se cruzan", "two time ranges overlap")}`);
        return;
      }
    }
    setSaving(true);
    try {
      await realtorApi.putDisponibilidad(franjasDeDias(dias));
      toast.success("Horario guardado");
    } catch {
      toast.error("No se pudo guardar el horario");
    } finally {
      setSaving(false);
    }
  };

  const diasOn = dias.filter((d) => d.enabled).length;
  const horas = franjasDeDias(dias).reduce((s, f) => s + Math.max(0, minutos(f.hora_fin) - minutos(f.hora_inicio)) / 60, 0);
  const hora = (valor: string, onChange: (v: string) => void, etiqueta: string) => (
    <select value={valor} onChange={(e) => onChange(e.target.value)} aria-label={etiqueta}
      className="rounded-lg border px-2 py-1.5 text-[13px] tabular-nums" style={{ borderColor: C.line, color: C.ink, background: C.card }}>
      {/* Una hora guardada que no está en la lista (7:15) también se muestra. */}
      {[...new Set([...HORAS_OPC, valor])].sort().map((h) => <option key={h} value={h}>{h}</option>)}
    </select>
  );

  return (
    <div className="max-w-2xl">
      <Panel
        icon={Clock}
        tone="info"
        title="Mi horario de visitas"
        subtitle="Los interesados solo podrán agendar visitas en estas horas. Se restan automáticamente las visitas ya reservadas."
        flush
        actions={<Pill tone={diasOn > 0 ? "brand" : "neutral"}>{diasOn} días · {horas.toLocaleString("es-CO")} h/semana</Pill>}
      >
        {DIAS_LABEL.map((lbl, i) => (
          <div key={i} className="flex flex-wrap items-start gap-3 px-5 py-3" style={{ borderTop: i === 0 ? undefined : `1px solid ${C.line}`, background: dias[i].enabled ? undefined : "#FCFBF8" }}>
            <label className="flex w-36 cursor-pointer items-center gap-3 py-1.5">
              <Switch checked={dias[i].enabled} onCheckedChange={(v) => set(i, { enabled: v })} aria-label={lbl}
                className="data-[state=unchecked]:bg-[#CFC9BB]" />
              <span className="text-[13.5px] font-semibold" style={{ color: dias[i].enabled ? C.ink : C.muted }}>{lbl}</span>
            </label>
            {dias[i].enabled ? (
              <div className="flex flex-col gap-2 text-sm">
                {dias[i].tramos.map((x, k) => (
                  <div key={k} className="flex items-center gap-2">
                    {hora(x.inicio, (v) => setTramo(i, k, { inicio: v }), `${lbl}, ${t("desde", "from")}`)}
                    <span style={{ color: C.muted }}>a</span>
                    {hora(x.fin, (v) => setTramo(i, k, { fin: v }), `${lbl}, ${t("hasta", "until")}`)}
                    {dias[i].tramos.length > 1 && (
                      <button type="button" onClick={() => set(i, { tramos: dias[i].tramos.filter((_, j) => j !== k) })}
                        className="min-h-[36px] px-2 text-[13px] font-semibold underline underline-offset-4" style={{ color: C.muted }}>
                        {t("Quitar", "Remove")}
                      </button>
                    )}
                  </div>
                ))}
                {dias[i].tramos.length < 4 && (
                  <button type="button" onClick={() => set(i, { tramos: [...dias[i].tramos, { inicio: "19:00", fin: "20:00" }] })}
                    className="min-h-[36px] self-start text-[13px] font-semibold underline underline-offset-4" style={{ color: C.ink }}>
                    {t("Agregar otra franja", "Add another time range")}
                  </button>
                )}
              </div>
            ) : (
              <span className="py-1.5 text-[13px]" style={{ color: C.muted }}>Cerrado</span>
            )}
          </div>
        ))}
        <div className="flex justify-end px-5 py-4" style={{ borderTop: `1px solid ${C.line}` }}>
          <button onClick={guardar} disabled={saving}
            className="rounded-xl px-5 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
            style={{ background: C.brand }}>
            {saving ? "Guardando…" : "Guardar horario"}
          </button>
        </div>
      </Panel>
    </div>
  );
}

// NO se muestra: su pago sigue en modo demo (zonasConfirmarSimulado). Las zonas se compran en
// /planes/featured-realtor y las activas salen en «Mi carrera».
// ── Zonas: comprar patrocinio (self-serve) ────────────────────────────────────
// El precio es POR ZONA (varía por nivel A/B/C/D): cada comuna/barrio trae su
// precio_mensual. El backend ya NO devuelve un `precios` plano {comuna,barrio}.
type ZonaDispItem = { nombre: string; nivel: string; precio_mensual: number };
type ZonasDisp = {
  comunas: ({ cd_comuna: number } & ZonaDispItem)[];
  barrios: ({ id: number; cd_comuna: number } & ZonaDispItem)[];
  ocupadas: { comuna: string[]; barrio: string[] };
};

function ZonasCompraTab() {
  const qc = useQueryClient();
  const { data: perfil } = useRealtorPerfil();
  const [nivel, setNivel] = useState<"comuna" | "barrio">("comuna");
  const [comunaFiltro, setComunaFiltro] = useState("");
  const [comunaSel, setComunaSel] = useState("");
  const [barrioSel, setBarrioSel] = useState("");
  const [meses, setMeses] = useState(1);
  const [confirmando, setConfirmando] = useState(false);

  const disp = useQuery<ZonasDisp>({
    queryKey: ["zonas", "disponibles"],
    queryFn: () => apiFetch<ZonasDisp>(API_ENDPOINTS.zonasDisponibles),
  });

  const comprar = useMutation({
    mutationFn: async (body: { zona_nivel: string; zona_codigo: string; meses: number }) => {
      // Pasarela existente
      const r = await apiFetch<{ checkout_url?: string; modo?: string }>(API_ENDPOINTS.zonasCheckout, { method: "POST", body: JSON.stringify(body) });
      if (r.checkout_url) { window.location.href = r.checkout_url; return; }
      await apiFetch(API_ENDPOINTS.zonasConfirmarSimulado, { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "perfil"] });
      qc.invalidateQueries({ queryKey: ["zonas", "disponibles"] });
      setComunaSel(""); setBarrioSel(""); setConfirmando(false);
      toast.success("¡Zona adquirida! Ya patrocinas esa zona.");
    },
    onError: (e) => {
      setConfirmando(false);
      toast.error(/409/.test(String((e as Error).message)) ? "Esa zona ya tiene patrocinador" : "No se pudo completar la compra");
    },
  });

  const ocupComuna = new Set(disp.data?.ocupadas.comuna ?? []);
  const ocupBarrio = new Set(disp.data?.ocupadas.barrio ?? []);
  const barriosDeComuna = (disp.data?.barrios ?? []).filter((b) => String(b.cd_comuna) === comunaFiltro);
  const zonaCodigo = nivel === "comuna" ? comunaSel : barrioSel;
  const puede = !!zonaCodigo;
  // Zona seleccionada → su precio_mensual (varía por nivel). Sin selección, 0.
  const zonaSel = nivel === "comuna"
    ? disp.data?.comunas.find((c) => String(c.cd_comuna) === comunaSel)
    : disp.data?.barrios.find((b) => String(b.id) === barrioSel);
  const zonaNombre = zonaSel?.nombre;
  const precioMes = zonaSel?.precio_mensual ?? 0;
  const total = precioMes * meses;
  // "desde $X/mes" para el botón de nivel: el mínimo entre las zonas de ese nivel.
  const precioDesde = (lvl: "comuna" | "barrio") => {
    const arr = lvl === "comuna" ? (disp.data?.comunas ?? []) : (disp.data?.barrios ?? []);
    const ps = arr.map((z) => z.precio_mensual).filter((p) => p > 0);
    return ps.length ? Math.min(...ps) : 0;
  };
  const onConfirmar = () => comprar.mutate({ zona_nivel: nivel, zona_codigo: zonaCodigo, meses });

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_300px]">
      <div className="space-y-5">
        <Panel icon={MapPinned} tone="brand" title="Mis zonas patrocinadas" count={perfil?.zonas_patrocinadas?.length ?? 0}
          subtitle="Los inmuebles que se publiquen en estas zonas te llegan como propietarios nuevos. Solo tú las patrocinas.">
          {(perfil?.zonas_patrocinadas?.length ?? 0) === 0 ? (
            <p className="text-[13px]" style={{ color: C.muted }}>Aún no patrocinas ninguna zona. Elige una abajo.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {perfil!.zonas_patrocinadas.map((z) => (
                <div key={z.codigo} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: C.soft }}>
                  <IconChip icon={MapPinned} tone={z.nivel === "comuna" ? "brand" : "warn"} size={32} />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold" style={{ color: C.ink }}><Name>{z.nombre}</Name></div>
                    <div className="text-[11.5px] capitalize" style={{ color: C.muted }}>{z.nivel} · activa</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel icon={Plus} tone="info" title="Comprar nueva zona" subtitle="Una zona = un solo patrocinador (exclusiva). Pago mensual recurrente.">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>1 · Nivel</div>
          <div className="mb-5 grid grid-cols-2 gap-2 sm:max-w-md">
            {(["comuna", "barrio"] as const).map((n) => {
              const on = nivel === n;
              return (
                <button
                  key={n}
                  onClick={() => { setNivel(n); setComunaSel(""); setBarrioSel(""); }}
                  aria-pressed={on}
                  className="rounded-xl p-3 text-left transition"
                  style={on
                    ? { background: TONE.brand.bg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
                    : { background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}` }}
                >
                  <div className="text-[14px] font-bold" style={{ color: C.ink }}>{n === "comuna" ? "Comuna" : "Barrio"}</div>
                  <div className="text-[12px] tabular-nums" style={{ color: on ? TONE.brand.fg : C.muted }}>
                    desde {formatCOP(precioDesde(n))}/mes
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>2 · Zona</div>
          {nivel === "barrio" && (
            <label className="mb-3 block text-sm">
              <span className="sr-only">Filtrar por comuna</span>
              <select
                value={comunaFiltro}
                onChange={(e) => { setComunaFiltro(e.target.value); setBarrioSel(""); }}
                className={`${inputCls} w-auto rounded-xl`}
              >
                <option value="">Elegir comuna…</option>
                {(disp.data?.comunas ?? []).map((c) => (
                  <option data-i18n-skip key={c.cd_comuna} value={String(c.cd_comuna)}>{c.nombre}</option>
                ))}
              </select>
            </label>
          )}

          <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
            {nivel === "comuna"
              ? (disp.data?.comunas ?? []).map((c) => {
                  const codigo = String(c.cd_comuna);
                  return (
                    <ZonaCard key={codigo} nombre={c.nombre} precio={c.precio_mensual} ocupada={ocupComuna.has(codigo)} selected={comunaSel === codigo}
                      onClick={() => setComunaSel(codigo)} />
                  );
                })
              : barriosDeComuna.map((b) => {
                  const codigo = String(b.id);
                  return (
                    <ZonaCard key={codigo} nombre={b.nombre} precio={b.precio_mensual} ocupada={ocupBarrio.has(codigo)} selected={barrioSel === codigo}
                      onClick={() => setBarrioSel(codigo)} />
                  );
                })}
            {nivel === "barrio" && !comunaFiltro && (
              <p className="col-span-full text-[13px]" style={{ color: C.muted }}>Elige una comuna arriba para ver sus barrios.</p>
            )}
          </div>
        </Panel>
      </div>

      {/* Resumen de compra */}
      <div className="lg:sticky lg:top-32">
        <Panel title="Resumen">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>3 · Duración</div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Meses">
            {[1, 3, 6, 12].map((m) => {
              const on = meses === m;
              return (
                <button key={m} type="button" aria-pressed={on} onClick={() => setMeses(m)}
                  className="min-h-[36px] rounded-lg text-[12.5px] font-semibold transition"
                  style={on
                    ? { background: TONE.brand.bg, color: TONE.brand.fg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
                    : { background: C.card, color: C.sub, boxShadow: `inset 0 0 0 1px ${C.line}` }}>
                  {m} {m === 1 ? "mes" : "meses"}
                </button>
              );
            })}
          </div>
          <dl className="mt-4 space-y-2 text-[13px]">
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Zona</dt><dd className="truncate font-semibold" style={{ color: C.ink }}>{zonaNombre ?? "Sin dato"}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Precio</dt><dd className="tabular-nums" style={{ color: C.ink }}>{formatCOP(precioMes)}/mes</dd></div>
            <div className="flex items-baseline justify-between gap-2 pt-2" style={{ borderTop: `1px solid ${C.line}` }}>
              <dt style={{ color: C.muted }}>Total</dt><dd className="text-[20px] font-bold tabular-nums" style={{ color: C.ink }}>{formatCOP(total)}</dd>
            </div>
          </dl>
          <button onClick={() => setConfirmando(true)} disabled={!puede}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
            style={{ background: C.brand }}>
            <Plus className="h-4 w-4" /> Comprar zona
          </button>
          <p className="mt-2 text-[11px]" style={{ color: C.muted }}>(Pasarela en conexión, modo demo por ahora.)</p>
        </Panel>
      </div>

      {confirmando && zonaNombre && (
        <ConfirmarCompraModal
          zonaNombre={zonaNombre}
          nivel={nivel}
          meses={meses}
          total={total}
          loading={comprar.isPending}
          onCancel={() => setConfirmando(false)}
          onConfirm={onConfirmar}
        />
      )}
    </div>
  );
}

function ZonaCard({ nombre, precio, ocupada, selected, onClick }: { nombre: string; precio?: number; ocupada: boolean; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={ocupada}
      aria-pressed={selected}
      className="rounded-xl p-3 text-left text-[13px] transition disabled:cursor-not-allowed disabled:opacity-50"
      style={selected
        ? { background: TONE.brand.bg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
        : { background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}` }}
    >
      <div className="truncate font-semibold" style={{ color: C.ink }}>{nombre}</div>
      {precio != null && precio > 0 && (
        <div className="text-[11px] tabular-nums" style={{ color: C.muted }}>{formatCOP(precio)}/mes</div>
      )}
      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium" style={{ color: ocupada ? C.muted : TONE.brand.fg }}>
        {ocupada ? <Lock className="h-3 w-3" /> : selected ? <Check className="h-3 w-3" /> : null}
        {ocupada ? "Ocupada" : selected ? "Seleccionada" : "Disponible"}
      </div>
    </button>
  );
}

function ConfirmarCompraModal({
  zonaNombre, nivel, meses, total, loading, onCancel, onConfirm,
}: {
  zonaNombre: string; nivel: "comuna" | "barrio"; meses: number; total: number;
  loading: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const dialogRef = useModalA11y(onCancel);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" onClick={onCancel} role="dialog" aria-modal="true" aria-label="Confirmar compra de zona">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        className="paper-theme relative flex w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(15,138,79,0.12)" }}>
            <MapPinned className="h-5 w-5" style={{ color: C.brand }} />
          </span>
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Confirmar patrocinio</h3>
            <p className="mt-0.5 text-xs" style={{ color: C.muted }}>Zona exclusiva para ti mientras esté activa</p>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-3 px-6 py-5" style={{ background: C.soft }}>
          <dl className="grid gap-2 rounded-xl border p-4 text-sm" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Zona</dt><dd className="font-semibold" style={{ color: C.ink }}>{zonaNombre}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Nivel</dt><dd className="font-semibold" style={{ color: C.ink }}>{nivel === "comuna" ? "Comuna" : "Barrio"}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Duración</dt><dd className="font-semibold" style={{ color: C.ink }}>{meses} {meses === 1 ? "mes" : "meses"}</dd></div>
            <div className="flex justify-between gap-2 border-t pt-2" style={{ borderColor: C.line }}><dt style={{ color: C.muted }}>Total</dt><dd className="text-[18px] font-bold tabular-nums" style={{ color: C.brand }}>{formatCOP(total)}</dd></div>
          </dl>
          <p className="flex items-start gap-1.5 text-[12px] leading-snug" style={{ color: C.muted }}>
            <Lock className="mt-px h-3.5 w-3.5 shrink-0" /> Al confirmar, ningún otro agente podrá patrocinar esta zona mientras esté activa.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <button onClick={onCancel} disabled={loading} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5 disabled:opacity-50" style={{ borderColor: C.line, color: C.sub }}>
            Cancelar
          </button>
          <button onClick={onConfirm} disabled={loading} className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60" style={{ background: C.brand }}>
            {loading ? "Procesando…" : "Confirmar compra"}
          </button>
        </div>
      </div>
    </div>
  );
}
