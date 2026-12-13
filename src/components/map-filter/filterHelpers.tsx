// Etiquetas, conversiones de área y campos con debounce de la barra de filtros.
// Extraído tal cual de MapFilterBar.tsx (dic 2026, refactor mecánico).
import { useState, useRef, useEffect } from "react";
import { parsePriceInput } from "@/lib/format";
import { TIPOS_POR_SEGMENTO, type Segmento } from "@/lib/segmento";

// ─── Label helpers ────────────────────────────────────────────────────────────

/** Filtro "Requisitos para arrendar". Sale de lo que el anunciante marcó en /publicar,
 *  así que solo filtra avisos propios (de los portales no sabemos qué piden). */
export const REQUISITO_OPTIONS: { key: string; label: string }[] = [
  { key: "sin_codeudor",    label: "Sin codeudor ni fiador" },
  { key: "con_poliza",      label: "Acepta póliza de arrendamiento" },
  { key: "sin_certificado", label: "Sin certificado laboral" },
  { key: "sin_deposito",    label: "Sin depósito" },
];

export const C = {
  white:    "#FFFFFF",
  teal:     "#0F8A4F",
  tealDeep: "#0A5C36",
  muted:    "#5B5F5C",
  border:   "#E5E0D5",
  ink:      "#111418",
  coral:    "#CE1126",
  surface:  "#F3F0E8",
};

export function tipoOptionsFor(segmento: Segmento) {
  return TIPO_OPTIONS.filter((o) => TIPOS_POR_SEGMENTO[segmento].includes(o.value));
}


// ─── Shared filter state (lifted to map.tsx, passed down to both FilterBar and MLSPanel) ────
// Orden de la lista que elige el usuario. "destacados" = orden del server (pro-first);
// el resto reordena en cliente (MLSPanel.sortListings). Vive aquí, junto a los filtros,
// porque el selector "Ordenar por" está dentro del panel de filtros.
export type SortKey =
  | "destacados" | "precio_asc" | "precio_desc"
  | "precio_m2_asc" | "precio_m2_desc" | "area_asc" | "area_desc";


export type SharedFilters = {
  /** List order (client-side sort; not sent to the API). */
  orden: SortKey;
  tipoOp: "todos" | "venta" | "arriendo";
  precioMin: number | null;
  precioMax: number | null;
  habitaciones: number | null;
  tipoInmueble: string[] | null;
  areaMin: number | null;
  areaMax: number | null;
  banos: number | null;
  antiguedad: string | null;
  estrato: number[] | null;
  diasMercado: "nuevo" | "reciente" | "demorado" | "mas30" | "mas60" | null;
  amenidades: string[] | null;
  amoblado: boolean | null;
  busqueda: string | null;
  soloPromium: boolean;
  estadoInmueble: "Nuevo" | "Usado" | null;
  pisoMin: number | null;
  /** Residential vs commercial: chosen before results, default residencial, persisted. */
  segmento: Segmento;
  /** Hide featured/tier listings (sent as ocultar_destacados). */
  ocultarDestacados: boolean;
  /** Requisitos para arrendar (solo arriendo). Opcional: búsquedas guardadas viejas no lo traen. */
  requisitos?: string[] | null;
};

// Studio is NOT a tipo: it is an apartamento with 0 bedrooms (see Habitaciones "Studio (0)").
const TIPO_OPTIONS = [
  { value: "apartamento",   label: "Apartamento" },
  { value: "casa",          label: "Casa" },
  { value: "lote",          label: "Lote" },
  { value: "local",         label: "Local" },
  { value: "oficina",       label: "Oficina" },
  { value: "bodega",        label: "Bodega" },
];


// Etiquetas compactas (solo chips de slider): formatCompact de lib/format vía usePriceFormat.
export type PriceFmt = (cop: number) => string;

export const PRICE_LABELS = {
  es: { rent: { COP: "Precio / mes (COP)", USD: "Precio / mes (USD)" }, sale: { COP: "Precio (COP)", USD: "Precio (USD)" } },
  en: { rent: { COP: "Price / month (COP)", USD: "Price / month (USD)" }, sale: { COP: "Price (COP)", USD: "Price (USD)" } },
} as const;

export function precioLabel(f: SharedFilters, isRent: boolean, lang: string, fmtPrice: PriceFmt): string {
  // Este label vive en un span data-i18n-skip (gotcha #1 cache-poisoning), así que
  // el diccionario DOM no lo toca — hay que devolver EN aquí mismo.
  const en = lang === "en";
  if (f.precioMin !== null && f.precioMax !== null)
    return `${fmtPrice(f.precioMin)} – ${fmtPrice(f.precioMax)}`;
  if (f.precioMax !== null) return `${en ? "Up to" : "Hasta"} ${fmtPrice(f.precioMax)}`;
  if (f.precioMin !== null) return `${en ? "From" : "Desde"} ${fmtPrice(f.precioMin)}`;
  return en ? (isRent ? "Price/mo" : "Price") : (isRent ? "Precio/mes" : "Precio");
}

export function tipoLabel(f: SharedFilters): string {
  const sel = f.tipoInmueble ?? [];
  if (sel.length === 0) return "Tipo";
  if (sel.length === 1) return TIPO_OPTIONS.find((o) => o.value === sel[0])?.label ?? "Tipo";
  return `Tipo (${sel.length})`;
}

// areaMin/areaMax en SharedFilters siempre están en m² (canónico para la API);
// estas funciones solo convierten para mostrar/capturar en ft² cuando el toggle está en sqft.
const M2_PER_FT2 = 10.7639;
function m2ToDisplay(m2: number | null, unit: "m2" | "sqft"): number | null {
  if (m2 === null) return null;
  return unit === "sqft" ? Math.round(m2 * M2_PER_FT2) : m2;
}
function displayToM2(v: number | null, unit: "m2" | "sqft"): number | null {
  if (v === null) return null;
  return unit === "sqft" ? Math.round(v / M2_PER_FT2) : v;
}

// Sin esto, cada keystroke re-deriva el texto desde el m² canónico ya redondeado
// (1000 ft² → 93 m² → 1001 ft²) y el número visible se corre bajo el dedo del usuario.
// El texto tecleado manda hasta que cambia la unidad o el valor se resetea desde afuera.
export function useAreaFieldText(
  m2Value: number | null,
  unit: "m2" | "sqft",
  onCommit: (m2: number | null) => void,
) {
  const lastM2 = useRef(m2Value);
  const [text, setText] = useState<string>(() => m2ToDisplay(m2Value, unit)?.toString() ?? "");

  useEffect(() => {
    if (m2Value !== lastM2.current) {
      lastM2.current = m2Value;
      setText(m2ToDisplay(m2Value, unit)?.toString() ?? "");
    }
  }, [m2Value]);

  useEffect(() => {
    lastM2.current = m2Value;
    setText(m2ToDisplay(m2Value, unit)?.toString() ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unit]);

  const handleChange = (raw: string) => {
    setText(raw);
    const m2 = raw ? displayToM2(Number(raw), unit) : null;
    lastM2.current = m2;
    onCommit(m2);
  };

  return { text, handleChange };
}

// precioMin/precioMax en SharedFilters siempre están en COP (canónico para la
// API). El usuario teclea en su moneda de visualización (COP|USD, independiente
// del idioma) → se convierte a COP con la TRM única (usePriceFormat.toCop).
// Texto libre ("2,500" / "2.500" / "2500"), commit con debounce y recalculo
// cuando cambia la moneda/TRM (p.ej. al cargar la TRM).
const PRICE_DEBOUNCE_MS = 350;
export function usePriceFieldText(
  copValue: number | null,
  pf: { currency: string; toCop: (v: number) => number; toDisplay: (cop: number) => number },
  onCommit: (cop: number | null) => void,
) {
  const show = (cop: number | null) => (cop === null ? "" : String(Math.round(pf.toDisplay(cop))));
  const lastCop = useRef(copValue);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ pf, onCommit });
  latest.current = { pf, onCommit };
  const [text, setText] = useState<string>(() => show(copValue));

  // valor externo (reset, slider) o cambio de moneda/TRM → recalcular el texto
  useEffect(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    lastCop.current = copValue;
    setText(show(copValue));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copValue, pf.currency, pf.toCop]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const handleChange = (raw: string) => {
    setText(raw);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      const n = parsePriceInput(raw);
      const cop = n === null ? null : latest.current.pf.toCop(n);
      lastCop.current = cop;
      latest.current.onCommit(cop);
    }, PRICE_DEBOUNCE_MS);
  };

  return { text, handleChange };
}

export function habBanosLabel(f: SharedFilters): string {
  const parts: string[] = [];
  if (f.habitaciones !== null) parts.push(f.habitaciones === 0 ? "Studio" : `${f.habitaciones}+ hab.`);
  if (f.banos !== null) parts.push(f.banos === 0 ? "Studio" : `${f.banos}+ baños`);
  return parts.length > 0 ? parts.join(", ") : "Hab. y Baños";
}
