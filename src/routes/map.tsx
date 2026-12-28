import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { API_ENDPOINTS } from "@/config/api";
import { useTarget, type Target } from "@/contexts/TargetContext";
import { ProfileChipMobile } from "@/components/Navbar";
import type { MapTab } from "@/components/MapNavbar";
import { ComunidadNavbar } from "@/components/comunidad/ComunidadNavbar";
import { BarrioProvider } from "@/components/comunidad/BarrioContext";
import { SegmentGate } from "@/components/SegmentGate";
import { getStoredSegmento, setStoredSegmento, pruneTiposForSegmento, mapTourReady, type Segmento } from "@/lib/segmento";
import { MapFilterBar, EMPTY_SHARED_FILTERS, TAB_TIPO_OP, type SharedFilters } from "@/components/MapFilterBar";
import { saveSearch, getSearches, describeSearch, hasAnyFilter, type SavedSearch } from "@/lib/searchHistory";
import { MapView } from "@/components/MapView";
import { OpportunitiesPanel } from "@/components/OpportunitiesPanel";
import { useIsAgente } from "@/components/LockedField";
import type { Neighborhood } from "@/lib/adapters";
import type { ApiListing } from "@/lib/adapters";
import { auth } from "@/lib/auth";
import { track } from "@/lib/tracking";
import { favKey } from "@/hooks/useFavoritosListings";
import { useListings, useBarriosRaw, type ListingsApiFilters } from "@/hooks/useBarrios";
import { geoSelectionForBarrio } from "@/lib/listingParams";
import { barrioToNeighborhood, barrioToOption, type BarrioOption } from "@/lib/adapters";
import { useMemo } from "react";
import { ListingMiniPopup } from "@/components/ListingMiniPopup";
import { ListingPopup } from "@/components/listing-popup/ListingPopup";
import { ComparadorBadge } from "@/components/ComparadorBadge";
import { RealtorsZonaCarousel } from "@/components/RealtorsZonaCarousel";
import { CompararSetup } from "@/components/comparador/CompararSetup";
import { useComparadorStore } from "@/hooks/useComparadorStore";
import { MapTourModal } from "@/components/MapTourModal";
import { useIsMobile, useIsTablet } from "@/hooks/use-mobile";
import { List, Map as MapIcon, ArrowUpDown } from "@/lib/icons";
import { AnimatePresence } from "framer-motion";

// Heavy panels load on demand (own chunks) instead of inside the map route chunk.
const FloatingPanel = lazy(() => import("@/components/FloatingPanel").then((m) => ({ default: m.FloatingPanel })));
const MLSPanel = lazy(() => import("@/components/MLSPanel").then((m) => ({ default: m.MLSPanel })));
const ListingDrawer = lazy(() => import("@/components/ListingDrawer").then((m) => ({ default: m.ListingDrawer })));

export const Route = createFileRoute("/map")({
  head: () => {
    const base = seo({ title: "Mapa de inmuebles y barrios · Medellín Social", description: "Explora apartamentos, casas y locales en venta y arriendo en Medellín y el Valle de Aburrá, con precios por barrio, seguridad y rentabilidad.", path: "/map" });
    // Sin zoom de PÁGINA en /map: un pellizco sobre la barra o una tarjeta ampliaba la web
    // entera y sacaba navbar/buscador/filtros de la pantalla (y el mapa captura el gesto
    // para volver). El zoom del mapa es de Mapbox y no cambia. iOS ignora maximum-scale
    // para el pellizco → lo cubre `body:has(.map-page)` en styles.css.
    return { ...base, meta: [...base.meta, { name: "viewport", content: "width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" }] };
  },
  component: MapPage,
  errorComponent: RouteError,
  pendingComponent: RoutePending,
});

// Zillow-style popup rollout flag — false restores the old ListingMiniPopup.
const NEW_POPUP = true;

// Split-view (Zillow/Airbnb) rollout flag — true = lista 2-col izq + mapa card der
// (solo ≥1024px). false = layout clásico (mapa full-screen + panel flotante).
// Móvil/tablet conservan el toggle de pantalla completa en ambos casos.
const SPLIT_LAYOUT = true;

// Municipios del Valle (sin comunas propias) → pseudo-código de "comuna", igual que el
// backend (_MUNICIPIO_A_PSEUDO_COMUNA). Sin esto, el agente preferencial por zona solo
// salía por barrio en Envigado/Bello/Sabaneta/etc., no a nivel municipio.
const MUNICIPIO_PSEUDO_COMUNA: Record<string, number> = {
  BELLO: 101, ENVIGADO: 102, ITAGUI: 103, SABANETA: 104, "LA ESTRELLA": 105,
  CALDAS: 106, COPACABANA: 107, GIRARDOTA: 108, BARBOSA: 109,
};
function pseudoComunaMunicipio(m?: string | null): number | null {
  if (!m) return null;
  const k = m.normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().trim();
  return MUNICIPIO_PSEUDO_COMUNA[k] ?? null;
}

// Capa 2 (Interés): metadata normalizada del listing. tipo_inmueble revive
// user_interests.tipo_inmueble_top (el cron lo lee) y da dimensiones al funnel.
function listingInteresMeta(listing: ApiListing) {
  return { tipo_inmueble: listing.tipo_inmueble ?? null, operacion: listing.tipo_operacion ?? null };
}

const GOAL_TO_PERFIL: Record<string, string> = {
  airbnb: "airbnb",
  "renta-larga": "largo_plazo",
  valorizacion: "largo_plazo",
  mediano_plazo: "mediano_plazo",
  nomadas: "mediano_plazo",
};

type ComunaBarrioItem = {
  barrio_id: number;
  nombre: string;
  lat: number | null;
  lon: number | null;
  precio_m2_cop: number | null;
  arriendo_cop: number | null;
  yield_pct: number | null;
};

// ─── Map page ──────────────────────────────────────────────────────────────────
function MapPage() {
  return (
    <BarrioProvider>
      <MapPageInner />
    </BarrioProvider>
  );
}

const TAB_TO_TARGET: Record<MapTab, Target | null> = {
  buy:        "buyer",
  rent:       "renter",
  sell:       "seller",
  agent:      null,
  simulator:  null,
  comparador: null,
};

function MapPageInner() {
  const { setTarget } = useTarget();
  // Header ahora es ComunidadNavbar completo (masthead con logo fluido +
  // nav + ticker) — alto variable por viewport, no un número fijo como
  // antes. Se mide en vivo y se publica como --map-header-h para que
  // MapFilterBar/MapTourModal/el botón "Buscar en el Valle" (que viven en
  // otros archivos) posicionen relativo a eso en vez de un top hardcodeado.
  const headerRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      document.documentElement.style.setProperty("--map-header-h", `${el.offsetHeight}px`);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [activeTab, setActiveTab] = useState<MapTab>(() => {
    if (typeof window === "undefined") return "buy";
    const op = new URLSearchParams(window.location.search).get("tipo_operacion");
    return op === "arriendo" ? "rent" : "buy";
  });
  const [sharedFilters, setSharedFilters] = useState<SharedFilters>(() => {
    const op = typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("tipo_operacion")
      : null;
    return { ...EMPTY_SHARED_FILTERS, tipoOp: op === "arriendo" ? "arriendo" : "venta" };
  });
  // Segment gate: residential/commercial is chosen BEFORE any result. "pending" until the
  // persisted choice is read on the client (no SSR flash), "open" = ask, "done" = chosen.
  const [segmentoGate, setSegmentoGate] = useState<"pending" | "open" | "done">("pending");
  useEffect(() => {
    const stored = getStoredSegmento();
    if (stored) {
      setSharedFilters((f) => ({ ...f, segmento: stored, tipoInmueble: pruneTiposForSegmento(f.tipoInmueble, stored) }));
      setSegmentoGate("done");
    } else {
      setSegmentoGate("open");
    }
  }, []);
  const [selected, setSelected] = useState<Neighborhood | null>(null);
  const isAgente = useIsAgente();
  const [mostrarOportunidadesPref, setMostrarOportunidades] = useState(
    () => auth.get()?.mostrarOportunidades ?? false
  );
  // Oportunidad detectada = KPI inversor → solo realtors. Gate cliente (el server
  // además nullea barrio.oportunidad y 403ea /oportunidades para no-agentes).
  const mostrarOportunidades = isAgente && mostrarOportunidadesPref;
  const [perfil, setPerfil] = useState<string | undefined>(
    () => GOAL_TO_PERFIL[auth.get()?.goal ?? ""] as string | undefined,
  );
  const [risk, setRisk] = useState<string | undefined>(() => auth.get()?.risk as string | undefined);

  // Vista 1 / Vista 2 toggle
  const [mapView, setMapView] = useState<"zonas" | "listings">("zonas");
  const [mlsBarrio, setMlsBarrio] = useState<Neighborhood | null>(null);
  const [highlightedListingId, setHighlightedListingId] = useState<number | null>(null);
  // Cuenta cada selección (pin o card): la lista vuelve a ir a la card aunque se toque el mismo inmueble.
  const [highlightSeq, setHighlightSeq] = useState(0);
  const resaltarListing = (id: number | null) => {
    setHighlightedListingId(id);
    if (id != null) setHighlightSeq((s) => s + 1);
  };
  const hoverPinRef = useRef<((p: { lat: number; lng: number } | null) => void) | null>(null);
  const [activeBarrioInComune, setActiveBarrioInComune] = useState<string | null>(null);
  const flyToListingRef = useRef<((lat: number, lng: number, zoom?: number) => { x: number; y: number } | null) | null>(null);
  // Deep-link ?listing= abre el drawer pero no tiene coords en el mount (solo el id).
  // Esto marca que el drawer, al cargar su listing, debe volar a sus coords una sola
  // vez — así al cerrar el drawer el pin queda centrado, no el mapa completo.
  const flyOnDrawerLoadRef = useRef(false);
  // Barrio a seleccionar en un deep-link ?listing=: se aplica cuando barriosRaw
  // ya cargó (efecto abajo), así el polígono queda resaltado y el panel scoped.
  const [deepLinkBarrioId, setDeepLinkBarrioId] = useState<number | null>(null);
  // Deep-link comuna/municipio (botón "Listings" del home) parseado en el mount;
  // se aplica vía handleComunaSelect cuando ya cargaron los barrios Y el mapa (ver efecto abajo).
  const deepLinkComunaRef = useRef<{ cd: number | null; municipio: string | null; nombre: string | null } | null>(null);
  const [mapReady, setMapReady] = useState(false);
  // Llegada por deep-link (botón "Listings" del home) → no abrir el tour de
  // onboarding: su demo mueve la cámara al centro de la ciudad y tapa la comuna
  // pedida. El tour sigue apareciendo en una visita normal a /map.
  const [isDeepLink] = useState(() => {
    if (typeof window === "undefined") return false;
    const p = new URLSearchParams(window.location.search);
    return !!(p.get("cd_comuna") || p.get("municipio") || p.get("comparar"));
  });
  // Modo comparar: el realtor llega desde Herramientas › Comparador › "Elegir en el
  // mapa" (?comparar=1). "setup" = paso guiado (venta/arriendo + barrio); "activo" =
  // bandeja guiada abajo + "+ Comparar" principal en las tarjetas. Se lee post-mount
  // (SSR = cliente → sin hydration mismatch).
  const [compararMode, setCompararMode] = useState<"off" | "setup" | "activo">("off");
  useEffect(() => {
    // TanStack serializa search como JSON (?comparar=1 o ?comparar="1") → aceptar ambos.
    const v = (new URLSearchParams(window.location.search).get("comparar") ?? "").replace(/"/g, "");
    if (v === "1" || v === "true") setCompararMode("setup");
  }, []);
  const { listings: compListings } = useComparadorStore();
  // Link compartido ?listing=: lo abre un visitante sin segmento guardado → el gate
  // queda "open" (y oculto tras el drawer) → mapa paused → nunca carga los pins.
  // Despausar solo para este caso; NO toca el gate ni los filtros (siguen su default).
  const [isListingDeepLink] = useState(() => {
    if (typeof window === "undefined") return false;
    return !!new URLSearchParams(window.location.search).get("listing");
  });

  // Listing detail modal
  const [listingDetailId, setListingDetailId] = useState<number | null>(null);
  const [drawerMounted, setDrawerMounted] = useState(false);
  useEffect(() => {
    if (listingDetailId != null) setDrawerMounted(true);
  }, [listingDetailId]);

  // Mini popup (single-click on card or map point)
  const [miniPopupData, setMiniPopupData] = useState<{ listing: ApiListing; x: number; y: number } | null>(null);

  // Listings currently rendered as map dots via viewport loading (FIX 1) — used
  // to resolve a map-point click into the listing for the mini-popup/drawer.
  const [viewportListings, setViewportListings] = useState<ApiListing[]>([]);
  const [viewportLoading, setViewportLoading] = useState(false);

  const [globalSearch, setGlobalSearch] = useState(false);

  // Historial de búsquedas (localStorage). `lastSearch` alimenta el chip "Ver
  // última búsqueda"; se hidrata post-mount para no romper SSR.
  const [lastSearch, setLastSearch] = useState<SavedSearch | null>(null);
  useEffect(() => {
    const sync = () => setLastSearch(getSearches()[0] ?? null);
    sync();
    window.addEventListener("search-history-changed", sync);
    window.addEventListener("medellin-social:user", sync);  // al cambiar de sesión, leer el historial del usuario actual
    return () => {
      window.removeEventListener("search-history-changed", sync);
      window.removeEventListener("medellin-social:user", sync);
    };
  }, []);

  // Mobile: Zillow-style toggle between two FULL-SCREEN views (map ⟷ list).
  // Desktop ignores it — map + right panel show together. Full-screen map means the
  // screen center IS the real center, so camera auto-select (FIX 1d) needs no offset.
  const isMobile = useIsMobile();
  const isTablet = useIsTablet();           // < 1024px (phone + tablet portrait)
  const showSplit = SPLIT_LAYOUT && !isTablet;  // split solo en desktop ≥1024
  const [mobileView, setMobileView] = useState<"map" | "list">("map");
  // Hoja de orden (sort) móvil — el botón vive junto al toggle Mapa (abajo); la hoja
  // la renderiza MLSPanel (lee este estado por prop).
  const [sortOpen, setSortOpen] = useState(false);

  // Count active filters for hint banner
  const activeFilterCount = [
    sharedFilters.precioMax, sharedFilters.precioMin,
    sharedFilters.habitaciones, sharedFilters.tipoInmueble,
    sharedFilters.areaMin, sharedFilters.areaMax,
    sharedFilters.banos, sharedFilters.antiguedad,
    sharedFilters.busqueda,
  ].filter((v) => v !== null).length;

  // Captura la búsqueda actual al historial, debounced, cuando hay filtros reales.
  // ponytail: estados intermedios "asentados" (1.5s) pueden crear varias entradas;
  // el dedup exacto colapsa repetidos. Upgrade: capturar solo on-commit explícito.
  useEffect(() => {
    if (!hasAnyFilter(sharedFilters)) return;
    const id = setTimeout(() => saveSearch(sharedFilters), 1500);
    return () => clearTimeout(id);
  }, [sharedFilters]);

  // API-level filters derived from sharedFilters — trigger refetch when changed
  const apiFilters = useMemo<ListingsApiFilters>(() => ({
    area_min:     sharedFilters.areaMin,
    area_max:     sharedFilters.areaMax,
    banos:        sharedFilters.banos,
    antiguedad:   sharedFilters.antiguedad,
    amenidades:   sharedFilters.amenidades,
    amoblado:     sharedFilters.amoblado,
    precio_min:   sharedFilters.precioMin,
    precio_max:   sharedFilters.precioMax,
    habitaciones: sharedFilters.habitaciones,
    tipo_inmueble: sharedFilters.tipoInmueble,
    segmento:     sharedFilters.segmento,
    ocultar_destacados: sharedFilters.ocultarDestacados,
    requisitos:   sharedFilters.requisitos ?? null,
  }), [sharedFilters.segmento, sharedFilters.ocultarDestacados, sharedFilters.requisitos, sharedFilters.areaMin, sharedFilters.areaMax, sharedFilters.banos, sharedFilters.antiguedad,
       sharedFilters.amenidades, sharedFilters.amoblado, sharedFilters.precioMin, sharedFilters.precioMax,
       sharedFilters.habitaciones, sharedFilters.tipoInmueble]);

  // Remaining shared filters applied server-side in /viewport (map + panel single source).
  const mlsFilters = useMemo(() => ({
    habitaciones:   sharedFilters.habitaciones,
    banos:          sharedFilters.banos,
    areaMin:        sharedFilters.areaMin,
    areaMax:        sharedFilters.areaMax,
    estrato:        sharedFilters.estrato,
    tipoInmueble:   sharedFilters.tipoInmueble,
    diasMercado:    sharedFilters.diasMercado,
    busqueda:       sharedFilters.busqueda,
    amenidades:     sharedFilters.amenidades,
    estadoInmueble: sharedFilters.estadoInmueble,
    pisoMin:        sharedFilters.pisoMin,
    segmento:       sharedFilters.segmento,
    ocultarDestacados: sharedFilters.ocultarDestacados,
    requisitos:     sharedFilters.requisitos ?? null,
  }), [sharedFilters.segmento, sharedFilters.ocultarDestacados, sharedFilters.requisitos, sharedFilters.habitaciones, sharedFilters.banos, sharedFilters.areaMin, sharedFilters.areaMax,
       sharedFilters.estrato, sharedFilters.tipoInmueble, sharedFilters.diasMercado, sharedFilters.busqueda,
       sharedFilters.amenidades, sharedFilters.estadoInmueble, sharedFilters.pisoMin]);

  // Pass tipoOp to backend so it returns the correct type (not a mixed 50/50 split).
  // undefined when "todos" so backend does the balanced venta+arriendo fetch.
  const mlsTipoOp = sharedFilters.tipoOp !== "todos" ? sharedFilters.tipoOp : undefined;
  const { data: mlsData, isLoading: mlsIsLoading } = useListings(mlsBarrio?.id ?? null, 500, 0, mlsTipoOp, false, apiFilters);
  const mlsListings: ApiListing[] = useMemo(() => mlsData?.listings ?? [], [mlsData]);
  const mlsRadio = mlsData?.radio_usado_metros ?? null;
  const mlsBarriosIncluidos = mlsData?.barrios_incluidos ?? null;

  // Global Valle search ("Toda la ciudad"). Solo la LISTA lo consume (el mapa usa
  // clusters aparte). La lista pinta 30 y crece por scroll → 200 alcanza de sobra
  // y el payload baja ~2.5x (carga más rápido en red real).
  const { data: globalData, isLoading: globalIsLoading } = useListings(
    null, 200, 0, mlsTipoOp, false, apiFilters,
    undefined, undefined, globalSearch || showSplit,
  );

  // Premium-expansion fetch — fires when premium filter is active to find nearby premium
  const [premiumExpand, setPremiumExpand] = useState(false);
  const { data: premiumData, isLoading: premiumIsLoading } = useListings(
    premiumExpand ? (mlsBarrio?.id ?? null) : null,
    500,
    0,
    undefined,
    true,
  );
  const premiumExpanded: ApiListing[] = useMemo(() => premiumData?.listings ?? [], [premiumData]);
  const premiumRadio = premiumData?.radio_usado_metros ?? null;
  const premiumBarriosIncluidos = premiumData?.barrios_incluidos ?? null;

  // All barrios for the municipality selector in MLSPanel
  const { data: barriosRaw } = useBarriosRaw(perfil);
  const allBarrioOptions = useMemo<BarrioOption[]>(
    () => (barriosRaw ?? []).map(barrioToOption),
    [barriosRaw],
  );

  // Drill-down state
  const [viewLevel, setViewLevel] = useState<"comunas" | "barrios">("comunas");
  const [activeComuna, setActiveComuna] = useState<string | null>(null);
  const [activeComunaCd, setActiveComunaCd] = useState<number | null>(null);
  const [activeMunicipio, setActiveMunicipio] = useState<string | null>(null);
  const fitZoneRef = useRef<(() => void) | null>(null);
  const returnToComunasRef = useRef<((speed?: number) => void) | null>(null);
  const [comunaBarriosList, setComunaBarriosList] = useState<ComunaBarrioItem[]>([]);

  useEffect(() => {
    if (!activeComunaCd) { setComunaBarriosList([]); return; }
    fetch(API_ENDPOINTS.comunasBarriosByCd(activeComunaCd))
      .then(r => r.ok ? r.json() : [])
      .then(data => setComunaBarriosList(Array.isArray(data) ? data : []))
      .catch(() => setComunaBarriosList([]));
  }, [activeComunaCd]);

  // Camera-derived commune filter forwarded to MapView's viewport fetch.
  // Con "Toda la ciudad" (globalSearch) no se filtra por comuna: se ve toda la ciudad.
  const cdComunaQuery = globalSearch
    ? undefined
    : (mlsBarrio == null && !activeMunicipio ? (activeComunaCd ?? undefined) : undefined);

  // FIX 1d: single source of truth — the panel mirrors exactly the viewport the
  // map shows (clusters mode returns a capped list, points mode the points).
  const mergedListings = globalSearch ? (globalData?.listings ?? []) : viewportListings;
  const mergedLoading  = globalSearch ? globalIsLoading : (mlsBarrio ? mlsIsLoading : viewportLoading);

  // Split-view: la columna izquierda SIEMPRE muestra algo (fusión zonas+listings).
  // Prioridad: barrio seleccionado → viewport (bbox visible) → baseline del Valle.
  const splitListings = mlsBarrio
    ? mlsListings
    : (viewportListings.length > 0 ? viewportListings : (globalData?.listings ?? []));
  const splitLoading = mlsBarrio
    ? mlsIsLoading
    : (viewportListings.length === 0 && globalIsLoading) || viewportLoading;
  const splitTotal = mlsBarrio
    ? mlsData?.total
    : (viewportListings.length > 0 ? undefined : globalData?.total);
  // Conteo real del backend (COUNT(*)), no el length de la página capada (200/500) — evita
  // mostrar "200" como si fuera el total cuando hay más resultados sin cargar.
  const realTotal = globalSearch ? globalData?.total : (mlsBarrio ? mlsData?.total : undefined);

  // Panel zone label — real barrio > active commune > active municipality > Medellín default
  const activePanelName = activeComuna ?? activeMunicipio;
  // Código de "comuna" para el agente preferencial por zona: comuna real (Medellín) o
  // pseudo-comuna del municipio (Envigado/Bello/Sabaneta/…) — así la card sale a nivel
  // municipio, no solo por barrio.
  const zonaComunaCd = activeComunaCd ?? pseudoComunaMunicipio(activeMunicipio);
  const panelBarrio: Neighborhood | null = mlsBarrio ?? (globalSearch ? {
    id: -1,
    nombre: "Valle de Aburrá",
    comuna: "Valle de Aburrá",
    municipio: "MEDELLÍN",
    estrato: 0,
    precio_m2: 0, arriendo: 0, yield: 0, anos_recupero: 0,
    dist_metro: 0, dist_parque: 0, dist_mall: 0,
    n_venta: 0, n_arriendo: 0,
    lat: 6.2442, lng: -75.5812,
  } : activePanelName ? {
    id: -1,
    nombre: activePanelName,
    comuna: activePanelName,
    municipio: activeMunicipio ?? "MEDELLÍN",
    estrato: 0,
    precio_m2: 0, arriendo: 0, yield: 0, anos_recupero: 0,
    dist_metro: 0, dist_parque: 0, dist_mall: 0,
    n_venta: 0, n_arriendo: 0,
    lat: 6.2442, lng: -75.5812,
  } : {
    id: -1,
    nombre: "Medellín",
    comuna: "Medellín",
    municipio: "MEDELLÍN",
    estrato: 0,
    precio_m2: 0, arriendo: 0, yield: 0, anos_recupero: 0,
    dist_metro: 0, dist_parque: 0, dist_mall: 0,
    n_venta: 0, n_arriendo: 0,
    lat: 6.2442, lng: -75.5812,
  });

  // Read ?listing=X from URL on mount → open modal automatically
  // Read ?lat=X&lng=Y&zoom=Z → fly to position once map loads
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const lid = params.get("listing");
    if (lid) {
      const id = Number(lid);
      if (!Number.isNaN(id)) {
        setListingDetailId(id);
        flyOnDrawerLoadRef.current = true;
        setHighlightedListingId(id);  // pin preseleccionado al llegar por link
      }
    }
    // ?cd_comuna=N (Medellín) o ?municipio=X (Valle) → entrar directo a los listings
    // de esa comuna (botón "Listings" del mapa del home). Se difiere a un efecto que
    // espera los barrios y luego llama handleComunaSelect — la MISMA vía que un click
    // en el filtro, así se selecciona la comuna y cargan sus listings (no sólo el fly).
    const cdComunaParam = params.get("cd_comuna");
    const municipioParam = params.get("municipio");
    if (cdComunaParam || municipioParam) {
      deepLinkComunaRef.current = {
        cd: municipioParam ? null : Number(cdComunaParam),
        municipio: municipioParam,
        nombre: params.get("nombre"),
      };
      return; // handleComunaSelect hace scope + fly + fetch; no duplicar el fly de lat/lng
    }
    const lat = Number(params.get("lat"));
    const lng = Number(params.get("lng"));
    const zoom = Number(params.get("zoom") ?? "14");
    if (lat && lng) {
      flyToListingRef.current?.(lat, lng, zoom); // queda en cola si el mapa aún no cargó
    }
  }, []);

  // Aplica el deep-link de comuna una vez cargados los barrios Y el mapa. Esperar
  // a mapReady hace que la selección corra como un click real post-load: los
  // efectos gated por mapLoaded (capas de puntos, fly de cámara) corren normal.
  // Sin esto, seleccionar pre-load dejaba la carrera sin puntos y sin zoom.
  useEffect(() => {
    const dl = deepLinkComunaRef.current;
    if (!dl || !mapReady || allBarrioOptions.length === 0) return;
    deepLinkComunaRef.current = null;
    handleComunaSelect(dl.cd, dl.nombre, dl.municipio);
  }, [mapReady, allBarrioOptions]);

  // Deep-link ?listing=: selecciona el barrio del listing (misma vía que un click
  // en el polígono) cuando barriosRaw ya lo tiene. El fly al pin corre aparte en
  // onLocate — selección no mueve cámara (ver handleMapBarrioClick).
  useEffect(() => {
    if (deepLinkBarrioId == null) return;
    const barrios = barriosRaw ?? [];
    if (barrios.length === 0) return;  // aún cargando; reintenta cuando llegue barriosRaw
    if (barrios.some((b) => b.barrio_id === deepLinkBarrioId)) {
      handleMapBarrioClick(deepLinkBarrioId);  // resalta polígono + scope del panel al barrio
    } else {
      // Barrio fuera de barriosRaw (municipio externo: Girardota/Caldas/…): no se
      // puede resaltar, pero igual entra a vista listings para mostrar los pins del viewport.
      setMapView("listings");
    }
    setDeepLinkBarrioId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLinkBarrioId, barriosRaw]);

  useEffect(() => {
    const sync = () => setMostrarOportunidades(auth.get()?.mostrarOportunidades ?? false);
    window.addEventListener("medellin-social:user", sync);
    return () => window.removeEventListener("medellin-social:user", sync);
  }, []);

  useEffect(() => {
    const onPerfilUpdated = () => {
      setPerfil(GOAL_TO_PERFIL[auth.get()?.goal ?? ""] as string | undefined);
      setRisk(auth.get()?.risk as string | undefined);
    };
    window.addEventListener("perfil-updated", onPerfilUpdated);
    return () => window.removeEventListener("perfil-updated", onPerfilUpdated);
  }, []);

  useEffect(() => {
    const onOpenDrawer = (e: Event) => {
      const id = (e as CustomEvent<{ id: number }>).detail?.id;
      if (id) openListingDetail(id);
    };
    window.addEventListener("open-listing-drawer", onOpenDrawer);
    return () => window.removeEventListener("open-listing-drawer", onOpenDrawer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function openListingDetail(id: number) {
    setListingDetailId(id);
    window.history.pushState({}, "", `/map?listing=${id}`);
  }

  function closeListingDetail() {
    setListingDetailId(null);
    setMiniPopupData(null);
    window.history.pushState({}, "", "/map");
  }

  function handleViewLevelChange(level: "comunas" | "barrios", comunaNombre: string | null, municipioFilter?: string | null, cdComuna?: number | null) {
    // Drilling into a zone by camera click exits "toda la ciudad" mode — else
    // globalSearch stays true and cdComunaQuery/mergedListings ignore the comuna.
    setGlobalSearch(false);
    setViewLevel(level);
    if (level === "comunas") {
      setActiveComuna(null);
      setActiveComunaCd(null);
      setActiveMunicipio(null);
      setSelected(null);
    } else if (level === "barrios" && (comunaNombre || cdComuna)) {
      if (municipioFilter) {
        // Non-Medellín municipality block → filter by municipio
        setActiveMunicipio(municipioFilter);
        setActiveComuna(null);
        setActiveComunaCd(null);
      } else {
        // Medellín commune → filter by cd_comuna (reliable int) + name for display
        setActiveComuna(comunaNombre);
        setActiveComunaCd(cdComuna ?? null);
        setActiveMunicipio(null);
      }
      setMlsBarrio(null);
      setMapView("listings");
    }
  }

  function handleBack() {
    returnToComunasRef.current?.();
  }

  // Guía del mapa, paso "Volver a comunas" — a diferencia del botón real
  // (solo resetea estado), acá también se pide el zoom-out lento de cámara
  // para que se vea "limpio como al empezar". Escalonado: primero arranca el
  // zoom-out (lento) y solo después quita la lista/panel, para que ambos se
  // sientan lentos en vez de un corte instantáneo.
  const backToComunasTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  function handleTourBackToComunas() {
    if (backToComunasTimerRef.current) clearTimeout(backToComunasTimerRef.current);
    closeListingDetail();
    returnToComunasRef.current?.(0.3);
    backToComunasTimerRef.current = setTimeout(() => {
      handleBackToZonas();
      backToComunasTimerRef.current = null;
    }, 1500);
  }
  // Si el usuario navega (adelante/atrás) antes de que dispare, NO lo canceles:
  // ejecútalo ya. Cancelarlo dejaba mapView="listings" mientras switchToComunas
  // ya movió cámara+capas a comunas → al hacer zoom se veía la capa de listings y
  // no cargaban los barrios. Flushear lo corre exactamente una vez y ANTES de que
  // el onEnter del nuevo paso re-arme su estado (last-write-wins).
  function flushTourBackToComunas() {
    if (backToComunasTimerRef.current) {
      clearTimeout(backToComunasTimerRef.current);
      backToComunasTimerRef.current = null;
      handleBackToZonas();
    }
  }

  // Tab click — switches target, resets filters, handles SELL/AGENT special cases
  function handleTabChange(tab: MapTab) {
    setActiveTab(tab);
    const tipoOp = TAB_TIPO_OP[tab];
    setSharedFilters((f) => ({ ...EMPTY_SHARED_FILTERS, segmento: f.segmento, tipoOp }));
    const t = TAB_TO_TARGET[tab];
    if (t) setTarget(t);
    if (tab === "sell") { setMapView("zonas"); setMlsBarrio(null); setGlobalSearch(false); }
  }

  function handleFiltersChange(partial: Partial<SharedFilters>) {
    if (partial.segmento) {
      const seg = partial.segmento;
      setStoredSegmento(seg);
      setSharedFilters((f) => ({ ...f, ...partial, tipoInmueble: pruneTiposForSegmento(f.tipoInmueble, seg) }));
      return;
    }
    setSharedFilters((f) => ({ ...f, ...partial }));
    // Vista 1 (zonas, antes de elegir comuna): los filtros solo se aplican en la vista
    // de listings, así que filtrar aquí "no hacía nada" hasta tocar una comuna o el
    // botón "Buscar en el Valle". Un filtro real (no orden/operación) entra directo a
    // resultados de TODA LA CIUDAD, igual que elegir "Toda la ciudad" en Zona.
    const filtra = Object.entries(partial).some(([k, v]) =>
      k !== "orden" && k !== "tipoOp" && v != null && v !== false && !(Array.isArray(v) && v.length === 0));
    if (filtra && mapView === "zonas" && activeTab !== "sell" && activeTab !== "agent") {
      setGlobalSearch(true);
      setMapView("listings");
    }
  }

  function handleChooseSegmento(seg: Segmento) {
    handleFiltersChange({ segmento: seg });
    setSegmentoGate("done");
  }

  function handleResetFilters() {
    setSharedFilters((f) => ({ ...EMPTY_SHARED_FILTERS, segmento: f.segmento, tipoOp: TAB_TIPO_OP[activeTab] }));
  }

  // Aplica una búsqueda guardada: re-sincroniza tab por tipoOp, carga filtros y
  // salta directo a resultados. Usado por el chip y por el deep-link ?restore=.
  function restoreSearch(s: SavedSearch) {
    setActiveTab(s.filters.tipoOp === "arriendo" ? "rent" : "buy");
    setSharedFilters(s.filters);
    setSegmentoGate("done");
    setGlobalSearch(true);
    setMapView("listings");
  }

  // Deep-link desde /perfil → Historial: /map?restore=<id>. Aplica y limpia el param.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("restore");
    if (!id) return;
    const s = getSearches().find((x) => x.id === id);
    if (s) restoreSearch(s);
    window.history.replaceState({}, "", "/map");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Called from barrio popup "Ver inversiones"
  function handleGoToMLS(barrio: Neighborhood) {
    const resolvedId = (barrio as Neighborhood & { barrio_id?: number }).barrio_id ?? barrio.id;
    if (!resolvedId) return;
    setSelected(null);
    setGlobalSearch(false);
    applyGeoSelection(geoSelectionForBarrio(barrio)); // la lista de barrio solo sale con su comuna puesta
    setMlsBarrio({ ...barrio, id: resolvedId });
    setMapView("listings");
    setActiveBarrioInComune(null);
  }

  // A barrio selection replaces the whole zone (no stale municipio/comuna).
  function applyGeoSelection(g: ReturnType<typeof geoSelectionForBarrio>) {
    setActiveComuna(g.activeComuna);
    setActiveComunaCd(g.activeComunaCd);
    setActiveMunicipio(g.activeMunicipio);
    setViewLevel("barrios");
  }

  // Called from MLSPanel all-barrios selector
  function handleBarrioNavigate(opt: BarrioOption) {
    setGlobalSearch(false); // si venía de "Toda la ciudad", la lista seguía mostrando toda la ciudad
    applyGeoSelection(geoSelectionForBarrio({ cd_comuna: opt.cd_comuna, comuna: opt.comuna, municipio: opt.municipio }));
    const apiBarrio = barriosRaw?.find((b) => b.barrio_id === opt.id);
    // Sector buscado por su nombre popular → "Ciudad del Río (Colombia)" (barrioSearch).
    const display = opt.displayName;
    if (apiBarrio) {
      const n = barrioToNeighborhood(apiBarrio);
      setMlsBarrio(display ? { ...n, nombre: display } : n);
    } else {
      setMlsBarrio({
        id: opt.id, nombre: display ?? opt.nombre, comuna: opt.comuna ?? opt.nombre,
        municipio: opt.municipio.toUpperCase(), estrato: 3,
        precio_m2: 0, arriendo: 0, yield: 0, anos_recupero: 0,
        dist_metro: 0, dist_parque: 0, dist_mall: 0, n_venta: 0, n_arriendo: 0,
        lat: opt.lat, lng: opt.lng, cd_comuna: opt.cd_comuna,
      });
    }
    setMapView("listings");
    setSelected(null);
    setActiveBarrioInComune(null);
    flyToListingRef.current?.(opt.lat, opt.lng);
  }

  // Paso guiado del modo comparar → aplica operación + barrio y abre la lista (móvil),
  // donde cada tarjeta trae "+ Comparar" como botón principal.
  function handleCompararConfirm(op: "venta" | "arriendo", barrio: BarrioOption) {
    handleTabChange(op === "venta" ? "buy" : "rent");
    setSegmentoGate("done");
    handleBarrioNavigate(barrio);
    if (isMobile) setMobileView("list");
    setCompararMode("activo");
    track("comparar_setup", { barrio_id: barrio.id, metadata: { op, origen: "dashboard" } });
  }
  function handleCompararExplorar(op: "venta" | "arriendo") {
    handleTabChange(op === "venta" ? "buy" : "rent");
    setSegmentoGate("done");
    setCompararMode("activo");
    track("comparar_setup", { metadata: { op, origen: "dashboard", sin_barrio: true } });
  }

  // Called from MLSPanel "← Volver" and Navbar breadcrumb
  function handleBackToZonas() {
    setMapView("zonas");
    setMobileView("map");
    setMlsBarrio(null);
    setGlobalSearch(false);
    setActiveComuna(null);
    setActiveComunaCd(null);
    setActiveMunicipio(null);
    setViewLevel("comunas");
    setHighlightedListingId(null);
    setActiveBarrioInComune(null);
  }

  function handleBackToCommune() {
    setMlsBarrio(null);
    setActiveBarrioInComune(null);
    fitZoneRef.current?.();
  }

  // Cascader Zona (filter bar): null = toda la ciudad; cd = activar comuna + volar.
  function handleComunaSelect(cd: number | null, nombre: string | null, municipio?: string | null) {
    if (cd == null && !municipio) {
      setActiveComuna(null);
      setActiveComunaCd(null);
      setActiveMunicipio(null);
      setMlsBarrio(null);
      setActiveBarrioInComune(null);
      setGlobalSearch(true);
      setMapView("listings");
      return;
    }
    if (municipio) {
      handleViewLevelChange("barrios", nombre, municipio, null);
      setGlobalSearch(false);
      const barrios = allBarrioOptions.filter((o) => o.municipio?.toUpperCase() === municipio.toUpperCase());
      if (barrios.length > 0) {
        const lat = barrios.reduce((s, o) => s + o.lat, 0) / barrios.length;
        const lng = barrios.reduce((s, o) => s + o.lng, 0) / barrios.length;
        // Zoom bajo POLYGON_TIER_ZOOM (13) para no caer en auto-select de barrio.
        flyToListingRef.current?.(lat, lng, 12);
      }
      return;
    }
    handleViewLevelChange("barrios", nombre, null, cd);
    setGlobalSearch(false);
    track('comuna_click', { metadata: { cd_comuna: cd ?? undefined, nombre: nombre ?? undefined } });
    // Volar al centroide de la comuna (promedio de sus barrios).
    const barriosDeComuna = allBarrioOptions.filter((o) => o.cd_comuna === cd);
    if (barriosDeComuna.length > 0) {
      const lat = barriosDeComuna.reduce((s, o) => s + o.lat, 0) / barriosDeComuna.length;
      const lng = barriosDeComuna.reduce((s, o) => s + o.lng, 0) / barriosDeComuna.length;
      // Zoom bajo POLYGON_TIER_ZOOM (13) para no caer en auto-select de barrio.
      flyToListingRef.current?.(lat, lng, 12);
    }
  }

  function handleSelectBarrioInComune(barrioId: number) {
    const item = comunaBarriosList.find(b => b.barrio_id === barrioId);
    if (!item) return;
    setMlsBarrio({
      id: item.barrio_id,
      nombre: item.nombre,
      comuna: activeComuna ?? item.nombre,
      municipio: "MEDELLÍN",
      estrato: 0,
      precio_m2: item.precio_m2_cop ?? 0,
      arriendo: item.arriendo_cop ?? 0,
      yield: item.yield_pct ?? 0,
      anos_recupero: 0,
      dist_metro: 0, dist_parque: 0, dist_mall: 0,
      n_venta: 0, n_arriendo: 0,
      lat: item.lat ?? 6.2442,
      lng: item.lon ?? -75.5812,
    });
    if (item.lat && item.lon) flyToListingRef.current?.(item.lat, item.lon);
    track('barrio_click', { barrio_id: item.barrio_id, metadata: { nombre: item.nombre, origen: 'list' } });
  }

  function handleBarrioFilter(barrioNombre: string | null) {
    setActiveBarrioInComune(barrioNombre);
    if (barrioNombre) {
      const first = mergedListings.find((l) => l.barrio_nombre === barrioNombre && l.lat && l.lon);
      if (first?.lat && first?.lon) flyToListingRef.current?.(first.lat, first.lon);
    }
  }

  // Card click in MLSPanel → flyTo + highlight + show mini popup
  function handleListingSelect(listing: ApiListing, screenX: number, screenY: number) {
    resaltarListing(listing.id ?? null);
    // El vuelo devuelve dónde queda el pin: el popup se ancla ahí (no donde se hizo clic en la lista,
    // que lo dejaba tapando el pin seleccionado).
    const anchor = listing.lat && listing.lon ? flyToListingRef.current?.(listing.lat, listing.lon) ?? null : null;
    // Entrar a la zona del listing (barrio → comuna) para que aparezca el realtor
    // que paga por esa zona (RealtorsZonaCarousel). Antes el click solo volaba +
    // abría el popup, sin scopear la zona → el carrusel de realtor no salía.
    const bZona = (barriosRaw ?? []).find((x) => x.barrio_id === listing.barrio_id);
    if (bZona) {
      const nZona = barrioToNeighborhood(bZona);
      applyGeoSelection(geoSelectionForBarrio(nZona));
      setMlsBarrio(nZona);
      setGlobalSearch(false);
      setMapView("listings");
    }
    track('listing_preview', { entity_type: 'listing', entity_id: favKey(listing) ?? undefined, barrio_id: listing.barrio_id ?? undefined, metadata: listingInteresMeta(listing) });
    track('card_click', { entity_type: 'listing', entity_id: favKey(listing) ?? undefined, barrio_id: listing.barrio_id ?? undefined, metadata: listingInteresMeta(listing) });
    if (listing.fuente_display === "propio_pro" || listing.fuente_display === "agente_verificado") {
      track('destacado_click', { entity_type: 'listing', entity_id: favKey(listing) ?? undefined, barrio_id: listing.barrio_id ?? undefined });
    }
    setMiniPopupData({ listing, x: anchor?.x ?? screenX, y: anchor?.y ?? screenY });
  }

  // Single click on map point → show mini popup
  function handleListingClickFromMap(id: number, screenX: number, screenY: number) {
    resaltarListing(id);
    const listing = viewportListings.find((l) => l.id === id) ?? mergedListings.find((l) => l.id === id);
    if (!listing) return;
    track('listing_preview', { entity_type: 'listing', entity_id: favKey(listing) ?? undefined, barrio_id: listing.barrio_id ?? undefined, metadata: listingInteresMeta(listing) });
    setMiniPopupData({ listing, x: screenX, y: screenY });
  }

  // Double click on map point → open drawer directly
  function handleListingDoubleClickFromMap(id: number) {
    resaltarListing(id);
    setMiniPopupData(null);
    openListingDetail(id);  // listing_detail lo emite el ListingDrawer al montar
  }


  // Explicit barrio click on the map polygon (the camera never selects a zone).
  function handleMapBarrioClick(barrioId: number) {
    const b = (barriosRaw ?? []).find((x) => x.barrio_id === barrioId);
    if (!b) return;
    setGlobalSearch(false);
    const n = barrioToNeighborhood(b);
    applyGeoSelection(geoSelectionForBarrio(n));
    setMlsBarrio(n);
    setMapView("listings");
    setSelected(null);
    setActiveBarrioInComune(null);
    track('barrio_click', { barrio_id: barrioId, metadata: { nombre: n.nombre, origen: 'map' } });
  }

  return (
    <div className="map-page relative h-dvh w-full max-w-full overflow-hidden bg-background">
      <div
        className={showSplit ? "absolute z-0 overflow-hidden" : "absolute inset-0 z-0"}
        style={showSplit ? { top: "calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px))", right: 0, bottom: 0, width: "55%", borderLeft: "1px solid #E5E0D5" } : undefined}
        data-tour="map-canvas"
      >
        <MapView
          selectedId={selected?.id ?? null}
          onSelect={setSelected}
          perfil={perfil}
          risk={risk}
          mostrarOportunidades={mostrarOportunidades}
          onViewLevelChange={handleViewLevelChange}
          returnToComunasRef={returnToComunasRef}
          onGoToMLS={handleGoToMLS}
          mapView={mapView}
          mlsBarrioId={mlsBarrio?.id ?? null}
          mlsTipoOp={mlsTipoOp}
          mlsPrecioMin={sharedFilters.precioMin}
          mlsPrecioMax={sharedFilters.precioMax}
          mlsAmoblado={sharedFilters.amoblado}
          mlsCdComuna={cdComunaQuery ?? null}
          mlsMunicipio={activeMunicipio}
          mlsFilters={mlsFilters}
          onViewportListingsChange={setViewportListings}
          onViewportLoadingChange={setViewportLoading}
          onBarrioClick={handleMapBarrioClick}
          fitZoneRef={fitZoneRef}
          onZoneSwitch={(cd, nombre, municipio) => {
            handleViewLevelChange("barrios", nombre, municipio, cd);  // limpia barrio, fija zona
            setActiveBarrioInComune(null);
            track('comuna_click', { metadata: { cd_comuna: cd ?? undefined, nombre, origen: 'map_barrio_fuera' } });
          }}
          onZoomOutZone={(from) => {
            // Alejarse = soltar el filtro de zona un nivel (sin mover la cámara: el
            // usuario ya está encuadrando). Barrio → toda la comuna; comuna → ciudad.
            if (from === "barrio") { setMlsBarrio(null); setActiveBarrioInComune(null); }
            else handleComunaSelect(null, null);
          }}
          paused={segmentoGate !== "done" && !isListingDeepLink}
          onReady={() => setMapReady(true)}
          highlightedListingId={highlightedListingId}
          hoverPinRef={hoverPinRef}
          flyToListingRef={flyToListingRef}
          onListingClickFromMap={handleListingClickFromMap}
          onListingDoubleClickFromMap={handleListingDoubleClickFromMap}
          activeBarrioName={activeBarrioInComune}
          activeTab={activeTab}
        />
      </div>

      {/* Split-view: columna izquierda con la lista (60%), siempre visible. El mapa
          conserva su drill-down comuna→barrio; la lista se alimenta de barrio →
          viewport(bbox) → baseline del Valle (fusión). */}
      {showSplit && (
        <div
          className="absolute left-0 z-10 overflow-hidden"
          style={{ top: "calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px))", bottom: 0, width: "45%", background: "#FAF8F3" }}
        >
          <Suspense fallback={null}>
            <MLSPanel
              embedded
              barrio={panelBarrio}
              listings={splitListings}
              total={splitTotal}
              isLoading={splitLoading}
              onBack={handleBackToZonas}
              onListingSelect={handleListingSelect}
              onListingHover={(l) => hoverPinRef.current?.(l?.lat && l?.lon ? { lat: l.lat, lng: l.lon } : null)}
              highlightedListingId={highlightedListingId}
              highlightSeq={highlightSeq}
              activeBarrioName={activeBarrioInComune}
              onBarrioFilter={handleBarrioFilter}
              allBarrios={allBarrioOptions}
              onBarrioNavigate={handleBarrioNavigate}
              radioUsadoMetros={mlsRadio}
              barriosIncluidos={mlsBarriosIncluidos}
              premiumExpanded={premiumExpanded}
              premiumIsLoading={premiumIsLoading}
              premiumRadio={premiumRadio}
              premiumBarriosIncluidos={premiumBarriosIncluidos}
              onPremiumExpand={setPremiumExpand}
              externalFilters={sharedFilters}
              onClearFilters={handleResetFilters}
              activeComuna={activeComuna}
              activeMunicipio={activeMunicipio}
              comunaBarrios={comunaBarriosList}
              onBackToComuna={handleBackToCommune}
              onSelectBarrioInComune={handleSelectBarrioInComune}
            />
          </Suspense>
        </div>
      )}

      {/* Gradiente superior */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[108px] bg-gradient-to-b from-background/40 to-transparent" />

      {/* Realtors de la zona (carrusel, esquina sup-derecha): al clickear comuna/barrio
          muestra sus preferidos deslizando uno a uno. Barrio vacío → cae a comuna. */}
      {(mlsBarrio || zonaComunaCd != null) && (
        <div className="absolute right-3 z-20" style={{ top: "calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px) + 8px)" }}>
          <RealtorsZonaCarousel
            barrioId={mlsBarrio?.id ?? null}
            cdComuna={mlsBarrio?.cd_comuna ?? zonaComunaCd ?? null}
            zonaNombre={mlsBarrio?.nombre ?? activeComuna ?? activeMunicipio ?? null}
            comunaNombre={mlsBarrio?.comuna || activeComuna || null}
            isMobile={isMobile}
          />
        </div>
      )}

      {/* Botón volver a comunas — solo en vista de barrios y cuando no estamos en listings.
          En split lo reemplaza el breadcrumb de la columna izquierda. */}
      {!showSplit && viewLevel === "barrios" && mapView === "zonas" && (
        <button
          onClick={handleBack}
          className="absolute left-4 top-[calc(var(--map-header-h,53px)+var(--filter-bar-h,48px)+8px)] z-20 flex items-center gap-2 rounded-lg border border-white/10 bg-background/80 px-3 py-2 text-sm font-medium text-foreground backdrop-blur-md transition hover:bg-background/95"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" className="shrink-0">
            <path d="M10 12L6 8l4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          {activeComuna ?? "Comunas"}
        </button>
      )}

      {/* ponytail: MLS-navbar quitado temporal (Comprar/Arrendar, cuenta, M²/FT²)
          al traer ComunidadNavbar como plantilla — se reintegra en el siguiente paso.
          z-index propio: el canvas del mapa (absolute, z-0) pinta por encima de
          elementos static sin esto — el ticker quedaba tapado. */}
      <div ref={headerRef} style={{ position: "relative", zIndex: 41 }}>
        {/* Escritorio: masthead grande con el logo (igual que el login). Celular: compacto. */}
        <ComunidadNavbar hideTicker compact={isMobile} />
      </div>
      <MapFilterBar
        activeTab={activeTab}
        onTabChange={handleTabChange}
        filters={sharedFilters}
        onFiltersChange={handleFiltersChange}
        onResetAll={handleResetFilters}
        allBarrios={allBarrioOptions}
        onBarrioNavigate={handleBarrioNavigate}
        onSearchAll={() => { setGlobalSearch(true); setMapView("listings"); }}
        hasActiveScope={!!mlsBarrio || !!activePanelName}
        activeComunaCd={activeComunaCd}
        activeMunicipio={activeMunicipio}
        selectedBarrioId={mlsBarrio?.id ?? null}
        onComunaSelect={handleComunaSelect}
        listWidthPct={showSplit ? 45 : 0}
      />
      <ProfileChipMobile />
      {/* El gate de segmento filtra el MAPA; no debe taparse sobre un inmueble
          abierto (popup/drawer). Si hay uno abierto (p.ej. deep-link /map?listing=),
          su z-120 bloqueaba clics del drawer — el corazón "no se podía activar". */}
      {segmentoGate === "open" && !listingDetailId && miniPopupData == null && compararMode === "off" && <SegmentGate onChoose={handleChooseSegmento} />}
      {compararMode === "setup" && (
        <CompararSetup
          allBarrios={allBarrioOptions}
          onConfirm={handleCompararConfirm}
          onExplorar={handleCompararExplorar}
          onCerrar={() => setCompararMode("activo")}
        />
      )}

      {/* Ver última búsqueda — al reabrir el mapa en limpio (sin filtros activos),
          ofrece retomar la búsqueda anterior sin auto-aplicarla. Abajo y discreto:
          arriba tapaba el carrusel de realtors de pago (top-derecha) en móvil. */}
      {lastSearch && !hasAnyFilter(sharedFilters) && !mlsBarrio && !globalSearch && activeTab !== "agent" && !listingDetailId && segmentoGate !== "open" && (
        <button
          onClick={() => restoreSearch(lastSearch)}
          title={describeSearch(lastSearch.filters)}
          style={{
            position: "absolute", bottom: 20, left: "50%", transform: "translateX(-50%)",
            zIndex: 24, background: "rgba(250,248,243,0.92)", color: "#1e3a5f",
            borderRadius: 999, padding: "5px 14px", fontSize: 11, fontWeight: 600,
            border: "1px solid rgba(30,58,95,0.4)", cursor: "pointer", whiteSpace: "nowrap",
            maxWidth: "min(88vw, 380px)", overflow: "hidden", textOverflow: "ellipsis",
            boxShadow: "0 1px 4px rgba(0,0,0,0.12)", backdropFilter: "blur(4px)",
          }}
        >
          ↩ Ver última búsqueda · <span style={{ fontWeight: 400, opacity: 0.75 }}>{describeSearch(lastSearch.filters)}</span>
        </button>
      )}

      {/* Buscar en el Valle — filtros activos pero sin barrio/zona seleccionada.
          En split la lista ya muestra el baseline del Valle → innecesario. */}
      {!showSplit && activeFilterCount > 0 && !mlsBarrio && !globalSearch && activeTab !== "agent" && (
        <button
          onClick={() => { setGlobalSearch(true); setMapView("listings"); }}
          style={{
            // Mobile: the "Tutorial de la página" pill sits on this row (right side) — go one row lower.
            position: "absolute", top: "calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px) + 8px)", left: "50%", transform: "translateX(-50%)",
            zIndex: 24, background: "#1e3a5f", color: "#FAF8F3",
            borderRadius: 8, padding: "6px 16px", fontSize: 12, fontWeight: 600,
            border: "none", cursor: "pointer", whiteSpace: "nowrap",
            boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
          }}
        >
          Buscar en el Valle de Aburrá →
        </button>
      )}

      {/* Vista 1: paneles normales (zona-exploración). En split se funden con la
          columna izquierda → no se renderizan. */}
      {!showSplit && mapView === "zonas" && (
        <>
          <Suspense fallback={null}>
            <FloatingPanel selected={selected} onClear={() => setSelected(null)} onSelect={setSelected} onGoToMLS={handleGoToMLS} />
          </Suspense>
          <OpportunitiesPanel onSelect={setSelected} perfil={perfil} mostrarOportunidades={mostrarOportunidades} />
        </>
      )}

      {/* Vista 2: panel de listings — desktop siempre; móvil solo en vista 'list'.
          AnimatePresence acá (no solo dentro de MLSPanel) para que el exit
          realmente juegue: al vivir en un && del padre, sin esto React
          desmonta el panel entero antes de que su animación interna corra. */}
      <AnimatePresence>
        {!showSplit && mapView === "listings" && panelBarrio && (!isMobile || mobileView === "list") && (
        <Suspense key="mls-panel" fallback={null}>
        <MLSPanel
          barrio={panelBarrio}
          listings={mergedListings}
          total={realTotal}
          isLoading={mergedLoading}
          onBack={handleBackToZonas}
          onListingSelect={handleListingSelect}
          onListingHover={(l) => hoverPinRef.current?.(l?.lat && l?.lon ? { lat: l.lat, lng: l.lon } : null)}
          highlightedListingId={highlightedListingId}
          highlightSeq={highlightSeq}
          activeBarrioName={activeBarrioInComune}
          onBarrioFilter={handleBarrioFilter}
          allBarrios={allBarrioOptions}
          onBarrioNavigate={handleBarrioNavigate}
          radioUsadoMetros={mlsRadio}
          barriosIncluidos={mlsBarriosIncluidos}
          premiumExpanded={premiumExpanded}
          premiumIsLoading={premiumIsLoading}
          premiumRadio={premiumRadio}
          premiumBarriosIncluidos={premiumBarriosIncluidos}
          onPremiumExpand={setPremiumExpand}
          externalFilters={sharedFilters}
          onClearFilters={handleResetFilters}
          onSortChange={(orden) => handleFiltersChange({ orden })}
          sortOpen={sortOpen}
          onSortOpenChange={setSortOpen}
          activeComuna={activeComuna}
          activeMunicipio={activeMunicipio}
          comunaBarrios={comunaBarriosList}
          onBackToComuna={handleBackToCommune}
          onSelectBarrioInComune={handleSelectBarrioInComune}
          modoComparar={compararMode === "activo"}
        />
        </Suspense>
        )}
      </AnimatePresence>

      {/* Toggle mapa ⟷ lista (solo móvil, en modo listings) — estilo Zillow. En la
          sección de lista, el botón Ordenar va a la DERECHA del botón Mapa. */}
      {isMobile && mapView === "listings" && panelBarrio && (
        // Con la bandeja del comparador visible abajo, el toggle sube para no taparse.
        <div className="fixed left-1/2 z-30 flex -translate-x-1/2 items-center gap-2" style={{ bottom: !isAgente ? 24 : compararMode === "activo" ? (compListings.length > 0 ? 184 : 132) : compListings.length > 0 ? 128 : 24 }}>
          <button
            onClick={() => setMobileView((v) => { const to = v === "map" ? "list" : "map"; track('mobile_toggle_map_list', { metadata: { to } }); return to; })}
            data-tour="mobile-toggle-view"
            className="flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold text-white shadow-lg"
            style={{ background: "#111418" }}
          >
            {mobileView === "map"
              ? (<><List size={16} /> Lista</>)
              : (<><MapIcon size={16} /> Mapa</>)}
          </button>
          {mobileView === "list" && (
            <button
              onClick={() => setSortOpen(true)}
              aria-label="Ordenar resultados"
              data-tour="mobile-sort"
              className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold shadow-lg"
              style={{ background: "#FFFFFF", color: "#111418", border: "1px solid #E5E0D5" }}
            >
              <ArrowUpDown size={15} /> Ordenar
            </button>
          )}
        </div>
      )}

      {/* Mini popup — single click on card or map point */}
      {miniPopupData && (NEW_POPUP ? (
        <ListingPopup
          listing={miniPopupData.listing}
          splitLayout={showSplit}
          anchorX={miniPopupData.x}
          anchorY={miniPopupData.y}
          onClose={() => setMiniPopupData(null)}
          onViewMore={(id) => {
            setMiniPopupData(null);
            openListingDetail(id);
          }}
        />
      ) : (
        <ListingMiniPopup
          listing={miniPopupData.listing}
          x={miniPopupData.x}
          y={miniPopupData.y}
          onClose={() => setMiniPopupData(null)}
          onViewMore={(id) => {
            setMiniPopupData(null);
            openListingDetail(id);
          }}
        />
      ))}

      {/* Listing detail drawer — slide-in (desktop) / bottom sheet (mobile) */}
      {/* Mounted from the first open on (keeps its close animation afterwards). */}
      {(listingDetailId != null || drawerMounted) && (
        <Suspense fallback={null}>
          <ListingDrawer
            listingId={listingDetailId}
            onClose={closeListingDetail}
            onLocate={(lat, lng, barrioId) => {
              if (!flyOnDrawerLoadRef.current) return;
              flyOnDrawerLoadRef.current = false;
              flyToListingRef.current?.(lat, lng, 16);
              setDeepLinkBarrioId(barrioId);  // selecciona el barrio cuando carguen los polígonos
            }}
          />
        </Suspense>
      )}

      {/* Comparador floating badge (modo comparar: bandeja guiada → vuelve al dashboard) */}
      <ComparadorBadge guided={compararMode === "activo"} onSalir={() => setCompararMode("off")} />

      <MapTourModal
        isMobile={isMobile}
        dataReady={mapTourReady(segmentoGate, allBarrioOptions.length > 0, isDeepLink)}
        activeComunaName={activeComuna ? activeComuna.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null}
        onDemoZoom={() => {
          flyToListingRef.current?.(6.2442, -75.5812, 14.5);
          setTimeout(() => flyToListingRef.current?.(6.2442, -75.5812, 11.5), 1600);
        }}
        onZoomToBarrio={() => {
          const barrio = allBarrioOptions.find((o) => o.cd_comuna === activeComunaCd);
          if (barrio) flyToListingRef.current?.(barrio.lat, barrio.lng, 14.5);
        }}
        onCloseListingDetail={closeListingDetail}
        onBackToComunas={handleTourBackToComunas}
        onFlushBackToComunas={flushTourBackToComunas}
        onSelectLaureles={() => {
          const laureles = allBarrioOptions.find((o) => o.comuna?.toLowerCase().includes("laureles"));
          if (laureles?.cd_comuna != null) handleComunaSelect(laureles.cd_comuna, laureles.comuna);
        }}
        onShowMobileList={() => setMobileView("list")}
        onShowMobileMap={() => setMobileView("map")}
      />
    </div>
  );
}
