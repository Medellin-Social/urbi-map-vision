import { useState, useRef, useEffect, useMemo, useCallback, useReducer } from "react";

import { ChevronDown, X, SlidersHorizontal, Search } from "@/lib/icons";
import { useIsPro } from "@/components/LockedField";
import { useLang, Name } from "@/lib/i18n";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { CurrencyToggle } from "@/components/CurrencyToggle";
import { useUnit } from "@/hooks/useUnit";
import { useIsTablet, useIsNarrowFilterBar } from "@/hooks/use-mobile";
import { useBarrioSearch } from "@/hooks/useBarrioSearch";
import { type Segmento } from "@/lib/segmento";
import type { SearchOption } from "@/lib/barrioSearch";
import { normSearch } from "@/lib/barrioSearch";
import type { MapTab } from "./MapNavbar";
import type { BarrioOption } from "@/lib/adapters";
import { C, PRICE_LABELS, SharedFilters, SortKey, habBanosLabel, precioLabel, tipoLabel, tipoOptionsFor, useAreaFieldText, usePriceFieldText } from "./map-filter/filterHelpers";
// Re-exports: map.tsx, MLSPanel y searchHistory los importan desde aquí.
export type { SharedFilters, SortKey } from "./map-filter/filterHelpers";
export { REQUISITO_OPTIONS, tipoOptionsFor } from "./map-filter/filterHelpers";
import { AMENIDADES_GROUPS, AmenidadesPanel, HabBanosPanel, PrecioPanel, RequisitosChips, TipoPanel, labelSm, panelBase } from "./map-filter/FilterPanels";

export const SORT_OPTIONS: { key: SortKey; es: string; en: string }[] = [
  { key: "destacados",     es: "Destacados",   en: "Featured" },
  { key: "precio_asc",     es: "Precio ↑",     en: "Price ↑" },
  { key: "precio_desc",    es: "Precio ↓",     en: "Price ↓" },
  { key: "precio_m2_asc",  es: "Precio/m² ↑",  en: "Price/m² ↑" },
  { key: "precio_m2_desc", es: "Precio/m² ↓",  en: "Price/m² ↓" },
  { key: "area_asc",       es: "Área ↑",       en: "Area ↑" },
  { key: "area_desc",      es: "Área ↓",       en: "Area ↓" },
];

/** Label of the combined sort + filters control, in both languages. */
export function sortFiltersLabel(lang: string, count = 0): string {
  const base = lang === "en" ? "Sort & filter" : "Ordenar & filtro";
  return count > 0 ? `${base} (${count})` : base;
}


export const EMPTY_SHARED_FILTERS: SharedFilters = {
  orden: "destacados",
  tipoOp: "todos",
  precioMin: null,
  precioMax: null,
  habitaciones: null,
  tipoInmueble: null,
  areaMin: null,
  areaMax: null,
  banos: null,
  antiguedad: null,
  estrato: null,
  diasMercado: null,
  amenidades: null,
  amoblado: null,
  busqueda: null,
  soloPromium: false,
  estadoInmueble: null,
  pisoMin: null,
  segmento: "residencial",
  ocultarDestacados: false,
  requisitos: null,
};


export const TAB_TIPO_OP: Record<MapTab, "venta" | "arriendo" | "todos"> = {
  buy:        "venta",
  rent:       "arriendo",
  sell:       "todos",
  agent:      "todos",
  simulator:  "todos",
  comparador: "todos",
};

// ─── Component ───────────────────────────────────────────────────────────────

type MapFilterBarProps = {
  activeTab: MapTab;
  onTabChange?: (tab: MapTab) => void;
  filters: SharedFilters;
  onFiltersChange: (f: Partial<SharedFilters>) => void;
  onResetAll?: () => void;
  allBarrios?: BarrioOption[];
  onBarrioNavigate?: (opt: BarrioOption) => void;
  onBarrioClear?: () => void;
  onSearchAll?: () => void;
  hasActiveScope?: boolean;
  // Cascader Comuna → Barrio (entre buscador y precio)
  activeComunaCd?: number | null;
  activeMunicipio?: string | null;
  selectedBarrioId?: number | null;
  onComunaSelect?: (cd: number | null, nombre: string | null, municipio?: string | null) => void;
  // En split-view la lista ocupa este % a la izquierda; el backdrop del dropdown
  // arranca ahí (solo tapa el mapa) para no bloquear el scroll de la lista.
  listWidthPct?: number;
};

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|\s|-)\p{L}/gu, (c) => c.toUpperCase());
}

type ComunaGroup = { cd: number | null; nombre: string; municipio?: string; barrios: BarrioOption[] };
function groupComunas(allBarrios?: BarrioOption[]): ComunaGroup[] {
  const m = new Map<number, ComunaGroup>();
  for (const b of allBarrios ?? []) {
    if (b.cd_comuna == null || !b.comuna) continue;
    let g = m.get(b.cd_comuna);
    if (!g) { g = { cd: b.cd_comuna, nombre: b.comuna, barrios: [] }; m.set(b.cd_comuna, g); }
    g.barrios.push(b);
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}
function groupMunicipios(allBarrios?: BarrioOption[]): ComunaGroup[] {
  const m = new Map<string, ComunaGroup>();
  for (const b of allBarrios ?? []) {
    if (b.cd_comuna != null) continue; // Medellín barrios have cd_comuna
    const mun = b.municipio?.toUpperCase();
    if (!mun || mun === "MEDELLÍN" || mun === "MEDELLIN" || mun === "—") continue;
    if (!m.has(mun)) m.set(mun, { cd: null, nombre: mun, municipio: mun, barrios: [] });
    m.get(mun)!.barrios.push(b);
  }
  return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
}

/** Dos filtros independientes: [Comunas ▾] [Barrios ▾] */
function ZonaDosFiltros({ allBarrios, activeComunaCd, activeMunicipio, selectedBarrioId, onComunaSelect, onBarrioNavigate }: {
  allBarrios?: BarrioOption[];
  activeComunaCd?: number | null;
  activeMunicipio?: string | null;
  selectedBarrioId?: number | null;
  onComunaSelect?: (cd: number | null, nombre: string | null, municipio?: string | null) => void;
  onBarrioNavigate?: (opt: BarrioOption) => void;
}) {
  const comunas       = useMemo(() => groupComunas(allBarrios),    [allBarrios]);
  const municipioGrps = useMemo(() => groupMunicipios(allBarrios), [allBarrios]);

  const activeGroup: ComunaGroup | null =
    activeComunaCd != null ? (comunas.find((c) => c.cd === activeComunaCd) ?? null) :
    activeMunicipio ? (municipioGrps.find((m) => m.municipio === activeMunicipio) ?? null) :
    null;

  const comunaValue =
    activeComunaCd != null ? String(activeComunaCd) :
    activeMunicipio ? `mun:${activeMunicipio}` : "";

  const selectStyle = (active: boolean): React.CSSProperties => ({
    height: 32, padding: "0 24px 0 10px", appearance: "none" as const,
    border: `1px solid ${active ? C.teal : C.border}`, borderRadius: 8,
    background: C.white,
    color: active ? C.tealDeep : C.ink,
    fontSize: 12, fontWeight: active ? 600 : 500,
    cursor: "pointer", outline: "none",
    backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236B5B45' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E")`,
    backgroundRepeat: "no-repeat",
    backgroundPosition: "right 7px center",
    minWidth: 0, maxWidth: 160,
  });

  const handleComuna = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const v = e.target.value;
    if (!v) { onComunaSelect?.(null, null); return; }
    if (v.startsWith("mun:")) {
      const mun = v.slice(4);
      const g = municipioGrps.find((m) => m.municipio === mun);
      onComunaSelect?.(null, g?.nombre ?? mun, mun);
    } else {
      const cd = Number(v);
      const g = comunas.find((c) => c.cd === cd);
      onComunaSelect?.(cd, g?.nombre ?? null);
    }
  };

  const barriosDeZona = activeGroup
    ? activeGroup.barrios.slice().sort((a, b) => a.nombre.localeCompare(b.nombre))
    : [];

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
      {/* Comunas */}
      <div style={{ position: "relative" }}>
        <select value={comunaValue} onChange={handleComuna} style={selectStyle(!!comunaValue)}>
          <option value="">Toda la ciudad</option>
          <optgroup label="Comunas Medellín">
            {comunas.map((c) => (
              <option key={c.cd} value={String(c.cd)}>{titleCase(c.nombre)}</option>
            ))}
          </optgroup>
          {municipioGrps.length > 0 && (
            <optgroup label="Otros municipios">
              {municipioGrps.map((g) => (
                <option key={g.municipio} value={`mun:${g.municipio}`}>{titleCase(g.nombre)}</option>
              ))}
            </optgroup>
          )}
        </select>
      </div>

      {/* Barrios — solo aparece cuando hay una zona activa */}
      {activeGroup && barriosDeZona.length > 0 && (() => {
        // Controlado: refleja el barrio realmente seleccionado (mlsBarrio) si cae en
        // esta zona; si no, muestra "Todo {Comuna}". Antes era defaultValue="" con
        // reset tras cada pick → siempre mostraba "Todo {Comuna}".
        const selectedInZone =
          selectedBarrioId != null && barriosDeZona.some((b) => b.id === selectedBarrioId)
            ? String(selectedBarrioId) : "";
        return (
        <div style={{ position: "relative" }}>
          <select
            value={selectedInZone}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) {
                // "Todo {Comuna}" → limpia el barrio volviendo al nivel comuna/municipio.
                onComunaSelect?.(activeGroup.cd, activeGroup.nombre, activeGroup.municipio ?? null);
                return;
              }
              const b = barriosDeZona.find((x) => String(x.id) === v);
              if (b) onBarrioNavigate?.(b);
            }}
            style={selectStyle(!!selectedInZone)}
          >
            <option value="">Todo {titleCase(activeGroup.nombre)}</option>
            {barriosDeZona.map((b) => (
              <option key={b.id} value={String(b.id)}>{titleCase(b.nombre)}</option>
            ))}
          </select>
        </div>
        );
      })()}
    </div>
  );
}


type DropdownId = "operacion" | "segmento" | "precio" | "habBanos" | "tipo" | "filtros" | "amenidades" | "requisitos";

function countActive(f: SharedFilters): number {
  let n = 0;
  if (f.orden !== "destacados") n++;
  if (f.precioMax !== null || f.precioMin !== null) n++;
  if (f.habitaciones !== null) n++;
  if (f.ocultarDestacados) n++;
  if (f.banos !== null) n++;
  if (f.tipoInmueble !== null && f.tipoInmueble.length > 0) n++;
  if (f.areaMin !== null || f.areaMax !== null) n++;
  if (f.antiguedad !== null) n++;
  if (f.estrato !== null && f.estrato.length > 0) n++;
  if (f.diasMercado !== null) n++;
  if (f.amoblado !== null) n++;
  if (f.busqueda !== null) n++;
  if (f.estadoInmueble !== null) n++;
  if (f.pisoMin !== null) n++;
  if (f.tipoOp === "arriendo" && (f.requisitos?.length ?? 0) > 0) n++;
  return n;
}

// ─── FilterPill ───────────────────────────────────────────────────────────────

function FilterPill({
  label, active, onClear, onClick, isOpen, computedLabel,
}: {
  label: string;
  active: boolean;
  onClear?: () => void;
  onClick: (anchor: HTMLElement) => void;
  isOpen: boolean;
  computedLabel?: boolean; // true if label text is lang-computed (e.g. COP/USD) rather than dict-translated
}) {
  return (
    <button
      onClick={(e) => onClick(e.currentTarget)}
      className="map-filter-pill"
      aria-expanded={isOpen}
      aria-haspopup="true"
      {...(active ? { "data-active": "1" } : {})}
      style={{
        display: "flex", alignItems: "center", gap: 4,
        background: active ? C.teal : C.white,
        color: active ? "#fff" : C.ink,
        border: `1px solid ${active ? C.teal : C.border}`,
        borderRadius: 8, padding: "0 10px",
        height: 32, minWidth: 44, fontSize: 12, fontWeight: 600,
        cursor: "pointer", whiteSpace: "nowrap",
        outline: isOpen && !active ? `2px solid ${C.teal}` : "none",
        outlineOffset: 1,
        transition: "all 0.12s",
        flexShrink: 0,
      }}
    >
      <span {...(computedLabel ? { "data-i18n-skip": "true" } : {})}>{label}</span>
      {active && onClear ? (
        <span
          role="button"
          tabIndex={0}
          aria-label="Quitar filtro"
          onClick={(e) => { e.stopPropagation(); onClear(); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onClear(); } }}
          style={{ marginLeft: 2, display: "flex", alignItems: "center", opacity: 0.85, padding: 4, margin: -4 }}
        >
          <X size={11} />
        </span>
      ) : (
        <ChevronDown
          size={11}
          style={{
            opacity: 0.55, marginLeft: 2,
            transform: isOpen ? "rotate(180deg)" : "none",
            transition: "transform 0.15s",
          }}
        />
      )}
    </button>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

// Pop-ups de filtro sin botón propio llevan "Aplicar" (Ken, 23-oct). Los filtros ya
// se aplican en vivo; el botón confirma y cierra. (Precio y amenidades ya traen el suyo.)
function PanelShell({ innerRef, style, onDone, en, children }: {
  innerRef: React.RefObject<HTMLDivElement | null>;
  style: React.CSSProperties;
  onDone: () => void;
  en: boolean;
  children: React.ReactNode;
}) {
  return (
    <div ref={innerRef} style={style}>
      {children}
      <div style={{ position: "sticky", bottom: 0, marginTop: 6, background: "#fff", border: `1px solid ${C.border}`, borderRadius: 12, padding: 8 }}>
        <button type="button" onClick={onDone} data-i18n-skip
          style={{ width: "100%", minHeight: 36, borderRadius: 8, background: C.teal, color: "#fff", border: "none", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
          {en ? "Apply" : "Aplicar"}
        </button>
      </div>
    </div>
  );
}

export function MapFilterBar({
  activeTab, onTabChange, filters, onFiltersChange, onResetAll, allBarrios, onBarrioNavigate, onBarrioClear,
  activeComunaCd, activeMunicipio, selectedBarrioId, onComunaSelect, listWidthPct = 0,
}: MapFilterBarProps) {
  const isPro = useIsPro();
  const { lang } = useLang();
  const pf = usePriceFormat();
  const { unit } = useUnit();
  const areaUnitLabel = unit === "sqft" ? "ft²" : "m²";
  const areaMinField = useAreaFieldText(filters.areaMin, unit, (m2) => onFiltersChange({ areaMin: m2 }));
  const areaMaxField = useAreaFieldText(filters.areaMax, unit, (m2) => onFiltersChange({ areaMax: m2 }));
  const precioMinField = usePriceFieldText(filters.precioMin, pf, (cop) => {
    if (cop !== null && filters.precioMax !== null && cop > filters.precioMax) return;
    onFiltersChange({ precioMin: cop });
  });
  const precioMaxField = usePriceFieldText(filters.precioMax, pf, (cop) => {
    if (cop !== null && filters.precioMin !== null && cop < filters.precioMin) return;
    onFiltersChange({ precioMax: cop });
  });
  const [open, setOpen] = useState<DropdownId | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileMore, setMobileMore] = useState(false);
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [, bumpLayout] = useReducer((n: number) => n + 1, 0);  // re-render to re-measure anchors on resize/scroll
  // "Compacto" (toggle + hoja de filtros) en móvil Y TABLET: la fila desktop con los
  // 9 filtros solo cabe en ≥lg (1024). Entre 768-1024 se desbordaba y cortaba los
  // filtros de la derecha. Por eso el breakpoint de la barra es tablet (<1024), no móvil.
  const isMobile = useIsTablet();
  const barRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // <1180px: layout móvil de 2 filas (buscador arriba = filtro principal estilo
  // Zillow, controles abajo). Render JS (no CSS dual) → un solo <input>/ref de
  // búsqueda montado (dos montados pelean por searchInputRef y el popover ancla mal).
  // useSyncExternalStore (SSR-safe) en vez de leer window → sin mismatch de hidratación.
  const narrow = useIsNarrowFilterBar();
  // Publica la altura REAL de la barra (48 desktop / ~96 móvil 2-filas) para que los
  // offsets del mapa (carrusel, "volver", controles) se auto-ajusten sin números mágicos.
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof document === "undefined") return;
    const pub = () => document.documentElement.style.setProperty("--filter-bar-h", `${el.offsetHeight}px`);
    pub();
    const ro = new ResizeObserver(pub);
    ro.observe(el);
    return () => ro.disconnect();
  }, [narrow]);

  // ── Search autocomplete state ──────────────────────────────────────────────
  const [searchQ, setSearchQ] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchSelected, setSearchSelected] = useState<BarrioOption | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const suggestionsRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  // Commit de `busqueda` al padre DIFERIDO: escribir sharedFilters en cada tecla
  // re-renderiza todo el mapa y le roba el foco al input (solo entraba 1 letra).
  const busquedaTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync when busqueda cleared externally (Reset All)
  useEffect(() => {
    if (!filters.busqueda) { setSearchQ(""); setSearchSelected(null); }
  }, [filters.busqueda]);

  const suggestions = useBarrioSearch(searchQ, allBarrios);

  // Buscar también por COMUNA/municipio: seleccionar la zona completa (no solo un
  // barrio). Aparecen arriba en el dropdown y enrutan a onComunaSelect.
  const comunaMatches = useMemo(() => {
    const nq = normSearch(searchQ);
    if (nq.length < 2) return [];
    const comunas = groupComunas(allBarrios)
      .filter((c) => c.cd != null && normSearch(c.nombre).includes(nq))
      .map((c) => ({ cd: c.cd as number, nombre: c.nombre, municipio: null as string | null }));
    const muns = groupMunicipios(allBarrios)
      .filter((m) => normSearch(m.nombre).includes(nq))
      .map((m) => ({ cd: null as number | null, nombre: m.nombre, municipio: m.municipio ?? null }));
    return [...comunas, ...muns].slice(0, 5);
  }, [searchQ, allBarrios]);

  const handleSearchSelect = useCallback((opt: SearchOption) => {
    if (busquedaTimer.current) clearTimeout(busquedaTimer.current);
    setSearchSelected(opt);
    setSearchQ(opt.label);
    setSearchOpen(false);
    onFiltersChange({ busqueda: null });
    onBarrioNavigate?.(opt);
  }, [onBarrioNavigate, onFiltersChange]);

  const handleComunaFromSearch = useCallback((m: { cd: number | null; nombre: string; municipio: string | null }) => {
    if (busquedaTimer.current) clearTimeout(busquedaTimer.current);
    setSearchSelected(null);
    setSearchQ(titleCase(m.nombre));
    setSearchOpen(false);
    onFiltersChange({ busqueda: null });
    onComunaSelect?.(m.cd, m.nombre, m.municipio ?? undefined);
  }, [onComunaSelect, onFiltersChange]);

  const handleSearchClear = useCallback(() => {
    if (busquedaTimer.current) clearTimeout(busquedaTimer.current);
    setSearchQ("");
    setSearchSelected(null);
    setSearchOpen(false);
    onFiltersChange({ busqueda: null });
    onBarrioClear?.();
  }, [onBarrioClear, onFiltersChange]);

  const toggle = (id: DropdownId, a: HTMLElement) => {
    setAnchorEl(a);
    setOpen((p) => (p === id ? null : id));
  };
  const close  = () => setOpen(null);

  // Dropdown/suggestion positions are measured at render; re-render on resize, scroll,
  // orientation and visual-viewport changes (keyboard) so they never drift or clip.
  const needsTracking = open !== null || searchOpen;
  useEffect(() => {
    if (!needsTracking) return;
    const on = () => bumpLayout();
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", on);
    window.addEventListener("scroll", on, true);
    window.visualViewport?.addEventListener("resize", on);
    window.visualViewport?.addEventListener("scroll", on);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", on);
      window.removeEventListener("scroll", on, true);
      window.visualViewport?.removeEventListener("resize", on);
      window.visualViewport?.removeEventListener("scroll", on);
    };
  }, [needsTracking]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!searchRef.current?.contains(t) && !suggestionsRef.current?.contains(t)) setSearchOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  if (activeTab === "agent" || activeTab === "simulator" || activeTab === "comparador") return null;

  const isRent     = activeTab === "rent";
  const activeCount = countActive(filters);
  const precioActive     = filters.precioMax !== null || filters.precioMin !== null;
  const tipoActive       = (filters.tipoInmueble?.length ?? 0) > 0;

  // ── Sell tab: barrio selector ──────────────────────────────────────────────
  const sellContent = (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ fontSize: 12, color: C.muted, fontWeight: 500 }}>Analiza tu barrio:</span>
      <select
        defaultValue=""
        onChange={(e) => {
          const opt = allBarrios?.find((b) => String(b.id) === e.target.value);
          if (opt) onBarrioNavigate?.(opt);
        }}
        style={{
          border: `1px solid ${C.border}`, borderRadius: 8,
          padding: "5px 12px", fontSize: 12, background: C.white,
          color: C.ink, outline: "none", cursor: "pointer", minWidth: 220,
        }}
      >
        <option value="">Selecciona un barrio...</option>
        {allBarrios?.map((b) => (
          <option key={b.id} value={b.id}>
            <Name>{b.nombre}</Name> – {b.municipio}
          </option>
        ))}
      </select>
    </div>
  );

  // ── Desktop pill row ───────────────────────────────────────────────────────
  const habBanosActive = filters.habitaciones !== null || filters.banos !== null;
  const filtrosCount = [
    filters.orden !== "destacados",
    (filters.estrato?.length ?? 0) > 0,
    filters.diasMercado !== null,
    filters.areaMin !== null || filters.areaMax !== null,
    filters.estadoInmueble !== null,
    filters.pisoMin !== null,
    filters.ocultarDestacados,
  ].filter(Boolean).length;
  const amenCount = filters.amenidades?.length ?? 0;
  const reqCount = filters.requisitos?.length ?? 0;

  // Pills rápidos (Precio / Hab-Baños / Tipo) — compartidos por la fila desktop y la
  // barra móvil scrollable, para que el look Zillow (pills) exista en ambas.
  const quickPills = (
    <>
      <div style={{ position: "relative", flexShrink: 0 }}>
        <FilterPill
          label={precioLabel(filters, isRent, lang, pf.formatPriceCompact)}
          active={precioActive}
          onClear={() => onFiltersChange({ precioMin: null, precioMax: null })}
          onClick={(a) => toggle("precio", a)}
          isOpen={open === "precio"}
          computedLabel
        />
      </div>
      <div style={{ position: "relative", flexShrink: 0 }}>
        <FilterPill
          label={habBanosLabel(filters)}
          active={habBanosActive}
          onClear={habBanosActive ? () => onFiltersChange({ habitaciones: null, banos: null }) : undefined}
          onClick={(a) => toggle("habBanos", a)}
          isOpen={open === "habBanos"}
        />
      </div>
      <div style={{ position: "relative", flexShrink: 0 }}>
        <FilterPill
          label={tipoLabel(filters)}
          active={tipoActive}
          onClear={tipoActive ? () => onFiltersChange({ tipoInmueble: null }) : undefined}
          onClick={(a) => toggle("tipo", a)}
          isOpen={open === "tipo"}
        />
      </div>
    </>
  );

  // Buscador barrio/municipio — en móvil (<1180) es el filtro PRINCIPAL (fila de
  // arriba, ancho completo, estilo Zillow); en desktop va inline en la barra (210px).
  const searchBox = (
    <div ref={searchRef} style={{ position: "relative", flexShrink: 0, width: narrow ? "100%" : undefined }}>
      <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: C.muted, pointerEvents: "none", zIndex: 1 }} />
      <input
        ref={searchInputRef}
        type="text"
        placeholder="Buscar barrio o municipio..."
        aria-label="Buscar barrio o municipio"
        value={searchQ}
        onChange={(e) => {
          const v = e.target.value;
          setSearchQ(v);
          setSearchSelected(null);
          setSearchOpen(!!v.trim());
          // Diferido (350ms): no reescribir sharedFilters en cada tecla → el padre
          // no re-renderiza el mapa entero por letra y el input conserva el foco.
          if (busquedaTimer.current) clearTimeout(busquedaTimer.current);
          busquedaTimer.current = setTimeout(() => onFiltersChange({ busqueda: v || null }), 350);
        }}
        onFocus={() => {
          if (searchQ.trim()) setSearchOpen(true);
        }}
        style={{
          height: narrow ? 38 : 32, paddingLeft: 28, paddingRight: (searchQ || searchSelected) ? 26 : 10,
          border: `1px solid ${searchSelected ? C.teal : searchQ ? C.teal : C.border}`,
          // fontSize ≥16 en móvil: iOS Safari auto-zoomea al enfocar un input <16px
          // y no vuelve atrás (el user queda haciendo zoom-out a mano). 16 lo evita.
          borderRadius: 8, fontSize: narrow ? 16 : 12, color: C.ink, background: C.white,
          outline: "none", width: narrow ? "100%" : 210, flexShrink: 0,
        }}
      />
      {(searchQ || searchSelected) && (
        <button
          onClick={handleSearchClear}
          aria-label="Limpiar búsqueda"
          style={{ position: "absolute", right: 0, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", cursor: "pointer", color: C.muted, display: "flex", padding: 9, zIndex: 1 }}
        >
          <X size={12} />
        </button>
      )}
    </div>
  );

  const desktopContent = (
    <div style={{ display: "flex", alignItems: "center", gap: 7, overflowX: "auto", paddingBottom: 2 }}>

      {searchBox}

      {/* Zona: 2 filtros separados — Comunas | Barrios */}
      <ZonaDosFiltros
        allBarrios={allBarrios}
        activeComunaCd={activeComunaCd}
        activeMunicipio={activeMunicipio}
        selectedBarrioId={selectedBarrioId}
        onComunaSelect={onComunaSelect}
        onBarrioNavigate={onBarrioNavigate}
      />

      {/* Separador visual */}
      <div style={{ width: 1, height: 20, background: C.border, flexShrink: 0, margin: "0 2px" }} />

      {/* Precio / Hab-Baños / Tipo (pills compartidos con móvil) */}
      {quickPills}

      {/* Ordenar por & filtros */}
      <div style={{ position: "relative", flexShrink: 0 }} data-i18n-skip>
        <FilterPill
          label={sortFiltersLabel(lang, filtrosCount)}
          active={filtrosCount > 0}
          onClear={filtrosCount > 0 ? () => onFiltersChange({ orden: "destacados", antiguedad: null, estrato: null, diasMercado: null, soloPromium: false, areaMin: null, areaMax: null, estadoInmueble: null, pisoMin: null, ocultarDestacados: false }) : undefined}
          onClick={(a) => toggle("filtros", a)}
          isOpen={open === "filtros"}
        />
      </div>

      {/* Amenidades */}
      <div style={{ position: "relative", flexShrink: 0 }}>
        <FilterPill
          label={amenCount > 0 ? `Amenidades (${amenCount})` : "Amenidades"}
          active={amenCount > 0}
          onClear={amenCount > 0 ? () => onFiltersChange({ amenidades: null }) : undefined}
          onClick={(a) => toggle("amenidades", a)}
          isOpen={open === "amenidades"}
        />
      </div>

      {/* Requisitos para arrendar — solo en Arrendar */}
      {isRent && (
        <div style={{ position: "relative", flexShrink: 0 }}>
          <FilterPill
            label={reqCount > 0 ? `Requisitos (${reqCount})` : "Requisitos"}
            active={reqCount > 0}
            onClear={reqCount > 0 ? () => onFiltersChange({ requisitos: null }) : undefined}
            onClick={(a) => toggle("requisitos", a)}
            isOpen={open === "requisitos"}
          />
        </div>
      )}

      {/* Clear all */}
      {activeCount > 0 && (
        <button
          onClick={onResetAll}
          style={{
            background: "none", border: "none", color: C.teal,
            fontSize: 12, fontWeight: 600, cursor: "pointer",
            padding: "0 4px", flexShrink: 0,
          }}
        >
          Limpiar
        </button>
      )}
    </div>
  );

  const segBtn = (id: Segmento, label: string) => (
    <button
      key={id}
      type="button"
      data-testid={`segmento-${id}`}
      aria-pressed={filters.segmento === id}
      onClick={() => onFiltersChange({ segmento: id })}
      style={{
        border: "none", background: filters.segmento === id ? C.ink : "transparent",
        color: filters.segmento === id ? "#fff" : C.muted, padding: "5px 12px",
        minHeight: isMobile ? 44 : 30, flex: isMobile ? 1 : undefined,
        fontSize: isMobile ? 14 : 12, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap",
      }}
    >
      {label}
    </button>
  );
  // Residencial/Comercial = dropdown (igual que Comprar/Arrendar), no toggle de 2 botones.
  const segmentToggle = (
    <div style={{ position: "relative", flexShrink: 0 }}>
      <FilterPill
        label={filters.segmento === "comercial" ? (lang === "en" ? "Commercial" : "Comercial") : (lang === "en" ? "Residential" : "Residencial")}
        active={false}
        onClick={(a) => toggle("segmento", a)}
        isOpen={open === "segmento"}
        computedLabel
      />
    </div>
  );

  // ── Mobile bottom sheet ────────────────────────────────────────────────────
  const mobileSheet = mobileOpen && (
    <div
      style={{
        position: "fixed", inset: 0, zIndex: 100,
        background: "rgba(0,0,0,0.45)",
        display: "flex", flexDirection: "column", justifyContent: "flex-end",
      }}
      onClick={() => setMobileOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#fff", borderRadius: "16px 16px 0 0",
          padding: "20px 20px calc(32px + env(safe-area-inset-bottom))", maxHeight: "80dvh", overflowY: "auto",
          width: "100%", maxWidth: "100%", boxSizing: "border-box", overflowX: "hidden",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <span style={{ fontSize: 16, fontWeight: 700, color: C.ink }} data-i18n-skip>{sortFiltersLabel(lang)}</span>
          <button onClick={() => setMobileOpen(false)} aria-label="Cerrar" style={{ background: "none", border: "none", cursor: "pointer", color: C.muted, minWidth: 44, minHeight: 44, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={20} />
          </button>
        </div>

        {/* Ordenar por — primera opción de la hoja */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm} data-i18n-skip>{lang === "en" ? "Sort by" : "Ordenar por"}</span>
          <select
            data-testid="orden-select-mobile"
            data-i18n-skip
            value={filters.orden}
            onChange={(e) => onFiltersChange({ orden: e.target.value as SortKey })}
            style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${filters.orden !== "destacados" ? C.teal : C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 10px", fontSize: 16, color: C.ink, background: "#fff", cursor: "pointer" }}
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>{lang === "en" ? o.en : o.es}</option>
            ))}
          </select>
        </div>

        {/* Segmento */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Tipo de propiedad</span>
          {segmentToggle}
        </div>

        {/* Zona: Toda la ciudad → comuna → barrio (selects nativos) */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Zona</span>
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={activeComunaCd != null ? String(activeComunaCd) : (activeMunicipio ? `mun:${activeMunicipio}` : "")}
              onChange={(e) => {
                const v = e.target.value;
                // Cerrar la hoja tras elegir zona (igual que el sub-select de barrio):
                // si no, la hoja tapa el mapa y el filtro parece no aplicar ("no filtra").
                if (!v) { onComunaSelect?.(null, null); setMobileOpen(false); return; }
                if (v.startsWith("mun:")) {
                  const mun = v.slice(4);
                  const g = groupMunicipios(allBarrios).find((x) => x.municipio === mun);
                  if (g) onComunaSelect?.(null, g.nombre, g.municipio);
                  setMobileOpen(false);
                  return;
                }
                const c = groupComunas(allBarrios).find((g) => String(g.cd) === v);
                if (c) onComunaSelect?.(c.cd as number, c.nombre);
                setMobileOpen(false);
              }}
              style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 10px", fontSize: 16, color: C.ink, background: "#fff" }}
            >
              <option value="">Toda la ciudad</option>
              <optgroup label="Comunas Medellín">
                {groupComunas(allBarrios).map((c) => (
                  <option key={c.cd} value={c.cd!}>{titleCase(c.nombre)}</option>
                ))}
              </optgroup>
              {groupMunicipios(allBarrios).length > 0 && (
                <optgroup label="Otros municipios">
                  {groupMunicipios(allBarrios).map((g) => (
                    <option key={g.municipio} value={`mun:${g.municipio}`}>{titleCase(g.nombre)}</option>
                  ))}
                </optgroup>
              )}
            </select>
            {activeComunaCd != null && (() => {
              const comunaG = groupComunas(allBarrios).find((g) => g.cd === activeComunaCd);
              const barrios = comunaG?.barrios ?? [];
              const selInZone =
                selectedBarrioId != null && barrios.some((b) => b.id === selectedBarrioId)
                  ? String(selectedBarrioId) : "";
              return (
              <select
                value={selInZone}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) { onComunaSelect?.(activeComunaCd, comunaG?.nombre ?? null); setMobileOpen(false); return; }
                  const b = barrios.find((x) => String(x.id) === v);
                  if (b) { onBarrioNavigate?.(b); setMobileOpen(false); }
                }}
                style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 10px", fontSize: 16, color: C.ink, background: "#fff" }}
              >
                <option value="">Toda la comuna</option>
                {barrios.slice().sort((a, b) => a.nombre.localeCompare(b.nombre))
                  .map((b) => <option key={b.id} value={b.id}>{titleCase(b.nombre)}</option>)}
              </select>
              );
            })()}
          </div>
        </div>

        {/* Precio */}
        <div style={{ marginBottom: 20 }}>
          {/* one complete label per variant (no "Precio / mes" + "(COP)" concatenation for the dictionary to half-translate) */}
          <span style={labelSm} data-i18n-skip>{PRICE_LABELS[lang === "en" ? "en" : "es"][isRent ? "rent" : "sale"][pf.currency === "USD" ? "USD" : "COP"]}</span>
          <span style={{ marginLeft: 8 }}><CurrencyToggle compact /></span>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              type="text" inputMode="numeric" autoComplete="off" placeholder="Mínimo" aria-label="Precio mínimo" value={precioMinField.text}
              onChange={(e) => precioMinField.handleChange(e.target.value)}
              style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 12px", fontSize: 16, outline: "none", color: C.ink, background: "#fff" }}
            />
            <input
              type="text" inputMode="numeric" autoComplete="off" placeholder="Máximo" aria-label="Precio máximo" value={precioMaxField.text}
              onChange={(e) => precioMaxField.handleChange(e.target.value)}
              style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 12px", fontSize: 16, outline: "none", color: C.ink, background: "#fff" }}
            />
          </div>
        </div>

        {/* Habitaciones */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Habitaciones</span>
          <div style={{ display: "flex", gap: 6 }}>
            {[null, 0, 1, 2, 3, 4].map((h, i) => (
              <button
                key={String(h)}
                onClick={() => onFiltersChange({ habitaciones: h })}
                style={{
                  flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, fontSize: 12,
                  border: `1px solid ${filters.habitaciones === h ? C.teal : C.border}`,
                  background: filters.habitaciones === h ? C.teal : C.white,
                  color: filters.habitaciones === h ? "#fff" : C.ink,
                  cursor: "pointer",
                }}
              >
                {["Todas", "Studio (0)", "1+", "2+", "3+", "4+"][i]}
              </button>
            ))}
          </div>
        </div>

        {/* Tipo */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Tipo de inmueble</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {tipoOptionsFor(filters.segmento).map((opt) => {
              const active = (filters.tipoInmueble ?? []).includes(opt.value);
              return (
                <button
                  key={opt.value}
                  onClick={() => {
                    const sel = filters.tipoInmueble ?? [];
                    const next = active ? sel.filter((v) => v !== opt.value) : [...sel, opt.value];
                    onFiltersChange({ tipoInmueble: next.length === 0 ? null : next });
                  }}
                  style={{
                    minHeight: 44, padding: "6px 12px", borderRadius: 8, fontSize: 12,
                    border: `1px solid ${active ? C.teal : C.border}`,
                    background: active ? C.teal : C.white,
                    color: active ? "#fff" : C.ink,
                    cursor: "pointer",
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {activeTab === "buy" && (
          <>
            {/* Baños */}
            <div style={{ marginBottom: 20 }}>
              <span style={labelSm}>Baños</span>
              <div style={{ display: "flex", gap: 6 }}>
                {[null, 1, 2, 3, 4].map((b, i) => (
                  <button
                    key={String(b)}
                    onClick={() => onFiltersChange({ banos: b })}
                    style={{
                      flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, fontSize: 12,
                      border: `1px solid ${filters.banos === b ? C.teal : C.border}`,
                      background: filters.banos === b ? C.teal : C.white,
                      color: filters.banos === b ? "#fff" : C.ink,
                      cursor: "pointer",
                    }}
                  >
                    {["Todos", "1+", "2+", "3+", "4+"][i]}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Estado del inmueble */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Estado del inmueble</span>
          <div style={{ display: "flex", gap: 6 }}>
            {[{ value: null, label: "Cualquiera" }, { value: "Nuevo", label: "Nuevo" }, { value: "Usado", label: "Usado" }].map((opt) => (
              <button
                key={String(opt.value)}
                onClick={() => onFiltersChange({ estadoInmueble: opt.value as "Nuevo" | "Usado" | null })}
                style={{
                  flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, fontSize: 12,
                  border: `1px solid ${filters.estadoInmueble === opt.value ? C.teal : C.border}`,
                  background: filters.estadoInmueble === opt.value ? C.teal : C.white,
                  color: filters.estadoInmueble === opt.value ? "#fff" : C.ink,
                  cursor: "pointer",
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Piso mínimo */}
        <div style={{ marginBottom: 20 }}>
          <span style={labelSm}>Piso mínimo</span>
          <div style={{ display: "flex", gap: 6 }}>
            {[null, 1, 5, 10, 20].map((p) => {
              const active = filters.pisoMin === p;
              return (
                <button
                  key={String(p)}
                  onClick={() => onFiltersChange({ pisoMin: p })}
                  style={{
                    flex: 1, minHeight: 44, padding: "8px 0", borderRadius: 8, fontSize: 12,
                    border: `1px solid ${active ? C.teal : C.border}`,
                    background: active ? C.teal : C.white,
                    color: active ? "#fff" : C.ink,
                    cursor: "pointer",
                  }}
                >
                  {p === null ? "Cualquiera" : `${p}+`}
                </button>
              );
            })}
          </div>
        </div>

        {/* Requisitos para arrendar — visible (no plegado): es la pregunta clave de quien arrienda */}
        {isRent && (
          <div style={{ marginBottom: 20 }}>
            <span style={labelSm}>Requisitos para arrendar</span>
            <RequisitosChips touch current={filters.requisitos ?? []} onChange={(next) => onFiltersChange({ requisitos: next })} />
          </div>
        )}

        {/* Más filtros — expandible (Área, Estrato, Tiempo en mercado, Amenidades) */}
        <button
          onClick={() => setMobileMore((v) => !v)}
          style={{
            display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%",
            background: "none", border: "none", padding: "2px 0 16px", cursor: "pointer",
            color: C.teal, fontSize: 13, fontWeight: 700,
          }}
        >
          <span>{mobileMore ? "Menos filtros" : "Más filtros"}</span>
          <ChevronDown size={16} style={{ transform: mobileMore ? "rotate(180deg)" : "none", transition: "transform .15s" }} />
        </button>

        {mobileMore && (
          <>
            {/* Área */}
            <div style={{ marginBottom: 20 }}>
              <span style={labelSm}>Área {areaUnitLabel}</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="number" placeholder="Mínimo" aria-label="Área mínima" value={areaMinField.text}
                  onChange={(e) => areaMinField.handleChange(e.target.value)}
                  style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 12px", fontSize: 16, outline: "none", color: C.ink, background: "#fff" }}
                />
                <input
                  type="number" placeholder="Máximo" aria-label="Área máxima" value={areaMaxField.text}
                  onChange={(e) => areaMaxField.handleChange(e.target.value)}
                  style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, minHeight: 44, padding: "8px 12px", fontSize: 16, outline: "none", color: C.ink, background: "#fff" }}
                />
              </div>
            </div>

            {/* Estrato */}
            <div style={{ marginBottom: 20 }}>
              <span style={labelSm}>Estrato</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {[1, 2, 3, 4, 5, 6].map((e) => {
                  const active = (filters.estrato ?? []).includes(e);
                  return (
                    <button
                      key={e}
                      onClick={() => {
                        const cur = filters.estrato ?? [];
                        const next = active ? cur.filter((x) => x !== e) : [...cur, e];
                        onFiltersChange({ estrato: next.length === 0 ? null : next });
                      }}
                      style={{
                        flex: 1, minWidth: 40, padding: "8px 0", borderRadius: 8, fontSize: 12, fontWeight: 700,
                        border: `1px solid ${active ? C.teal : C.border}`,
                        background: active ? C.teal : C.white, color: active ? "#fff" : C.ink, cursor: "pointer",
                      }}
                    >
                      {e}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Amenidades */}
            <div style={{ marginBottom: 20 }}>
              <span style={labelSm}>Amenidades</span>
              {(() => {
                const merged = [...(filters.amenidades ?? []), ...(filters.amoblado ? ["amoblado"] : [])];
                return (
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {AMENIDADES_GROUPS.flatMap((g) => g.items).map(({ key, label }) => {
                      const active = merged.includes(key);
                      return (
                        <button
                          key={key}
                          onClick={() => {
                            const next = active ? merged.filter((k) => k !== key) : [...merged, key];
                            const hasAmoblado = next.includes("amoblado");
                            const rest = next.filter((k) => k !== "amoblado");
                            onFiltersChange({ amenidades: rest.length === 0 ? null : rest, amoblado: hasAmoblado ? true : null });
                          }}
                          style={{
                            minHeight: 44, padding: "6px 12px", borderRadius: 8, fontSize: 12,
                            border: `1px solid ${active ? C.teal : C.border}`,
                            background: active ? C.teal : C.white, color: active ? "#fff" : C.ink, cursor: "pointer",
                          }}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          </>
        )}

        <div style={{ display: "flex", gap: 10, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
          <button
            onClick={() => { onResetAll?.(); setMobileOpen(false); }}
            style={{ flex: 1, minHeight: 44, padding: "12px", borderRadius: 10, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 13, cursor: "pointer" }}
          >
            Limpiar todo
          </button>
          <button
            onClick={() => setMobileOpen(false)}
            style={{ flex: 2, minHeight: 44, padding: "12px", borderRadius: 10, background: C.teal, color: "#fff", border: "none", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            Aplicar filtros
          </button>
        </div>
      </div>
    </div>
  );

  // ── Floating dropdown (fixed-positioned sibling to escape stacking context) ──
  const anchor = anchorEl && anchorEl.isConnected ? anchorEl.getBoundingClientRect() : null;
  const vw = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024;
  const wrapStyle: React.CSSProperties | null = anchor ? {
    position: "fixed",
    top: anchor.bottom + 4,
    // En móvil (angosto) el panel es casi full-width (maxWidth=100vw-16) → anclarlo al
    // pill lo desborda por la derecha; se alinea a la izquierda con 8px de margen.
    left: vw < 640 ? 8 : Math.max(8, Math.min(anchor.left, vw - 300)),
    maxWidth: "calc(100vw - 16px)",
    maxHeight: "calc(100dvh - 120px)",
    overflowY: "auto",
    zIndex: 200,
  } : null;

  const activePanel = open && wrapStyle ? (() => {
    switch (open) {
      case "precio":
        return (
          <div ref={dropdownRef} style={wrapStyle}>
            <PrecioPanel filters={filters} isRent={isRent} onChange={onFiltersChange} onClose={close} lang={lang} fmtPrice={pf.formatPriceCompact} minField={precioMinField} maxField={precioMaxField} currency={pf.currency} />
          </div>
        );
      case "habBanos":
        return (
          <PanelShell innerRef={dropdownRef} style={wrapStyle} onDone={close} en={lang === "en"}>
            <HabBanosPanel filters={filters} onChange={onFiltersChange} />
          </PanelShell>
        );
      case "tipo":
        return (
          <PanelShell innerRef={dropdownRef} style={wrapStyle} onDone={close} en={lang === "en"}>
            <TipoPanel filters={filters} onChange={onFiltersChange} />
          </PanelShell>
        );
      case "amenidades":
        return (
          <div ref={dropdownRef} style={wrapStyle}>
            <AmenidadesPanel
              current={[...(filters.amenidades ?? []), ...(filters.amoblado ? ["amoblado"] : [])]}
              onChange={(keys) => {
                const hasAmoblado = keys.includes("amoblado");
                const rest = keys.filter(k => k !== "amoblado");
                onFiltersChange({ amenidades: rest.length === 0 ? null : rest, amoblado: hasAmoblado ? true : null });
              }}
              onClose={close}
            />
          </div>
        );
      case "requisitos":
        return (
          // Sin PanelShell (sin "Aplicar"): los chips filtran al instante (pedido 2026-12-12).
          <div ref={dropdownRef} style={wrapStyle}>
            <div style={{ ...panelBase, maxWidth: 340 }}>
              <span style={labelSm}>Requisitos para arrendar</span>
              <RequisitosChips current={filters.requisitos ?? []} onChange={(next) => onFiltersChange({ requisitos: next })} />
            </div>
          </div>
        );
      case "segmento":
        return (
          <div ref={dropdownRef} style={{ ...wrapStyle, maxWidth: undefined, width: 220 }}>
            <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 10, padding: 6, boxShadow: "0 12px 30px rgba(26,18,8,0.14)" }}>
              {(["residencial", "comercial"] as const).map((id) => (
                <button
                  key={id}
                  onClick={() => { onFiltersChange({ segmento: id }); close(); }}
                  style={{
                    display: "flex", width: "100%", alignItems: "center", gap: 8,
                    padding: "11px 12px", borderRadius: 8, border: "none",
                    background: filters.segmento === id ? "#E7F4EC" : "transparent",
                    color: C.ink, fontSize: 14, fontWeight: filters.segmento === id ? 700 : 500,
                    cursor: "pointer", textAlign: "left",
                  }}
                >
                  <span data-i18n-skip>{id === "residencial" ? (lang === "en" ? "Residential" : "Residencial") : (lang === "en" ? "Commercial" : "Comercial")}</span>
                </button>
              ))}
            </div>
          </div>
        );
      case "operacion":
        return (
          <div ref={dropdownRef} style={{ ...wrapStyle, maxWidth: undefined, width: 190 }}>
            <div style={{ background: C.white, border: `1px solid ${C.border}`, borderRadius: 10, padding: 6, boxShadow: "0 12px 30px rgba(26,18,8,0.14)" }}>
              {(["buy", "rent"] as const).map((id) => (
                <button
                  key={id}
                  onClick={() => { onTabChange?.(id); close(); }}
                  style={{
                    display: "flex", width: "100%", alignItems: "center", gap: 8,
                    padding: "11px 12px", borderRadius: 8, border: "none",
                    background: activeTab === id ? "#E7F4EC" : "transparent",
                    color: C.ink, fontSize: 14, fontWeight: activeTab === id ? 700 : 500,
                    cursor: "pointer", textAlign: "left",
                  }}
                >
                  <span data-i18n-skip>{id === "buy" ? (lang === "en" ? "Buy" : "Comprar") : (lang === "en" ? "Rent" : "Arrendar")}</span>
                </button>
              ))}
            </div>
          </div>
        );
      case "filtros": {
        const proTeasers = isRent
          ? [
              { label: "Canon mediano del barrio", desc: "¿Está por encima o debajo del mercado?" },
              { label: "Evolución de arriendos",   desc: "Cómo ha cambiado el precio en la zona" },
              { label: "Historial de disponibilidad", desc: "Cuánto tarda en arrendarse ese tipo" },
            ]
          : [
              { label: "Buenas ofertas", desc: "Propiedades bajo la mediana del barrio" },
              { label: "Yield mínimo",   desc: "Rentabilidad para inversores" },
              { label: "Score de zona",  desc: "Calidad y potencial del barrio" },
            ];

        return (
          <PanelShell innerRef={dropdownRef} style={wrapStyle} onDone={close} en={lang === "en"}>
            <div style={{ ...panelBase, minWidth: 300 }}>
              <span style={{ ...labelSm, fontSize: 13, fontWeight: 700, marginBottom: 16 }} data-i18n-skip>
                {sortFiltersLabel(lang)}
              </span>

              {/* Ordenar por */}
              <span style={labelSm} data-i18n-skip>{lang === "en" ? "Sort by" : "Ordenar por"}</span>
              <select
                data-testid="orden-select"
                data-i18n-skip
                value={filters.orden}
                onChange={(e) => onFiltersChange({ orden: e.target.value as SortKey })}
                style={{ width: "100%", boxSizing: "border-box", border: `1px solid ${filters.orden !== "destacados" ? C.teal : C.border}`, borderRadius: 8, height: 34, padding: "0 10px", fontSize: 12, color: C.ink, background: C.white, cursor: "pointer", marginBottom: 16 }}
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.key} value={o.key}>{lang === "en" ? o.en : o.es}</option>
                ))}
              </select>

              {/* Área */}
              <span style={labelSm}>Área {areaUnitLabel}</span>
              <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                <input
                  type="number"
                  placeholder="Mínimo"
                  aria-label="Área mínima"
                  value={areaMinField.text}
                  onChange={(e) => areaMinField.handleChange(e.target.value)}
                  style={{ width: "100%", border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 12, outline: "none", background: C.white, color: C.ink }}
                />
                <input
                  type="number"
                  placeholder="Máximo"
                  aria-label="Área máxima"
                  value={areaMaxField.text}
                  onChange={(e) => areaMaxField.handleChange(e.target.value)}
                  style={{ width: "100%", border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 12, outline: "none", background: C.white, color: C.ink }}
                />
              </div>

              {/* Estrato */}
              <span style={labelSm}>Estrato</span>
              <div style={{ display: "flex", gap: 6, marginBottom: 16, flexWrap: "wrap" }}>
                {[1, 2, 3, 4, 5, 6].map((e) => {
                  const active = (filters.estrato ?? []).includes(e);
                  return (
                    <button
                      key={e}
                      onClick={() => {
                        const cur = filters.estrato ?? [];
                        const next = active ? cur.filter((x) => x !== e) : [...cur, e];
                        onFiltersChange({ estrato: next.length === 0 ? null : next });
                      }}
                      style={{
                        width: 36, height: 32, borderRadius: 8,
                        border: `1.5px solid ${active ? C.teal : C.border}`,
                        background: active ? C.teal : "transparent",
                        color: active ? "#fff" : C.ink,
                        fontSize: 12, fontWeight: 700, cursor: "pointer",
                      }}
                    >
                      {e}
                    </button>
                  );
                })}
              </div>

              {/* Estado del inmueble */}
              <span style={labelSm}>Estado del inmueble</span>
              <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
                {[{ value: null, label: "Cualquiera" }, { value: "Nuevo", label: "Nuevo" }, { value: "Usado", label: "Usado" }].map((opt) => (
                  <button
                    key={String(opt.value)}
                    onClick={() => onFiltersChange({ estadoInmueble: opt.value as "Nuevo" | "Usado" | null })}
                    style={{
                      flex: 1, padding: "6px 4px", borderRadius: 8, fontSize: 12,
                      border: `1px solid ${filters.estadoInmueble === opt.value ? C.teal : C.border}`,
                      background: filters.estadoInmueble === opt.value ? C.teal : "transparent",
                      color: filters.estadoInmueble === opt.value ? "#fff" : C.ink,
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Piso mínimo */}
              <span style={labelSm}>Piso mínimo</span>
              <div style={{ display: "flex", gap: 6, marginBottom: 16 }}>
                {[null, 1, 5, 10, 20].map((p) => {
                  const active = filters.pisoMin === p;
                  return (
                    <button
                      key={String(p)}
                      onClick={() => onFiltersChange({ pisoMin: p })}
                      style={{
                        flex: 1, padding: "6px 0", borderRadius: 8, fontSize: 12,
                        border: `1px solid ${active ? C.teal : C.border}`,
                        background: active ? C.teal : "transparent",
                        color: active ? "#fff" : C.ink,
                        cursor: "pointer",
                      }}
                    >
                      {p === null ? "Cualquiera" : `${p}+`}
                    </button>
                  );
                })}
              </div>

              {/* PRO teasers — solo para usuarios sin plan pro */}
              {!isPro && (
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
                <span style={labelSm}>Filtros PRO</span>
                {proTeasers.map((t) => (
                  <div key={t.label} style={{
                    display: "flex", alignItems: "center", justifyContent: "space-between",
                    padding: "8px 10px", borderRadius: 8,
                    background: "rgba(255,201,40,0.06)",
                    border: "1px solid rgba(255,201,40,0.3)",
                    userSelect: "none",
                  }}>
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 600, color: C.ink }}>🔒 {t.label}</div>
                      <div style={{ fontSize: 10, color: C.muted }}>{t.desc}</div>
                    </div>
                    <span style={{
                      fontSize: 9, fontWeight: 800, letterSpacing: "1px",
                      background: "#FCD116", color: "#111418",
                      padding: "2px 7px", borderRadius: 999, flexShrink: 0,
                    }}>
                      PRO
                    </span>
                  </div>
                ))}
              </div>
              )}

              {/* Actions */}
              <div style={{ display: "flex", gap: 8, paddingTop: 8, borderTop: `1px solid ${C.border}` }}>
                <button
                  onClick={() => { onFiltersChange({ areaMin: null, areaMax: null, antiguedad: null, estrato: null, diasMercado: null, amoblado: null, estadoInmueble: null, pisoMin: null, ocultarDestacados: false }); close(); }}
                  style={{ flex: 1, padding: "8px", borderRadius: 8, border: `1px solid ${C.border}`, background: "transparent", color: C.muted, fontSize: 12, cursor: "pointer" }}
                >
                  Limpiar
                </button>
                <button
                  onClick={close}
                  style={{ flex: 1, padding: "8px", borderRadius: 8, background: C.teal, color: "#fff", border: "none", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Cerrar
                </button>
              </div>
            </div>
          </PanelShell>
        );
      }
      default:
        return null;
    }
  })() : null;

  // Comprar/Arrendar — vivía en el header (MapNavbar), ahora en el borde
  // izquierdo de esta barra al traer ComunidadNavbar como header nuevo.
  // Comprar/Arrendar = dropdown (estilo Zillow "For sale ▾"), no un toggle de 2 botones.
  const opToggle = onTabChange && activeTab !== "sell" && (
    <div data-tour="tabs-comprar-arrendar" style={{ position: "relative", flexShrink: 0 }}>
      <FilterPill
        label={activeTab === "buy" ? (lang === "en" ? "Buy" : "Comprar") : (lang === "en" ? "Rent" : "Arrendar")}
        active={false}
        onClick={(a) => toggle("operacion", a)}
        isOpen={open === "operacion"}
        computedLabel
      />
    </div>
  );

  // Vender/Agente/Simular/Comparar salieron de esta barra → viven en el hub
  // "REAL ESTATE ▾" del navbar (destinos, no filtros del mapa). La barra queda
  // solo con modos (Comprar/Arrendar) + filtros.

  // ── Bar container ──────────────────────────────────────────────────────────
  return (
    <>
      <div
        ref={barRef}
        data-tour="filters"
        style={{
          position: "fixed", top: "var(--map-header-h, 53px)", left: 0, right: 0, zIndex: 40,
          background: C.white,
          borderBottom: `1px solid ${C.border}`,
          boxShadow: "0 1px 2px rgba(26,18,8,0.05), 0 10px 24px -14px rgba(26,18,8,0.22)",
          minHeight: 48,
          display: "flex", alignItems: "center", gap: 10,
          padding: narrow ? "7px 12px" : "0 16px",
        }}
      >
        {narrow ? (
          /* Móvil (<1180) estilo Zillow: buscador barrio/municipio = filtro PRINCIPAL
             arriba (ancho completo), controles (Comprar/Arrendar + Filtros) abajo. */
          <div className="w-full" style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            {activeTab !== "sell" && searchBox}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {opToggle}
              {activeTab === "sell" ? sellContent : (
                <>
                  {/* Un solo botón "Filtros" con TODO adentro (zona, precio, hab, tipo, orden, …). */}
                  <div style={{ flex: 1 }} />
                  <button
                    onClick={() => setMobileOpen(true)}
                    style={{
                      display: "flex", alignItems: "center", gap: 5, flexShrink: 0,
                      background: activeCount > 0 ? C.teal : C.white,
                      color: activeCount > 0 ? "#fff" : C.ink,
                      border: `1px solid ${activeCount > 0 ? C.teal : C.border}`,
                      borderRadius: 8, padding: "0 12px", height: 38,
                      fontSize: 12, fontWeight: 600, cursor: "pointer",
                    }}
                    aria-label={lang === "en" ? "All filters" : "Todos los filtros"}
                  >
                    <SlidersHorizontal size={13} />
                    <span data-i18n-skip>{lang === "en" ? "Filters" : "Filtros"}</span>
                    {activeCount > 0 && (
                      <span style={{
                        background: "#fff", color: C.teal,
                        borderRadius: 999, padding: "0 6px",
                        fontSize: 10, fontWeight: 700,
                      }}>
                        {activeCount}
                      </span>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          /* Desktop — fila de 9 filtros (≥1180px) */
          <div className="flex w-full items-center" style={{ gap: 10 }}>
            {opToggle}
            {activeTab !== "sell" && segmentToggle}
            {activeTab === "sell" ? sellContent : desktopContent}
          </div>
        )}
      </div>

      {/* Search suggestions — position:fixed so it floats above map/WebGL */}
      {searchOpen && (suggestions.length > 0 || comunaMatches.length > 0) && searchInputRef.current && (
        <div
          ref={suggestionsRef}
          style={{
            position: "fixed",
            top: searchInputRef.current.getBoundingClientRect().bottom + 4,
            left: Math.max(8, Math.min(searchInputRef.current.getBoundingClientRect().left, vw - 248)),
            maxWidth: "calc(100vw - 16px)",
            zIndex: 9999,
            background: C.white, border: `1px solid ${C.border}`,
            borderRadius: 10, boxShadow: "0 4px 20px rgba(0,0,0,0.16)",
            minWidth: 240, maxHeight: 280, overflowY: "auto",
          }}
        >
          {comunaMatches.map((m) => (
            <button
              key={`comuna-${m.cd ?? m.municipio}`}
              onMouseDown={(e) => { e.preventDefault(); handleComunaFromSearch(m); }}
              style={{
                display: "block", width: "100%", textAlign: "left",
                padding: "9px 14px", background: C.surface, border: "none",
                cursor: "pointer", fontSize: 13, color: C.ink,
                borderBottom: `1px solid ${C.border}`,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#E7F4EC")}
              onMouseLeave={(e) => (e.currentTarget.style.background = C.surface)}
            >
              <span data-i18n-skip style={{ fontWeight: 700 }}>{titleCase(m.nombre)}</span>
              <span data-i18n-skip style={{ color: C.muted, fontSize: 11, marginLeft: 6 }}>
                → {m.municipio ? "Municipio completo" : "Comuna completa"}
              </span>
            </button>
          ))}
          {suggestions.map((opt) => (
            <button
              key={`${opt.id}-${opt.label}`}
              onMouseDown={(e) => { e.preventDefault(); handleSearchSelect(opt); }}
              style={{
                display: "block", width: "100%", textAlign: "left",
                padding: "9px 14px", background: "none", border: "none",
                cursor: "pointer", fontSize: 13, color: C.ink,
                borderBottom: `1px solid ${C.border}`,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = C.surface)}
              onMouseLeave={(e) => (e.currentTarget.style.background = "none")}
            >
              <span data-i18n-skip style={{ fontWeight: 600 }}>{opt.label}</span>
              {opt.hint ? (
                <span data-i18n-skip style={{ color: C.muted, fontSize: 11, marginLeft: 6 }}>→ {opt.hint}</span>
              ) : (
                <>
                  <span data-i18n-skip style={{ color: C.muted, fontSize: 11, marginLeft: 6 }}>{opt.municipio}</span>
                  {opt.comuna && (
                    <span data-i18n-skip style={{ color: C.muted, fontSize: 11, marginLeft: 4 }}>· {opt.comuna}</span>
                  )}
                </>
              )}
            </button>
          ))}
        </div>
      )}

      {activePanel && (
        // Capa transparente bajo el pop-up: un click afuera SOLO lo cierra y no llega
        // al mapa (antes seleccionaba otra zona y cambiaba la búsqueda). Empieza bajo
        // la barra, así clickear otra pill sigue cambiando de filtro directo.
        <div aria-hidden onClick={close} style={{ position: "fixed", left: `${listWidthPct}%`, right: 0, bottom: 0, top: barRef.current?.getBoundingClientRect().bottom ?? 0, zIndex: 199 }} />
      )}
      {activePanel}
      {mobileSheet}
    </>
  );
}
