import { llamarA } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { createFileRoute, redirect, Link, useNavigate } from "@tanstack/react-router";
import { rutaDeRetorno } from "@/hooks/useAuthSearch";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import {
  ArrowLeft, Lock, Plus, X, ChevronDown, ChevronUp,
  MapPin, Clock, Trash2, Home, Building2, BarChart2,
} from "@/lib/icons";
import { MapNavbar } from "@/components/MapNavbar";
import { formatCOP, formatPct, yieldColor } from "@/lib/format";
import { useBarriosRaw, useCompararRaw } from "@/hooks/useBarrios";
import { barrioToNeighborhood } from "@/lib/adapters";
import { auth } from "@/lib/auth";
import { useIsPro, useIsAgente } from "@/components/LockedField";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useComparadorStore } from "@/hooks/useComparadorStore";
import type { ApiBarrio } from "@/lib/adapters";
import type { ApiListing } from "@/lib/adapters";
import { toast } from "sonner";

// ─── Route ────────────────────────────────────────────────────────────────────

const searchSchema = z.object({
  tab: z.enum(["barrios", "inmuebles"]).optional(),
  listings: z.string().optional(), // comma-separated IDs
});

export const Route = createFileRoute("/comparador")({
  head: () => seo({ title: "Comparador · Medellin Social", description: "Compara barrios o inmuebles específicos lado a lado.", path: "/comparador" }),
  validateSearch: searchSchema,
  beforeLoad: ({ location }) => {
    if (typeof window === "undefined") return;
    const raw = localStorage.getItem("medellin-social.user");
    if (!raw) {
      localStorage.setItem("registro_origen", "mls");
      throw redirect({ to: "/login", search: { redirect: rutaDeRetorno(location.pathname, location.searchStr) } as never });
    }
    const u = JSON.parse(raw);
    // El comparador vive ahora DENTRO del centro de agente (tab), no como página suelta.
    if (u.plan === "agente" || u.esAgente === true) {
      throw redirect({ href: "/realtor/dashboard?tab=comparador" });
    }
    // Herramienta del centro de agente: el comprador vuelve al mapa, no a precios de agente (G10/B2).
    throw redirect({ to: "/map" });
  },
  component: ComparadorPage,
});

// ─── Colors ────────────────────────────────────────────────────────────────────

const COLORS = ["#0F8A4F", "#8A6A00", "#5B5F5C", "#1F5BC6", "#CE1126"];

function getPaperScoreColor(score: number): string {
  if (score >= 60) return "#0F8A4F";
  if (score >= 40) return "#8A6A00";
  return "#CE1126";
}

function scoreToCategory(score: number): string {
  if (score >= 80) return "EXCELENTE";
  if (score >= 60) return "BUENO";
  if (score >= 40) return "MODERADO";
  if (score >= 20) return "BAJO";
  return "MUY BAJO";
}

function getProfileScore(b: ApiBarrio, goal?: string): { score: number | null; cat: string | null } {
  if (goal === "airbnb") return { score: b.scores.corto, cat: b.scores.cat_corto };
  if (goal === "renta-larga") return { score: b.scores.largo, cat: b.scores.cat_largo };
  return { score: b.scores.mediano, cat: b.scores.cat_mediano };
}

function goalToScoreLabel(goal?: string): string {
  if (goal === "airbnb") return "Score Airbnb";
  if (goal === "renta-larga") return "Score Arriendo largo";
  return "Score Renta media";
}


const INVERSION_FILTROS = [
  { id: null, label: "Todos" },
  { id: "airbnb", label: "Airbnb" },
  { id: "nomadas", label: "Nómadas" },
  { id: "renta-larga", label: "Renta larga" },
  { id: "compra", label: "Compra" },
] as const;

type InversionFiltro = (typeof INVERSION_FILTROS)[number]["id"];

const BAR_METRICS: {
  key: string;
  label: string;
  dir: "↑" | "↓";
  getValue: (b: ApiBarrio) => number | null;
  fmt: (v: number) => string;
}[] = [
  { key: "yield", label: "Yield bruto", dir: "↑", getValue: (b) => b.mercado.yield_bruto_pct, fmt: (v) => `${v.toFixed(1)}%` },
  { key: "seguridad", label: "Seguridad", dir: "↑", getValue: (b) => b.seguridad.score, fmt: (v) => `${v}/100` },
  { key: "nomada", label: "Demanda de zona", dir: "↑", getValue: (b) => b.conectividad.indice_nomada, fmt: (v) => v.toFixed(1) },
  { key: "liquidez", label: "Liquidez", dir: "↑", getValue: (b) => b.liquidez.score, fmt: (v) => `${v}/100` },
  { key: "precio_m2", label: "Precio m²", dir: "↓", getValue: (b) => b.mercado.precio_m2_cop, fmt: (v) => formatCOP(v) },
];

// ─── Historial section ─────────────────────────────────────────────────────────

type HistorialItem = {
  id: number;
  tipo: "barrios" | "listings";
  items: number[];
  filtro_inversion?: string | null;
  nombre?: string | null;
  fecha_creacion: string;
};

function timeAgo(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return "hace un momento";
  if (diff < 3600) return `hace ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `hace ${Math.floor(diff / 3600)} h`;
  if (diff < 604800) return `hace ${Math.floor(diff / 86400)} días`;
  return `hace ${Math.floor(diff / 604800)} semanas`;
}

function HistorialSection({
  onLoadBarrios,
  onLoadListings,
}: {
  onLoadBarrios: (ids: number[], filtro: string | null) => void;
  onLoadListings: (ids: number[]) => void;
}) {
  const isPro = useIsPro();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);

  const { data: items = [], isLoading } = useQuery<HistorialItem[]>({
    queryKey: ["comparador-historial"],
    queryFn: () => apiFetch(API_ENDPOINTS.comparadorHistorial),
    enabled: isPro && open,
    staleTime: 30_000,
  });

  const deleteMut = useMutation({
    mutationFn: (id: number) =>
      apiFetch(API_ENDPOINTS.comparadorHistorialItem(id), { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["comparador-historial"] }),
    onError: () => toast.error("No se pudo eliminar la comparación"),
  });

  if (!isPro) return null;

  return (
    <div
      className="mt-8 rounded-2xl border"
      style={{ background: "#FAF8F3", borderColor: "#E5E0D5" }}
    >
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-5 py-4"
      >
        <span className="text-sm font-semibold text-[#111418]">
          Mis comparaciones guardadas
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-[#5B5F5C]" /> : <ChevronDown className="h-4 w-4 text-[#5B5F5C]" />}
      </button>

      {open && (
        <div className="border-t px-5 pb-4" style={{ borderColor: "#E5E0D5" }}>
          {isLoading && (
            <p className="py-4 text-center text-xs text-[#6E726E]">Cargando historial…</p>
          )}
          {!isLoading && items.length === 0 && (
            <p className="py-4 text-center text-xs text-[#6E726E]">
              Aún no tienes comparaciones guardadas.
            </p>
          )}
          <div className="mt-3 divide-y" style={{ borderColor: "#E5E0D5" }}>
            {items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#111418]">
                    {item.tipo === "barrios"
                      ? <Building2 className="h-3.5 w-3.5 shrink-0 text-[#0F8A4F]" />
                      : <Home className="h-3.5 w-3.5 shrink-0 text-[#CE1126]" />
                    }
                    <span className="truncate">
                      {item.nombre ?? (item.tipo === "barrios" ? `${item.items.length} barrios` : `${item.items.length} inmuebles`)}
                      {item.filtro_inversion && (
                        <span className="ml-1 text-[10px] text-[#6E726E]">· {item.filtro_inversion}</span>
                      )}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#6E726E]">
                    <Clock className="h-3 w-3" />
                    {timeAgo(item.fecha_creacion)}
                  </div>
                </div>
                <div className="ml-3 flex items-center gap-2">
                  <button
                    onClick={() => {
                      if (item.tipo === "barrios") {
                        onLoadBarrios(item.items, item.filtro_inversion ?? null);
                      } else {
                        onLoadListings(item.items);
                      }
                      setOpen(false);
                    }}
                    className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]"
                    style={{ border: "0.5px solid #0F8A4F" }}
                  >
                    Ver →
                  </button>
                  <button
                    onClick={() => deleteMut.mutate(item.id)}
                    className="rounded-lg p-1.5 text-[#6E726E] transition hover:text-[#CE1126]"
                    title="Eliminar"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── TAB BARRIOS ─────────────────────────────────────────────────────────────

function TabBarrios({
  forcedIds,
  forcedFiltro,
}: {
  forcedIds?: number[];
  forcedFiltro?: string | null;
}) {
  const { data: barriosRaw = [], isPlaceholderData } = useBarriosRaw();
  const barrios = useMemo(() => barriosRaw.map(barrioToNeighborhood), [barriosRaw]);
  const [ids, setIds] = useState<number[]>(forcedIds ?? []);
  const [filtroInversion, setFiltroInversion] = useState<InversionFiltro>(
    (forcedFiltro as InversionFiltro) ?? null
  );
  const [nombre, setNombre] = useState("");
  const qc = useQueryClient();

  const saveMut = useMutation({
    mutationFn: (data: { tipo: string; items: number[]; filtro_inversion?: string | null; nombre?: string }) =>
      apiFetch(API_ENDPOINTS.comparadorHistorial, {
        method: "POST",
        body: JSON.stringify(data),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["comparador-historial"] });
      toast.success("Comparación guardada");
    },
    onError: () => toast.error("No se pudo guardar la comparación"),
  });

  useEffect(() => {
    if (forcedIds && forcedIds.length > 0) setIds(forcedIds);
  }, [forcedIds?.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isPlaceholderData || barrios.length < 2) return;
    const realIds = new Set(barrios.map((b) => b.id));
    setIds((prev) => {
      if (prev.length > 0) {
        const valid = prev.filter((id) => realIds.has(id));
        if (valid.length === 0) return [barrios[0].id, barrios[1].id];
        if (valid.length === 1) return [valid[0], barrios.find((b) => !valid.includes(b.id))!.id];
        return valid;
      }
      return [barrios[0].id, barrios[1].id];
    });
  }, [barrios, isPlaceholderData]);

  const goalForScore = filtroInversion === "airbnb" ? "airbnb"
    : filtroInversion === "renta-larga" ? "renta-larga"
    : filtroInversion === "nomadas" ? "airbnb"
    : undefined;

  const { data: rawItems = [], isLoading, isError } = useCompararRaw(ids);
  const items = useMemo(
    () => ids.map((id) => rawItems.find((b) => b.barrio_id === id)).filter(Boolean) as ApiBarrio[],
    [ids, rawItems]
  );

  const userGoal = useMemo(() => goalForScore ?? auth.get()?.goal, [goalForScore]);

  return (
    <>
      {/* Filtro tipo de inversión */}
      <div className="mt-4 flex flex-wrap gap-2">
        {INVERSION_FILTROS.map((f) => (
          <button
            key={String(f.id)}
            onClick={() => setFiltroInversion(f.id)}
            className="rounded-lg px-3 py-1.5 text-xs font-medium transition"
            style={filtroInversion === f.id
              ? { background: "#0F8A4F", color: "#FFFFFF" }
              : { background: "#F3F0E8", color: "#5B5F5C", border: "0.5px solid #E5E0D5" }
            }
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Selectores */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {ids.map((id, i) => (
          <div
            key={i}
            className="flex items-center gap-1 rounded-md border px-2 py-1"
            style={{ borderColor: COLORS[i], background: `${COLORS[i]}18` }}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: COLORS[i] }} />
            <select
              value={id}
              onChange={(e) =>
                setIds((prev) => prev.map((v, idx) => (idx === i ? Number(e.target.value) : v)))
              }
              className="bg-transparent text-sm outline-none"
              style={{ color: "#111418" }}
            >
              {barrios.map((n) => (
                <option key={n.id} value={n.id} className="bg-surface" style={{ color: "#111418" }}>
                  {titleCase(n.nombre)}
                </option>
              ))}
            </select>
            {ids.length > 1 && (
              <button
                onClick={() => setIds((prev) => prev.filter((_, idx) => idx !== i))}
                aria-label="Quitar"
                className="text-muted-foreground hover:text-danger"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
        <button
          onClick={() => {
            const next = barrios.find((n) => !ids.includes(n.id));
            if (next) setIds([...ids, next.id]);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-dashed px-3 py-1 text-xs font-medium transition hover:bg-accent/10"
          style={{ borderColor: "#0A5C36", color: "#0A5C36" }}
        >
          <Plus className="h-3 w-3" /> Añadir barrio
        </button>

        {/* Guardar comparación */}
        {items.length >= 2 && (
          <>
            <input
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Nombre (opcional)"
              className="rounded-md px-2 py-1 text-xs outline-none"
              style={{ border: "0.5px solid #E5E0D5", color: "#111418", background: "#FFFFFF", width: 140 }}
            />
            <button
              onClick={() => {
                saveMut.mutate({
                  tipo: "barrios",
                  items: ids,
                  filtro_inversion: filtroInversion,
                  nombre: nombre.trim() || undefined,
                });
                setNombre("");
              }}
              disabled={saveMut.isPending}
              className="inline-flex items-center gap-1 rounded-md px-3 py-1 text-xs font-medium text-white transition hover:opacity-90"
              style={{ background: "#0F8A4F" }}
            >
              Guardar
            </button>
          </>
        )}
      </div>

      {isLoading && (
        <div className="mt-12 text-center text-sm text-muted-foreground">Cargando datos...</div>
      )}
      {isError && (
        <div className="mt-12 rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">
          No pudimos cargar los datos.
        </div>
      )}

      {!isLoading && !isError && items.length > 0 && (
        <div className="mt-8 grid gap-6 lg:grid-cols-5">
          <div className="rounded-2xl border border-border bg-surface/60 p-4 lg:col-span-3">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr
                    className="text-left text-[10px] uppercase tracking-widest"
                    style={{ background: "#0A5C36", color: "#FFFFFF" }}
                  >
                    <th className="rounded-tl-lg py-2 px-2 font-medium">Métrica</th>
                    {items.map((b) => (
                      <th key={b.barrio_id} className="py-2 pl-3 font-medium opacity-80">
                        {titleCase(b.nombre ?? "")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  <SectionLabel label={goalToScoreLabel(userGoal)} colSpan={items.length + 1} />
                  <tr className="bg-primary/5">
                    <td className="py-2.5 text-xs font-semibold text-primary">Tu perfil</td>
                    {items.map((b) => {
                      const { score, cat } = getProfileScore(b, userGoal);
                      return (
                        <td key={b.barrio_id} className="py-2.5 pl-3">
                          {userGoal === "airbnb" ? fmtCorto(b) : fmtScore(score, cat)}
                        </td>
                      );
                    })}
                  </tr>
                  <SectionLabel label="TODOS LOS SCORES" colSpan={items.length + 1} />
                  <Row label="Corto plazo" items={items} render={(b) => fmtCorto(b)} />
                  <Row label="Mediano plazo" items={items} render={(b) => fmtScore(b.scores.mediano, b.scores.cat_mediano)} />
                  <Row label="Largo plazo" items={items} render={(b) => fmtScore(b.scores.largo, b.scores.cat_largo)} />
                  <SectionLabel label="MERCADO" colSpan={items.length + 1} />
                  <Row
                    label="Yield bruto"
                    items={items}
                    render={(b) => (
                      <span style={{ color: yieldColor(b.mercado.yield_bruto_pct ?? 0) }}>
                        {b.mercado.yield_bruto_pct != null ? formatPct(b.mercado.yield_bruto_pct) : "N/D"}
                      </span>
                    )}
                  />
                  <Row label="Precio m²" items={items} render={(b) => b.mercado.precio_m2_cop != null ? formatCOP(b.mercado.precio_m2_cop) : "N/D"} />
                  <Row label="Arriendo prom." items={items} render={(b) => b.mercado.arriendo_p50_cop != null ? `${formatCOP(b.mercado.arriendo_p50_cop)}/mes` : "N/D"} />
                  <Row label="Años recupero" items={items} render={(b) => b.mercado.anos_recupero != null ? `${b.mercado.anos_recupero.toFixed(1)} años` : "N/D"} />
                  <SectionLabel label="SEGURIDAD" colSpan={items.length + 1} />
                  <Row label="Score seguridad" items={items} render={(b) => fmtScore(b.seguridad.score, b.seguridad.categoria)} />
                  <Row label="Zona turística" items={items} render={(b) => b.seguridad.zona_turistica == null ? "N/D" : b.seguridad.zona_turistica ? "Sí" : "No"} />
                  <SectionLabel label="CONECTIVIDAD" colSpan={items.length + 1} />
                  <Row label="Dist. metro" items={items} render={(b) => b.conectividad.dist_metro_km != null ? `${b.conectividad.dist_metro_km.toFixed(1)} km` : "N/D"} />
                  <Row label="Demanda de zona" items={items} render={(b) => b.conectividad.indice_nomada != null ? b.conectividad.indice_nomada.toFixed(1) : "N/D"} />
                  <Row label="Cafés (500m)" items={items} render={(b) => b.conectividad.n_cafes_500m != null ? String(b.conectividad.n_cafes_500m) : "N/D"} />
                  <SectionLabel label="LIQUIDEZ" colSpan={items.length + 1} />
                  <Row label="Score liquidez" items={items} render={(b) => fmtScore(b.liquidez.score, b.liquidez.categoria)} />
                  <Row label="Tiempo venta est." items={items} render={(b) => b.liquidez.tiempo_estimado_venta ?? "N/D"} />
                </tbody>
              </table>
            </div>
          </div>
          <BarComparison items={items} />
        </div>
      )}
    </>
  );
}

// ─── TAB INMUEBLES ────────────────────────────────────────────────────────────

export type ComparadorListing = ApiListing & {
  yield_estimado?: number | null;
  arriendo_p50_barrio?: number | null;
  yield_bruto_pct?: number | null;
  score_corto?: number | null;
  seguridad_score?: number | null;
  var_anual_pct?: number | null;
  indice_nomada?: number | null;
  precio_m2_p25?: number | null;
  precio_m2_p75?: number | null;
  // Ficha + contexto que el realtor usa para explicarle al cliente (batch /comparador/listings).
  parqueaderos?: number | null;
  piso?: number | null;
  antiguedad?: string | null;
  amenidades?: string[] | null;
  dist_metro_km?: number | null;
  tiempo_estimado_venta?: string | null;
  apto_renta_corta?: boolean | null;
  precio_max_hist?: number | null;
  fecha_ultimo_cambio_precio?: string | null;
  n_rebajas?: number | null;
  link_status?: string | null;
  n_duplicados?: number | null;
  precio_variable?: boolean | null;
  precio_min_cluster?: number | null;
  precio_max_cluster?: number | null;
  directo_dueno?: boolean | null;
  agente_nombre?: string | null;
  agente_telefono?: string | null;
  valor_comps?: number | null;
  valor_comps_p25?: number | null;
  valor_comps_p75?: number | null;
  n_comps?: number | null;
  comps_nivel?: "barrio" | "comuna" | null;
  avaluo_m2_catastro?: number | null;
  avaluo_catastral?: number | null;
  predial_anual?: number | null;
  favoritos_count?: number | null;
  vistas?: number | null;
  dist_colegio_km?: number | null;
  dist_parque_km?: number | null;
  dist_super_km?: number | null;
  dist_mall_km?: number | null;
  nivel_trafico?: string | null;
  categoria_verde?: string | null;
  airbnb_ocupacion_pct?: number | null;
  airbnb_ingresos_anuales?: number | null;
  requisitos?: string[] | null;
  servicios_incluidos?: string[] | null;
  disponible_desde?: string | null;
  deposito_meses?: number | null;
  precio_negociable?: boolean | null;
  acepta_credito?: boolean | null;
  acepta_permuta?: boolean | null;
  comision_pct?: number | null;
  mascotas?: boolean | null;
  administracion?: number | null;
};

// Supuestos del crédito = los mismos del simulador (api/routers/calculadora.py).
const CREDITO = { inicialPct: 30, tasaAnualPct: 13, anos: 15 };
function cuotaCredito(l: ComparadorListing): number | null {
  if (l.tipo_operacion !== "venta" || !l.precio_cop) return null;
  const monto = l.precio_cop * (1 - CREDITO.inicialPct / 100);
  const i = CREDITO.tasaAnualPct / 100 / 12;
  const n = CREDITO.anos * 12;
  return (monto * i) / (1 - (1 + i) ** -n);
}

const FUENTES: Record<string, string> = {
  metrocuadrado: "Metrocuadrado", fincaraiz: "Fincaraíz", habi: "Habi", casadolcecasa: "Casa Dolce Casa",
  medellinliving: "Medellín Living", airbnb_mensual: "Airbnb (mensual)", booking_mensual: "Booking (mensual)", flatio: "Flatio",
};
/** Con quién se habla para mostrarlo. */
function quienLoTiene(l: ComparadorListing): { txt: string; sub?: string } {
  if (l.fuente === "propio") {
    if (l.directo_dueno) return { txt: "Directo con el dueño" };
    if (l.agente_nombre) return { txt: l.agente_nombre, sub: "Realtor en la plataforma" };
    return { txt: "Publicado en la plataforma" };
  }
  return { txt: FUENTES[l.fuente ?? ""] ?? (l.fuente ?? "Portal"), sub: "Anuncio de portal" };
}

const LINK_CAIDO = new Set(["gone", "pending_review", "error"]);

const REQUISITOS: Record<string, string> = { codeudor: "Codeudor", fiador: "Fiador", seguro: "Póliza de arriendo", deposito: "Depósito" };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
const siNo = (v: boolean | null | undefined) =>
  v == null ? <span style={{ color: "#8A8F8B" }}>No dice</span>
  : v ? <span style={{ color: "#0A5C36", fontWeight: 600 }}>Sí</span> : <span>No</span>;

// Amenidades que deciden una visita (los portales escriben cada una de mil formas).
const AMENIDADES_CLAVE: { label: string; re: RegExp }[] = [
  { label: "Ascensor", re: /ascensor/i },
  { label: "Portería / vigilancia", re: /porter|vigilancia|seguridad 24|recepci/i },
  { label: "Conjunto cerrado", re: /conjunto cerrado|unidad cerrada/i },
  { label: "Piscina", re: /piscina/i },
  { label: "Gimnasio", re: /gimnasio|\bgym\b/i },
  { label: "Balcón o terraza", re: /balc|terraza/i },
  { label: "Parqueadero de visitantes", re: /visitantes/i },
  { label: "Zona de niños", re: /infantil|niños|juegos/i },
  { label: "Mascotas", re: /mascota/i },
];

const tieneAmenidad = (l: ComparadorListing, re: RegExp) =>
  (l.amenidades ?? []).some((a) => re.test(a));

/** "Entre 0 y 5 años" pasa tal cual; "4" (propios/habi) → "4 años". */
function fmtAntiguedad(a: string | null | undefined): string | null {
  if (!a) return null;
  const t = a.trim();
  if (/^\d+$/.test(t)) return t === "0" ? "Nuevo" : `${t} año${t === "1" ? "" : "s"}`;
  return t;
}

/** Rebaja acumulada (%) del precio actual vs el más alto que tuvo publicado. */
function rebajaPct(l: ComparadorListing): number | null {
  if (!l.precio_max_hist || !l.precio_cop || l.precio_cop >= l.precio_max_hist) return null;
  return ((l.precio_max_hist - l.precio_cop) / l.precio_max_hist) * 100;
}

/** Valor típico del inmueble si costara lo que cuesta el m² mediano del barrio (solo venta). */
function valorTipico(l: ComparadorListing): number | null {
  if (l.tipo_operacion !== "venta" || !l.precio_m2_mediana_barrio || !l.area_m2) return null;
  return l.precio_m2_mediana_barrio * l.area_m2;
}

const kmTxt = (v: number) => (v < 1 ? `${Math.round(v * 1000)} m` : `${v.toFixed(1)} km`);

/** Ventajas únicas de cada inmueble — el argumento que el realtor le da al cliente. */
function puntosFuertes(ls: ComparadorListing[]): string[][] {
  const out: string[][] = ls.map(() => []);
  const ganar = (label: string, vals: (number | null | undefined)[], menor: boolean) => {
    const def = vals.filter((v): v is number => v != null);
    if (def.length < 2 || new Set(def).size < 2) return;
    const best = menor ? Math.min(...def) : Math.max(...def);
    const idx = vals.map((v, i) => (v === best ? i : -1)).filter((i) => i >= 0);
    if (idx.length === 1) out[idx[0]].push(label);
  };
  // Venta vs arriendo no se comparan en plata: esas ventajas solo con la misma operación.
  const mismaOp = new Set(ls.map((l) => l.tipo_operacion)).size === 1;
  ganar("Mejor precio vs. el barrio", ls.map((l) => l.pct_bajo_mediana), false);
  if (mismaOp) ganar("Más barato por m²", ls.map((l) => l.precio_m2), true);
  ganar("Más espacio", ls.map((l) => l.area_m2), false);
  ganar("Más ganancia si lo arrienda", ls.map((l) => (l.tipo_operacion === "venta" ? l.yield_estimado : null)), false);
  ganar("Más cerca al metro", ls.map((l) => l.dist_metro_km), true);
  ganar("Zona más segura", ls.map((l) => l.seguridad_score), false);
  ganar("Más parqueaderos", ls.map((l) => l.parqueaderos), false);
  if (mismaOp) ganar("Precio más bajo", ls.map((l) => l.precio_cop), true);
  return out.map((p) => p.slice(0, 2));
}

function priceBadgeColor(pct: number | null | undefined): string {
  if (pct == null) return "#6E726E";
  if (pct > 10) return "#0F8A4F";
  if (pct >= -10) return "#8A6A00";
  return "#CE1126";
}

export function TableRow({
  label,
  vals,
  dir,
  fmt,
  render,
}: {
  label: string;
  vals?: (number | null | undefined)[];
  dir?: "↑" | "↓";
  fmt?: (v: number) => string;
  render?: (v: number | null | undefined, i: number) => React.ReactNode;
}) {
  const defined = (vals ?? []).filter((x): x is number => x != null);
  const bestVal = dir && defined.length ? (dir === "↑" ? Math.max(...defined) : Math.min(...defined)) : null;
  // Sólo coronar "mejor" si hay un ganador real — no cuando todos empatan.
  const hasWinner = bestVal != null && new Set(defined).size > 1;

  return (
    <tr style={{ borderBottom: "1px solid #EFEADF" }}>
      <td
        className="sticky left-0 z-[1] max-w-[104px] py-2.5 pl-3 pr-2 text-[11.5px] font-medium leading-tight sm:max-w-none sm:pl-4 sm:pr-4"
        style={{ color: "#5B5F5C", background: "#FBFAF6", boxShadow: "1px 0 0 0 #EFEADF" }}
      >
        {label}
      </td>
      {(vals ?? []).map((v, i) => {
        const isBest = hasWinner && v != null && v === bestVal;
        const content = render ? render(v, i) : (v != null && fmt ? fmt(v) : "N/D");
        return (
          <td key={i} className="px-2 py-2.5 text-[12px] tabular-nums sm:px-3 sm:text-[12.5px]" style={{ color: isBest ? "#0A5C36" : "#111418" }}>
            <span
              className="inline-flex items-center gap-1"
              style={isBest
                ? { background: "#EAF5EF", padding: "3px 9px", borderRadius: 999, fontWeight: 700 }
                : { fontWeight: 500 }}
            >
              {isBest && <span className="text-[9px]" style={{ color: "#0F8A4F" }}>●</span>}
              {content}
            </span>
          </td>
        );
      })}
    </tr>
  );
}

export function SectionHeader({ label, colSpan }: { label: string; colSpan: number }) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-2.5" style={{ background: "#F3F0E8", borderBottom: "1px solid #EFEADF" }}>
        <div className="sticky left-0 inline-flex items-center gap-2 pl-4 pr-4 text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: "#0A5C36" }}>
          <span className="inline-block h-3 w-[3px] rounded-full" style={{ background: "#0F8A4F" }} />
          {label}
        </div>
      </td>
    </tr>
  );
}

function toIdArray(val: unknown): number[] {
  if (Array.isArray(val)) return (val as unknown[]).map(Number).filter(Boolean);
  if (typeof val === "string") {
    const trimmed = val.trim().replace(/^\[|\]$/g, "");
    return trimmed.split(",").map((s) => Number(s.trim())).filter(Boolean);
  }
  return [];
}

export function TabInmuebles({
  initialIds,
}: {
  initialIds?: number[] | string;
  onSwitchTab?: () => void;
}) {
  const isPro = useIsPro();
  const qc = useQueryClient();
  const { listings: storeListings, clearAll } = useComparadorStore();
  const safeInitial = toIdArray(initialIds);
  const [ids, setIds] = useState<number[]>(safeInitial.length > 0 ? safeInitial : storeListings.map((l) => l.id));

  useEffect(() => {
    const parsed = toIdArray(initialIds);
    if (parsed.length > 0) setIds(parsed);
    else setIds(storeListings.map((l) => l.id));
  }, [Array.isArray(initialIds) ? initialIds.join(",") : String(initialIds ?? ""), storeListings.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const [nombre, setNombre] = useState("");

  const { data: listings = [], isLoading } = useQuery<ComparadorListing[]>({
    queryKey: ["comparador-listings", ids.join(",")],
    queryFn: () => apiFetch(API_ENDPOINTS.comparadorListings(ids.join(","))),
    enabled: isPro && ids.length > 0,
    staleTime: 120_000,
  });

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch(API_ENDPOINTS.comparadorHistorial, {
        method: "POST",
        body: JSON.stringify({ tipo: "listings", items: ids, nombre: nombre.trim() || undefined }),
      }),
    onSuccess: () => {
      setNombre("");
      qc.invalidateQueries({ queryKey: ["comparador-historial"] });
      toast.success("Comparación guardada");
    },
    onError: () => toast.error("No se pudo guardar la comparación"),
  });

  if (!isPro) {
    return (
      <div
        className="mt-8 flex flex-col items-center gap-4 rounded-2xl p-8 text-center"
        style={{ background: "#FAF8F3", border: "0.5px solid #E5E0D5" }}
      >
        <Lock className="h-8 w-8 text-[#5B5F5C]" />
        <div>
          <p className="font-semibold text-[#111418]">
            El Comparador de Inmuebles es exclusivo de MLS Pro
          </p>
          <p className="mt-1 text-sm text-[#5B5F5C]">
            Compara hasta 10 propiedades lado a lado con análisis de precio, yield y zona.
          </p>
        </div>
        <Link
          to="/planes"
          className="rounded-xl px-6 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          Suscribirse a MLS Pro →
        </Link>
      </div>
    );
  }

  if (ids.length === 0) {
    return (
      <div
        className="mt-8 flex flex-col items-center gap-4 rounded-2xl p-8 text-center"
        style={{ background: "#FAF8F3", border: "0.5px solid #E5E0D5" }}
      >
        <BarChart2 className="h-8 w-8 text-[#6E726E]" />
        <p className="text-sm text-[#5B5F5C]">
          Date una vuelta por el mapa y usa el botón + para escoger los inmuebles que quieres comparar.
        </p>
        <Link
          to="/map"
          className="rounded-xl px-6 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          Ir al mapa →
        </Link>
      </div>
    );
  }

  if (isLoading) {
    return <div className="mt-12 text-center text-sm text-[#6E726E]">Cargando datos…</div>;
  }

  if (listings.length === 0) {
    return (
      <div className="mt-8 text-center text-sm text-[#6E726E]">
        No pudimos cargar los inmuebles. <button onClick={() => setIds([])} className="text-[#0F8A4F] underline">Limpiar selección</button>
      </div>
    );
  }

  const n = listings.length;

  return (
    <>
      {/* Header actions */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold text-[#111418]">
          Comparando {n} inmueble{n !== 1 ? "s" : ""}
        </p>
        {/* flex-wrap: en celular input + 2 botones no caben en una fila (se salían). */}
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {listings.length >= 2 && (
            <>
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre (opcional)"
                className="w-full basis-full rounded-xl px-3 py-2.5 text-sm outline-none sm:w-[140px] sm:basis-auto sm:py-1.5 sm:text-xs"
                style={{ border: "0.5px solid #E5E0D5", color: "#111418", background: "#FFFFFF" }}
              />
              <button
                onClick={() => saveMut.mutate()}
                disabled={saveMut.isPending}
                className="min-h-[44px] flex-1 rounded-xl px-4 py-1.5 text-xs font-semibold text-[#0A5C36] transition hover:bg-[#E7F4EC] sm:min-h-0 sm:flex-none"
                style={{ border: "0.5px solid #0F8A4F" }}
              >
                Guardar comparación
              </button>
            </>
          )}
          <button
            onClick={() => { clearAll(); setIds([]); }}
            className="min-h-[44px] flex-1 rounded-xl px-4 py-1.5 text-xs font-medium text-[#5B5F5C] transition hover:bg-[#F3F0E8] sm:min-h-0 sm:flex-none"
            style={{ border: "0.5px solid #E5E0D5" }}
          >
            Nueva comparación
          </button>
        </div>
      </div>

      <ComparisonTable listings={listings} onRemove={(id) => setIds((prev) => prev.filter((x) => x !== id))} />
    </>
  );
}

// Tabla comparativa reutilizable (cualquier listing · mis listings). onRemove opcional:
// con él, se muestran acciones Ver/Quitar por columna; sin él (mis listings), no —
// porque el id de un propio es el hash del url, no resuelve /listing/$id, y la
// selección se maneja arriba con las tarjetas.
export function ComparisonTable({ listings, onRemove }: {
  listings: ComparadorListing[];
  onRemove?: (id: number) => void;
}) {
  const n = listings.length;
  const has = (get: (l: ComparadorListing) => unknown) => listings.some((l) => get(l) != null);
  const mismaOp = new Set(listings.map((l) => l.tipo_operacion)).size === 1;
  const hayVenta = listings.some((l) => l.tipo_operacion === "venta");
  const puntos = puntosFuertes(listings);
  // Solo las amenidades que al menos uno menciona (si ninguno tiene piscina, no hay fila).
  const amenidadesVisibles = AMENIDADES_CLAVE.filter((a) => listings.some((l) => tieneAmenidad(l, a.re)));

  return (
    // Misma tabla en celular y escritorio; en celular (<sm) se compacta: columna fija
    // de nombres más angosta (sigue pegada a la izquierda al deslizar), columnas y fotos
    // más chicas → caben ~2 inmuebles a la vista en 390px.
    <div className="mt-4 rounded-2xl sm:mt-6" style={{ border: "1px solid #E7E2D6", background: "#FFFFFF", boxShadow: "0 18px 40px -16px rgba(17,20,24,.28), 0 3px 10px rgba(17,20,24,.06)" }}>
      <div className="overflow-x-auto rounded-2xl">
        {/* Escritorio (sm+): table-fixed → la columna de etiquetas tiene ancho fijo y los
            inmuebles se reparten el resto (con 2 no se estira la de etiquetas). Celular igual. */}
        <table className="w-full text-sm sm:min-w-[520px] sm:table-fixed" style={{ background: "#FFFFFF" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #EFEADF" }}>
              <th className="sticky left-0 z-[2] min-w-[104px] py-3 pl-3 pr-2 text-left align-middle sm:w-[210px] sm:min-w-0 sm:pl-4 sm:pr-4" style={{ background: "#FBFAF6", boxShadow: "1px 0 0 0 #EFEADF" }}>
                <div className="text-[13px] font-bold" style={{ color: "#111418" }}>Comparativa</div>
                <div className="mt-0.5 text-[11px]" style={{ color: "#6E726E" }}>{n} inmueble{n !== 1 ? "s" : ""}</div>
                <div className="mt-2 inline-flex items-center gap-1.5 text-[10px] font-semibold" style={{ color: "#0A5C36" }}>
                  <span className="h-2 w-2 rounded-full" style={{ background: "#0F8A4F" }} /> Mejor valor
                </div>
              </th>
              {listings.map((l) => (
                <th key={l.id} className="w-[136px] px-1 pb-3 pt-3 text-left align-top font-normal sm:w-auto sm:px-2">
                  <div className="w-32 rounded-xl p-1.5 sm:w-full sm:p-2.5" style={{ background: "#FBFAF6", border: "1px solid #EFEADF", boxShadow: "0 1px 2px rgba(17,20,24,.04)" }}>
                    <div className="h-20 w-full overflow-hidden rounded-lg sm:h-36" style={{ border: "1px solid #E7E2D6" }}>
                      {l.foto_principal
                        ? <img src={l.foto_principal} alt="" className="h-full w-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                        : <div className="flex h-full w-full items-center justify-center text-2xl text-white" style={{ background: "linear-gradient(135deg,#0F8A4F,#0A5C36)" }}>🏠</div>
                      }
                    </div>
                    <div className="mt-2 text-[13px] font-bold tabular-nums" style={{ color: "#111418" }}>
                      {l.precio_cop ? formatCOP(l.precio_cop) : "N/D"}
                    </div>
                    <div className="truncate text-[10px] uppercase tracking-wide" style={{ color: "#8A8F8B" }}>
                      {(l.tipo_operacion ?? "")} · {(l.tipo_inmueble ?? "")}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[10px]" style={{ color: "#6E726E" }}>
                      <MapPin className="h-2.5 w-2.5 shrink-0" />
                      <span className="truncate">{l.barrio_nombre ?? "N/D"}</span>
                    </div>
                    {onRemove && (
                      <div className="mt-2 flex items-center gap-1.5">
                        <Link
                          to="/listing/$id"
                          params={{ id: String(l.id) }}
                          className="flex-1 rounded-lg py-1 text-center text-[10px] font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]"
                          style={{ border: "1px solid #0F8A4F" }}
                        >
                          Ver →
                        </Link>
                        <button
                          onClick={() => onRemove(l.id)}
                          aria-label="Quitar"
                          className="rounded-lg px-2 py-1 text-[12px] leading-none text-[#6E726E] transition hover:text-[#CE1126]"
                          style={{ border: "1px solid #E7E2D6" }}
                        >
                          ×
                        </button>
                      </div>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* Filas sin dato en NINGUNO de los comparados se ocultan (no muros de "N/D").
                Lenguaje del realtor: lo que le diría al cliente, no jerga de analista. */}
            {puntos.some((p) => p.length > 0) && (
              <TableRow
                label="Su punto fuerte"
                vals={listings.map(() => null)}
                render={(_v, i) => puntos[i].length ? (
                  <span className="flex flex-col items-start gap-1">
                    {puntos[i].map((p) => (
                      <span key={p} className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold leading-tight" style={{ background: "#EAF5EF", color: "#0A5C36" }}>{p}</span>
                    ))}
                  </span>
                ) : <span style={{ color: "#8A8F8B" }}>Sin ventaja clara</span>}
              />
            )}
            {/* Antes de mostrarlo a un cliente: ¿el anuncio sigue vivo? Solo si alguno cayó. */}
            {listings.some((l) => LINK_CAIDO.has(l.link_status ?? "")) && (
              <TableRow label="¿Sigue publicado?" vals={listings.map(() => null)}
                render={(_v, i) => LINK_CAIDO.has(listings[i].link_status ?? "")
                  ? <span className="font-semibold" style={{ color: "#CE1126" }}>⚠ El anuncio ya no está activo</span>
                  : <span style={{ color: "#0A5C36" }}>Sí</span>} />
            )}
            <TableRow label="Quién lo tiene" vals={listings.map(() => null)}
              render={(_v, i) => { const q = quienLoTiene(listings[i]); const tel = listings[i].agente_telefono; return (
                <span className="flex flex-col leading-tight">
                  <span className="font-semibold">{q.txt}</span>
                  {q.sub && <span className="text-[10px]" style={{ color: "#8A8F8B" }}>{q.sub}</span>}
                  {tel && <a href={llamarA(tel) ?? undefined} className="text-[10.5px] font-semibold" style={{ color: "#0F8A4F" }}>{tel}</a>}
                </span>
              ); }} />

            <SectionHeader label="El inmueble" colSpan={n + 1} />
            <TableRow label="Precio" vals={listings.map((l) => (mismaOp ? l.precio_cop : null))}
              dir="↓" render={(_v, i) => { const l = listings[i]; return l.precio_cop ? `${formatCOP(l.precio_cop)}${l.tipo_operacion === "arriendo" ? "/mes" : ""}` : "N/D"; }} />
            {has((l) => l.precio_m2) && (
              <TableRow label="Precio por m²" vals={listings.map((l) => (mismaOp ? l.precio_m2 : null))} dir="↓"
                render={(_v, i) => (listings[i].precio_m2 ? formatCOP(listings[i].precio_m2!) : "N/D")} />
            )}
            <TableRow label="Área" vals={listings.map((l) => l.area_m2)} dir="↑" fmt={(v) => `${Math.round(v)} m²`} />
            <TableRow label="Habitaciones" vals={listings.map((l) => l.habitaciones)} dir="↑" fmt={(v) => String(v)} />
            <TableRow label="Baños" vals={listings.map((l) => l.banos)} dir="↑" fmt={(v) => String(v)} />
            {has((l) => l.parqueaderos) && (
              <TableRow label="Parqueaderos" vals={listings.map((l) => l.parqueaderos)} dir="↑" fmt={(v) => (v === 0 ? "No tiene" : String(v))} />
            )}
            {has((l) => l.piso) && (
              <TableRow label="Piso" vals={listings.map((l) => l.piso)} fmt={(v) => `Piso ${v}`} />
            )}
            {has((l) => fmtAntiguedad(l.antiguedad)) && (
              <TableRow label="Antigüedad" vals={listings.map(() => null)}
                render={(_v, i) => fmtAntiguedad(listings[i].antiguedad) ?? "N/D"} />
            )}
            {has((l) => l.estrato_real) && (
              <TableRow label="Estrato" vals={listings.map((l) => l.estrato_real)} fmt={(v) => `Estrato ${v}`} />
            )}
            {listings.some((l) => l.tipo_operacion === "arriendo") && has((l) => l.amoblado) && (
              <TableRow label="Amoblado" vals={listings.map(() => null)}
                render={(_v, i) => { const a = listings[i].amoblado; return a == null ? "N/D" : a ? "Sí" : "No"; }} />
            )}
            {has((l) => l.administracion) && (
              <TableRow label="Administración" vals={listings.map((l) => l.administracion)} dir="↓"
                render={(v) => (v ? `${formatCOP(v)}/mes` : <span style={{ color: "#8A8F8B" }}>No dice</span>)} />
            )}
            {has((l) => l.mascotas) && (
              <TableRow label="Acepta mascotas" vals={listings.map(() => null)} render={(_v, i) => siNo(listings[i].mascotas)} />
            )}

            <SectionHeader label="¿Está bien de precio?" colSpan={n + 1} />
            {has((l) => l.pct_bajo_mediana) && (
              <TableRow
                label="Frente al barrio"
                vals={listings.map((l) => l.pct_bajo_mediana)}
                dir="↑"
                render={(v) => v == null ? "N/D" : (
                  <span style={{ color: priceBadgeColor(v) }}>
                    {Math.abs(v) < 3 ? "En el promedio" : `${Math.abs(v).toFixed(0)}% ${v > 0 ? "más barato" : "más caro"}`}
                  </span>
                )}
              />
            )}
            {/* Valor de mercado: comparables (mismo tipo/hab/baños, área ±20%) si hay ≥5;
                si no, m² mediano del barrio × área (solo venta). */}
            {(has((l) => l.valor_comps) || has(valorTipico)) && (
              <TableRow label="Lo que valen otros parecidos" vals={listings.map(() => null)}
                render={(_v, i) => {
                  const l = listings[i];
                  const mes = l.tipo_operacion === "arriendo" ? "/mes" : "";
                  if (l.valor_comps_p25 && l.valor_comps_p75) return (
                    <span className="flex flex-col leading-tight">
                      <span>{formatCOP(l.valor_comps_p25)}-{formatCOP(l.valor_comps_p75)}{mes}</span>
                      <span className="text-[10px]" style={{ color: "#8A8F8B" }}>{l.n_comps} parecidos en {l.comps_nivel === "comuna" ? "la comuna" : "el barrio"}</span>
                    </span>
                  );
                  const vt = valorTipico(l);
                  return vt ? (
                    <span className="flex flex-col leading-tight">
                      <span>≈ {formatCOP(vt)}</span>
                      <span className="text-[10px]" style={{ color: "#8A8F8B" }}>promedio del barrio</span>
                    </span>
                  ) : "N/D";
                }} />
            )}
            {has((l) => (l.tipo_operacion === "venta" && l.avaluo_catastral ? 1 : null)) && (
              <TableRow label="Avalúo catastral (aprox.)" vals={listings.map(() => null)}
                render={(_v, i) => { const l = listings[i]; return l.tipo_operacion === "venta" && l.avaluo_catastral
                  ? `≈ ${formatCOP(l.avaluo_catastral)}` : "N/D"; }} />
            )}
            {has((l) => (l.tipo_operacion === "venta" && l.predial_anual ? 1 : null)) && (
              <TableRow label="Predial (aprox./año)" vals={listings.map(() => null)}
                render={(_v, i) => { const l = listings[i]; return l.tipo_operacion === "venta" && l.predial_anual
                  ? `≈ ${formatCOP(l.predial_anual)}` : "N/D"; }} />
            )}
            {has(rebajaPct) && (
              <TableRow
                label="Ya bajó de precio"
                vals={listings.map(rebajaPct)}
                dir="↑"
                render={(v, i) => (v != null ? (
                  <span className="flex flex-col leading-tight" style={{ color: "#0A5C36" }}>
                    <span>−{v.toFixed(0)}%</span>
                    {(listings[i].n_rebajas ?? 0) > 1 && <span className="text-[10px]">{listings[i].n_rebajas} rebajas</span>}
                  </span>
                ) : <span style={{ color: "#8A8F8B" }}>No</span>)}
              />
            )}
            {listings.some((l) => (l.n_duplicados ?? 0) > 1) && (
              <TableRow label="En otros portales" vals={listings.map(() => null)}
                render={(_v, i) => {
                  const l = listings[i];
                  if ((l.n_duplicados ?? 0) <= 1) return <span style={{ color: "#8A8F8B" }}>Solo en uno</span>;
                  const varia = l.precio_variable && l.precio_min_cluster && l.precio_max_cluster && l.precio_min_cluster !== l.precio_max_cluster;
                  return (
                    <span className="flex flex-col leading-tight">
                      <span>En {l.n_duplicados} anuncios</span>
                      {varia && <span className="text-[10px] font-semibold" style={{ color: "#8A6A00" }}>
                        Precios de {formatCOP(l.precio_min_cluster!)} a {formatCOP(l.precio_max_cluster!)}
                      </span>}
                    </span>
                  );
                }} />
            )}
            <TableRow
              label="Días publicado"
              vals={listings.map((l) => l.dias_en_mercado)}
              render={(v) => v == null ? "N/D" : (
                <span className="flex flex-col leading-tight">
                  <span>{v} días</span>
                  {v > 90 && <span className="text-[10px] font-semibold" style={{ color: "#8A6A00" }}>Hay margen para negociar</span>}
                </span>
              )}
            />

            {/* Lo primero que pregunta el cliente: ¿cuánto me toca pagar al mes? */}
            <SectionHeader label="Cuánto pagaría al mes" colSpan={n + 1} />
            {hayVenta && (
              <TableRow label={`Cuota del crédito (${CREDITO.inicialPct}% inicial, ${CREDITO.tasaAnualPct}%, ${CREDITO.anos} años)`}
                vals={listings.map(cuotaCredito)} dir="↓"
                render={(v, i) => v != null ? (
                  <span className="flex flex-col leading-tight">
                    <span>≈ {formatCOP(v)}/mes</span>
                    <span className="text-[10px]" style={{ color: "#8A8F8B" }}>Inicial {formatCOP((listings[i].precio_cop ?? 0) * CREDITO.inicialPct / 100)}</span>
                  </span>
                ) : <span style={{ color: "#8A8F8B" }}>Es arriendo</span>} />
            )}
            {listings.some((l) => l.tipo_operacion === "arriendo") && (
              <TableRow label="Total al mes (canon + admin.)" vals={listings.map(() => null)}
                render={(_v, i) => {
                  const l = listings[i];
                  if (l.tipo_operacion !== "arriendo" || !l.precio_cop) return <span style={{ color: "#8A8F8B" }}>Es venta</span>;
                  const incluida = (l.servicios_incluidos ?? []).includes("administracion");
                  if (l.administracion && !incluida) return `${formatCOP(l.precio_cop + l.administracion)}/mes`;
                  return (
                    <span className="flex flex-col leading-tight">
                      <span>{formatCOP(l.precio_cop)}/mes</span>
                      <span className="text-[10px]" style={{ color: "#8A8F8B" }}>{incluida ? "admin. incluida" : "admin. no informada"}</span>
                    </span>
                  );
                }} />
            )}
            {has((l) => l.deposito_meses) && (
              <TableRow label="Depósito" vals={listings.map((l) => l.deposito_meses)} dir="↓"
                render={(v) => (v != null ? `${v} mes${v === 1 ? "" : "es"}` : <span style={{ color: "#8A8F8B" }}>No dice</span>)} />
            )}
            {has((l) => l.requisitos?.length || null) && (
              <TableRow label="Requisitos" vals={listings.map(() => null)}
                render={(_v, i) => (listings[i].requisitos?.length
                  ? listings[i].requisitos!.map((r) => REQUISITOS[r] ?? cap(r)).join(", ")
                  : <span style={{ color: "#8A8F8B" }}>No dice</span>)} />
            )}
            {has((l) => l.servicios_incluidos?.length || null) && (
              <TableRow label="Servicios incluidos" vals={listings.map(() => null)}
                render={(_v, i) => (listings[i].servicios_incluidos?.length
                  ? listings[i].servicios_incluidos!.map(cap).join(", ")
                  : <span style={{ color: "#8A8F8B" }}>No dice</span>)} />
            )}
            {has((l) => l.disponible_desde) && (
              <TableRow label="Disponible desde" vals={listings.map(() => null)}
                render={(_v, i) => { const d = listings[i].disponible_desde; return d
                  ? new Date(d + "T00:00:00").toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })
                  : <span style={{ color: "#8A8F8B" }}>No dice</span>; }} />
            )}

            {hayVenta && (has((l) => l.yield_estimado) || has((l) => l.var_anual_pct)) && (
              <>
                <SectionHeader label="Si es para invertir" colSpan={n + 1} />
                {has((l) => l.yield_estimado) && (
                  <TableRow label="Ganancia al año si lo arrienda" vals={listings.map((l) => l.yield_estimado)} dir="↑" fmt={(v) => `${v.toFixed(1)}%`} />
                )}
                {has((l) => (l.tipo_operacion === "venta" ? l.arriendo_p50_barrio : null)) && (
                  <TableRow label="Arriendo que podría cobrar" vals={listings.map((l) => (l.tipo_operacion === "venta" ? l.arriendo_p50_barrio : null))}
                    dir="↑" fmt={(v) => `${formatCOP(v)}/mes`} />
                )}
                {has((l) => l.var_anual_pct) && (
                  <TableRow label="Cuánto sube la zona al año" vals={listings.map((l) => l.var_anual_pct)} dir="↑"
                    fmt={(v) => `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`} />
                )}
                {has((l) => l.apto_renta_corta) && (
                  <TableRow label="Airbnb / renta corta (POT)" vals={listings.map(() => null)}
                    render={(_v, i) => { const a = listings[i].apto_renta_corta; return a == null ? "Sin dato"
                      : a ? <span style={{ color: "#0A5C36" }}>Hay zonas permitidas</span>
                      : <span style={{ color: "#CE1126" }}>No permitido</span>; }} />
                )}
                {has((l) => l.airbnb_ingresos_anuales ?? l.airbnb_ocupacion_pct) && (
                  <TableRow label="Airbnb en el barrio" vals={listings.map(() => null)}
                    render={(_v, i) => {
                      const l = listings[i];
                      if (l.airbnb_ingresos_anuales == null && l.airbnb_ocupacion_pct == null) return <span style={{ color: "#8A8F8B" }}>Sin dato</span>;
                      return (
                        <span className="flex flex-col leading-tight">
                          {l.airbnb_ingresos_anuales != null && <span>≈ {formatCOP(Number(l.airbnb_ingresos_anuales))}/año</span>}
                          {l.airbnb_ocupacion_pct != null && <span className="text-[10px]" style={{ color: "#8A8F8B" }}>Ocupado {Math.round(Number(l.airbnb_ocupacion_pct))}% del tiempo</span>}
                        </span>
                      );
                    }} />
                )}
              </>
            )}

            <SectionHeader label="La zona" colSpan={n + 1} />
            <TableRow
              label="Barrio"
              vals={listings.map(() => null)}
              render={(_v, i) => listings[i]?.barrio_nombre ?? "N/D"}
            />
            {has((l) => l.seguridad_score) && (
              <TableRow
                label="Seguridad"
                vals={listings.map((l) => l.seguridad_score)}
                dir="↑"
                render={(v) => (
                  <span style={{ color: v == null ? "#6E726E" : v >= 60 ? "#0F8A4F" : v >= 40 ? "#8A6A00" : "#CE1126" }}>
                    {v == null ? "N/D" : v >= 60 ? "Segura" : v >= 40 ? "Moderada" : "Baja"}
                  </span>
                )}
              />
            )}
            {has((l) => l.dist_metro_km) && (
              <TableRow label="Metro más cercano" vals={listings.map((l) => l.dist_metro_km)} dir="↓" fmt={kmTxt} />
            )}
            {hayVenta && has((l) => (l.tipo_operacion === "venta" ? l.tiempo_estimado_venta : null)) && (
              <TableRow label="Se vende en el barrio en" vals={listings.map(() => null)}
                render={(_v, i) => (listings[i].tipo_operacion === "venta" ? listings[i].tiempo_estimado_venta : null) ?? "N/D"} />
            )}
            {([
              ["Colegio más cercano", "dist_colegio_km"],
              ["Parque más cercano", "dist_parque_km"],
              ["Supermercado más cercano", "dist_super_km"],
              ["Centro comercial más cercano", "dist_mall_km"],
            ] as const).map(([label, k]) => has((l) => l[k]) && (
              <TableRow key={k} label={label} vals={listings.map((l) => l[k])} dir="↓" fmt={kmTxt} />
            ))}
            {has((l) => l.nivel_trafico) && (
              <TableRow label="Tráfico en hora pico" vals={listings.map(() => null)}
                render={(_v, i) => { const t = listings[i].nivel_trafico; return t
                  ? <span style={{ color: t === "bajo" ? "#0A5C36" : t === "alto" ? "#CE1126" : "#8A6A00" }}>{cap(t)}</span> : "N/D"; }} />
            )}
            {has((l) => l.categoria_verde) && (
              <TableRow label="Zonas verdes" vals={listings.map(() => null)}
                render={(_v, i) => { const c = listings[i].categoria_verde; return c ? cap(c.toLowerCase()) : "N/D"; }} />
            )}

            {listings.some((l) => (l.favoritos_count ?? 0) > 0 || (l.vistas ?? 0) > 0) && (
              <>
                <SectionHeader label="Interés de otros compradores" colSpan={n + 1} />
                <TableRow label="Lo guardaron" vals={listings.map((l) => l.favoritos_count ?? 0)}
                  render={(v) => (v ? `${v} persona${v === 1 ? "" : "s"}` : <span style={{ color: "#8A8F8B" }}>Nadie aún</span>)} />
                <TableRow label="Lo vieron en la plataforma" vals={listings.map((l) => l.vistas ?? 0)}
                  render={(v) => (v ? (v === 1 ? "1 vez" : `${v} veces`) : <span style={{ color: "#8A8F8B" }}>Aún no</span>)} />
              </>
            )}

            {/* Condiciones que puso el dueño al publicar (solo inmuebles propios). */}
            {(has((l) => l.precio_negociable) || has((l) => l.acepta_credito) || has((l) => l.acepta_permuta) || has((l) => l.comision_pct)) && (
              <>
                <SectionHeader label="Condiciones del dueño" colSpan={n + 1} />
                {has((l) => l.comision_pct) && (
                  <TableRow label="Tu comisión si cierras" vals={listings.map((l) => l.comision_pct)} dir="↑"
                    render={(v) => (v != null ? <span className="font-semibold" style={{ color: "#0A5C36" }}>{Number(v)}%</span> : <span style={{ color: "#8A8F8B" }}>No dice</span>)} />
                )}
                {has((l) => l.precio_negociable) && (
                  <TableRow label="Precio negociable" vals={listings.map(() => null)} render={(_v, i) => siNo(listings[i].precio_negociable)} />
                )}
                {has((l) => l.acepta_credito) && (
                  <TableRow label="Acepta crédito" vals={listings.map(() => null)} render={(_v, i) => siNo(listings[i].acepta_credito)} />
                )}
                {has((l) => l.acepta_permuta) && (
                  <TableRow label="Acepta permuta" vals={listings.map(() => null)} render={(_v, i) => siNo(listings[i].acepta_permuta)} />
                )}
              </>
            )}

            {amenidadesVisibles.length > 0 && (
              <>
                <SectionHeader label="Qué tiene (según el anuncio)" colSpan={n + 1} />
                {amenidadesVisibles.map((a) => (
                  <TableRow key={a.label} label={a.label} vals={listings.map(() => null)}
                    render={(_v, i) => tieneAmenidad(listings[i], a.re)
                      ? <span style={{ color: "#0A5C36", fontWeight: 700 }}>✓</span>
                      : <span style={{ color: "#B5B9B5" }}>No dice</span>} />
                ))}
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

function ComparadorPage() {
  const isPro = useIsPro();
  const isAgente = useIsAgente();
  const search = Route.useSearch();
  const navigate = useNavigate();
  // Distinguishes "haven't checked yet" (matches SSR/first paint) from a
  // confirmed non-agent — without it, the redirect effect below and
  // useIsAgente's own internal effect race on the same mount commit and can
  // fire a false-positive redirect before isAgente resolves to its real value.
  const [agentChecked, setAgentChecked] = useState(false);

  const [forcedBarrioIds, setForcedBarrioIds] = useState<number[] | undefined>();
  const [forcedBarrioFiltro, setForcedBarrioFiltro] = useState<string | null>(null);
  const [forcedListingIds, setForcedListingIds] = useState<number[] | undefined>();

  // Determine initial tab
  const initialTab: "barrios" | "inmuebles" =
    search.listings ? "inmuebles" : (search.tab ?? "barrios");
  const [activeTab, setActiveTab] = useState<"barrios" | "inmuebles">(initialTab);

  // If ?listings= param present, parse them
  const urlListingIds = useMemo(() => {
    if (!search.listings) return undefined;
    return search.listings.split(",").map(Number).filter(Boolean);
  }, [search.listings]);

  useEffect(() => {
    if (urlListingIds && urlListingIds.length > 0) {
      setForcedListingIds(urlListingIds);
      setActiveTab("inmuebles");
    }
  }, [urlListingIds?.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  // beforeLoad only runs server-side/on SPA nav — on a hard refresh the guard
  // doesn't fire, so this is the real backstop against a non-agent seeing content.
  useEffect(() => { setAgentChecked(true); }, []);
  useEffect(() => {
    if (agentChecked && !isAgente) navigate({ to: "/map" });
  }, [agentChecked, isAgente, navigate]);
  if (agentChecked && !isAgente) return null;

  return (
    <div className="paper-theme relative min-h-screen bg-background pb-20">
      <MapNavbar activeTab="comparador" onTabChange={() => {}} />
      <main className="mx-auto max-w-6xl px-4 pt-24 sm:px-6">
        <Link
          to="/map"
          className="inline-flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground transition hover:text-primary"
        >
          <ArrowLeft className="h-3 w-3" /> Volver al mapa
        </Link>

        <h1 className="mt-4 font-display text-3xl font-semibold text-[#111418]">Comparador</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Compara barrios o inmuebles específicos lado a lado
        </p>

        {/* Tabs */}
        <div
          className="mt-6 inline-flex rounded-xl p-1 gap-1"
          style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5" }}
        >
          {(["barrios", "inmuebles"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className="rounded-lg px-5 py-2 text-sm font-semibold transition"
              style={activeTab === tab
                ? { background: "#FFFFFF", color: "#0F8A4F", boxShadow: "0 1px 4px rgba(0,0,0,0.08)" }
                : { color: "#5B5F5C" }
              }
            >
              {tab === "barrios" ? "🏘️ Barrios" : "🏠 Inmuebles"}
              {tab === "inmuebles" && !isPro && (
                <Lock className="ml-1 inline h-3 w-3 text-[#6E726E]" />
              )}
            </button>
          ))}
        </div>

        {/* Tab content */}
        {activeTab === "barrios" && (
          <TabBarrios
            forcedIds={forcedBarrioIds}
            forcedFiltro={forcedBarrioFiltro}
          />
        )}
        {activeTab === "inmuebles" && (
          <TabInmuebles
            initialIds={forcedListingIds ?? urlListingIds}
            onSwitchTab={() => setActiveTab("barrios")}
          />
        )}

        {/* Historial */}
        <HistorialSection
          onLoadBarrios={(ids, filtro) => {
            setForcedBarrioIds(ids);
            setForcedBarrioFiltro(filtro);
            setActiveTab("barrios");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onLoadListings={(ids) => {
            setForcedListingIds(ids);
            setActiveTab("inmuebles");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      </main>
    </div>
  );
}

// ─── Shared helpers ────────────────────────────────────────────────────────────

function SectionLabel({ label, colSpan }: { label: string; colSpan: number }) {
  return (
    <tr>
      <td
        colSpan={colSpan}
        className="pb-1 pt-3 text-[9px] font-bold uppercase tracking-widest"
        style={{ color: "#5B5F5C", borderTop: "1px solid #E5E0D5" }}
      >
        {label}
      </td>
    </tr>
  );
}

function Row({
  label,
  items,
  render,
}: {
  label: string;
  items: ApiBarrio[];
  render: (b: ApiBarrio) => React.ReactNode;
}) {
  return (
    <tr>
      <td className="py-2.5 text-xs uppercase tracking-widest text-muted-foreground">{label}</td>
      {items.map((b) => (
        <td key={b.barrio_id} className="py-2.5 pl-3 font-medium text-[#111418]">
          {render(b)}
        </td>
      ))}
    </tr>
  );
}

// Renta corta (Airbnb) gateada por POT: si el barrio no es apto (residencial /
// baja mixtura en Medellín) el score corto no aplica — se muestra "No permitido".
function fmtCorto(b: ApiBarrio): React.ReactNode {
  if (b.scores.apto_renta_corta === false)
    return <span className="text-[11px] font-semibold" style={{ color: "#CE1126" }}>✗ No permitido (POT)</span>;
  return fmtScore(b.scores.corto, b.scores.cat_corto);
}

function fmtScore(score: number | null, _cat?: string | null): React.ReactNode {
  if (score == null) return "N/D";
  const color = getPaperScoreColor(score);
  const label = scoreToCategory(score);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-flex items-center rounded px-1.5 py-0.5 text-xs font-bold"
        style={{ color, border: `1px solid ${color}50`, background: `${color}18` }}
      >
        {score}
      </span>
      <span className="text-[10px] font-medium" style={{ color }}>
        {label}
      </span>
    </span>
  );
}

function BarComparison({ items }: { items: ApiBarrio[] }) {
  return (
    <div className="rounded-2xl border border-border bg-surface/60 p-4 lg:col-span-2">
      <div className="mb-3 text-[10px] uppercase tracking-widest text-muted-foreground">
        Comparativa por dimensión
      </div>
      <div className="space-y-5">
        {BAR_METRICS.map((m) => {
          const vals = items.map((b) => m.getValue(b));
          const defined = vals.filter((v): v is number => v != null);
          if (defined.length === 0) return null;
          const min = Math.min(...defined);
          const max = Math.max(...defined);
          return (
            <div key={m.key}>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                {m.label}
                <span className="text-[9px] opacity-50">{m.dir} {m.dir === "↓" ? "menor es mejor" : "mayor es mejor"}</span>
              </div>
              <div className="space-y-1.5">
                {items.map((b, i) => {
                  const val = m.getValue(b);
                  if (val == null) return (
                    <div key={b.barrio_id} className="flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span className="w-20 truncate">{titleCase(b.nombre ?? "")}</span>
                      <span>N/D</span>
                    </div>
                  );
                  const rawPct = max === min ? 60 : ((val - min) / (max - min)) * 100;
                  const barPct = m.dir === "↓" ? 100 - rawPct : rawPct;
                  const finalPct = Math.max(8, barPct);
                  return (
                    <div key={b.barrio_id} className="flex items-center gap-2">
                      <span className="w-20 shrink-0 truncate text-[11px] text-muted-foreground">
                        {titleCase(b.nombre ?? "")}
                      </span>
                      <div className="flex flex-1 items-center gap-2">
                        <div
                          className="h-3.5 rounded-sm transition-all"
                          style={{ width: `${finalPct}%`, background: COLORS[i], opacity: 0.8 }}
                        />
                        <span className="shrink-0 text-[11px] font-medium" style={{ color: COLORS[i] }}>
                          {m.fmt(val)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-4 text-[9px] text-muted-foreground">
        Barra más larga = mejor rendimiento relativo en cada dimensión
      </div>
    </div>
  );
}

function titleCase(s: string) {
  return s
    .toLowerCase()
    .split(" ")
    .map((w) => w[0]?.toUpperCase() + w.slice(1))
    .join(" ");
}
