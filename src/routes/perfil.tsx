import { seo } from "@/lib/seo";
import { createFileRoute, Link, redirect, useNavigate, useRouterState } from "@tanstack/react-router";
import { rutaDeRetorno } from "@/hooks/useAuthSearch";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowLeft,
  Building2,
  Check,
  Heart,
  History,
  Search,
  Settings,
  Star,
  Trash2,
  TrendingUp,
  User as UserIcon,
} from "@/lib/icons";
import {
  auth,
  GOAL_LABEL,
  type Budget,
  type Goal,
  type PerfilBusqueda,
  type Risk,
  type UrbiUser,
} from "@/lib/auth";
import { useUpdateAuthPerfil } from "@/hooks/useAuth";
import { useTarget } from "@/contexts/TargetContext";
import { useT } from "@/lib/i18n";
import { useFavoritos, useHistorial } from "@/hooks/useUser";
import { formatCOP } from "@/lib/format";
import { getSearches, removeSearch, describeSearch, type SavedSearch } from "@/lib/searchHistory";
import { ResumenCuenta } from "@/components/perfil/ResumenCuenta";
import { CuentaTab, FavoritosTab, Field, SectionTitle, titleCaseEs } from "@/components/perfil/account-tabs";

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

type Tab = "resumen" | "cuenta" | "inmuebles" | "busqueda" | "inversor" | "favoritos" | "historial";

// `consumer`: concepto de persona-normal (intención de búsqueda / perfil
// inversionista). HOY oculto para todos (decisión usuario nov-2026). El flag
// queda para re-habilitar sin re-cablear: borrar el filtro de VISIBLE_TABS.
const TABS: { id: Tab; label: string; Icon: typeof UserIcon; consumer?: boolean }[] = [
  { id: "resumen", label: "Resumen", Icon: Star },
  { id: "cuenta", label: "Cuenta", Icon: UserIcon },
  { id: "inmuebles", label: "Tus inmuebles", Icon: Building2 },
  { id: "busqueda", label: "Perfil de búsqueda", Icon: Search, consumer: true },
  { id: "inversor", label: "Perfil inversor", Icon: TrendingUp, consumer: true },
  { id: "favoritos", label: "Favoritos", Icon: Heart },
  { id: "historial", label: "Historial", Icon: History },
];

const VISIBLE_TABS = TABS.filter((t) => !t.consumer);

function PerfilPage() {
  const navigate = useNavigate();
  // El menú enlaza a /perfil?tab=… también estando ya en /perfil: seguir la URL, no solo leerla al montar.
  const enUrl = useRouterState({ select: (s) => new URLSearchParams(s.location.searchStr).get("tab") });
  // Sesión y ?tab= se leen después de montar: el servidor no las conoce y leerlas en el
  // primer render rompía la hidratación (error 418 de React).
  const [tab, setTab] = useState<Tab>("resumen");
  const [user, setUser] = useState<UrbiUser | null>(null);

  useEffect(() => {
    const sync = () => setUser(auth.get());
    sync();
    window.addEventListener("medellin-social:user", sync);
    return () => window.removeEventListener("medellin-social:user", sync);
  }, []);

  useEffect(() => {
    // Sin ?tab= o con uno oculto/desconocido (?tab=inversor) → resumen.
    setTab(VISIBLE_TABS.find((x) => x.id === enUrl)?.id ?? "resumen");
  }, [enUrl]);

  if (!user) return null;

  return (
    <div className="perfil-light mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6">
        <Link
          to="/map"
          className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest text-muted-foreground transition hover:text-primary"
        >
          <ArrowLeft className="h-3 w-3" /> Volver al mapa
        </Link>

        <div className="mt-4 flex items-center gap-1.5 text-[#6E726E]">
          <Settings className="h-3 w-3" />
          <h1 className="text-[11px] font-bold uppercase tracking-[0.15em]">Mi cuenta</h1>
        </div>

        {/* El resumen ya abre con la credencial (nombre y foto): no repetir la cabecera. */}
        {tab !== "resumen" && <ProfileHeader user={user} />}

        <div className="mt-6 grid gap-6 md:grid-cols-[240px_1fr]">
          {/* Sidebar tabs */}
          <aside className="flex flex-row gap-2 overflow-x-auto md:flex-col md:overflow-visible">
            {VISIBLE_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  onClick={() => { setTab(t.id); void navigate({ to: "/perfil", search: { tab: t.id } as never, replace: true, resetScroll: false }); }}
                  className={`group flex items-center gap-2 whitespace-nowrap rounded-xl border px-3 py-2 text-sm transition ${
                    active
                      ? "border-[#0F8A4F]/50 border-l-[3px] border-l-[#0F8A4F] bg-[#E7F4EC] text-[#0A5C36] font-semibold"
                      : "border-transparent bg-transparent text-[#5B5F5C] hover:bg-[#F3F0E8] hover:text-[#111418]"
                  }`}
                >
                  <t.Icon className="h-4 w-4" />
                  {t.label}
                </button>
              );
            })}
          </aside>

          {/* Content */}
          <section className="rounded-2xl p-5 sm:p-6" style={{ background: '#FFFFFF', border: '0.5px solid #E5E0D5', boxShadow: '0 1px 3px rgba(26,18,8,0.05)' }}>
            <AnimatePresence mode="wait">
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.18 }}
              >
                {tab === "resumen" && <ResumenCuenta user={user} />}
                {tab === "cuenta" && <CuentaTab user={user} />}
                {tab === "inmuebles" && <InmueblesTab />}
                {tab === "busqueda" && <BusquedaTab user={user} />}
                {tab === "inversor" && <InversorTab user={user} />}
                {tab === "favoritos" && <FavoritosTab user={user} />}
                {tab === "historial" && <HistorialTab user={user} />}
              </motion.div>
            </AnimatePresence>
          </section>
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
  // Badge de perfil de búsqueda oculto (tab deshabilitado para todos, nov-2026).
  const perfilInfo = null as (typeof BUSQUEDA_OPTIONS)[number] | null;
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
            {perfilInfo && (
              <div className="mt-1 text-[11px] font-medium text-[#0F8A4F]">
                {perfilInfo.icon} {perfilInfo.title}
              </div>
            )}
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

/* ---------------- Búsqueda ---------------- */

const BUSQUEDA_OPTIONS: { value: PerfilBusqueda; icon: string; title: string; hint: string }[] = [
  { value: "comprador", icon: "🏠", title: "Comprar o arrendar", hint: "Busco una propiedad para vivir en el Valle de Aburrá" },
  { value: "inversor", icon: "📈", title: "Invertir en finca raíz", hint: "Analizo rentabilidad, yields y oportunidades" },
  { value: "vendedor", icon: "🏡", title: "Vender mi propiedad", hint: "Quiero publicar y conectar con compradores" },
  { value: "agente", icon: "🤝", title: "Soy agente inmobiliario", hint: "Uso las herramientas profesionales del MLS" },
];

const PERFIL_TO_TARGET: Record<PerfilBusqueda, "buyer" | "investor" | "seller" | null> = {
  comprador: "buyer",
  inversor: "investor",
  vendedor: "seller",
  agente: null,
};

function BusquedaTab({ user }: { user: UrbiUser }) {
  const [selected, setSelected] = useState<PerfilBusqueda | null>(
    (user.perfilBusqueda as PerfilBusqueda) ?? null
  );
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<"ok" | "err" | null>(null);
  const updatePerfil = useUpdateAuthPerfil();
  const { setTarget } = useTarget();

  async function save(perfil: PerfilBusqueda) {
    setSelected(perfil);
    setSaving(true);
    try {
      await updatePerfil.mutateAsync({ perfil_busqueda: perfil });
      auth.patch({ perfilBusqueda: perfil });
      const target = PERFIL_TO_TARGET[perfil];
      if (target) setTarget(target as never);
      setToast("ok");
    } catch {
      setToast("err");
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 3000);
    }
  }

  return (
    <div className="space-y-5">
      <SectionTitle
        title="¿Qué estás buscando?"
        hint="Personalizamos el mapa y las recomendaciones según tu perfil."
      />

      <div className="space-y-2.5">
        {BUSQUEDA_OPTIONS.map((o) => {
          const active = selected === o.value;
          return (
            <button
              key={o.value}
              onClick={() => !saving && save(o.value)}
              disabled={saving}
              className="flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition disabled:opacity-60"
              style={{
                background: "#FFFFFF",
                borderColor: active ? "#0F8A4F" : "#E5E0D5",
                boxShadow: active ? "0 0 0 1px #0F8A4F" : "none",
              }}
            >
              <span className="mt-0.5 text-xl leading-none">{o.icon}</span>
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#111418]">{o.title}</span>
                  {active && <Check className="h-4 w-4 text-[#0F8A4F]" />}
                </div>
                <p className="mt-0.5 text-xs text-[#5B5F5C]">{o.hint}</p>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3 pt-1">
        {toast === "ok" && (
          <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="text-xs text-success">
            ✅ Perfil actualizado
          </motion.span>
        )}
        {toast === "err" && (
          <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="text-xs text-danger">
            ❌ Error al guardar. Intenta de nuevo.
          </motion.span>
        )}
      </div>
    </div>
  );
}

/* ---------------- Inversor ---------------- */

function InversorTab({ user }: { user: UrbiUser }) {
  const [budget, setBudget] = useState<Budget | undefined>(user.budget);
  const [goal, setGoal] = useState<Goal | undefined>(user.goal);
  const [risk, setRisk] = useState<Risk | undefined>(user.risk);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<"ok" | "err" | null>(null);

  async function save() {
    setSaving(true);
    try {
      await apiFetch(API_ENDPOINTS.perfil, {
        method: "PUT",
        body: JSON.stringify({
          objetivo: goal ?? null,
          perfil_riesgo: risk ?? null,
          presupuesto: budget ?? null,
        }),
      });
      auth.patch({ budget, goal, risk });
      window.dispatchEvent(new CustomEvent("perfil-updated", { detail: auth.get() }));
      setDirty(false);
      setToast("ok");
    } catch {
      setToast("err");
    } finally {
      setSaving(false);
      setTimeout(() => setToast(null), 3000);
    }
  }

  return (
    <div className="space-y-6">
      <SectionTitle title="Perfil inversor" hint="Editamos tus filtros y recomendaciones del mapa." />

      <Field label="Presupuesto">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(["<200", "200-500", "500-1000", ">1000"] as Budget[]).map((b) => (
            <Pill key={b} active={budget === b} onClick={() => { setBudget(b); setDirty(true); }}>
              {b === "<200" ? "< $200M" : b === "200-500" ? "$200–500M" : b === "500-1000" ? "$500M–1.000M" : "> $1.000M"}
            </Pill>
          ))}
        </div>
      </Field>

      <Field label="Objetivo">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {(Object.keys(GOAL_LABEL) as Goal[]).filter((g) => g !== "valorizacion").map((g) => (
            <Pill key={g} active={goal === g} onClick={() => { setGoal(g as Goal); setDirty(true); }}>{GOAL_LABEL[g]}</Pill>
          ))}
        </div>
      </Field>

      <Field label="Perfil de riesgo">
        <div className="grid grid-cols-3 gap-2">
          {(["conservador", "moderado", "agresivo"] as Risk[]).map((r) => (
            <Pill key={r} active={risk === r} onClick={() => { setRisk(r); setDirty(true); }}>
              <span className="capitalize">{r}</span>
            </Pill>
          ))}
        </div>
      </Field>

      <div className="flex flex-wrap items-center gap-3">
        {dirty && (
          <button
            onClick={save}
            disabled={saving}
            className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90 glow-cyan disabled:opacity-50"
          >
            {saving ? "Guardando…" : "Guardar cambios"}
          </button>
        )}
        {toast === "ok" && (
          <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="text-xs text-success">
            ✅ Perfil actualizado
          </motion.span>
        )}
        {toast === "err" && (
          <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="text-xs text-danger">
            ❌ Error al guardar. Intenta de nuevo.
          </motion.span>
        )}
      </div>
    </div>
  );
}

/* ---------------- Tus inmuebles (propiedades publicadas por el usuario) ---------------- */

type MisListing = {
  id: string;
  map_id: number | null;
  tipo_operacion: string | null;
  tipo_inmueble: string | null;
  precio_cop: number | null;
  area_m2: number | null;
  habitaciones: number | null;
  estado: string | null;
  verificado: boolean | null;
  destacado: boolean | null;
  fotos: string[];
  barrio: string | null;
  municipio: string | null;
  vistas_total: number | null;
  vistas_30d: number | null;
  favoritos: number | null;
};

const ESTADO_BADGE: Record<string, { label: string; bg: string; color: string }> = {
  borrador:    { label: "Borrador",    bg: "#F3F0E8", color: "#6E726E" },
  en_revision: { label: "En revisión", bg: "#FFF4D6", color: "#8A6D1D" },
  publicado:   { label: "Publicado",   bg: "#E7F4EC", color: "#0A5C36" },
  activo:      { label: "Activo",       bg: "#E7F4EC", color: "#0A5C36" },
  pausado:     { label: "Pausado",      bg: "#F3F0E8", color: "#6E726E" },
  rechazado:   { label: "Rechazado",    bg: "#FCE8EA", color: "#8B2A10" },
};

function InmueblesTab() {
  const { data: listings = [], isLoading, isError } = useQuery<MisListing[]>({
    queryKey: ["mis-listings"],
    queryFn: () => apiFetch<MisListing[]>(API_ENDPOINTS.listingsPropiosMis),
    staleTime: 60_000,
  });

  return (
    <div className="space-y-5">
      <SectionTitle title="Tus inmuebles" hint="Las propiedades que publicaste en Medellín Social." />
      {isLoading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : isError ? (
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">Error al cargar. Verifica tu conexión.</div>
      ) : listings.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E5E0D5] p-8 text-center">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-[#E7F4EC] text-[#0F8A4F]"><Building2 className="h-6 w-6" /></div>
          <p className="text-sm font-semibold text-[#111418]">Aún no has publicado inmuebles</p>
          <p className="mx-auto mt-1 max-w-xs text-xs text-[#6E726E]">Publica tu propiedad gratis y aparecerá en el mapa de Medellín Social frente a miles de compradores.</p>
          <a href="/publicar" className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0F8A4F] px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90">
            Publicar una propiedad →
          </a>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {listings.map((l) => {
            const est = l.estado ? ESTADO_BADGE[l.estado] : null;
            return (
              <div key={l.id} className="overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-[#111418]/5">
                <div className="relative h-36 overflow-hidden bg-[#E7F4EC]">
                  {l.fotos?.[0] ? (
                    <img src={l.fotos[0]} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-[#0F8A4F]/40"><Building2 className="h-8 w-8" /></div>
                  )}
                  {est && (
                    <span className="absolute left-2 top-2 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: est.bg, color: est.color }}>
                      {est.label}
                    </span>
                  )}
                  {l.verificado && (
                    <span className="absolute right-2 top-2 rounded px-2 py-0.5 text-[10px] font-bold text-white" style={{ background: "#0A5C36" }}>✓ Documentos verificados</span>
                  )}
                </div>
                <div className="p-3.5">
                  <div className="font-display text-lg font-bold text-[#111418]">{l.precio_cop != null ? formatCOP(l.precio_cop) : "—"}</div>
                  <div className="mt-0.5 text-[12px] text-[#5B5F5C]">
                    {[l.tipo_inmueble && titleCaseEs(l.tipo_inmueble), l.habitaciones != null && `${l.habitaciones} hab`, l.area_m2 != null && `${Math.round(l.area_m2)} m²`].filter(Boolean).join(" · ") || "—"}
                  </div>
                  {(l.barrio || l.municipio) && (
                    <div className="mt-1 truncate text-[11px] text-[#6E726E]">{[l.barrio && titleCaseEs(l.barrio), l.municipio && titleCaseEs(l.municipio)].filter(Boolean).join(", ")}</div>
                  )}
                  <div className="mt-3 flex items-center gap-4 border-t border-[#F3F0E8] pt-2.5 text-[11px] text-[#5B5F5C]">
                    <span><strong className="text-[#111418]">{l.vistas_30d ?? 0}</strong> vistas (30d)</span>
                    <span><strong className="text-[#111418]">{l.favoritos ?? 0}</strong> guardados</span>
                  </div>
                  {/* Solo publicados están en el mapa; abre el drawer (info) + resalta el pin. */}
                  {l.estado === "publicado" && l.map_id != null && (
                    <a href={`/map?listing=${l.map_id}`}
                      className="mt-3 block rounded-lg border border-[#E5E0D5] py-2 text-center text-[11px] font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]">
                      Ver en el mapa →
                    </a>
                  )}
                </div>
              </div>
            );
          })}
          <a href="/publicar" className="grid place-items-center rounded-2xl border border-dashed border-[#0F8A4F]/40 p-6 text-center text-sm font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]">
            + Publicar otra propiedad
          </a>
        </div>
      )}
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
      <SavedSearches />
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
          Sin actividad reciente.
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
