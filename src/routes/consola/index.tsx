import { seo } from "@/lib/seo";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Inbox, ShieldCheck, Building2, Trophy, Star, Store, Users, User, UserSearch,
  BarChart2, ShieldAlert, Lock, type IconProps,
} from "@/lib/icons";
import { apiFetch, getToken } from "@/lib/apiClient";
import { adminGateErrorKind } from "@/lib/adminGate";
import { API_ENDPOINTS } from "@/config/api";
import { auth } from "@/lib/auth";
import { K } from "@/design/tokens";
import {
  OverviewTab, ListingsTab, RealtorsTab, EventosTab, NegociosTab,
  LeadsTab, SeguridadTab, UsuariosTab, type Dashboard,
} from "./-sections";
import { ProgramaTab } from "./-ProgramaTab";
import { Bandeja, usePendientes } from "./-bandeja";
import { EmbajadoresSection } from "./-embajadores";
import { ConsolaLock, useConsolaUnlock } from "./-lock";
import { BandejaTab } from "@/components/admin/BandejaTab";
import { AvisoCorreo } from "./-fichas";
import { EventoPendiente, NegocioPendiente } from "./-pendientes";

// Ruta legible (/consola). La seguridad NUNCA fue el nombre: el gate real es
// server-side (require_admin + IP/rol opcionales), el candado de entrada (capa 2,
// ver -lock), el audit log y la re-auth por acción. Este beforeLoad solo exige una
// sesión; los datos dan 403 a cualquiera que no sea el admin.
export const Route = createFileRoute("/consola/")({
  head: () => seo({ title: "Consola · Medellín Social", description: "Consola de administración.", noindex: true }),
  beforeLoad: () => {
    if (typeof window === "undefined") return;
    if (!localStorage.getItem("medellin-social.user") || !getToken()) throw redirect({ to: "/login" });
  },
  component: Consola,
});

type Section = "bandeja" | "realtors" | "listings" | "programa" | "contenido" | "embajadores" | "usuarios" | "leads" | "metricas" | "seguridad";
type NavItem = { id: Section; label: string; Icon: ComponentType<IconProps>; badge?: "total" | keyof ReturnType<typeof usePendientes>["counts"] };
type NavGroup = { label?: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  { items: [{ id: "bandeja", label: "Bandeja", Icon: Inbox, badge: "total" }] },
  { label: "Operación", items: [
    { id: "realtors", label: "Agentes inmobiliarios", Icon: ShieldCheck, badge: "realtors" },
    { id: "listings", label: "Listings", Icon: Building2, badge: "listings" },
    { id: "programa", label: "Programa", Icon: Trophy, badge: "programa" },
    { id: "contenido", label: "Contenido", Icon: Star, badge: "contenido" },
  ] },
  { label: "Red", items: [{ id: "embajadores", label: "Embajadores", Icon: Users }] },
  { label: "Datos", items: [
    { id: "usuarios", label: "Usuarios", Icon: User },
    { id: "leads", label: "Leads", Icon: UserSearch },
    { id: "metricas", label: "Métricas", Icon: BarChart2 },
  ] },
  { label: "Sistema", items: [{ id: "seguridad", label: "Seguridad", Icon: ShieldAlert }] },
];

const SECTION_TITLE: Record<Section, string> = {
  bandeja: "Bandeja de aprobación",
  realtors: "Agentes inmobiliarios",
  listings: "Listings en revisión",
  programa: "Programa de agentes",
  contenido: "Contenido destacado",
  embajadores: "Embajadores & Afiliados",
  usuarios: "Usuarios",
  leads: "Leads",
  metricas: "Métricas",
  seguridad: "Seguridad",
};

// Candado de entrada (capa 2) DESACTIVADO temporalmente a pedido — el código vive
// en -lock.tsx. Reactivar = poner true, setear ADMIN_PANEL_PASSPHRASE en el entorno
// y verificar que el admin pueda pasar (ver `/admin/unlock`).
const CANDADO_ENABLED = false;

function Consola() {
  const navigate = useNavigate();
  const { unlocked, unlock, lock } = useConsolaUnlock();
  const [section, setSection] = useState<Section>("bandeja");

  // Gate de datos: una consulta decide si eres admin. 403 → fuera; 401 → login.
  const gate = useQuery<Dashboard>({
    queryKey: ["admin", "dashboard"],
    queryFn: () => apiFetch<Dashboard>(API_ENDPOINTS.adminDashboard),
    retry: false,
    enabled: !CANDADO_ENABLED || unlocked, // con candado off, carga directo
  });
  const kind = gate.error ? adminGateErrorKind(String((gate.error as Error).message)) : null;
  useEffect(() => {
    if (kind === "login") navigate({ to: "/login" });
    else if (kind === "forbidden") navigate({ to: "/" });
  }, [kind, navigate]);

  // Candado de entrada (capa 2): sin él no se renderiza ni se consulta nada.
  if (CANDADO_ENABLED && !unlocked) return <ConsolaLock onUnlocked={unlock} adminEmail={auth.get()?.email} />;

  if (gate.isLoading) return <div style={{ background: K.paper, minHeight: "100dvh" }} />;
  if (gate.error) {
    return (
      <div role="alert" style={{ background: K.paper, minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24 }}>
        <div style={{ maxWidth: 420, textAlign: "center", color: K.ink }}>
          <h1 className="text-lg font-bold" style={{ fontFamily: K.serif }}>
            {kind === "login" ? "Inicia sesión para continuar" : kind === "forbidden" ? "No autorizado" : "No se pudo cargar la consola"}
          </h1>
          <p className="mt-2 text-sm" style={{ color: K.muted }}>{kind === "other" ? String((gate.error as Error).message) : "Redirigiendo…"}</p>
          {kind === "other" && (
            <button onClick={() => gate.refetch()} className="mt-4 rounded-md border px-3 py-1.5 text-sm" style={{ borderColor: K.line }}>Reintentar</button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ background: K.paper, minHeight: "100dvh" }}>
      <Header onLock={lock} canLock={CANDADO_ENABLED} />
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 lg:flex-row">
        <Nav section={section} onSelect={setSection} />
        <main className="min-w-0 flex-1">
          <h2 className="mb-4 text-xl font-bold" style={{ color: K.ink, fontFamily: K.serif }}>{SECTION_TITLE[section]}</h2>
          {section === "bandeja" && <Bandeja onGoto={(s) => setSection(s as Section)} />}
          {section === "realtors" && <RealtorsTab />}
          {section === "listings" && <ListingsTab />}
          {section === "programa" && <ProgramaTab />}
          {section === "contenido" && <Contenido />}
          {section === "embajadores" && <EmbajadoresSection />}
          {section === "usuarios" && <UsuariosTab />}
          {section === "leads" && <LeadsTab />}
          {section === "metricas" && (
            <div className="space-y-6">
              {/* g12: tablero de negocio (zonas/MRR) + pipeline + colas, antes en panel-x9k2 */}
              <BandejaTab goTo={(t) => setSection(({ eventos: "contenido", negocios: "contenido", overview: "metricas" } as Record<string, Section>)[t] ?? (SECTION_TITLE[t as Section] ? (t as Section) : "bandeja"))} />
              <OverviewTab data={gate.data} />
            </div>
          )}
          {section === "seguridad" && <SeguridadTab />}
        </main>
      </div>
    </div>
  );
}

function Header({ onLock, canLock }: { onLock: () => void; canLock?: boolean }) {
  const email = auth.get()?.email;
  return (
    <header className="border-b" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: K.tealDeep, color: "#fff" }}>
            <ShieldCheck className="h-4 w-4" />
          </span>
          <div className="leading-tight">
            <div className="text-[10px] font-semibold uppercase tracking-[0.18em]" style={{ color: K.muted }}>Medellín Social</div>
            <div className="text-base font-bold" style={{ color: K.ink, fontFamily: K.serif }}>Consola</div>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {email && <span className="hidden text-xs sm:inline" style={{ color: K.muted }}>{email}</span>}
          {canLock && (
            <button onClick={onLock}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition"
              style={{ borderColor: K.line, color: K.ink }} title="Bloquear la consola">
              <Lock className="h-3.5 w-3.5" /> Bloquear
            </button>
          )}
        </div>
      </div>
    </header>
  );
}

function Nav({ section, onSelect }: { section: Section; onSelect: (s: Section) => void }) {
  const { counts, total } = usePendientes();
  const badgeValue = (b: NavItem["badge"]) => (b === "total" ? total : b ? counts[b] : 0);

  return (
    <nav className="flex gap-1 overflow-x-auto pb-1 lg:w-56 lg:shrink-0 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:pb-0">
      {GROUPS.map((group, gi) => (
        <Fragment key={gi}>
          {group.label && (
            <div className="hidden px-3 pb-1 pt-4 text-[10px] font-semibold uppercase tracking-[0.14em] lg:block" style={{ color: K.muted }}>
              {group.label}
            </div>
          )}
          {group.items.map(({ id, label, Icon, badge }) => {
            const active = section === id;
            const n = badge ? badgeValue(badge) : 0;
            return (
              <button key={id} onClick={() => onSelect(id)}
                className="group inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition"
                style={active ? { background: K.tealLight, color: K.tealDeep, fontWeight: 600 } : { color: K.muted, background: "transparent" }}>
                <Icon className="h-4 w-4" style={{ color: active ? K.tealDeep : K.muted }} />
                <span>{label}</span>
                {n > 0 && (
                  <span className="ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none"
                    style={active ? { background: K.tealDeep, color: "#fff" } : { background: K.coral, color: "#fff" }}>
                    {n}
                  </span>
                )}
              </button>
            );
          })}
        </Fragment>
      ))}
    </nav>
  );
}

// Contenido = eventos + negocios. «Por aprobar» es lo que la gente propone (se publica o se rechaza con motivo);
// «Eventos» y «Negocios» son lo que ya está publicado: se enciende, se apaga y se destaca con alcance.
function Contenido() {
  const [sub, setSub] = useState<"pendientes" | "eventos" | "negocios">("pendientes");
  const p = usePendientes();
  const tabs = [
    ["pendientes", "Por aprobar", Inbox, p.counts.contenido],
    ["eventos", "Eventos", Star, undefined],
    ["negocios", "Negocios", Store, undefined],
  ] as const;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {tabs.map(([id, label, Icon, n]) => (
          <button key={id} onClick={() => setSub(id)}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
            style={sub === id ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            <Icon className="h-3.5 w-3.5" /> {label}{n ? <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none" style={{ background: K.coral, color: "#fff" }}>{n}</span> : null}
          </button>
        ))}
      </div>
      {sub === "pendientes" && <ContenidoPendiente p={p} />}
      {sub === "eventos" && <EventosTab />}
      {sub === "negocios" && <NegociosTab />}
    </div>
  );
}

function ContenidoPendiente({ p }: { p: ReturnType<typeof usePendientes> }) {
  const eventos = p.eventos.data ?? [];
  const negocios = p.negocios.data ?? [];
  const lista = (titulo: string, ayuda: string, vacio: string, loading: boolean, nodos: ReactNode[]) => (
    <section className="space-y-2">
      <div>
        <h3 className="text-sm font-semibold" style={{ color: K.ink }}>{titulo} <span style={{ color: K.muted }}>({nodos.length})</span></h3>
        <p className="text-xs" style={{ color: K.muted }}>{ayuda}</p>
      </div>
      {loading ? <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>
        : nodos.length === 0 ? <p className="rounded-xl border px-4 py-4 text-sm" style={{ borderColor: K.line, color: K.muted, background: "#FFFFFF" }}>{vacio}</p>
        : <div className="space-y-3">{nodos}</div>}
    </section>
  );
  return (
    <div className="space-y-6">
      <AvisoCorreo />
      {lista("Eventos propuestos", "Un usuario los subió: no se ven en el sitio hasta que los publiques.", "No hay eventos esperando.",
        p.eventos.isLoading, eventos.map((e) => <EventoPendiente key={e.id} e={e} />))}
      {lista("Negocios propuestos", "Su dueño los subió: no salen en el mapa hasta que los publiques.", "No hay negocios esperando.",
        p.negocios.isLoading, negocios.map((n) => <NegocioPendiente key={n.id} n={n} />))}
    </div>
  );
}
