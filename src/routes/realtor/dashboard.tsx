import { seo } from "@/lib/seo";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, MapPinned, Heart, Camera, UserPlus, CalendarClock, Calendar, Clock, User } from "@/lib/icons";
// Barra inferior móvil: Phosphor directo (no el alias de @/lib/icons, que es solo
// peso "fill") para alternar trazo fino ↔ relleno según la sección activa.
import { Tray, HouseLine, Toolbox, ChartLineUp, UserCircle, type Icon as PhIcon } from "@phosphor-icons/react";
import { RealtorTourModal } from "@/components/RealtorTourModal";
import { RealtorToolsTourModal } from "@/components/RealtorToolsTourModal";
import { RealtorBandejaTourModal } from "@/components/RealtorBandejaTourModal";
import { RealtorResultadosTourModal } from "@/components/RealtorResultadosTourModal";
import { ComunidadNavbar } from "@/components/comunidad/ComunidadNavbar";
import { BarrioProvider } from "@/components/comunidad/BarrioContext";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useIsMobile } from "@/hooks/use-mobile";
import { motion } from "framer-motion";
import { ResumenTab } from "./ResumenTab";
import { ComparadorTab } from "./ComparadorTab";
import { SimuladorTab } from "./SimuladorTab";
import { C } from "./_kit";
import { FilterTabs, KpiCard, KpiGrid, PageHeader, Panel, Pill, TONE } from "./-ui";
import { MisZonasTab, ZonasCompraTab } from "./-ZonasTab";
import { Name } from "@/lib/i18n";
import { auth } from "@/lib/auth";
import { CuentaTab, FavoritosTab } from "@/components/perfil/account-tabs";
import { realtorApi, type Franja } from "@/lib/realtorApi";
import { toast } from "sonner";
import { useAbiertos, usePropietariosPorDecidir, useAgenda, useMisListings, useRealtorAsignados, useRealtorPerfil } from "@/hooks/useRealtorDashboard";
import { InboxTab } from "./-InboxTab";
import { AgendaTab, InteresadosTab } from "./-AgendaTab";
import { ListingsTab } from "./-ListingsTab";
import { InteligenciaTab, ResultadosTab } from "./-ResultadosTab";
import { GoToSection, Section, TourReplayButton, horaVisita, slaVencido } from "./-atoms";

export const Route = createFileRoute("/realtor/dashboard")({
  errorComponent: RouteError,
  pendingComponent: RoutePending,
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("medellin-social.user");
    // Conserva el destino (p.ej. ?tab=zonas desde /planes) para volver tras el login.
    if (!raw) throw redirect({ to: "/login", search: { redirect: location.href } as never });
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
  // Cuenta + Favoritos (movido desde /perfil): los suscriptores usan /perfil,
  // los agentes su propia cuenta aquí dentro del dashboard.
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
  config: "cuenta", servicios: "cuenta",  // viejos deep-links de Servicios → Cuenta
  zonas: "cuenta",  // /planes → "Comprar en mi panel" (Cuenta › Mis zonas)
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
            El dashboard de agentes solo funciona para cuentas registradas como agente inmobiliario.
            Inicia sesión con tu cuenta de agente o solicita el registro.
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
  if (rechazados > 0) alertas.push({ icon: "⚠️", texto: `${rechazados} ${rechazados === 1 ? "listing rechazado" : "listings rechazados"} — corrígelos y vuelve a publicar` });

  if (alertas.length === 0) {
    return (
      <div className="rounded-2xl p-4 text-[13px]" style={{ background: C.soft, border: `1px solid ${C.line}`, color: C.sub }}>
        ✅ <strong style={{ color: C.ink }}>Todo al día.</strong> No hay pendientes urgentes hoy.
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


function BandejaSection() {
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
    vencidas > 0 ? { txt: `${vencidas} ${vencidas === 1 ? "visita lleva" : "visitas llevan"} mucho sin respuesta`, to: "visitas", tone: "bad" }
    : nuevos > 0 ? { txt: `${nuevos} ${nuevos === 1 ? "propietario busca" : "propietarios buscan"} un agente inmobiliario en tu zona`, to: "propietarios", tone: "brand" }
    : pendientes.length > 0 ? { txt: `${pendientes.length} ${pendientes.length === 1 ? "visita por confirmar" : "visitas por confirmar"}`, to: "visitas", tone: "brand" }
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
          <span className="shrink-0 text-[13px] font-bold">Responder <ArrowRight className="inline h-4 w-4" /></span>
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

// ── Horario / disponibilidad del agente (slots de visita, sin Google) ─────────
// ══ TAB 6: Configuración — horario de visitas + zonas patrocinadas ═════════════

// ── Sección: Cuenta (Cuenta + Favoritos, reusadas de /perfil) ─────────────────
function CuentaSection() {
  const [sub, setSub] = useState<"cuenta" | "zonas" | "favoritos">("cuenta");
  // ?tab=zonas (link de /planes) abre Mis zonas. Post-mount: SSR y cliente coinciden.
  useEffect(() => {
    if (tabParam() === "zonas") setSub("zonas");
  }, []);
  // Usuario de auth (no el perfil de realtor): CuentaTab/FavoritosTab operan
  // sobre la cuenta logueada. Mismo patrón de sync que /perfil.
  const [user, setUser] = useState(() => auth.get());
  useEffect(() => {
    const sync = () => setUser(auth.get());
    window.addEventListener("medellin-social:user", sync);
    return () => window.removeEventListener("medellin-social:user", sync);
  }, []);
  if (!user) return null;

  return (
    <section className="perfil-light">
      <div className="mb-5">
        <FilterTabs
          label="Cuenta"
          value={sub}
          onChange={setSub}
          options={[
            { v: "cuenta", label: "Cuenta" },
            { v: "zonas", label: "Mis zonas" },
            { v: "favoritos", label: "Favoritos" },
          ]}
        />
      </div>
      {sub === "cuenta" && <CuentaTab user={user} />}
      {sub === "zonas" && <MisZonasTab />}
      {sub === "favoritos" && <FavoritosTab user={user} />}
    </section>
  );
}

type ConfigSub = "perfil" | "horario" | "zonas";

function ConfiguracionTab() {
  const [sub, setSub] = useState<ConfigSub>("perfil");

  return (
    <section>
      <div className="mb-5">
        <FilterTabs
          label="Configuración"
          value={sub}
          onChange={setSub}
          options={[
            { v: "perfil", label: "Perfil público" },
            { v: "horario", label: "Horario de visitas" },
            { v: "zonas", label: "Zonas patrocinadas" },
          ]}
        />
      </div>
      {sub === "perfil" && <PerfilTab />}
      {sub === "horario" && <DisponibilidadTab />}
      {sub === "zonas" && <ZonasCompraTab />}
    </section>
  );
}

// Perfil público que el agente escribe de sí mismo: foto (R2) + descripción.
// Se muestra en el popup del directorio /agentes junto a su actividad auto-agregada.
function PerfilTab() {
  const { data: perfil } = useRealtorPerfil();
  const qc = useQueryClient();
  const [bio, setBio] = useState("");
  const [saving, setSaving] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [initd, setInitd] = useState(false);

  useEffect(() => {
    if (perfil && !initd) { setBio(perfil.bio ?? ""); setInitd(true); }
  }, [perfil, initd]);

  async function guardarBio() {
    setSaving(true);
    try {
      await realtorApi.editarPerfil(bio.trim());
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
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold transition hover:opacity-85" style={{ border: `1px solid ${C.line}`, color: C.ink }}>
              <Camera className="h-4 w-4" /> {subiendo ? "Subiendo…" : "Cambiar foto"}
              <input type="file" accept="image/*" onChange={subirFoto} disabled={subiendo} className="hidden" />
            </label>
            <p className="mt-1.5 text-[11.5px]" style={{ color: C.muted }}>Una foto clara de tu rostro genera más confianza.</p>
          </div>
        </div>

        <label className="mb-1.5 block text-[13px] font-semibold" style={{ color: C.ink }}>Descripción</label>
        <textarea
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          maxLength={2000}
          rows={7}
          placeholder="Cuéntales a los clientes sobre ti: tu experiencia, las zonas que conoces, tu estilo de trabajo."
          className="w-full resize-none rounded-xl border border-border bg-background p-3 text-sm text-foreground outline-none focus:border-primary"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[11.5px] tabular-nums" style={{ color: C.muted }}>{bio.length}/2000</span>
          <button
            onClick={guardarBio}
            disabled={saving}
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
            <div className="mt-2 text-[15px] font-bold" style={{ color: C.ink }}>{perfil ? <Name>{perfil.nombre}</Name> : "—"}</div>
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
type DiaState = { enabled: boolean; inicio: string; fin: string };

function horasDe(d: DiaState): number {
  if (!d.enabled) return 0;
  const [h1, m1] = d.inicio.split(":").map(Number);
  const [h2, m2] = d.fin.split(":").map(Number);
  return Math.max(0, (h2 * 60 + m2 - (h1 * 60 + m1)) / 60);
}

function DisponibilidadTab() {
  const [dias, setDias] = useState<DiaState[]>(() =>
    Array.from({ length: 7 }, () => ({ enabled: false, inicio: "09:00", fin: "18:00" })));
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    realtorApi.getDisponibilidad().then((fr) => {
      setDias((prev) => {
        const next = prev.map((d) => ({ ...d, enabled: false }));
        for (const f of fr) {
          if (f.dia_semana >= 0 && f.dia_semana < 7)
            next[f.dia_semana] = { enabled: true, inicio: f.hora_inicio, fin: f.hora_fin };
        }
        return next;
      });
    }).catch(() => {}).finally(() => setLoading(false));
  }, []);

  const set = (i: number, patch: Partial<DiaState>) =>
    setDias((prev) => prev.map((d, j) => (j === i ? { ...d, ...patch } : d)));

  const guardar = async () => {
    for (let i = 0; i < 7; i++) {
      if (dias[i].enabled && dias[i].fin <= dias[i].inicio) {
        toast.error(`${DIAS_LABEL[i]}: la hora de fin debe ser mayor a la de inicio`);
        return;
      }
    }
    const franjas: Franja[] = dias
      .map((d, i) => ({ dia_semana: i, hora_inicio: d.inicio, hora_fin: d.fin, _on: d.enabled }))
      .filter((x) => x._on)
      .map(({ _on, ...f }) => f);
    setSaving(true);
    try {
      await realtorApi.putDisponibilidad(franjas);
      toast.success("Horario guardado");
    } catch {
      toast.error("No se pudo guardar el horario");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Skeleton className="h-64 w-full rounded-2xl" />;

  const diasOn = dias.filter((d) => d.enabled).length;
  const horas = dias.reduce((s, d) => s + horasDe(d), 0);
  const sel = "rounded-lg border px-2 py-1.5 text-[13px] tabular-nums";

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
          <div key={i} className="flex flex-wrap items-center gap-3 px-5 py-3" style={{ borderTop: i === 0 ? undefined : `1px solid ${C.line}`, background: dias[i].enabled ? undefined : "#FCFBF8" }}>
            <label className="flex w-36 cursor-pointer items-center gap-3">
              <Switch checked={dias[i].enabled} onCheckedChange={(v) => set(i, { enabled: v })} aria-label={lbl}
                className="data-[state=unchecked]:bg-[#CFC9BB]" />
              <span className="text-[13.5px] font-semibold" style={{ color: dias[i].enabled ? C.ink : C.muted }}>{lbl}</span>
            </label>
            {dias[i].enabled ? (
              <div className="flex items-center gap-2 text-sm">
                <select value={dias[i].inicio} onChange={(e) => set(i, { inicio: e.target.value })} className={sel} style={{ borderColor: C.line, color: C.ink, background: C.card }}>
                  {HORAS_OPC.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
                <span style={{ color: C.muted }}>a</span>
                <select value={dias[i].fin} onChange={(e) => set(i, { fin: e.target.value })} className={sel} style={{ borderColor: C.line, color: C.ink, background: C.card }}>
                  {HORAS_OPC.map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
              </div>
            ) : (
              <span className="text-[13px]" style={{ color: C.muted }}>Cerrado</span>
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
