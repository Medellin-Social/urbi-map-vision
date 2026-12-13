// Mis listings (portafolio, cierre, destacar). Extraído tal cual de dashboard.tsx (dic 2026, refactor mecánico).
import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MapPinned, Plus, Eye, Heart, Home, Building2, Store, MapPin, Camera, X, Bed, Bath, Car, Maximize2, Globe2, ClipboardList, Trophy, Search, Info, TrendingUp, CheckCircle, KeyRound, ShieldCheck, Sparkles } from "@/lib/icons";
import { RealtorListingsTourModal } from "@/components/RealtorListingsTourModal";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { Skeleton } from "@/components/ui/skeleton";
import { C } from "./_kit";
import { EmptyBlock, FilterTabs, IconChip, KpiCard, KpiGrid, PageHeader, Pill, TONE, inputCls, useModalA11y, type Tone } from "./-ui";
import { formatCOP } from "@/lib/format";
import { validarCierre, CIERRE_LIMITES, type EstadoListing, type MiListing } from "@/lib/realtorApi";
import { toast } from "sonner";
import { useMisListings, useCerrarListing, useBajarListing, useCambiarEstadoListing, useEliminarListing } from "@/hooks/useRealtorDashboard";
import { EditorFichaModal, Field, MoneyInput, edInputCls } from "./-EditorFicha";
import { CierreErr, SectionError, TourReplayButton, relativeTime } from "./-atoms";

// ══ TAB 3: Mis listings ════════════════════════════════════════════════════════
// Organizado por ciclo de vida: Activos (en el mapa o pausados) → En preparación
// (borrador / revisión / rechazado) → Cerrados. Arriba los KPIs del portafolio
// (son también atajos de filtro); cada tarjeta dice su "próximo paso".

type ListingGrupo = "todos" | "activos" | "preparacion" | "cerrados";
type ListingOrden = "recientes" | "vistas" | "precio_desc" | "precio_asc";

const GRUPO_DE: Record<EstadoListing, Exclude<ListingGrupo, "todos">> = {
  publicado: "activos", pausado: "activos",
  borrador: "preparacion", en_revision: "preparacion", rechazado: "preparacion",
  cerrado: "cerrados",
};
// Los íconos se resuelven en render (no en una constante de módulo): el code-splitting
// de TanStack Router pierde imports referenciados solo desde constantes top-level.
const GRUPO_META: Record<Exclude<ListingGrupo, "todos">, { titulo: string; sub: string; tone: Tone }> = {
  activos:     { titulo: "Activos", sub: "Publicados en el mapa o pausados temporalmente", tone: "brand" },
  preparacion: { titulo: "En preparación", sub: "Borradores, en revisión o por corregir", tone: "warn" },
  cerrados:    { titulo: "Cerrados", sub: "Ventas y arriendos reportados", tone: "neutral" },
};
function grupoIcon(g: Exclude<ListingGrupo, "todos">) {
  return g === "activos" ? Globe2 : g === "preparacion" ? ClipboardList : Trophy;
}

const LISTINGS_PAGE = 12;   // cuántas cards se muestran antes del "Ver más"

export function ListingsTab() {
  const { data, isLoading, isError } = useMisListings();
  const [grupo, setGrupo] = useState<ListingGrupo>("todos");
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState<ListingOrden>("recientes");
  const [limite, setLimite] = useState(LISTINGS_PAGE);
  const [editando, setEditando] = useState<MiListing | null>(null);
  const [cerrando, setCerrando] = useState<MiListing | null>(null);
  const [preguntando, setPreguntando] = useState<MiListing | null>(null);
  const bajar = useBajarListing();
  const [destacando, setDestacando] = useState<MiListing | null>(null);
  const cambiarEstado = useCambiarEstadoListing();
  const eliminar = useEliminarListing();

  const all = data ?? [];
  const n = (g: Exclude<ListingGrupo, "todos">) => all.filter((l) => GRUPO_DE[l.estado] === g).length;
  const publicados = all.filter((l) => l.estado === "publicado").length;
  const rechazados = all.filter((l) => l.estado === "rechazado").length;
  const vistas30 = all.reduce((s, l) => s + (l.vistas_30d ?? 0), 0);
  const vistasTot = all.reduce((s, l) => s + (l.vistas_total ?? 0), 0);
  const favs = all.reduce((s, l) => s + (l.favoritos ?? 0), 0);

  const visible = useMemo(() => {
    let out = grupo === "todos" ? all : all.filter((l) => GRUPO_DE[l.estado] === grupo);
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

  const onEliminar = (l: MiListing) => {
    // ponytail: confirm nativo — accesible y sin modal extra; subir a modal si se pide.
    // El caso publicado tiene filo: el soft-delete lo saca del dashboard pero sigue
    // vivo en el mapa público hasta el refresh (sync al mapa = fase 2). Avisar.
    const extra = l.estado === "publicado"
      ? " Nota: seguirá visible en el mapa público hasta el próximo refresh."
      : "";
    if (window.confirm(`¿Eliminar "${l.titulo}"? Podrás recuperarlo con soporte (soft-delete).${extra}`)) {
      eliminar.mutate(l.id);
    }
  };

  const busy = cambiarEstado.isPending || eliminar.isPending;
  const toggleGrupo = (g: ListingGrupo) => setGrupo((cur) => (cur === g ? "todos" : g));

  const renderCards = (items: MiListing[]) => (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {items.map((l) => (
        <ListingCard
          key={l.id}
          listing={l}
          busy={busy}
          onEditar={() => setEditando(l)}
          onMarcarVendido={() => setPreguntando(l)}
          onPausar={() => cambiarEstado.mutate({ listingId: l.id, estado: "pausado" })}
          onReactivar={() => cambiarEstado.mutate({ listingId: l.id, estado: "publicado" })}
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

      {isError && <SectionError title="No pudimos cargar tus listings" msg="Tu portafolio está a salvo — casi siempre es la conexión. Vuelve a intentar." onRetry={() => location.reload()} />}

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
              hint={`${n("activos") - publicados} pausados`}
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
                { v: "preparacion", label: "En preparación", n: n("preparacion") },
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
              {(["preparacion", "activos", "cerrados"] as const).map((g) => {
                const total = visible.filter((l) => GRUPO_DE[l.estado] === g).length;
                const items = shown.filter((l) => GRUPO_DE[l.estado] === g);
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

      {preguntando && (
        <VendisteOBajasteModal
          listing={preguntando}
          busy={bajar.isPending}
          onVendi={() => { setCerrando(preguntando); setPreguntando(null); }}
          onBaje={() => bajar.mutate(preguntando.id, { onSuccess: () => setPreguntando(null) })}
          onClose={() => setPreguntando(null)}
        />
      )}
      {cerrando && (
        <CerrarVendidoModal listing={cerrando} onClose={() => setCerrando(null)} />
      )}

      {destacando && (
        <DestacarModal listing={destacando} onClose={() => setDestacando(null)} />
      )}
    </section>
  );
}

// Modal "Marcar vendido" — reporta el cierre (precio + matrícula obligatoria).
// ES la contribución que desbloquea los comparables y sube el puntaje (incentivo).
function VendisteOBajasteModal({ listing, busy, onVendi, onBaje, onClose }: {
  listing: MiListing; busy: boolean; onVendi: () => void; onBaje: () => void; onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold">¿Vendiste o la bajaste?</h3>
        <p className="mt-1 text-sm text-neutral-600">{listing.titulo}</p>
        <div className="mt-5 grid gap-2">
          <button onClick={onVendi} disabled={busy}
            className="rounded-xl bg-[#0F8A4F] py-2.5 text-sm font-semibold text-white disabled:opacity-50">
            Vendí
          </button>
          <button onClick={onBaje} disabled={busy}
            className="rounded-xl border border-neutral-300 py-2.5 text-sm font-semibold disabled:opacity-50">
            La bajé
          </button>
          <button onClick={onClose} disabled={busy} className="pt-1 text-xs text-neutral-500">Cancelar</button>
        </div>
      </div>
    </div>
  );
}

export function CerrarVendidoModal({ listing, onClose, onDone }: { listing: MiListing; onClose: () => void; onDone?: () => void }) {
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
            <span>Reportar el cierre <strong>desbloquea los comparables de cierre</strong> y <strong>sube tu puntaje</strong>. Entre más completo el reporte, mejor.</span>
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
    : variant === "sold" ? { background: "#E8F0FE", color: "#1A4FA0", border: "1px solid #9DBBEB" }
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
  if (l.estado === "publicado" && !l.cover_url) return { tone: "warn", texto: "Sin foto de portada: agrégala para destacar en el mapa." };
  if (l.estado === "publicado" && !l.descripcion) return { tone: "info", texto: "Agrega una descripción para que los interesados entiendan el inmueble." };
  return null;
}

function ListingCard({ listing: l, busy, onEditar, onMarcarVendido, onPausar, onReactivar, onEliminar, onDestacar }: {
  listing: MiListing; busy?: boolean;
  onEditar: () => void; onMarcarVendido: () => void; onPausar: () => void; onReactivar: () => void; onEliminar: () => void; onDestacar: () => void;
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
      <div className={`relative shrink-0 overflow-hidden ${l.cover_url ? "h-32" : "h-20"}`} style={{ background: `linear-gradient(135deg, ${C.soft}, #ECE7DA)` }}>
        {l.cover_url ? (
          <img src={l.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <div className="grid h-full w-full place-items-center">
            <div className="flex flex-col items-center gap-1" style={{ color: C.muted }}>
              <PlaceIcon className="h-7 w-7 opacity-60" />
              <span className="inline-flex items-center gap-1 text-[10px] font-medium"><Camera className="h-3 w-3" /> Sin foto</span>
            </div>
          </div>
        )}
        <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-2.5">
          <Pill tone={estado.tone} dot testId="listing-estado">{estado.label}</Pill>
          <span
            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold leading-5 backdrop-blur"
            style={{ background: "rgba(255,255,255,0.88)", color: l.es_propio ? TONE.brand.fg : C.sub }}
            title={l.es_propio ? "Creado por ti" : "Asignado de un lead — representas al propietario"}
          >
            {l.es_propio ? "Propio" : "Asignado"}
          </span>
        </div>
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
            <RowAction onClick={onDestacar} disabled={busy} variant="gold" title="Destacar en el mapa: dorado y primero en tu zona">Destacar</RowAction>
          )}
          {l.estado === "publicado" && (
            <RowAction onClick={onPausar} disabled={busy} title="Ocultar temporalmente este listing">Pausar</RowAction>
          )}
          {l.estado === "pausado" && (
            <RowAction onClick={onReactivar} disabled={busy} title="Volver a publicar">Reactivar</RowAction>
          )}
          {puedeCerrar && (
            <RowAction onClick={onMarcarVendido} disabled={busy} variant="sold"
              title="Reportar la venta: desbloquea comparables de cierre y sube tu puntaje">
              Marcar vendido
            </RowAction>
          )}
          <RowAction onClick={onEliminar} disabled={busy} variant="danger" title="Eliminar este listing">Eliminar</RowAction>
        </div>
      </div>
    </article>
  );
}

type FeaturedNivelInfo = {
  zona_codigo: string; zona_nombre: string | null; es_preferente: boolean;
  gratis_disponible: boolean; cupo_pago_restante: number; precio_mensual: number;
  /** ghl_stripe = link real · simulado = DEV · no_disponible = aún no se cobra en línea. */
  modo_pago?: "ghl_stripe" | "simulado" | "no_disponible";
};
type FeaturedOpciones = {
  listing_id: string;
  actual: { nivel: string; zona_codigo: string; tipo: string; fecha_fin: string | null } | null;
  niveles: { barrio?: FeaturedNivelInfo; comuna?: FeaturedNivelInfo };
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
    mutationFn: async (nivel: "barrio" | "comuna") => {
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
  const niveles = (["comuna", "barrio"] as const)  // comuna primero (cobertura > barrio)
    .map((nivel) => ({ nivel, info: data?.niveles?.[nivel] }))
    .filter((x): x is { nivel: "comuna" | "barrio"; info: FeaturedNivelInfo } => !!x.info);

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
                Destacado en <strong className="capitalize">{data.actual.nivel}</strong>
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
                  <span className="text-[13px] font-semibold capitalize" style={{ color: C.ink }}>
                    {nivel}{info.zona_nombre ? ` · ${info.zona_nombre}` : ""}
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
                      <button onClick={() => redimir.mutate(nivel)} disabled={busy}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-3 text-[12.5px] font-semibold text-white disabled:opacity-50"
                        style={{ background: C.brand }}>
                        <Sparkles className="h-3.5 w-3.5" /> Destacar gratis · {listing.operacion === "arriendo" ? "arriendo" : "venta"}
                      </button>
                    )}
                    {info.cupo_pago_restante > 0 && info.modo_pago === "no_disponible" ? (
                      <span className="text-[11.5px] leading-snug" style={{ color: C.muted }}>
                        Pagar en línea aún no está activo · {formatCOP(info.precio_mensual)}/mes
                      </span>
                    ) : info.cupo_pago_restante > 0 ? (
                      <button onClick={() => comprar.mutate(nivel)} disabled={busy}
                        className="inline-flex min-h-[36px] items-center rounded-lg px-3 text-[12.5px] font-semibold disabled:opacity-50"
                        style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
                        {info.gratis_disponible ? "Comprar otro" : "Destacar"} · {formatCOP(info.precio_mensual)}/mes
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
            El destacado sale dorado en el mapa y primero en la lista de su zona —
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
