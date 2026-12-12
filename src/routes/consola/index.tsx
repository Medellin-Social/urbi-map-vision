import { seo } from "@/lib/seo";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { Fragment, useEffect, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Inbox, ShieldCheck, Building2, Trophy, Star, Store, Users, User, UserSearch,
  BarChart2, ShieldAlert, Lock, Sparkles, type IconProps,
} from "@/lib/icons";
import { SOCI_HABILITADO } from "@/components/asistente/SociChat";
import { AsistenteSection } from "./-asistente";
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

type Section = "bandeja" | "realtors" | "listings" | "programa" | "contenido" | "embajadores" | "usuarios" | "leads" | "metricas" | "seguridad" | "asistente";
type NavItem = { id: Section; label: string; Icon: ComponentType<IconProps>; badge?: "total" | keyof ReturnType<typeof usePendientes>["counts"] };
type NavGroup = { label?: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  { items: [{ id: "bandeja", label: "Bandeja", Icon: Inbox, badge: "total" }] },
  { label: "Operación", items: [
    { id: "realtors", label: "Agentes inmobiliarios", Icon: ShieldCheck, badge: "realtors" },
    { id: "listings", label: "Listings", Icon: Building2, badge: "listings" },
    { id: "programa", label: "Programa", Icon: Trophy },
    { id: "contenido", label: "Contenido", Icon: Star },
  ] },
  { label: "Red", items: [{ id: "embajadores", label: "Embajadores", Icon: Users }] },
  { label: "Datos", items: [
    { id: "usuarios", label: "Usuarios", Icon: User },
    { id: "leads", label: "Leads", Icon: UserSearch },
    { id: "metricas", label: "Métricas", Icon: BarChart2 },
  ] },
  { label: "Sistema", items: [
    { id: "seguridad", label: "Seguridad", Icon: ShieldAlert },
    // Asistente Soci (LLM local): solo mientras está habilitado.
    ...(SOCI_HABILITADO ? [{ id: "asistente" as const, label: "Asistente Soci", Icon: Sparkles }] : []),
  ] },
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
  asistente: "Asistente Soci",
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
          {section === "asistente" && <AsistenteSection />}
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

// Contenido destacado = eventos + negocios (destacar con alcance). La aprobación de
// propuestas nuevas vive en la Bandeja; aquí se gestiona qué se destaca y dónde.
function Contenido() {
  const [sub, setSub] = useState<"eventos" | "negocios">("eventos");
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {([["eventos", "Eventos", Star], ["negocios", "Negocios", Store]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setSub(id)}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
            style={sub === id ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {sub === "eventos" ? <EventosTab /> : <NegociosTab />}
    </div>
  );
}
