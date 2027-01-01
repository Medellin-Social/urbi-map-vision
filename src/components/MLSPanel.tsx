import { fotoReal } from "@/lib/fotos";
import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useImpression } from "@/lib/impressions";
import { motion, AnimatePresence } from "framer-motion";
import { useIsMobile } from "@/hooks/use-mobile";
import { ArrowLeft, Plus, Check, Heart, Phone, X } from "@/lib/icons";
import { ScheduleVisitModal } from "@/components/ListingDrawer";

// Línea central de contacto (misma que usa el drawer para "Contactar" por WhatsApp).
const MS_TEL = "+573122502394";
import { useNavigate } from "@tanstack/react-router";
import type { ApiListing, BarrioOption, Neighborhood } from "@/lib/adapters";
import { favKey, useFavoritosListings } from "@/hooks/useFavoritosListings";
import { getToken } from "@/lib/apiClient";
import { useTarget, targetTipoOperacion } from "@/contexts/TargetContext";
import { type SharedFilters, type SortKey, EMPTY_SHARED_FILTERS, SORT_OPTIONS } from "@/components/MapFilterBar";
import { AgenteTipoBadges } from "@/components/agentes/agenteShared";
import { useComparadorStore, MAX_COMPARADOR } from "@/hooks/useComparadorStore";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { useIsAgente } from "@/components/LockedField";
import { useLang } from "@/lib/i18n";
import { useUnit, formatArea } from "@/hooks/useUnit";
import { toast } from "sonner";

type Props = {
  barrio: Neighborhood;
  listings: ApiListing[];
  total?: number;
  isLoading: boolean;
  onBack: () => void;
  onListingSelect: (listing: ApiListing, screenX: number, screenY: number) => void;
  /** Hover en una card → el mapa resalta dónde queda (Ken, 23-oct). */
  onListingHover?: (listing: ApiListing | null) => void;
  highlightedListingId?: number | null;
  /** Cuenta cada selección (mapa o lista): permite volver a llevar la lista a la card aunque sea el mismo id. */
  highlightSeq?: number;
  activeBarrioName?: string | null;
  onBarrioFilter?: (barrio: string | null) => void;
  allBarrios?: BarrioOption[];
  onBarrioNavigate?: (opt: BarrioOption) => void;
  radioUsadoMetros?: number | null;
  barriosIncluidos?: string[] | null;
  premiumExpanded?: ApiListing[];
  premiumIsLoading?: boolean;
  premiumRadio?: number | null;
  premiumBarriosIncluidos?: string[] | null;
  onPremiumExpand?: (v: boolean) => void;
  externalFilters?: SharedFilters;
  /** Resets all filters (empty-state button). */
  onClearFilters?: () => void;
  /** Cambia el orden (sort) desde la lista — hoja estilo Zillow en móvil. */
  onSortChange?: (orden: SortKey) => void;
  /** Abre/cierra la hoja de orden desde fuera (el botón Ordenar vive junto al toggle
   *  Mapa en map.tsx, pero la hoja la renderiza este panel). */
  sortOpen?: boolean;
  onSortOpenChange?: (open: boolean) => void;
  // Commune drill-down
  activeComuna?: string | null;
  activeMunicipio?: string | null;
  comunaBarrios?: Array<{ barrio_id: number; nombre: string }>;
  onBackToComuna?: () => void;
  onSelectBarrioInComune?: (barrioId: number) => void;
  /** Split-view (Zillow/Airbnb): render in-flow como columna izquierda, cards en grid 2-col
   *  (sin overlay flotante ni animación). Lo usa la ruta /map con SPLIT_LAYOUT. */
  embedded?: boolean;
  /** Modo comparar (llegó desde el comparador del dashboard): "+ Comparar" principal. */
  modoComparar?: boolean;
};

// Internal-only filters — common filters (precio, hab, tipo, area, banos, antiguedad, tipoOp)
// now live in SharedFilters and come via the externalFilters prop from map.tsx.
type Filters = {
  modalidad: "corto" | "medio" | "largo" | null;
  scoreMin: number | null;
  scoreMax: number | null;
  yieldMin: number | null;
  yieldMax: number | null;
};

const TIPO_LABELS: Record<string, string> = {
  apartamento:   "Apartamento",
  casa:          "Casa",
  casa_lote:     "Casa-Lote",
  finca:         "Finca",
  local:         "Local comercial",
  oficina:       "Oficina",
  bodega:        "Bodega",
  consultorio:   "Consultorio",
  lote:          "Lote",
};

const TIPO_INMUEBLE_COLOR: Record<string, string> = {
  apartamento:   '#0F8A4F',
  casa:          '#CE1126',
  casa_lote:     '#CE1126',
  finca:         '#CE1126',
  lote:          '#8A6A00',
  local:         '#1F5BC6',
  oficina:       '#6D4AA8',
  bodega:        '#6E726E',
  consultorio:   '#6E726E',
};

function getTipoInmuebleBadgeStyle(tipo: string): React.CSSProperties {
  const bg = TIPO_INMUEBLE_COLOR[tipo] ?? '#6E726E';
  return { background: bg, color: '#FFFFFF' };
}

// Listing con visibilidad pagada (owner Pro o agente verificado) → destacado.
function esDestacado(l: ApiListing): boolean {
  return l.fuente_display === "propio_pro" || l.fuente_display === "agente_verificado";
}

// Resaltado de la card seleccionada. Verde para una normal; DORADO si es destacada (así
// un destacado seleccionado se ve solo dorado, no dorado+verde). Base = sin seleccionar.
// La destacada NO define borde ni sombra aquí: su único borde dorado grueso y su pulso salen de
// la clase .mls-spons (styles.css). Seleccionada solo se agranda y gana una sombra por `filter`
// (el pulso anima box-shadow, por eso la sombra de selección no puede ir en box-shadow).
const HILITE_GREEN = { border: '2px solid #0F8A4F', background: '#FFFFFF', boxShadow: '0 14px 32px -8px rgba(15,138,79,0.40), 0 0 0 3px rgba(15,138,79,0.22)', transform: 'scale(1.03)', zIndex: 3, position: 'relative' as const };
const HILITE_GOLD = { background: '#FFFFFF', transform: 'scale(1.03)', filter: 'drop-shadow(0 12px 14px rgba(216,165,42,0.42))', zIndex: 3, position: 'relative' as const };
const HILITE_BASE = { border: '0.5px solid #E5E0D5', background: '#FFFFFF', boxShadow: '0 1px 3px rgba(20,32,29,0.06)' };
const HILITE_BASE_GOLD = { background: '#FFFFFF' };
const hiliteStyle = (highlighted: boolean, destacado: boolean) =>
  destacado ? (highlighted ? HILITE_GOLD : HILITE_BASE_GOLD) : (highlighted ? HILITE_GREEN : HILITE_BASE);

// Los listings que caen fuera de los polígonos de barrio se muestran, pero SIEMPRE al final de la
// lista (sin importar si son destacados, caros o el orden elegido): no deben abrirla. Reparto
// estable: cada grupo conserva el orden que traía.
export function separarFueraPoligono(list: ApiListing[]): { dentro: ApiListing[]; fuera: ApiListing[] } {
  const dentro: ApiListing[] = [];
  const fuera: ApiListing[] = [];
  for (const l of list) (l.fuera_poligono ? fuera : dentro).push(l);
  return { dentro, fuera };
}

// Orden que elige el usuario (selector "Ordenar por" dentro del panel de filtros,
// SharedFilters.orden). "destacados" = orden del server (pro-first); el resto
// reordena por el campo elegido. Los destacados siguen fijos arriba (ver split).
export function sortListings(list: ApiListing[], key: SortKey): ApiListing[] {
  if (key === "destacados") return list;  // conserva orden del server
  const arr = [...list];
  const num = (v: number | null | undefined, fallback: number) => (v == null ? fallback : v);
  switch (key) {
    case "precio_asc":       return arr.sort((a, b) => num(a.precio_cop, Infinity) - num(b.precio_cop, Infinity));
    case "precio_desc":      return arr.sort((a, b) => num(b.precio_cop, -Infinity) - num(a.precio_cop, -Infinity));
    case "precio_m2_asc":    return arr.sort((a, b) => num(a.precio_m2, Infinity) - num(b.precio_m2, Infinity));
    case "precio_m2_desc":   return arr.sort((a, b) => num(b.precio_m2, -Infinity) - num(a.precio_m2, -Infinity));
    case "area_asc":         return arr.sort((a, b) => num(a.area_m2, Infinity) - num(b.area_m2, Infinity));
    case "area_desc":        return arr.sort((a, b) => num(b.area_m2, -Infinity) - num(a.area_m2, -Infinity));
  }
}

export function diasLabel(dias: number | null | undefined, lang: "es" | "en" = "es"): string | null {
  if (dias == null || dias < 0) return null;
  const en = lang === "en";
  const pl = (n: number, es: [string, string], enw: [string, string]) =>
    `${n} ${(en ? enw : es)[n > 1 ? 1 : 0]}`;
  if (dias === 0) return en ? "Listed today" : "Publicado hoy";
  if (dias === 1) return en ? "Listed yesterday" : "Publicado ayer";
  if (dias < 7) return en ? `${dias} days` : `${dias} días`;
  if (dias < 30) return pl(Math.floor(dias / 7), ["semana", "semanas"], ["week", "weeks"]);
  if (dias < 365) return pl(Math.floor(dias / 30), ["mes", "meses"], ["month", "months"]);
  const y = Math.floor(dias / 365);
  return "+" + pl(y, ["año", "años"], ["year", "years"]);
}

function ListingCard({
  listing,
  highlighted,
  onSelect,
  cardRef,
  isFav,
  onToggleFav,
  onSimular,
  onVerDisponibilidad,
  onHover,
  index = 0,
  modoComparar = false,
}: {
  onHover?: (hovering: boolean) => void;
  listing: ApiListing;
  highlighted: boolean;
  onSelect: (e: React.MouseEvent) => void;
  cardRef?: (el: HTMLDivElement | null) => void;
  isFav: boolean;
  onToggleFav: () => void;
  onSimular: () => void;
  onVerDisponibilidad?: () => void;
  index?: number;
  /** Llegó desde el comparador: "+ Comparar" pasa a ser el botón principal. */
  modoComparar?: boolean;
}) {
  // Entrada escalonada: cascada continua en ciclos de 8 (acotado, sin delays que
  // crezcan sin fin en el infinite scroll). Reduced-motion lo anula vía la clase.
  const enterDelay = `${(index % 8) * 0.04}s`;
  const isRealtor = useIsAgente();
  const isMobile = useIsMobile();
  // Alcance (capa 1): impresión de la tarjeta de listing. Merge con cardRef
  // (que el panel usa para scroll/highlight) en un solo ref callback.
  const impRef = useImpression({ entity_type: "listing", entity_id: listing.url ?? "", barrio_id: listing.barrio_id ?? undefined });
  const mergedRef = useCallback(
    (el: HTMLDivElement | null) => { cardRef?.(el); if (listing.url) impRef(el); },
    [cardRef, impRef, listing.url],
  );
  const { addListing, removeListing, isSelected, canAdd } = useComparadorStore();
  const selected = isSelected(listing.id);
  const toggleComparar = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (selected) removeListing(listing.id);
    else if (canAdd) addListing(listing);
    else toast.info(`Máximo ${MAX_COMPARADOR} inmuebles en el comparador`);
  };
  const { formatPrice, formatSecondary, formatPricePerArea } = usePriceFormat();
  const { unit } = useUnit();
  const { lang } = useLang();
  const precio    = formatPrice(listing.precio_cop);
  const precioSub = formatSecondary(listing.precio_cop);
  // precio_m2 del backend es venta-only (precio total/m²); en arriendo sería
  // canon mensual/m² (escala de miles) — dividir por 1M ahí da basura ($0.0M/m²).
  const _pm2 = listing.tipo_operacion === "venta" ? listing.precio_m2 : null;
  const m2 = _pm2 && _pm2 > 0 && _pm2 < 50_000_000 ? formatPricePerArea(_pm2) : null;
  const tipo = listing.tipo_operacion?.toUpperCase() ?? "—";
  const tipoInmueble = listing.tipo_inmueble ?? "";
  const specs = [
    listing.habitaciones != null ? (listing.habitaciones === 0 ? "Studio" : `${listing.habitaciones} hab`) : null,
    listing.banos ? `${listing.banos} baños` : null,
    listing.area_m2 ? formatArea(listing.area_m2, unit) : null,
  ]
    .filter(Boolean)
    .join(" · ");
  const zona = [listing.barrio_display ?? listing.barrio_nombre, listing.municipio_display]
    .filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(" · ");

  // Mobile: tarjeta estilo Zillow — foto grande + precio + zona + specs + fila CTA
  // (Llamar + Ver disponibilidad). El cuerpo/foto abre el drawer; los CTA no.
  if (isMobile) {
    return (
      <div
        ref={mergedRef}
        data-tour="listing-card"
        className={`mls-card-enter overflow-hidden rounded-xl border${esDestacado(listing) ? " mls-spons" : ""}`}
        style={{
          ...hiliteStyle(highlighted, esDestacado(listing)),
          transition: 'transform .18s ease, box-shadow .18s ease',
          animationDelay: enterDelay,
        }}
      >
        <div onClick={(e) => onSelect(e)} className="relative w-full cursor-pointer overflow-hidden" style={{ height: 186, background: '#F3F0E8' }}>
          {fotoReal(listing.foto_principal) ? (
            <img src={fotoReal(listing.foto_principal)} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
          ) : (
            <div className="flex h-full w-full items-center justify-center" style={{ background: 'linear-gradient(135deg, #0F8A4F 0%, #0A5C36 100%)' }}>
              <span style={{ color: '#fff', opacity: 0.5, fontSize: 13, fontWeight: 700 }}>Medellín Social</span>
            </div>
          )}
          {esDestacado(listing) && (
            <span className="mls-spons-chip absolute bottom-2 left-2"><span className="mls-spons-dot" />Destacado</span>
          )}
          <button
            onClick={(e) => { e.stopPropagation(); onToggleFav(); }}
            className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full transition hover:scale-110"
            style={{ background: "rgba(255,255,255,0.92)" }}
            aria-label={isFav ? "Quitar de favoritos" : "Guardar propiedad"}
            data-tour="card-guardar"
          >
            <Heart className="h-5 w-5" style={{ color: isFav ? "#CE1126" : "#374151" }} />
          </button>
        </div>
        <div className="p-3">
          <div onClick={(e) => onSelect(e)} className="cursor-pointer">
            <div className="flex items-baseline gap-2">
              <span data-i18n-skip="true" className="text-xl font-bold leading-none text-[#111418]">{precio}</span>
              {precioSub && <span data-i18n-skip="true" className="text-[12px] text-[#5B5F5C]">{precioSub}</span>}
            </div>
            {zona && <div className="mt-1 truncate text-[13px] font-semibold text-[#111418]">{zona}</div>}
            {specs && <div className="mt-0.5 truncate text-[12px] text-[#5B5F5C]">{specs}</div>}
          </div>
          {/* Realtor en modo comparar: "+ Comparar" es LA acción (ancho completo). */}
          {isRealtor && modoComparar ? (
            <button
              onClick={toggleComparar}
              data-testid="card-comparar"
              className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg text-sm font-bold transition active:scale-[0.99]"
              style={selected
                ? { background: "#E7F4EC", color: "#0A5C36", border: "1px solid #0F8A4F" }
                : { background: "#0F8A4F", color: "#fff" }}
            >
              {selected ? <><Check className="h-4 w-4" /> Agregado a la comparación</> : <><Plus className="h-4 w-4" /> Comparar</>}
            </button>
          ) : (
          <div className="mt-3 flex items-stretch gap-2">
            <a
              href={`tel:${MS_TEL}`}
              onClick={(e) => e.stopPropagation()}
              className="grid w-12 shrink-0 place-items-center rounded-lg border transition active:scale-95"
              style={{ borderColor: "#0F8A4F", color: "#0F8A4F" }}
              aria-label={lang === "en" ? "Call" : "Llamar"}
            >
              <Phone className="h-5 w-5" />
            </a>
            <button
              onClick={(e) => { e.stopPropagation(); onVerDisponibilidad?.(); }}
              className="flex-1 rounded-lg py-2.5 text-sm font-bold text-white transition active:scale-[0.99]"
              style={{ background: "#0F8A4F" }}
            >
              {lang === "en" ? "Check availability" : "Ver disponibilidad"}
            </button>
            {/* Realtor: comparar siempre a un toque desde la lista (antes solo en escritorio). */}
            {isRealtor && (
              <button
                onClick={toggleComparar}
                data-testid="card-comparar"
                aria-label={selected ? "Quitar de la comparación" : "Agregar a la comparación"}
                className="grid w-12 shrink-0 place-items-center rounded-lg border transition active:scale-95"
                style={selected
                  ? { background: "#0F8A4F", borderColor: "#0F8A4F", color: "#fff" }
                  : { borderColor: "#0F8A4F", color: "#0F8A4F" }}
              >
                {selected ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
              </button>
            )}
          </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mergedRef}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      onClick={(e) => onSelect(e)}
      data-tour="listing-card"
      className={`mls-card-enter cursor-pointer rounded-lg border overflow-hidden transition-all hover:bg-[#F3F0E8]${esDestacado(listing) ? " mls-spons" : ""}`}
      style={{
        ...hiliteStyle(highlighted, esDestacado(listing)),
        transition: 'transform .18s ease, box-shadow .18s ease',
        animationDelay: enterDelay,
      }}
    >
      {/* Photo */}
      <div className="relative h-[172px] w-full overflow-hidden" style={{ background: '#F3F0E8' }}>
        {fotoReal(listing.foto_principal) ? (
          <img
            src={fotoReal(listing.foto_principal)}
            alt=""
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div
            className="flex h-full w-full items-center justify-center"
            style={{ background: 'linear-gradient(135deg, #0F8A4F 0%, #0A5C36 100%)' }}
          >
            <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: 36, height: 36, opacity: 0.45 }}>
              <rect x="6" y="12" width="24" height="30" rx="1" fill="white"/>
              <rect x="30" y="20" width="14" height="22" rx="1" fill="white"/>
              <rect x="10" y="16" width="4" height="4" fill="#0F8A4F"/>
              <rect x="18" y="16" width="4" height="4" fill="#0F8A4F"/>
              <rect x="10" y="24" width="4" height="4" fill="#0F8A4F"/>
              <rect x="18" y="24" width="4" height="4" fill="#0F8A4F"/>
              <rect x="13" y="32" width="6" height="10" fill="#0F8A4F"/>
              <rect x="34" y="24" width="4" height="4" fill="#0F8A4F"/>
              <rect x="34" y="30" width="4" height="4" fill="#0F8A4F"/>
            </svg>
          </div>
        )}
        {/* Acciones sobre la foto (top-right): me gusta (todos) + comparar/simular
            (solo realtors) apilados debajo del corazón. */}
        <div className="absolute top-2 right-2 flex flex-col items-end gap-1.5">
          <button
            onClick={(e) => { e.stopPropagation(); onToggleFav(); }}
            aria-label={isFav ? "Quitar de favoritos" : "Guardar propiedad"}
            title={isFav ? "Quitar de favoritos" : "Guardar propiedad"}
            data-tour="card-guardar"
            className="grid h-8 w-8 place-items-center rounded-full shadow-md transition hover:scale-110"
            style={{ background: "rgba(255,255,255,0.92)", border: "0.5px solid #E5E0D5" }}
          >
            <Heart className="h-[18px] w-[18px]" style={{ color: isFav ? "#CE1126" : "#374151" }} />
          </button>
          {isRealtor && (
            <button
              onClick={toggleComparar}
              title={selected ? "Quitar de comparación" : canAdd ? "Agregar a comparación" : `Máximo ${MAX_COMPARADOR} inmuebles`}
              className="grid h-8 w-8 place-items-center rounded-full shadow-md transition hover:scale-110"
              style={{ background: selected ? "#0F8A4F" : "rgba(255,255,255,0.92)", border: selected ? "none" : "0.5px solid #E5E0D5" }}
            >
              {selected ? <Check className="h-3.5 w-3.5 text-white" /> : <Plus className="h-3.5 w-3.5 text-[#0F8A4F]" />}
            </button>
          )}
          {isRealtor && (
            <button
              onClick={(e) => { e.stopPropagation(); onSimular(); }}
              title="Simular inversión"
              className="rounded-full px-2 py-0.5 text-[10px] font-semibold shadow-md transition hover:scale-105"
              style={{ background: "rgba(255,255,255,0.92)", border: "0.5px solid #E5E0D5", color: "#0F8A4F" }}
            >
              Simular
            </button>
          )}
        </div>
      </div>
      <div className="p-3">
      <div className="mb-2 flex items-center gap-2 flex-wrap">
        {esDestacado(listing) && (
          <span className="mls-spons-chip"><span className="mls-spons-dot" />Destacado</span>
        )}
        {/* Tipo(s) del agente que publica — en vivo, varios a la vez; nada en scrapeados */}
        <AgenteTipoBadges tipos={listing.agente_tipos} size="xs" />
        {listing.disponible_actualmente === false && (
          <span className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground bg-muted/60 border border-border">
            YA NO DISPONIBLE
          </span>
        )}
        {listing.amoblado && (
          <span
            className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
            style={{ background: '#F3F0E8', color: '#5B5F5C', border: '0.5px solid #C8B99A' }}
          >
            AMOBLADO
          </span>
        )}
        {tipoInmueble && (
          <span className="rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={getTipoInmuebleBadgeStyle(tipoInmueble)}>
            {TIPO_LABELS[tipoInmueble] ?? tipoInmueble}
          </span>
        )}
      </div>

      <div className="flex items-baseline gap-2">
        <span data-i18n-skip="true" className="text-lg font-bold leading-none text-[#111418]">{precio}</span>
        {precioSub && <span data-i18n-skip="true" className="text-[11px] text-[#5B5F5C]">{precioSub}</span>}
      </div>
      {zona && <div className="mt-1 truncate text-[13px] font-semibold text-[#111418]">{zona}</div>}
      {specs && <div className="mt-0.5 text-xs text-[#5B5F5C]">{specs}</div>}
      {m2 && <div className="text-[11px] text-[#5B5F5C]">{m2}</div>}


      </div>
    </div>
  );
}

function toTitleCase(s: string): string {
  return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function MLSPanel({
  barrio,
  listings,
  total,
  isLoading,
  onBack,
  onListingSelect,
  highlightedListingId,
  highlightSeq,
  onListingHover,
  activeBarrioName,
  radioUsadoMetros,
  barriosIncluidos,
  premiumExpanded = [],
  premiumIsLoading = false,
  premiumRadio,
  premiumBarriosIncluidos,
  onPremiumExpand,
  externalFilters,
  onClearFilters,
  onSortChange,
  sortOpen: sortOpenExt,
  onSortOpenChange,
  activeComuna,
  activeMunicipio,
  onBackToComuna,
  embedded = false,
  modoComparar = false,
}: Props) {
  const isMobile = useIsMobile();
  // En split, las celdas que NO son cards (loading/vacío/encabezados/sentinel/disclaimer)
  // ocupan el ancho completo del grid 2-col; las cards fluyen como celdas.
  const spanAll = embedded ? "col-span-2" : "";
  const [filters, setFilters] = useState<Filters>({
    modalidad: null,
    scoreMin: null,
    scoreMax: null,
    yieldMin: null,
    yieldMax: null,
  });
  // Resolved external filters with safe defaults
  const ef = externalFilters ?? EMPTY_SHARED_FILTERS;
  const navigate = useNavigate();
  // Agendar visita desde la card móvil ("Ver disponibilidad"). UNA sola instancia a
  // nivel panel (portal a body) — no dentro de la card: evita el clip de la foto
  // (overflow-hidden) y del transform de la animación de entrada.
  const [visitListing, setVisitListing] = useState<ApiListing | null>(null);
  // Hoja de orden (sort) estilo Zillow en móvil. El botón Ordenar vive junto al toggle
  // Mapa (map.tsx) y abre vía onSortOpenChange; fallback interno si no se controla afuera.
  const [sortOpenInternal, setSortOpenInternal] = useState(false);
  const sortOpen = sortOpenExt ?? sortOpenInternal;
  const setSortOpen = onSortOpenChange ?? setSortOpenInternal;
  const { isFav, toggle: toggleFav } = useFavoritosListings();
  const { target } = useTarget();
  const { lang } = useLang();
  const sortBy: SortKey = ef.orden ?? "destacados";

  // Reset internal filters when target or barrio changes
  useEffect(() => {
    setFilters({ modalidad: null, scoreMin: null, scoreMax: null, yieldMin: null, yieldMax: null });
  }, [target, barrio.id]);

  const cardRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const listContainerRef = useRef<HTMLDivElement>(null);
  // Esconder el header (ubicación + contador) al scrollear la lista hacia abajo
  // (móvil, estilo Zillow); reaparece al subir. Umbral de 6px evita jitter.
  const [headerHidden, setHeaderHidden] = useState(false);
  const lastScrollRef = useRef(0);
  const onListScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const st = e.currentTarget.scrollTop;
    if (st > lastScrollRef.current + 6 && st > 48) setHeaderHidden(true);
    else if (st < lastScrollRef.current - 6) setHeaderHidden(false);
    lastScrollRef.current = st;
  };

  // Render progresivo: pinta un lote y crece al scrollear (evita renderizar 500
  // cards de golpe → primer paint ~10 cards en vez de segundos).
  const RENDER_STEP = 30;
  const [visibleCount, setVisibleCount] = useState(RENDER_STEP);
  const sentinelRef = useRef<HTMLDivElement>(null);
  // Rotación de destacados: ventana de 10 min, estable durante la vista (useRef capta
  // una vez → no se re-baraja mientras scrolleás) pero cambia entre visitas → cada
  // featured pasa por los slots de arriba con el tiempo (exposición pareja, no solo
  // los primeros del pool). Mismo espíritu que elegir_rotados del backend.
  const rotWindow = useRef(Math.floor(Date.now() / 600000)).current;
  useEffect(() => { setVisibleCount(RENDER_STEP); listContainerRef.current?.scrollTo({ top: 0 }); }, [listings, sortBy, activeBarrioName]);



  // Premium state — reads from SharedFilters (controlled by MapFilterBar)
  const premiumFilterActive = ef.soloPromium;
  const premiumInCurrent = useMemo(
    () => listings.filter((l) => l.tier === "agencia_premium").length,
    [listings],
  );

  // Shared filters (precio/hab/banos/area/estrato/tipo/dias/busqueda/tipoOp) are now
  // applied server-side in /viewport — the `listings` prop arrives pre-filtered, so the
  // panel renders the same set as the map. Only the panel-local refinements remain
  // client-side: premium toggle + investor score/yield (not part of the viewport query).
  const filtered = useMemo(() => {
    const src = (premiumFilterActive && premiumInCurrent === 0 && premiumExpanded.length > 0)
      ? premiumExpanded : listings;
    return src.filter((l) => {
      if (premiumFilterActive && l.tier !== "agencia_premium") return false;
      if (filters.scoreMin !== null && (l.barrio_score ?? 0) < filters.scoreMin) return false;
      if (filters.scoreMax !== null && (l.barrio_score ?? 0) > filters.scoreMax) return false;
      if (filters.yieldMin !== null && (l.barrio_yield ?? 0) < filters.yieldMin) return false;
      if (filters.yieldMax !== null && (l.barrio_yield ?? 0) > filters.yieldMax) return false;
      return true;
    });
  }, [listings, filters, premiumFilterActive, premiumInCurrent, premiumExpanded]);
  useEffect(() => {
    if (premiumFilterActive && premiumInCurrent === 0) {
      onPremiumExpand?.(true);
    } else {
      onPremiumExpand?.(false);
    }
  }, [premiumFilterActive, premiumInCurrent]); // eslint-disable-line react-hooks/exhaustive-deps

  // Source: use premiumExpanded when premium filter active and no local premium
  const effectiveRadio = premiumFilterActive && premiumInCurrent === 0 && premiumExpanded.length > 0
    ? premiumRadio
    : radioUsadoMetros;
  const effectiveBarrios = premiumFilterActive && premiumInCurrent === 0 && premiumExpanded.length > 0
    ? premiumBarriosIncluidos
    : barriosIncluidos;


  const btnFilter = (active: boolean) =>
    `rounded-md px-2.5 py-1 text-xs font-medium transition ${
      active
        ? "bg-primary/20 text-primary border border-primary/40"
        : "bg-surface/60 text-muted-foreground border border-border hover:text-foreground"
    }`;

  const headerName = toTitleCase(barrio.nombre);
  const isAtBarrioLevel = barrio.id > 0;
  // La API amplía a barrios vecinos (500 m / 1 km) SOLO cuando el barrio no tiene ni un
  // listing propio (p.ej. veredas). Antes el encabezado decía "Vereda X · 45 propiedades"
  // con un aviso de 10px → parecía que eran de la vereda. Ahora se dice claro y se nombran
  // los barrios reales de donde salen (contados de los propios listings, no de la lista
  // de vecinos de la API, que incluye veredas vacías).
  const ampliadoAVecinos = isAtBarrioLevel && !premiumFilterActive && effectiveRadio != null && effectiveRadio > 0;
  const barriosReales = ampliadoAVecinos
    ? Object.entries(
        filtered.reduce<Record<string, number>>((acc, l) => {
          const n = l.barrio_display ?? l.barrio_nombre;
          if (n) acc[toTitleCase(n)] = (acc[toTitleCase(n)] ?? 0) + 1;
          return acc;
        }, {}),
      ).sort((a, b) => b[1] - a[1])
    : [];
  const isAtTopLevel = barrio.id === -1 && !activeComuna && !activeMunicipio;
  const comunaLabel = activeComuna
    ? toTitleCase(activeComuna)
    : activeMunicipio
    ? toTitleCase(activeMunicipio)
    : isAtBarrioLevel
    ? toTitleCase(barrio.comuna ?? "")
    : null;

  const panelVars = { '--background': '#FFFFFF', '--foreground': '#111418', '--surface': '#FAF8F3', '--surface-elevated': '#F3F0E8', '--muted': '#F3F0E8', '--muted-foreground': '#5B5F5C', '--border': 'rgb(184 164 138 / 50%)', '--input': '#FAF8F3', '--card': '#FFFFFF', '--card-foreground': '#111418' } as React.CSSProperties;

  const { dentro: filtradosDentro, fuera: filtradosFuera } = separarFueraPoligono(filtered);
  const ordenados = sortListings(filtradosDentro, sortBy);
  // Destacados: NO en un bloque arriba. Se SALPICAN entre los orgánicos (patrón Zillow
  // móvil) → la lista se ve natural, no un muro de dorados. Comuna antes que barrio en el
  // pool featured (cobertura > local). "Ocultar destacados" → sin salpicar, lista pura.
  // La compuerta de filtro se respeta: el pool ya está filtrado por el server.
  const _rankNivel = (l: ApiListing) => ({ seccion: 0, comuna: 1, barrio: 2 } as Record<string, number>)[l.destacado_nivel ?? ""] ?? 3;
  // Pool featured, comuna-first como orden base; luego ROTADO por la ventana → distinto
  // featured arranca arriba en cada visita (los de más abajo del pool igual se ven).
  const _pool = ef.ocultarDestacados
    ? []
    : ordenados.filter(esDestacado).sort((a, b) => _rankNivel(a) - _rankNivel(b));
  // Se rota por separado: quien COMPRÓ un destacado (tiene nivel) va siempre antes que los
  // dorados por plan (propio_pro), así el primer puesto nunca se lo quita uno que no lo pagó.
  const _rotar = (xs: ApiListing[]) => xs.map((_, i) => xs[(i + (rotWindow % xs.length)) % xs.length]);
  const destacados = [
    ..._rotar(_pool.filter((l) => l.destacado_nivel)),
    ..._rotar(_pool.filter((l) => !l.destacado_nivel)),
  ];
  const organicos = ef.ocultarDestacados ? ordenados : ordenados.filter((l) => !esDestacado(l));
  // Entreteje: en el orden por defecto la lista ABRE con un destacado (es lo que promete
  // la ventana de compra: "primero en la lista de su zona") y luego mete otro cada EVERY.
  // Si el usuario ordena por precio/área, los 3 primeros quedan orgánicos. La rotación reparte el resto del pool en visitas siguientes. Tuneable.
  const FEATURED_FIRST = sortBy === "destacados" ? 0 : 3, FEATURED_EVERY = 3;
  const entretejidosDentro = (() => {
    if (destacados.length === 0) return organicos;
    const out: ApiListing[] = [];
    let f = 0;
    for (let idx = 0; idx < organicos.length; idx++) {
      if (f < destacados.length && idx >= FEATURED_FIRST && (idx - FEATURED_FIRST) % FEATURED_EVERY === 0) out.push(destacados[f++]);
      out.push(organicos[idx]);
    }
    while (f < destacados.length) out.push(destacados[f++]);  // sobrantes (lista corta) al final
    return out;
  })();
  // Fuera de los polígonos: al final de todo, con el orden elegido pero sin salpicar destacados arriba.
  const entretejidos = filtradosFuera.length === 0
    ? entretejidosDentro
    : [...entretejidosDentro, ...sortListings(filtradosFuera, sortBy)];
  // Render progresivo sobre la lista ya entretejida; crece al scrollear.
  const visibles = entretejidos.slice(0, visibleCount);
  const hayMas = visibles.length < entretejidos.length;

  // IntersectionObserver: al acercarse al final, muestra el siguiente lote.
  useEffect(() => {
    const s = sentinelRef.current, root = listContainerRef.current;
    if (!s || !root || !hayMas) return;
    const io = new IntersectionObserver(
      (es) => { if (es[0].isIntersecting) setVisibleCount((c) => c + RENDER_STEP); },
      { root, rootMargin: "250px" },
    );
    io.observe(s);
    return () => io.disconnect();
  }, [hayMas, visibles.length]);

  // Selección (en el mapa o en la lista) → la lista lleva esa card a la vista. Es una «orden
  // pendiente» y no un efecto atado solo al id, porque así fallaban tres casos:
  //  · la card aún no está renderizada (render progresivo): primero crece el lote hasta incluirla;
  //  · elegir una card cambia el alcance de la lista (barrio/viewport) y el contenido nuevo llega
  //    después —y arranca arriba—: se vuelve a llevar a la vista cuando cambia el contenido;
  //  · tocar de nuevo el MISMO pin (el id no cambia): `highlightSeq` cuenta cada selección.
  // La orden caduca a los 5 s y se cancela si la persona mueve la lista (no pelear con su scroll).
  // Si la card ya se ve completa no se mueve nada; si no, `block: center` para que se note.
  const scrollPendienteRef = useRef<{ id: number; hasta: number; firma: string } | null>(null);
  useEffect(() => {
    scrollPendienteRef.current = highlightedListingId == null
      ? null
      : { id: highlightedListingId, hasta: Date.now() + 5000, firma: "" };
  }, [highlightedListingId, highlightSeq]);
  // Sin lista de dependencias: corre tras cada render y sale al instante si no hay orden pendiente.
  useEffect(() => {
    const p = scrollPendienteRef.current;
    if (!p) return;
    if (Date.now() > p.hasta) { scrollPendienteRef.current = null; return; }
    const idx = entretejidos.findIndex((l) => l.id === p.id);
    if (idx < 0) return; // aún no está en este conjunto (carga en curso) o es de otro barrio/filtro
    if (idx >= visibleCount) { setVisibleCount(idx + RENDER_STEP); return; }
    const firma = `${entretejidos.length}:${entretejidos[0]?.id ?? ""}:${visibles.length}`;
    if (p.firma === firma) return; // ya se llevó a la vista con este mismo contenido
    const el = cardRefs.current[p.id];
    if (!el) return;
    p.firma = firma;
    const a = el.getBoundingClientRect();
    const b = listContainerRef.current?.getBoundingClientRect();
    const yaSeVe = !!b && a.top >= b.top && a.bottom <= b.bottom;
    if (!yaSeVe) el.scrollIntoView({ behavior: "smooth", block: "center" });
  });

  const renderCard = (l: ApiListing, i: number) => (
    <ListingCard
      key={`${l.fuente ?? "x"}-${l.id}`}
      index={i}
      listing={l}
      highlighted={highlightedListingId === l.id}
      onSelect={(e) => onListingSelect(l, e.clientX, e.clientY)}
      onHover={(h) => onListingHover?.(h ? l : null)}
      cardRef={(el) => { cardRefs.current[l.id] = el; }}
      isFav={isFav(favKey(l))}
      onToggleFav={() => {
        if (!getToken()) { toast.info("Inicia sesión para guardar"); return; }
        toggleFav(favKey(l), l.barrio_id);
      }}
      onSimular={() => {
        navigate({ to: "/simulador", search: { barrio: l.barrio_id ?? undefined, precio: l.precio_cop ?? undefined } });
      }}
      onVerDisponibilidad={() => setVisitListing(l)}
      modoComparar={modoComparar}
    />
  );

  const body = (
    <>
        {visitListing && typeof document !== "undefined" && createPortal(
          <ScheduleVisitModal
            listingId={visitListing.id}
            listingUrl={visitListing.url}
            barrioId={visitListing.barrio_id}
            onClose={() => setVisitListing(null)}
          />,
          document.body,
        )}
        {/* Hoja de orden estilo Zillow (móvil): título + opciones ancho completo, la
            activa resaltada. Portal a body → flota sobre la lista y el mapa. */}
        {isMobile && onSortChange && sortOpen && typeof document !== "undefined" && createPortal(
          <div className="fixed inset-0 z-[60] flex flex-col justify-end" onClick={() => setSortOpen(false)}>
            <div className="absolute inset-0 bg-black/40" />
            <div
              className="relative rounded-t-2xl"
              style={{ background: "#FFFFFF", paddingBottom: "env(safe-area-inset-bottom)" }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b px-5 pb-3 pt-4" style={{ borderColor: "#E5E0D5" }}>
                <h3 className="text-base font-bold" style={{ color: "#111418" }} data-i18n-skip>
                  {lang === "en" ? "Sort results by" : "Ordenar resultados por"}
                </h3>
                <button onClick={() => setSortOpen(false)} aria-label={lang === "en" ? "Close" : "Cerrar"}
                  className="grid h-8 w-8 place-items-center rounded-lg text-[#5B5F5C] transition hover:bg-[#F3F0E8]">
                  <X size={18} />
                </button>
              </div>
              <div className="space-y-1.5 p-3">
                {SORT_OPTIONS.map((o) => {
                  const active = o.key === sortBy;
                  return (
                    <button
                      key={o.key}
                      type="button"
                      onClick={() => { onSortChange(o.key); setSortOpen(false); }}
                      className="flex w-full items-center justify-between rounded-xl px-4 py-3.5 text-[15px] font-semibold transition"
                      style={active
                        ? { background: "#E7F4EC", border: "1.5px solid #0F8A4F", color: "#0A5C36" }
                        : { background: "#FFFFFF", border: "1px solid #E5E0D5", color: "#111418" }}
                    >
                      <span data-i18n-skip>{lang === "en" ? o.en : o.es}</span>
                      {active && <Check size={18} style={{ color: "#0F8A4F" }} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body,
        )}
        {/* Header — desktop clears navbar+filterbar vía la altura real de la barra
            (--filter-bar-h: 48 en ≥1180, ~96 en el rango 768-1180 donde la barra es
            de 2 filas); mobile list sits below them */}
        <div className={`${embedded ? "" : "border-b border-border"} px-4 pb-3 ${isMobile ? "pt-2" : embedded ? "pt-3" : "pt-[calc(var(--map-header-h,53px)+var(--filter-bar-h,48px)+3px)]"} ${isMobile ? `transition-all duration-200 ${headerHidden ? "max-h-0 !pt-0 !pb-0 opacity-0 overflow-hidden border-0" : "max-h-40 opacity-100"}` : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
          {isAtTopLevel ? (
            embedded ? null : (
            <button
              onClick={onBack}
              className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground transition hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al análisis
            </button>
            )
          ) : (
            <div className="mb-2 flex flex-wrap items-center gap-1 text-xs">
              <button
                onClick={onBack}
                data-tour="breadcrumb-back"
                className="font-medium text-primary transition hover:underline"
              >
                Medellín
              </button>
              {comunaLabel && (
                <>
                  <span className="text-muted-foreground/60">›</span>
                  {isAtBarrioLevel && onBackToComuna && activeComuna ? (
                    <button onClick={onBackToComuna} className="text-primary transition hover:underline">
                      {comunaLabel}
                    </button>
                  ) : (
                    <span className={isAtBarrioLevel ? "text-muted-foreground" : "font-semibold text-foreground"}>
                      {comunaLabel}
                    </span>
                  )}
                </>
              )}
              {isAtBarrioLevel && (
                <>
                  <span className="text-muted-foreground/60">›</span>
                  <span className="font-semibold text-foreground">{headerName}</span>
                </>
              )}
            </div>
          )}
            </div>
            {/* Contador al otro lado del breadcrumb (Medellín › comuna › barrio  …  {n} propiedades) */}
            {!isLoading && (
              <span className="shrink-0 pt-0.5 text-xs font-medium text-muted-foreground" data-i18n-skip>
                {(() => {
                  const noLocalFilters = !premiumFilterActive && filters.scoreMin === null && filters.scoreMax === null
                    && filters.yieldMin === null && filters.yieldMax === null;
                  const count = noLocalFilters && total != null ? total : filtered.length;
                  // Ampliado a vecinos: ninguno es del barrio elegido → no decir "N propiedades" a secas.
                  if (ampliadoAVecinos) return lang === "en" ? `0 here · ${count} nearby` : `0 aquí · ${count} cerca`;
                  return `${count} ${lang === "en" ? (count === 1 ? "property" : "properties") : (count === 1 ? "propiedad" : "propiedades")}`;
                })()}
              </span>
            )}
          </div>

          {/* El filtro barrio-de-comuna se movió a la barra de filtros (ZonaCascader). */}
          {!isLoading && !premiumIsLoading && ampliadoAVecinos && (
            <div className="mt-2 rounded-lg border px-3 py-2 text-[12px] leading-snug" style={{ background: "#FFF8E6", borderColor: "#F0D98C", color: "#5C4600" }}>
              {lang === "en" ? (
                <>
                  <strong>No listings in {headerName} yet.</strong> These are from nearby areas
                  {effectiveRadio === 500 ? " (within 500 m)" : " (within 1 km)"}
                  {barriosReales.length > 0 && <>: {barriosReales.slice(0, 4).map(([n, c]) => `${n} (${c})`).join(", ")}</>}.
                </>
              ) : (
                <>
                  <strong>Aún no hay inmuebles en {headerName}.</strong> Estos son de barrios cercanos
                  {effectiveRadio === 500 ? " (a menos de 500 m)" : " (a menos de 1 km)"}
                  {barriosReales.length > 0 && <>: {barriosReales.slice(0, 4).map(([n, c]) => `${n} (${c})`).join(", ")}</>}.
                </>
              )}
            </div>
          )}
          {!isLoading && !premiumIsLoading && premiumFilterActive && premiumInCurrent === 0 && effectiveRadio != null && effectiveRadio > 0 && (
            <p className="mt-0.5 text-[10px] text-muted-foreground/70">
              {`✦ Premium más cercano — ${effectiveBarrios?.slice(0,3).join(", ")}`}
            </p>
          )}
        </div>

        {/* Filtros internos: modalidad (solo landlord) */}
        {target === "landlord" && (
          <div className="border-b border-border px-4 py-2.5 flex gap-2 flex-wrap items-center">
            <span className="text-[11px] text-muted-foreground">Modalidad:</span>
            {([null, "corto", "medio", "largo"] as const).map((m) => (
              <button
                key={String(m)}
                onClick={() => setFilters((f) => ({ ...f, modalidad: m }))}
                className={btnFilter(filters.modalidad === m)}
              >
                {m === null ? "Todas" : m === "corto" ? "Corto" : m === "medio" ? "Medio" : "Largo"}
              </button>
            ))}
          </div>
        )}

        {/* Lista */}
        <div ref={listContainerRef} onScroll={onListScroll} onWheel={() => { scrollPendienteRef.current = null; }} onTouchMove={() => { scrollPendienteRef.current = null; }} data-tour="listing-panel" className={`flex-1 min-h-0 overflow-y-auto px-4 py-3 ${embedded ? "grid grid-cols-2 content-start items-start auto-rows-min gap-2.5" : "space-y-2.5"} ${isMobile ? "pb-24" : ""}`}>
          {isLoading && (
            <div className={`${spanAll} flex flex-col items-center justify-center gap-3 py-12 text-muted-foreground text-sm`}>
              <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0F8A4F] border-t-transparent" />
              <span>Cargando inmuebles…</span>
            </div>
          )}
          {!isLoading && filtered.length === 0 && (
            <div className={`${spanAll} flex flex-col items-center justify-center py-12 text-center text-muted-foreground`}>
              <div className="text-3xl mb-2">🏠</div>
              <div className="text-sm font-medium">Sin resultados</div>
              <div className="text-xs mt-1">Intenta con otros filtros</div>
              {onClearFilters && (
                <button
                  type="button"
                  data-testid="clear-filters"
                  onClick={onClearFilters}
                  className="mt-3 inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-semibold"
                  style={{ borderColor: "#0F8A4F", color: "#0A5C36", background: "#FFFFFF" }}
                >
                  Quitar filtros
                </button>
              )}
            </div>
          )}
          {/* Sin bloque "Destacados": los featured ya vienen salpicados entre los
              orgánicos (entretejidos). Cada card dorada se distingue sola por su estilo. */}
          {visibles.map(renderCard)}
          {/* Sentinel para render progresivo — dispara el siguiente lote */}
          {hayMas && (
            <div ref={sentinelRef} className={`${spanAll} flex justify-center py-4`}>
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#0F8A4F] border-t-transparent" />
            </div>
          )}
          {!isLoading && !hayMas && filtered.length > 0 && (
            <p className={`${spanAll} px-3 py-4 text-center text-[10px] leading-relaxed text-muted-foreground`}>
              {lang === "en"
                ? "Listings come from third-party sources and owners. Medellín Social does not guarantee the accuracy of prices, availability or details — verify with the agent before deciding."
                : "Los inmuebles provienen de fuentes externas y propietarios. Medellín Social no garantiza la exactitud de precios, disponibilidad ni detalles — verifica con el agente antes de decidir."}
            </p>
          )}
        </div>
    </>
  );

  // Split-view (desktop ≥1024): columna izquierda in-flow, sin overlay ni animación.
  // El contenedor padre (map.tsx) le da tamaño; el `body` maneja su propio scroll.
  if (embedded && !isMobile) {
    return (
      <div className="flex h-full flex-col" style={{ background: "#FAF8F3", ...panelVars }}>
        {body}
      </div>
    );
  }

  // Mobile: full-screen list (Zillow toggle) below the navbar+filterbar (top:100).
  // The map.tsx toggle button swaps between this and the full-screen map.
  if (isMobile) {
    return (
      <motion.div
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 280 }}
        className="fixed inset-x-0 bottom-0 z-20 flex flex-col"
        style={{ top: 'calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px))', background: '#FAF8F3', ...panelVars }}
      >
        {body}
      </motion.div>
    );
  }

  // Desktop: unchanged — right-edge overlay column (380px).
  return (
    <AnimatePresence>
      <motion.aside
        key="mls-panel"
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 280 }}
        className="absolute right-0 top-0 z-20 flex h-full w-[380px] max-w-full flex-col shadow-2xl"
        style={{ background: '#FAF8F3', borderLeft: '0.5px solid #E5E0D5', ...panelVars }}
      >
        {body}
      </motion.aside>
    </AnimatePresence>
  );
}
