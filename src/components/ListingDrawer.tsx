import { Enlace } from "@/components/Enlace";
import { WHATSAPP_EQUIPO, llamarA, whatsappDe, whatsappEquipo } from "@/lib/whatsapp";
import { RealtorUpsell } from "@/components/agentes/RealtorUpsell";
import { formatAntiguedad } from "@/lib/antiguedad";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip,
  ResponsiveContainer, ReferenceDot,
} from "recharts";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import {
  X, Heart, Phone, MessageCircle, ChevronDown, ChevronUp, ChevronLeft, ChevronRight,
  MapPin, Clock, Building2, Bed, Bath, Maximize2, Share2,
  Shield, Bell, BellRing, User, BarChart2, Plus, Check, Calendar,
  Home, Car, Layers, Map,
  Waves, Elevator, Dumbbell, Camera, Train, Trees, WashingMachine,
  Users, Wind, Utensils, Lock, Baby, GraduationCap, ShoppingBag,
  Binoculars, Flame, Package, BookOpen, Drop, Road, Sun, Star,
} from "@/lib/icons";
import { useIsPro, useIsAgente, useIsRegistered, useIsSuscriptor } from "@/components/LockedField";
import { apiFetch, getToken } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { MAPBOX_TOKEN } from "@/lib/mapboxToken";
import { formatCOP } from "@/lib/format";
import { zonePriceTrend } from "@/lib/valoriz";
import { scaleRatio } from "@/lib/entornoScale";
import { useIsMobile } from "@/hooks/use-mobile";
import { favKey, useFavoritosListings } from "@/hooks/useFavoritosListings";
import { track } from "@/lib/tracking";
import { auth } from "@/lib/auth";
import { HabeasCheckbox } from "@/components/ConsentFields";
import { getLastContact, saveLastContact } from "@/lib/lastContact";
import { ReclamarListingModal } from "@/components/ReclamarListingModal";
import { FloorplanViewer } from "@/components/FloorplanSvg";
import { Floorplan3D, readTour3D } from "@/components/Floorplan3D";
import { planoPublico } from "@/lib/floorplan";
import { formatNumber } from "@/lib/format";
import { AgenteNoRegistradoModal } from "@/components/AgenteNoRegistradoModal";
import { AgenteTipoBadges } from "@/components/agentes/agenteShared";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import type { ApiListingDetail, ApiListingAgente, ApiListingAgentes, ApiListingDirecto, ApiListingRepresentante, SimilarListing, ListingCaracteristicas } from "@/lib/adapters";
import { toEmbedSrc } from "@/lib/embed";
import { PhotoGallery } from "@/components/PhotoGallery";
import { useComparadorStore, MAX_COMPARADOR } from "@/hooks/useComparadorStore";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { OriginalListingLink } from "@/components/OriginalListingLink";
import { formatDate } from "@/lib/format";
import { TermometroMercado } from "@/components/TermometroMercado";
import { useLang, translateString, Name } from "@/lib/i18n";
import { useUnit, formatArea } from "@/hooks/useUnit";

// #4 / To-do §1.2: el cron notificador existe (scripts/alertas_notificar.py,
// Dockerfile.cron 14:00 UTC) PERO la alerta no llega end-to-end: api/utils/email
// cae en [EMAIL STUB] (no hay SMTP_USER/PASS ni Gmail API configurado → imprime,
// no envía) y el social-cron no está redeployado. Botón OCULTO hasta que:
//   1) email transport real (SMTP_USER/PASS o Gmail OAuth) esté configurado, y
//   2) social-cron redeployado, y 3) una alerta de prueba llegue de verdad.
// Probado 2026-10-26: send_email a ADMIN_EMAIL → [EMAIL STUB], no se entregó.
const ALERTAS_NOTIFIER_READY = false;

// ─── helpers ──────────────────────────────────────────────────────────────────

const TIPO_INMUEBLE_COLOR: Record<string, string> = {
  apartamento:   "#0F8A4F",
  casa:          "#CE1126",
  casa_lote:     "#CE1126",
  finca:         "#CE1126",
  lote:          "#8A6A00",
  local:         "#1F5BC6",
  oficina:       "#6D4AA8",
  bodega:        "#6E726E",
  consultorio:   "#6E726E",
};

function diasLabel(dias: number | null | undefined, lang: string): string | null {
  if (dias == null || dias < 0) return null;
  const en = lang === "en";
  if (dias === 0) return en ? "Posted today" : "Publicado hoy";
  if (dias === 1) return en ? "1 day ago" : "Hace 1 día";
  if (dias < 7) return en ? `${dias} days ago` : `Hace ${dias} días`;
  if (dias < 30) { const w = Math.floor(dias / 7); return en ? `${w} wk ago` : `Hace ${w} sem.`; }
  if (dias < 365) { const m = Math.floor(dias / 30); return en ? `${m} mo ago` : `Hace ${m} mes${m > 1 ? "es" : ""}`; }
  const y = Math.floor(dias / 365); return en ? `${y}+ yr ago` : `Hace +${y} año${y > 1 ? "s" : ""}`;
}

function normalizeTipoOp(val: string | null | undefined): "arriendo" | "venta" {
  if (!val) return "venta";
  const v = val.toLowerCase();
  if (v.includes("arriend") || v === "rent" || v === "rental" || v === "long-term rental") return "arriendo";
  return "venta";
}

/** Limpia descripciones del scraper: mojibake, símbolos sueltos, espaciado.
 *  Espejo de clean() en scripts/traductor.py — cambiar los dos a la vez. */
function cleanDescripcion(text: string): string {
  return text
    // Reemplaza el carácter de reemplazo Unicode y emojis rotos ("? Ubicación")
    .replace(/�/g, "")
    // CR real del scraper ("\r\n" / "\r") → salto de línea normal
    .replace(/\r\n?/g, "\n")
    // Mojibake: "\r"/"\n"/"\t" como texto literal (backslash+letra) → su whitespace,
    // antes de colapsar backslashes (nunca legítimos en descripciones)
    .replace(/\\+[rn]/g, "\n")
    .replace(/\\+t/g, " ")
    .replace(/\\+/g, " ")
    // Bullets/símbolos sueltos al inicio de línea (?, *, /, -, •, ·, flechas…) → "• "
    .replace(/^[\s]*[?*•·▪◦‣▶►➤/−–—-]+[\s]+/gm, "• ")
    // "?" pegado antes de texto (emoji perdido): "? Ubicación" → "Ubicación"
    .replace(/(^|\n)\s*\?\s+/g, "$1")
    // Quita caracteres de control / no imprimibles
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "")
    // Asteriscos de énfasis/markdown sueltos ("**Piscina**"); los de bullet ya se convirtieron
    .replace(/\*+/g, "")
    // Slashes decorativos: solo runs de 2+ ("////"); se conservan 3/4, y/o, N/A
    .replace(/\/{2,}/g, " ")
    // Líneas que quedaron solo con "• " (bullet huérfano)
    .replace(/^[ \t]*•[ \t]*$/gm, "")
    // Colapsa 3+ saltos de línea a máximo 2
    .replace(/\n{3,}/g, "\n\n")
    // Colapsa espacios/tabs múltiples
    .replace(/[ \t]{2,}/g, " ")
    // Espacios al final de cada línea
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

// ─── sub-components ────────────────────────────────────────────────────────────

function CollapsibleDescription({ text, fuenteUrl, fuenteNombre, en }: { text: string; fuenteUrl?: string | null; fuenteNombre?: string | null; en?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const LIMIT = 280;
  // Política de contenido de terceros (G4): de un aviso scrapeado mostramos SOLO un resumen
  // y el enlace a la fuente; el texto completo no se reproduce. Los listings propios sí.
  if (fuenteUrl && /^https?:\/\//i.test(fuenteUrl)) {
    const corto = text.length > LIMIT ? text.slice(0, LIMIT).replace(/\s+\S*$/, "") + "…" : text;
    return (
      <div className="space-y-1.5">
        <p data-i18n-skip className="whitespace-pre-line text-sm leading-relaxed text-[#111418]">{corto}</p>
        <a href={fuenteUrl} target="_blank" rel="noopener noreferrer nofollow"
           className="inline-flex items-center gap-1 text-xs font-medium text-[#0F8A4F] hover:text-[#0A5C36]">
          {en ? "View full listing at " : "Ver aviso completo en "}{fuenteNombre || new URL(fuenteUrl).hostname.replace(/^www\./, "")} ↗
        </a>
      </div>
    );
  }
  const needsTruncate = text.length > LIMIT;
  return (
    <div className="space-y-1.5">
      {/* data-i18n-skip: our hook owns this text; keep the dict translator out (no Spanglish) */}
      <p data-i18n-skip className="whitespace-pre-line text-sm leading-relaxed text-[#111418]">
        {!expanded && needsTruncate ? text.slice(0, LIMIT) + "…" : text}
      </p>
      {needsTruncate && (
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 text-xs font-medium text-[#0F8A4F] transition hover:text-[#0A5C36]"
        >
          {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          {expanded ? "Ver menos" : "Ver más"}
        </button>
      )}
    </div>
  );
}

const POT_LABEL: Record<string, string> = {
  "Áreas de baja mixtura":              "Baja mixtura",
  "Áreas y corredores de media mixtura":"Media mixtura",
  "Áreas y corredores de alta mixtura": "Alta mixtura",
  "Espacio Público Existente":          "Espacio público (parque, plaza)",
  "Espacio Público Proyectado":         "Futuro espacio público",
  "Uso Dotacional":                     "Equipamiento urbano (colegio, hospital, etc.)",
};

const AMENITY_ICON_MAP: [RegExp, React.ElementType][] = [
  [/piscin/i,                          Waves],
  [/ascensor|elevador/i,               Elevator],
  [/gimnas|gym/i,                      Dumbbell],
  [/vigilan|circuito|cámara|cctv/i,    Camera],
  [/transport|metro|bus|tren/i,        Train],
  [/zonas? verde|parque|jardín/i,      Trees],
  [/parqueadero|garaje/i,              Car],
  [/lavander/i,                        WashingMachine],
  [/salón|salon|comunal/i,             Users],
  [/balcón|balcon|terraza/i,           Wind],
  [/cocina|estufa/i,                   Utensils],
  [/conjunto cerrado|portería|porteria|conjunto/i, Lock],
  [/niños|niño|infantil/i,             Baby],
  [/colegio|universidad|escuela/i,     GraduationCap],
  [/supermercado|centro comercial|comerciale/i, ShoppingBag],
  [/vista panorám|panoramic/i,         Binoculars],
  [/vista/i,                           Sun],
  [/calentador|gas natural|instalación/i, Flame],
  [/depósito|deposito|bodega/i,        Package],
  [/biblioteca|estudio/i,              BookOpen],
  [/closet|clóset/i,                   Star],
  [/baño|bano/i,                       Drop],
  [/citófono|citofono|interfón/i,      Phone],
  [/sobre vía|vía principal/i,         Road],
  [/área urbana|urbana|residencial/i,  Building2],
  [/cuarto de servicio/i,              Home],
];

function amenityIcon(a: string): React.ElementType {
  for (const [re, Icon] of AMENITY_ICON_MAP) {
    if (re.test(a)) return Icon;
  }
  return Check;
}

// ─── Ficha del inmueble — caracteristicas ricas que diligencia el realtor ────────
const _CAP = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const _ESTADO: Record<string, string> = { nuevo: "Nuevo", usado: "Usado", remodelado: "Remodelado", sobre_planos: "Sobre planos" };
const _VISTA: Record<string, string> = { exterior: "Exterior", interior: "Interior", panoramica: "Panorámica" };

function FichaCaracteristicas({ c }: { c?: ListingCaracteristicas | null }) {
  if (!c || typeof c !== "object") return null;
  // Campos escalares → filas etiqueta/valor
  const rows: { label: string; value: string }[] = [];
  const add = (label: string, value: unknown, suffix = "") => {
    if (value === null || value === undefined || value === "" ) return;
    rows.push({ label, value: `${value}${suffix}` });
  };
  add("Área privada", c.area_privada_m2, " m²");
  add("Área construida", c.area_construida_m2, " m²");
  add("Año de construcción", c.ano_construccion);
  if (c.estado) rows.push({ label: "Estado", value: _ESTADO[c.estado] ?? _CAP(String(c.estado)) });
  add("Piso", c.piso);
  add("Niveles", c.niveles);
  if (c.orientacion) rows.push({ label: "Orientación", value: _CAP(String(c.orientacion)) });
  if (c.vista) rows.push({ label: "Vista", value: _VISTA[c.vista] ?? _CAP(String(c.vista)) });
  add("Clósets", c.closets);
  add("Depósito (arriendo)", c.deposito_meses, " meses");
  add("Estadía mínima", c.estadia_minima_meses, " meses");
  if (c.disponible_desde) rows.push({ label: "Disponible desde", value: String(c.disponible_desde) });

  // Booleanos "sí" → chips de features
  const flags: string[] = [];
  if (c.parqueadero_cubierto) flags.push("Parqueadero cubierto");
  if (c.precio_negociable) flags.push("Precio negociable");
  if (c.acepta_permuta) flags.push("Acepta permuta");
  if (c.acepta_credito) flags.push("Apto para crédito");
  if (c.comision_incluida) flags.push("Comisión incluida");
  if (typeof c.comision_pct === "number" && c.comision_pct > 0) flags.push(`Comisión a agentes ${c.comision_pct}%`);

  const servicios = Array.isArray(c.servicios_incluidos) ? c.servicios_incluidos.filter(Boolean) : [];
  const requisitos = Array.isArray(c.requisitos) ? c.requisitos.filter(Boolean) : [];

  if (rows.length === 0 && flags.length === 0 && servicios.length === 0 && requisitos.length === 0) return null;

  return (
    <div className="space-y-2.5">
      <h3 className="text-sm font-semibold text-[#111418]">Ficha del inmueble</h3>
      {rows.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          {rows.map((r) => (
            <div key={r.label} className="flex items-baseline justify-between gap-2 border-b border-dashed border-[#E5E0D5] pb-1">
              <dt className="text-xs text-[#5B5F5C]">{r.label}</dt>
              <dd className="text-xs font-semibold text-[#111418] text-right">{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {flags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {flags.map((f) => (
            <span key={f} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"
              style={{ background: "#E7F4EC", border: "0.5px solid #0F8A4F", color: "#0A5C36" }}>
              ✓ {f}
            </span>
          ))}
        </div>
      )}
      {servicios.length > 0 && (
        <p className="text-xs text-[#5B5F5C]"><span className="font-semibold text-[#111418]">Servicios incluidos:</span> {servicios.map((s) => _CAP(String(s))).join(" · ")}</p>
      )}
      {requisitos.length > 0 && (
        <p className="text-xs text-[#5B5F5C]"><span className="font-semibold text-[#111418]">Requisitos:</span> {requisitos.map((s) => _CAP(String(s))).join(" · ")}</p>
      )}
    </div>
  );
}

function Amenidades({ items }: { items: string[] }) {
  const [expanded, setExpanded] = useState(false);
  const clean = items.filter((a) => a && a.trim());
  if (clean.length === 0) return null;
  const CAP = 12;
  const shown = expanded ? clean : clean.slice(0, CAP);
  return (
    <div className="space-y-2.5">
      <h3 className="text-sm font-semibold text-[#111418]">Qué tiene</h3>
      <div className="flex flex-wrap gap-1.5">
        {shown.map((a, i) => {
          const Icon = amenityIcon(a);
          return (
            <span
              key={`${a}-${i}`}
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs"
              style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5", color: "#111418" }}
            >
              <Icon className="h-3 w-3 shrink-0 text-[#0F8A4F]" /> {a}
            </span>
          );
        })}
        {clean.length > CAP && (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="rounded-full px-2.5 py-1 text-xs font-medium text-[#0F8A4F] transition hover:text-[#0A5C36]"
            style={{ border: "0.5px solid #0F8A4F" }}
          >
            {expanded ? "Ver menos" : `+${clean.length - CAP} más`}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── InfoTip — botón ⓘ con popover al click (cierra al clic afuera) ──────────────

function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);
  return (
    <span className="relative inline-flex">
      <button
        type="button"
        aria-label="Más información"
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="grid h-4 w-4 place-items-center rounded-full text-[10px] font-bold leading-none transition"
        style={{ border: "1px solid #C9C4B8", color: open ? "#0F8A4F" : "#6E726E", cursor: "pointer" }}
      >
        i
      </button>
      {open && (
        <span
          className="absolute z-50 block rounded-xl shadow-2xl"
          style={{ bottom: "calc(100% + 8px)", left: -8, width: "min(240px, 70vw)", background: "#111418", color: "#fff", padding: "10px 12px" }}
          onClick={(e) => e.stopPropagation()}
        >
          <span className="absolute" style={{ bottom: -6, left: 12, width: 12, height: 6, background: "#111418", clipPath: "polygon(0 0, 100% 0, 50% 100%)" }} />
          <span className="block text-[11px] leading-relaxed" style={{ color: "rgba(255,255,255,0.82)" }}>{text}</span>
        </span>
      )}
    </span>
  );
}

// ─── ValorEstimado — "Estimated market value" estilo Zillow (Zestimate) ──────────

function ValorEstimado({ listing }: { listing: ApiListingDetail }) {
  const isVenta = normalizeTipoOp(listing.tipo_operacion) === "venta";
  const area = listing.area_m2;
  const barrio = listing.barrio_nombre ?? "el barrio";
  // Casas: el método mediana €/m² × área estima mal (heterogéneas: terreno + tamaño
  // no lineal, pocos comparables) → mostramos solo rango del barrio, no un punto.
  const esCasa = /casa/i.test(listing.tipo_inmueble ?? "");

  // Valor estimado: preferimos COMPARABLES (mismo tipo, hab y baños, área ±20%; barrio
  // o comuna, ≥5). Sin comparables suficientes cae a mediana $/m² del barrio × área.
  const conComps = isVenta && listing.valor_comps != null;
  const p50 = listing.precio_m2_mediana_barrio;
  const p25 = listing.precio_m2_p25;
  const p75 = listing.precio_m2_p75;
  const valor = conComps ? listing.valor_comps! : isVenta && p50 && area ? Math.round(p50 * area) : null;
  const rangoMin = conComps ? listing.valor_comps_p25 ?? null : isVenta && p25 && area ? Math.round(p25 * area) : null;
  const rangoMax = conComps ? listing.valor_comps_p75 ?? null : isVenta && p75 && area ? Math.round(p75 * area) : null;

  // Renta: comparables exactos (tipo/hab/baños/área ±20%) si los hay; si no, $/m² de
  // arriendo de la zona × área. Ambos sin amoblados (otro mercado). Ya no usamos el
  // canon mediano del barrio: no se ajusta al tamaño del inmueble.
  const rentaComps = listing.renta_comps ?? null;
  const renta = rentaComps ?? listing.renta_zona ?? null;

  // "3 hab · 2 baños · ~80 m²" — lo que define a un comparable, en llano.
  const specs = [
    listing.habitaciones != null ? `${listing.habitaciones} hab` : null,
    listing.banos != null ? `${listing.banos} baño${listing.banos === 1 ? "" : "s"}` : null,
    area ? `~${Math.round(area)} m²` : null,
  ].filter(Boolean).join(" · ");
  const zonaComps = (nivel?: string | null) => (nivel === "comuna" ? `la comuna de ${barrio}` : barrio);

  // Avalúo catastral y predial: los calcula el backend (api/services/avaluo_catastral.py):
  // catastro de Medellín por comuna × tipología × tamaño, ajustado por barrio, y predial
  // con la tabla oficial (Acuerdo 093/2023: tarifa por rango de avalúo y estrato).
  const avaluo = isVenta ? listing.avaluo_catastral ?? null : null;
  const predial = avaluo != null ? listing.predial_anual ?? null : null;
  const milaje = listing.predial_milaje ?? null;
  const TIPOLOGIA: Record<string, string> = {
    apto_nuevo: "apartamentos nuevos", apto_usado: "apartamentos usados",
    apto: "apartamentos", casa: "casas",
  };
  const tipologia = TIPOLOGIA[listing.avaluo_tipologia ?? ""] ?? "inmuebles";

  if (valor == null && renta == null && avaluo == null) return null;

  // Punto (valor único): con comparables siempre (ya filtran tamaño/hab/baños, también
  // en casas); con el fallback del barrio solo no-casas (las casas muestran rango).
  const showHero = valor != null && (conComps || !esCasa);
  // Posición del valor estimado dentro del rango p25–p75 (dónde cae este inmueble).
  const markerPct = showHero && rangoMin != null && rangoMax != null && rangoMax > rangoMin
    ? Math.max(5, Math.min(95, ((valor! - rangoMin) / (rangoMax - rangoMin)) * 100))
    : 50;

  const Chip = ({ icon, label, value, sub, tip }: { icon: string; label: string; value: string; sub?: string; tip: string }) => (
    <div className="flex-1 rounded-xl px-3 py-2.5" style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5", minWidth: 104 }}>
      <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide" style={{ color: "#6E726E" }}>
        <span data-i18n-skip="true">{icon}</span><span>{label}</span><InfoTip text={tip} />
      </div>
      <div className="mt-0.5 text-[14px] font-bold tabular-nums leading-none" style={{ color: "#111418" }}>
        {value}{sub && <span className="text-[10px] font-normal" style={{ color: "#6E726E" }}>{sub}</span>}
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>Valor estimado</h3>

      {/* Hero + banda de rango del barrio */}
      {(showHero || (rangoMin != null && rangoMax != null)) && (
        <div className="rounded-2xl p-4" style={{ background: "#E7F4EC", border: "0.5px solid rgba(15,138,79,0.25)" }}>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: "#0A5C36" }}>
              {showHero ? "Valor de mercado estimado" : "Rango estimado del barrio"}
            </span>
            <InfoTip text={conComps
              ? `Mediana de ${listing.n_comps_venta} inmuebles en venta en ${zonaComps(listing.comps_nivel_venta)} parecidos a este (${specs}, área ±20%). De precios publicados, no de cierre; no es una tasación.`
              : `Referencia del barrio (${barrio}), no una tasación: precio/m² típico × los ${area}m² de este inmueble. No hay suficientes inmuebles parecidos para comparar. De precios publicados, no de cierre.`} />
          </div>
          {showHero ? (
            <div className="mt-1 text-[28px] font-bold leading-none tabular-nums" style={{ color: "#0F8A4F" }}>{formatCOP(valor!)}</div>
          ) : (
            <div className="mt-1 text-[20px] font-bold leading-none tabular-nums" style={{ color: "#0F8A4F" }}>{formatCOP(rangoMin!)}-{formatCOP(rangoMax!)}</div>
          )}
          {conComps && (
            <div className="mt-1 text-[11px]" style={{ color: "#5B7A6A" }}>
              Según {listing.n_comps_venta} similares en {zonaComps(listing.comps_nivel_venta)}
            </div>
          )}
          {rangoMin != null && rangoMax != null && (
            <div className="mt-3">
              <div className="relative h-2 rounded-full" style={{ background: "linear-gradient(90deg,#CDE8D8,rgba(15,138,79,0.55),#CDE8D8)" }}>
                {showHero && (
                  <div
                    className="absolute h-4 w-4 rounded-full border-2 border-white"
                    style={{ top: -4, left: `calc(${markerPct}% - 8px)`, background: "#0F8A4F", boxShadow: "0 1px 3px rgba(0,0,0,0.25)" }}
                  />
                )}
              </div>
              <div className="mt-1 flex justify-between text-[10px] tabular-nums" style={{ color: "#5B7A6A" }}>
                <span>{formatCOP(rangoMin)}</span><span>{formatCOP(rangoMax)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Chips de soporte */}
      {(renta != null || avaluo != null || predial != null) && (
        <div className="flex flex-wrap gap-2">
          {renta != null && (
            <Chip icon="🏠" label="Renta típica" value={formatCOP(renta)} sub="/mes"
              tip={rentaComps != null
                ? `Mediana de ${listing.n_comps_arriendo} arriendos sin amoblar en ${zonaComps(listing.comps_nivel_arriendo)} parecidos a este (${specs}, área ±20%). No es una tasación.`
                : `Arriendo por m² de ${listing.n_renta_zona} inmuebles sin amoblar de tamaño parecido en ${zonaComps(listing.renta_zona_nivel)}, por los ${Math.round(area ?? 0)} m² de este. No es una tasación.`} />
          )}
          {avaluo != null && (
            <Chip icon="🏛️" label="Avalúo catastral" value={formatCOP(avaluo)}
              tip={`Estimado con el catastro de Medellín: ${listing.avaluo_n_predios ?? "cientos de"} ${tipologia} de la comuna con tamaño parecido, ajustado por la ubicación del barrio${listing.avaluo_catastral_p25 && listing.avaluo_catastral_p75 ? ` (rango típico ${formatCOP(listing.avaluo_catastral_p25)}-${formatCOP(listing.avaluo_catastral_p75)})` : ""}. Es la base del predial y suele ser menor al precio de mercado${valor ? `, aquí cerca del ${Math.round((avaluo / valor) * 100)}% del valor estimado` : ""}. El oficial sale en la factura del predial.`} />
          )}
          {predial != null && (
            <Chip icon="📄" label="Predial" value={formatCOP(predial)} sub="/año"
              tip={`Tarifa oficial de Medellín para un avalúo así${listing.estrato_real != null ? ` en estrato ${listing.estrato_real}` : ""}: ${milaje} por mil (Acuerdo 093 de 2023). Puede salir menor: la ley limita cuánto sube cada año.`} />
          )}
        </div>
      )}
    </div>
  );
}

function AlertModal({ listing, onClose }: { listing: ApiListingDetail; onClose: () => void }) {
  const [loading, setLoading] = useState(false);
  async function crearAlerta() {
    setLoading(true);
    try {
      await apiFetch(API_ENDPOINTS.alertasCrear, {
        method: "POST",
        body: JSON.stringify({
          barrio_id: listing.barrio_id,
          tipo_operacion: listing.tipo_operacion ?? "venta",
          precio_max: listing.precio_cop,
          tipo_inmueble: listing.tipo_inmueble,
        }),
      });
      toast.success("Alerta creada ✅ Te avisamos si baja de precio.");
      onClose();
    } catch {
      toast.error("Error al crear la alerta");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div
        className="w-full max-w-sm rounded-2xl p-5 shadow-2xl"
        style={{ background: "#FAF8F3", border: "0.5px solid #E5E0D5" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between">
          <div className="flex items-center gap-2">
            <BellRing className="h-5 w-5 text-[#0F8A4F]" />
            <span className="font-semibold text-[#111418]">Alerta de precio</span>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="grid h-11 w-11 place-items-center text-[#5B5F5C] hover:text-[#111418]"><X className="h-4 w-4" /></button>
        </div>
        <p className="mb-4 text-sm text-[#5B5F5C]">
          Te avisamos si esta propiedad baja de precio o aparece algo similar en{" "}
          <strong>{listing.barrio_nombre ?? "el barrio"}</strong>.
        </p>
        <button
          onClick={crearAlerta}
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
          style={{ background: "#0F8A4F" }}
        >
          <Bell className="h-4 w-4" />
          {loading ? "Creando…" : "Crear alerta →"}
        </button>
      </div>
    </div>
  );
}

// ─── BarrioReport ─────────────────────────────────────────────────────────────

type BarrioFetch = {
  seguridad?: { score?: number | null } | null;
  tiempo_poblado_min?: number | null;
  tiempo_centro_min?: number | null;
  mercado_real?: {
    clasificacion_mercado?: string | null;   // comprador | balanceado | vendedor
    meses_inventario?: number | null;
    var_anual_pct?: number | null;
    anio_dato?: number | null;
  } | null;
  conectividad?: {
    dist_metro_km?: number | null;
    dist_parque_km?: number | null;
    dist_mall_km?: number | null;
    indice_nomada?: number | null;
    // Densidad comercial (flujo peatonal) — lente comercial. Ya en barrios_pois_distancia.
    n_cafes_500m?: number | null;
    n_restaurantes_500m?: number | null;
    n_bares_500m?: number | null;
    // Servicios/anclas de flujo (más=mejor). Gym/univ/hospital = res+com; parques_inf = res.
    n_gimnasios_1km?: number | null;
    n_parques_inf_500m?: number | null;
    n_universidades_2km?: number | null;
    n_hospitales_3km?: number | null;
    n_colegios_1km?: number | null;
    dist_colegio_km?: number | null;
    walk_score?: number | null;
    transit_score?: number | null;
    // "Entorno+" — señales del barrio ya en la respuesta, antes sin pintar.
    dist_obra_publica_km?: number | null;
    nombre_obra_cercana?: string | null;
    obra_tipo?: string | null;
    obra_fecha?: string | null;
    db_ruido_dia_cercano?: number | null;
    dist_ruido_km?: number | null;
    n_policia_1km?: number | null;
    dist_policia_km?: number | null;
    n_bomberos_2km?: number | null;
    avg_internet_mbps?: number | null;
    dist_encicla_km?: number | null;
    n_canchas_1km?: number | null;
  } | null;
  liquidez?: { score?: number | null } | null;
  trafico?: { nivel?: string | null; jam_prom?: number | null } | null;
  verde?: { score_verde?: number | null; indice_verde_pct?: number | null; categoria_verde?: string | null; verde_rank?: number | null } | null;
};

/** Score bar en escala 1-10 estilo Zillow. Recibe score interno 0-100. Público. */
function ScoreBar({ label, score, sub }: { label: string; score: number; sub: string }) {
  const color = score >= 70 ? "#0F8A4F" : score >= 40 ? "#8A6A00" : "#CE1126";
  const s10 = score > 0 ? Math.max(1, Math.round(score / 10)) : 0;
  return (
    <div className="rounded-xl px-4 py-3" style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5" }}>
      <div className="flex items-baseline justify-between gap-1.5">
        <span className="min-w-0 text-xs font-semibold text-[#5B5F5C]">{label}</span>
        <span className="shrink-0 text-lg font-bold" style={{ color }}>{s10}<span className="text-[11px] font-normal text-[#6E726E]">/10</span></span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: "#E5E0D5" }}>
        <div className="h-full rounded-full" style={{ width: `${score}%`, background: color }} />
      </div>
      <div className="mt-1 text-[11px]" style={{ color: "#6E726E" }}>{sub}</div>
    </div>
  );
}

// Entorno detalle (servicios): fila compacta estilo Zillow — icono + label a la
// izquierda, valor a la derecha coloreado por qué tan "bueno" es (ratio 0-1):
// teal/ámbar/rojo. Horizontal (no círculos) → ocupa poco espacio vertical.
type FactCat = "mov" | "lugares" | "serv";
type EntornoFact = { icon: string; label: string; value: string; unit: string; ratio: number; cat: FactCat };
// Secciones del detalle (orden + títulos). Agrupación pedida: parque/mall/verde en
// una; policía/hospital/bomberos en otra. El label traduce vía fl(); el header aquí.
const FACT_SECTIONS: { key: FactCat; es: string; en: string; Icon: typeof Train }[] = [
  { key: "mov",     es: "Movilidad",             en: "Getting around",       Icon: Train },
  { key: "lugares", es: "Parques y entorno",     en: "Parks & surroundings", Icon: Trees },
  { key: "serv",    es: "Servicios y seguridad", en: "Services & safety",    Icon: Shield },
];
const factColor = (r: number) => (r >= 0.66 ? "#0F8A4F" : r >= 0.33 ? "#A07800" : "#CE1126");

/** Dato dentro de una columna: el NOMBRE manda (emoji + label, oscuro) y debajo una
 *  frase legible con el valor y su unidad al mismo tamaño ("a 350 m", "4 en 1 km"),
 *  coloreada por "bondad" (0-1). Antes el número iba solo y grande y la unidad casi
 *  no se veía → "350" no decía si eran metros, ni de qué. */
function FactItem({ icon, label, value, unit, ratio }: EntornoFact) {
  const { lang } = useLang();
  const pre = unit === "m" || unit === "km" ? (lang === "en" ? "" : "a ") : "";
  const post = unit === "m" || unit === "km" ? (lang === "en" ? " away" : "") : "";
  return (
    <div className="min-w-0">
      {/* label YA traducido vía fl() antes de entrar; no re-traducir */}
      <div className="flex items-center gap-1 text-[12px] font-semibold leading-tight" style={{ color: "#111418" }}>
        <span className="shrink-0 text-[12px] leading-none" data-i18n-skip="true">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-0.5 truncate pl-[18px] text-[11.5px] font-medium leading-tight tabular-nums" style={{ color: factColor(ratio) }}>
        {pre}{value}{unit ? ` ${unit}` : ""}{post}
      </div>
    </div>
  );
}

// Dial de trayecto en hora pico (#27): minutos al centro + El Poblado. Más
// prominente que FactCircle — color por congestión, estado legible y arco que se
// dibuja al montar. ratio 0-1 (1 = fluido). Verde ≤~21min, ámbar ≤~32min, rojo +.
function CommuteDial({ icon, dest, min, ratio }: { icon: string; dest: string; min: number; ratio: number }) {
  const r = Math.max(0, Math.min(1, ratio));
  const color = r >= 0.6 ? "#0F8A4F" : r >= 0.33 ? "#C98A00" : "#CE1126";
  const estado = r >= 0.6 ? "Fluido" : r >= 0.33 ? "Moderado" : "Pesado";
  const R = 27;
  const CIRC = 2 * Math.PI * R;
  const dash = CIRC * Math.max(0.06, r); // mínimo visible aunque ratio≈0
  return (
    <div className="flex flex-col items-center gap-1.5" style={{ width: 96 }}>
      <div className="relative" style={{ width: 76, height: 76 }}>
        <svg width={76} height={76} viewBox="0 0 76 76">
          <circle cx={38} cy={38} r={R} fill="none" stroke="#EFEADF" strokeWidth={6} />
          <motion.circle
            cx={38} cy={38} r={R} fill="none" stroke={color} strokeWidth={6} strokeLinecap="round"
            transform="rotate(-90 38 38)" strokeDasharray={`${dash} ${CIRC}`}
            initial={{ strokeDashoffset: dash }}
            animate={{ strokeDashoffset: 0 }}
            transition={{ duration: 1.1, ease: "easeOut" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[20px] font-bold leading-none tabular-nums" style={{ color: "#111418" }}>{min}</span>
          <span className="text-[8px] leading-none" style={{ color: "#6E726E" }}>min</span>
        </div>
      </div>
      <div className="flex flex-col items-center leading-tight">
        <span className="text-center text-[10.5px] font-medium" style={{ color: "#5B5F5C" }} data-i18n-skip="true">{icon} {dest}</span>
        <span className="text-[8.5px] font-semibold uppercase tracking-wider" style={{ color }}>{estado}</span>
      </div>
    </div>
  );
}

// Gráfica de precio en el tiempo (X=label, Y=precio) con reveal animado al montar.
// Compartida por el historial real del inmueble y la tendencia de la zona (DANE).
function PriceAreaChart({ data, highlightLabel, lang, gradId }: {
  data: { label: string; precio: number }[];
  highlightLabel?: string;
  lang: string;
  gradId: string;
}) {
  const { formatPrice } = usePriceFormat();
  const current = highlightLabel ? data.find((d) => d.label === highlightLabel)?.precio : undefined;
  return (
    <div style={{ height: 150 }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0F8A4F" stopOpacity={0.18} />
              <stop offset="100%" stopColor="#0F8A4F" stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis dataKey="label" tick={{ fontSize: 10, fill: "#6E726E" }} tickLine={false} axisLine={false} dy={4} minTickGap={14} />
          <YAxis hide domain={["auto", "auto"]} />
          <RechartsTooltip
            formatter={(val: unknown) => [formatPrice(Number(val)), lang === "en" ? "Price" : "Precio"]}
            contentStyle={{ background: "#111418", border: "none", borderRadius: 8, color: "#fff", fontSize: 11, padding: "6px 10px" }}
            labelStyle={{ color: "rgba(255,255,255,0.6)", fontSize: 10 }}
          />
          <Area
            type="monotone" dataKey="precio"
            stroke="#0F8A4F" strokeWidth={2.5} fill={`url(#${gradId})`}
            dot={{ r: 2.5, fill: "#0F8A4F", strokeWidth: 0 }}
            activeDot={{ r: 4, fill: "#0F8A4F" }}
            isAnimationActive animationDuration={1400} animationEasing="ease-out"
          />
          {highlightLabel && current != null && (
            <ReferenceDot x={highlightLabel} y={current} r={4} fill="#111418" stroke="#fff" strokeWidth={2} />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** "Cómo moverse" (Walk/Transit) + colegios cercanos. Público, estilo Zillow.
 *  Con barrio_id usa el agregado del barrio; sin él (otros municipios, #1) cae a
 *  /listings/{id}/entorno que calcula lo mismo por radio desde las coords. */
// Labels del entorno traducidos IN-COMPONENT (no en el dict global): varios
// colisionan con nombres reales de negocio ("Canchas de Tenis...", "Clínica De
// La Policía", "Parque X") → traducirlos en el dict global los mancharía. EnCicla
// es nombre propio (sistema de bici de Medellín) → no se traduce.
const ENTORNO_LABEL_EN: Record<string, string> = {
  "Metro": "Metro", "Parque": "Park", "Centro comercial": "Shopping center",
  "Zonas verdes": "Green areas", "Ruido día": "Daytime noise", "Policía": "Police",
  "Bomberos": "Fire station", "Internet": "Internet", "EnCicla": "EnCicla", "Canchas": "Courts",
  "Gimnasios": "Gyms", "Parques infantiles": "Playgrounds", "Universidades": "Universities", "Hospitales": "Hospitals",
  "Zona activa": "Lively area",
};

function GettingAround({ listingId, barrioId, parqueaderos, tipoInmueble }: { listingId: number; barrioId?: number | null; parqueaderos?: number | null; tipoInmueble?: string | null }) {
  const isSuscriptor = useIsSuscriptor();
  const { lang } = useLang();
  // Lente comercial: local/oficina/bodega/lote. Prioriza flujo peatonal + visibilidad
  // vehicular; quita colegios/canchas (irrelevantes para trabajar vs vivir).
  // Anclado al inicio: "casa_lote" es residencial (casa), NO debe matchear por "lote".
  const esComercial = /^(local|oficina|bodega|lote)\b/i.test(tipoInmueble ?? "");
  const fl = (es: string) => (lang === "en" ? ENTORNO_LABEL_EN[es] ?? es : es);
  // Los 4 scores (caminabilidad/transporte/tráfico/colegios) = PÚBLICOS para todos
  // (gancho estilo Zillow). El DETALLE (tiempos hora pico, ruido, policía/bomberos,
  // internet, EnCicla, canchas, zonas verdes, obras) = SUSCRIPCIÓN.
  const { data } = useQuery<BarrioFetch>({
    queryKey: barrioId ? ["barrio-full", barrioId] : ["listing-entorno", listingId],
    queryFn: () => barrioId
      ? apiFetch<BarrioFetch>(API_ENDPOINTS.barrio(barrioId))
      : apiFetch<BarrioFetch>(API_ENDPOINTS.listingEntorno(listingId)),
    staleTime: 300_000,
  });
  const c = data?.conectividad;
  const trafico = data?.trafico;
  if (!c && trafico?.nivel == null) return null;
  const walk = c?.walk_score;
  const transit = c?.transit_score;
  const nColegios = c?.n_colegios_1km;
  const distColegio = c?.dist_colegio_km;
  const walkSub = (s: number) => s >= 70 ? "Muy caminable" : s >= 40 ? "Algo caminable" : "Requiere carro";
  const transitSub = (s: number) => s >= 70 ? "Metro a pasos" : s >= 40 ? "Metro cercano" : "Metro lejos";

  // Score de colegios 0-100 desde densidad en 1km (n*16, satura ~6+ colegios).
  const colegioScore = nColegios != null && nColegios > 0 ? Math.min(100, nColegios * 16) : null;
  const colegioSub = nColegios != null
    ? `${nColegios} a 1 km${distColegio != null ? ` · ${distColegio.toFixed(1)} km` : ""}`
    : "";

  // jamFactor HERE (0=libre, 10=parado) invertido a score 0-100 (100=fluido), estilo walk/transit.
  const traficoScore = trafico?.jam_prom != null ? Math.max(0, Math.min(100, (10 - trafico.jam_prom) * 10)) : null;
  const traficoSub = trafico?.nivel === "bajo" ? "Vías fluidas" : trafico?.nivel === "alto" ? "Tráfico pesado" : "Tráfico moderado";

  // Orden transporte vs tráfico según parqueadero (#27): con garaje el comprador
  // probablemente anda en carro → tráfico primero; sin garaje → transporte primero.
  // parqueaderos null (común en scrapeados) → orden default (transporte primero).
  const transitTile = transit != null ? { label: "Transporte público", score: transit, sub: transitSub(transit) } : null;
  const traficoTile = traficoScore != null ? { label: "Tráfico", score: traficoScore, sub: traficoSub } : null;
  const movilidad = (parqueaderos ?? 0) > 0 ? [traficoTile, transitTile] : [transitTile, traficoTile];

  // Lente comercial: flujo peatonal (cafés+rest+bares 500m) + visibilidad vehicular
  // (tráfico alto = más tránsito = BUENO para un local, al revés que residencial).
  const nFlujo = (c?.n_cafes_500m ?? 0) + (c?.n_restaurantes_500m ?? 0) + (c?.n_bares_500m ?? 0);
  const hayFlujo = c?.n_cafes_500m != null || c?.n_restaurantes_500m != null || c?.n_bares_500m != null;
  // Escala sqrt sobre distribución real (mediana ~2 locales/500m, p75~5, p90~13, long-tail):
  // ámbar≈p75, verde≈p90. ponytail: raíz reparte el long-tail; recalibrar si cambia la base.
  const flujoScore = hayFlujo ? Math.min(100, Math.round(Math.sqrt(nFlujo) * 22)) : null;
  // jam_prom HERE p50~1.3, p90~2.4, max~6.4 (bajo en Medellín) → *32 reparte el rango real.
  const visScore = trafico?.jam_prom != null ? Math.min(100, Math.round(trafico.jam_prom * 32)) : null;
  // Sub-texto DERIVADO del mismo score que el color (bandas 40/70 de ScoreBar): evita
  // la contradicción "barra roja con label Alta actividad".
  const bandSub = (s: number, hi: string, mid: string, lo: string) => (s >= 70 ? hi : s >= 40 ? mid : lo);

  const tiles: { label: string; score: number; sub: string }[] = [];
  if (walk != null) tiles.push({ label: "Caminabilidad", score: walk, sub: walkSub(walk) });
  if (esComercial) {
    if (flujoScore != null) tiles.push({ label: "Flujo comercial", score: flujoScore, sub: bandSub(flujoScore, "Alta actividad comercial", "Actividad moderada", "Zona tranquila") });
    if (visScore != null) tiles.push({ label: "Visibilidad", score: visScore, sub: bandSub(visScore, "Alto flujo vehicular", "Flujo moderado", "Poco tránsito") });
    if (transitTile) tiles.push(transitTile);
  } else {
    for (const t of movilidad) if (t) tiles.push(t);
    if (colegioScore != null) tiles.push({ label: "Colegios", score: colegioScore, sub: colegioSub });
  }

  // Tiempo en auto a puntos clave, hora pico (#27). Minutos, no score. Solo
  // llega con barrio_id (vía /barrios/{id}); los listings sin barrio no lo traen.
  const tPoblado = data?.tiempo_poblado_min ?? null;
  const tCentro = data?.tiempo_centro_min ?? null;
  const hayTiempos = tPoblado != null || tCentro != null;

  // Entorno+ (combo): señales del barrio ya en la respuesta, cada una guardada por
  // cercanía/relevancia → en otros municipios solo aparece lo que de verdad está cerca
  // (ej. EnCicla y obras son ~Medellín). Solo con barrio_id (vía /barrios/{id}).
  // Detalle del entorno como meters circulares (valor real al centro + arco por
  // "bondad" 0-1). ruido: menos=mejor; internet: más=mejor; policía/bomberos:
  // más/cerca=mejor; EnCicla: cerca=mejor.
  const facts: EntornoFact[] = [];
  // #17 obra pública: línea dedicada (nombre largo) con tipo + fecha estimada. Sin
  // % de valorización (no hay dato que lo respalde). Solo si está realmente cerca (<3km).
  const obra = c?.nombre_obra_cercana; const dObra = c?.dist_obra_publica_km;
  const obraVisible = !!obra && dObra != null && dObra <= 3;
  const obraDist = dObra != null ? (dObra < 1 ? `${Math.round(dObra * 1000)} m` : `${dObra.toFixed(1)} km`) : "";
  // Cada métrica se colorea por su PERCENTIL real en Medellín (scaleRatio), no por un
  // tope inventado. Dist en metros si <1km. Helper para formatear distancias:
  const km = (d: number) => d < 1 ? { value: `${Math.round(d * 1000)}`, unit: "m" } : { value: d.toFixed(1), unit: "km" };
  // Metro / parque / mall: MÁS CERCA = mejor.
  const dMetro = c?.dist_metro_km;
  if (dMetro != null) facts.push({ icon: "🚇", label: fl("Metro"), ...km(dMetro), ratio: scaleRatio(dMetro, "metro"), cat: "mov" });
  const dParque = c?.dist_parque_km;
  if (dParque != null) facts.push({ icon: "🏞️", label: fl("Parque"), ...km(dParque), ratio: scaleRatio(dParque, "parque"), cat: "lugares" });
  const dMall = c?.dist_mall_km;
  // Solo residencial: para un local un mall cerca es COMPETENCIA, no amenidad → se oculta en comercial.
  if (!esComercial && dMall != null) facts.push({ icon: "🛍️", label: fl("Centro comercial"), ...km(dMall), ratio: scaleRatio(dMall, "mall"), cat: "lugares" });
  // Zonas verdes: % de cobertura (indice_verde_pct). Se pinta RELATIVO a todos los barrios.
  const verde = data?.verde;
  // Color = posición real del barrio entre todos (verde_rank, en vivo desde el backend):
  // 1.1% le gana a más de la mitad (mediana real = 0) → no es "rojo". Sin rank, anchors.
  if (verde?.indice_verde_pct != null) facts.push({ icon: "🌳", label: fl("Zonas verdes"), value: verde.indice_verde_pct.toFixed(1), unit: "% área",
    ratio: verde.verde_rank != null ? verde.verde_rank : scaleRatio(verde.indice_verde_pct, "verde"), cat: "lugares" });
  // Ruido día: MENOS dB = mejor. Medellín es ruidosa (mediana 65dB) → la escala lo refleja.
  const ruidoDb = c?.db_ruido_dia_cercano; const dRuido = c?.dist_ruido_km;
  // Residencial: menos dB = mejor. Comercial: MÁS dB = zona activa = bueno (arco invertido),
  // mismo criterio que tráfico→Visibilidad. Relabel a "Zona activa" para no confundir.
  if (ruidoDb != null && dRuido != null && dRuido <= 1.5) facts.push(
    esComercial
      ? { icon: "🔊", label: fl("Zona activa"), value: `${Math.round(ruidoDb)}`, unit: "dB", ratio: 1 - scaleRatio(ruidoDb, "ruido"), cat: "lugares" }
      : { icon: "🔊", label: fl("Ruido día"),   value: `${Math.round(ruidoDb)}`, unit: "dB", ratio: scaleRatio(ruidoDb, "ruido"), cat: "lugares" }
  );
  // Policía / bomberos: MÁS cerca = mejor.
  const nPol = c?.n_policia_1km; const dPol = c?.dist_policia_km;
  if (nPol != null && nPol > 0) facts.push({ icon: "🚓", label: fl("Policía"), value: `${nPol}`, unit: "en 1 km", ratio: scaleRatio(nPol, "policiaN"), cat: "serv" });
  else if (dPol != null) facts.push({ icon: "🚓", label: fl("Policía"), ...km(dPol), ratio: scaleRatio(dPol, "policiaD"), cat: "serv" });
  const nBomb = c?.n_bomberos_2km;
  if (nBomb != null && nBomb > 0) facts.push({ icon: "🚒", label: fl("Bomberos"), value: `${nBomb}`, unit: "en 2 km", ratio: scaleRatio(nBomb, "bomberos"), cat: "serv" });
  // Internet: MÁS Mbps = mejor. EnCicla: MÁS cerca = mejor. Canchas: MÁS = mejor.
  const net = c?.avg_internet_mbps;
  if (net != null && net > 0) facts.push({ icon: "📶", label: fl("Internet"), value: `${Math.round(net)}`, unit: "Mbps", ratio: scaleRatio(net, "internet"), cat: "serv" });
  const dEnc = c?.dist_encicla_km;
  if (dEnc != null && dEnc <= 1.5) facts.push({ icon: "🚲", label: fl("EnCicla"), value: dEnc.toFixed(1), unit: "km", ratio: scaleRatio(dEnc, "encicla"), cat: "mov" });
  const nCanc = c?.n_canchas_1km;
  if (!esComercial && nCanc != null && nCanc > 0) facts.push({ icon: "🏀", label: fl("Canchas"), value: `${nCanc}`, unit: "en 1 km", ratio: scaleRatio(nCanc, "canchas"), cat: "lugares" });
  // Servicios/anclas (más=mejor, solo si >0). Gym/univ/hospital = res+com; parques_inf = solo res.
  const nGym = c?.n_gimnasios_1km;
  if (nGym != null && nGym > 0) facts.push({ icon: "🏋️", label: fl("Gimnasios"), value: `${nGym}`, unit: "en 1 km", ratio: scaleRatio(nGym, "gimnasios"), cat: "serv" });
  const nUni = c?.n_universidades_2km;
  if (nUni != null && nUni > 0) facts.push({ icon: "🎓", label: fl("Universidades"), value: `${nUni}`, unit: "en 2 km", ratio: scaleRatio(nUni, "universidades"), cat: "serv" });
  const nHosp = c?.n_hospitales_3km;
  if (nHosp != null && nHosp > 0) facts.push({ icon: "🏥", label: fl("Hospitales"), value: `${nHosp}`, unit: "en 3 km", ratio: scaleRatio(nHosp, "hospitales"), cat: "serv" });
  const nParqInf = c?.n_parques_inf_500m;
  if (!esComercial && nParqInf != null && nParqInf > 0) facts.push({ icon: "🧒", label: fl("Parques infantiles"), value: `${nParqInf}`, unit: "en 500 m", ratio: scaleRatio(nParqInf, "parquesInf"), cat: "lugares" });

  // Free: solo los 4 scores (tiles). Si no hay tiles y el usuario no es suscriptor
  // (o no hay detalle que mostrarle), no hay sección.
  if (tiles.length === 0 && (!isSuscriptor || (!hayTiempos && facts.length === 0 && !obraVisible))) return null;
  const hayDetalle = hayTiempos || facts.length > 0 || obraVisible;

  return (
    <div className="space-y-2.5">
      <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>Entorno</h3>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(130px, 1fr))` }}>
        {tiles.map((t) => (
          <ScoreBar key={t.label} label={t.label} score={t.score} sub={t.sub} />
        ))}
      </div>
      {isSuscriptor && hayTiempos && (
        <div>
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: "#111418" }}>
            <Car className="h-3.5 w-3.5 shrink-0" style={{ color: "#8A8578" }} /> En carro, hora pico
          </div>
          <div className="flex flex-wrap justify-center gap-x-5 gap-y-3 rounded-xl py-3" style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5" }}>
            {tPoblado != null && (
              <CommuteDial icon="🏙️" dest="El Poblado" min={tPoblado}
                ratio={1 - (tPoblado - 5) / 40} />
            )}
            {tCentro != null && (
              <CommuteDial icon="🏛️" dest="Centro" min={tCentro}
                ratio={1 - (tCentro - 5) / 40} />
            )}
          </div>
        </div>
      )}
      {isSuscriptor && (facts.length > 0 || obraVisible) && (
        <div className="rounded-xl px-3 py-2.5" style={{ background: "#F3F0E8", border: "0.5px solid #E5E0D5" }}>
          {/* Columnas: una por categoría, lado a lado, separadas por una línea vertical. */}
          {facts.length > 0 && <div className="grid" style={{ gridTemplateColumns: `repeat(${FACT_SECTIONS.filter(({ key }) => facts.some((f) => f.cat === key)).length}, minmax(0, 1fr))` }}>
            {FACT_SECTIONS.filter(({ key }) => facts.some((f) => f.cat === key)).map(({ key, es, en, Icon }, i) => (
              <div key={key} className={`min-w-0 ${i > 0 ? "border-l pl-2.5" : ""} pr-2.5 last:pr-0`} style={{ borderColor: "#E5E0D5" }}>
                {/* Título de columna en Fraunces cursiva (serif de marca, ital cargada en __root). */}
                <div className="mb-2.5 flex flex-col gap-1 leading-tight" style={{ color: "#111418" }}>
                  <Icon className="h-4 w-4 shrink-0" style={{ color: "#0F8A4F" }} />
                  <span className="text-[14.5px] font-semibold italic" style={{ fontFamily: "'Fraunces', Georgia, serif", letterSpacing: "-0.01em" }}>
                    {lang === "en" ? en : es}
                  </span>
                </div>
                <div className="space-y-2">
                  {facts.filter((f) => f.cat === key).map((f) => <FactItem key={f.label} {...f} />)}
                </div>
              </div>
            ))}
          </div>}
          {obraVisible && (
            <div className="mt-2.5 border-t pt-2 first:mt-0 first:border-t-0 first:pt-0 text-[11px] leading-snug" style={{ color: "#6E726E", borderColor: "#E5E0D5" }} data-i18n-skip="true">
              🏗️ A {obraDist} del proyecto <strong style={{ color: "#111418" }}>{obra}</strong>
              {c?.obra_tipo ? ` · ${c.obra_tipo}` : ""}
              {c?.obra_fecha && !/sin fecha/i.test(c.obra_fecha) ? ` · ${c.obra_fecha}` : ""}
            </div>
          )}
        </div>
      )}
      {!isSuscriptor && hayDetalle && (
        <a href="/register"
          onClick={() => { try { localStorage.setItem("registro_origen", "mls"); } catch { /* storage bloqueado */ } }}
          className="block rounded-xl px-4 py-2.5 text-center transition hover:opacity-95"
          style={{ background: "#F3F0E8", border: "1px dashed #C9B896" }}>
          <div className="text-[12px] font-semibold" style={{ color: "#8A6A00" }}>🔒 Regístrate gratis para ver el detalle del entorno</div>
          <div className="mt-0.5 text-[11px]" style={{ color: "#6E726E" }}>Tiempos en hora pico, ruido, seguridad, servicios, zonas verdes y obras de la zona.</div>
        </a>
      )}
    </div>
  );
}


// ─── Temperatura del mercado (#15) — en el drawer, SOLO REALTOR (el backend la nullea al resto) ──
function TemperaturaMercado({ barrioId, municipio, barrio, tiempoVentaBarrio }: {
  barrioId: number; municipio?: string | null; barrio?: string | null; tiempoVentaBarrio?: string | null;
}) {
  const isAgente = useIsAgente();
  const { data } = useQuery<BarrioFetch>({
    queryKey: ["barrio-full", barrioId],
    queryFn: () => apiFetch<BarrioFetch>(API_ENDPOINTS.barrio(barrioId)),
    staleTime: 300_000,
    enabled: isAgente,  // solo el realtor recibe mercado_real del backend
  });
  const mr = data?.mercado_real;
  if (!isAgente || !mr?.clasificacion_mercado) return null;
  return (
    <div className="space-y-2">
      <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>Temperatura del mercado</h3>
      <TermometroMercado
        clasificacion={mr.clasificacion_mercado}
        mesesInventario={mr.meses_inventario}
        varAnualPct={mr.var_anual_pct}
        anioDato={mr.anio_dato}
        zona={municipio ? municipio.charAt(0) + municipio.slice(1).toLowerCase() : null}
        barrio={barrio}
        tiempoVentaBarrio={tiempoVentaBarrio}
      />
    </div>
  );
}

// ─── Agendar visita — popup estilo Zillow (día con flechas + hora desplegable) ──

const DIAS_VENTANA = 5; // días visibles por página

// toLocaleDateString('es') da "lun."/"ene." (minúscula + punto); normalizamos a
// "Lun"/"Ene" para conservar el estilo previo. EN sale "Mon"/"Oct" tal cual.
const cap = (s: string) => s.replace(/\.$/, "").replace(/^\p{L}/u, (c) => c.toUpperCase());

type DiaInfo = { date: Date; label: string; sub: string; largo: string };
const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function dayInfo(d: Date, lang: string): DiaInfo {
  const loc = lang === "en" ? "en-US" : "es-CO";
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
  const diff = Math.round((d0.getTime() - t0.getTime()) / 86400000);
  const hoy = lang === "en" ? "Today" : "Hoy";
  const manana = lang === "en" ? "Tomorrow" : "Mañana";
  // Chip angosto en móvil: "Mañana/Tomorrow" no cabe → día corto (el recap `largo` sí dice Mañana).
  const label = diff === 0 ? hoy : cap(d.toLocaleDateString(loc, { weekday: "short" }));
  const largo = diff === 0 ? hoy : diff === 1 ? manana : cap(d.toLocaleDateString(loc, { weekday: "long" }));
  const mes = cap(d.toLocaleDateString(loc, { month: "short" }));
  return { date: d, label, sub: `${d.getDate()} ${mes}`, largo };
}
function proximosDias(n: number, lang: string): DiaInfo[] {
  const dias: DiaInfo[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    dias.push(dayInfo(d, lang));
  }
  return dias;
}

function horasVisita(): string[] {
  const out: string[] = [];
  for (let h = 8; h <= 18; h++) {
    for (const m of [0, 30]) {
      if (h === 18 && m === 30) break;
      const ampm = h < 12 ? "AM" : "PM";
      const hh = h <= 12 ? h : h - 12;
      out.push(`${hh}:${String(m).padStart(2, "0")} ${ampm}`);
    }
  }
  return out;
}

// Select compacto reutilizado por los 4 campos de calificación del lead.
function CampoSelect({
  label, value, onChange, opciones,
}: { label: string; value: string; onChange: (v: string) => void; opciones: [string, string][] }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">{label}</div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-xl px-3 py-2.5 text-sm transition focus:outline-none"
        style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: value ? "#111418" : "#6E726E" }}
      >
        <option value="">Sin especificar</option>
        {opciones.map(([v, txt]) => (
          <option key={v} value={v} style={{ color: "#111418" }}>{txt}</option>
        ))}
      </select>
    </div>
  );
}

export function ScheduleVisitModal({
  agente, agenteElegidoId, listingId, listingUrl, onClose,
}: {
  agente?: ApiListingAgente | null;
  /** Agente que el comprador eligió a mano en la ficha (bloque de comuna/barrio). */
  agenteElegidoId?: string | null;
  listingId?: number | null; listingUrl?: string | null;
  /** (sin uso: el servidor resuelve la zona del inmueble) */
  barrioId?: number | string | null;
  onClose: () => void;
}) {
  const { lang } = useLang();
  // El SERVIDOR decide quién atiende la visita (agente fijo del inmueble o la zona
  // con la regla 2:1 comuna/barrio) y devuelve su calendario junto con quién es.
  // Ese mismo agente se manda al crear la visita → agenda de A ⇒ visita para A.
  // (Antes: calendario del patrocinador de comuna, visita a otro, y /siguiente
  // avanzaba la rotación con solo abrir este modal.)
  const [agenteVisita, setAgenteVisita] = useState<{ id: string; nombre: string; foto_url?: string | null; agencia_nombre?: string | null } | null>(null);
  const [slotMap, setSlotMap] = useState<Record<string, string[]> | null>(null);
  // `refresco` = tras un 409: se aceptan también slots vacíos (todo ocupado) en vez de
  // caer al horario genérico, que ofrecería horas que el servidor va a rechazar.
  const cargarSlots = useCallback((refresco = false) => {
    if (listingId == null) return Promise.resolve();
    return apiFetch<{ configured: boolean; slots: Record<string, string[]>; agent?: { id: string; nombre: string; foto_url?: string | null; agencia_nombre?: string | null } | null }>(
      API_ENDPOINTS.listingSlots(listingId, agenteElegidoId),
    )
      .then((r) => {
        setAgenteVisita(r.agent ?? null);
        if (r.configured && (refresco || Object.keys(r.slots).length)) setSlotMap(r.slots);
      })
      .catch(() => {});
  }, [listingId, agenteElegidoId]);
  useEffect(() => { void cargarSlots(); }, [cargarSlots]);
  // Nombre a mostrar: el que resolvió el servidor; mientras carga, el de la ficha.
  const nombreAgente = agenteVisita?.nombre ?? agente?.nombre ?? null;

  const [page, setPage] = useState(0);
  const [diaIdx, setDiaIdx] = useState(0);
  const [hora, setHora] = useState("");
  // Autofill por cuenta: nombre del usuario logueado; teléfono = el último que usó
  // esta cuenta al agendar (no viene en el perfil). Aislado por email (lastContact).
  const [nombre, setNombre] = useState(() => auth.get()?.name ?? getLastContact().nombre ?? "");
  const [telefono, setTelefono] = useState(() => getLastContact().telefono ?? "");
  const [habeas, setHabeas] = useState(false);
  // Calificación del lead (Zillow paso 2) — opcional, colapsada: no frena el envío.
  const [mostrarMas, setMostrarMas] = useState(false);
  const [intencion, setIntencion] = useState("");
  const [presupuesto, setPresupuesto] = useState("");
  const [plazo, setPlazo] = useState("");
  const [credito, setCredito] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState<string | null>(null);  // recap "cuando" tras confirmar
  const enviandoRef = useRef(false);  // guard síncrono: dos clics antes del re-render no duplican el POST
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const realMode = !!slotMap;
  const dias = useMemo<DiaInfo[]>(
    () => (slotMap ? Object.keys(slotMap).sort().map((iso) => dayInfo(new Date(iso + "T12:00:00"), lang)) : proximosDias(30, lang)),
    [slotMap, lang],
  );
  const diaSel = dias[Math.min(diaIdx, dias.length - 1)];
  const horas = realMode ? (diaSel ? slotMap![dateKey(diaSel.date)] ?? [] : []) : horasVisita();

  const maxPage = Math.max(0, Math.ceil(dias.length / DIAS_VENTANA) - 1);
  const visibles = dias.slice(page * DIAS_VENTANA, page * DIAS_VENTANA + DIAS_VENTANA);
  const puedeEnviar = !!hora && nombre.trim().length > 1 && telefono.replace(/\D/g, "").length >= 7 && (!!auth.get() || habeas);

  async function confirmar() {
    if (!puedeEnviar || enviando || enviandoRef.current || !diaSel) return;
    const dia = diaSel;
    const cuando = `${dia.largo} ${dia.sub} ${lang === "en" ? "at" : "a las"} ${hora}`;
    const [hm, ampm] = hora.split(" ");
    const [hh, mm] = hm.split(":").map(Number);
    // Los slots son hora de Bogotá (UTC-5, sin DST; así los valida el servidor). Se envía con
    // offset explícito: usar la zona del navegador corría la hora a compradores fuera de Colombia.
    const h24 = ampm === "PM" ? (hh === 12 ? 12 : hh + 12) : (hh === 12 ? 0 : hh);
    const fechaIso = `${dateKey(dia.date)}T${String(h24).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-05:00`;

    // Persistir la solicitud para la agenda del realtor.
    enviandoRef.current = true;
    setEnviando(true);
    try {
      // Sin id routeable NO se puede registrar → error (antes se mostraba
      // "¡Listo, visita solicitada!" sin enviar nada y el lead se perdía en silencio).
      if (!listingUrl) throw new Error("Este inmueble no tiene identificador para agendar.");
      await apiFetch(API_ENDPOINTS.visitas, {
        method: "POST",
        body: JSON.stringify({
          listing_url: listingUrl,
          nombre: nombre.trim(),
          telefono: telefono.trim(),
          habeas_data: habeas || !!auth.get(),
          fecha_visita: fechaIso,
          mensaje: cuando,
          // Calificación del lead — solo se mandan los que el usuario llenó.
          intencion: intencion || undefined,
          presupuesto: presupuesto || undefined,
          plazo: plazo || undefined,
          credito: credito || undefined,
          // El agente cuyo calendario vio el comprador (el servidor valida que atienda
          // la zona). Sin agente → el backend enruta al buzón interno por email.
          agent_id: agenteVisita?.id ?? undefined,
          sin_agente: !agenteVisita && !agente,
        }),
      });
      // Recuerda el contacto para la próxima vez (por cuenta) → autofill del teléfono.
      saveLastContact({ nombre: nombre.trim(), telefono: telefono.trim() });
      // Confirmación SOLO tras POST exitoso. El agente la ve en su agenda y
      // contacta al interesado. El usuario cierra con "Listo".
      setEnviado(cuando);
    } catch (e) {
      // 409 del servidor: el horario se ocupó mientras el comprador decidía → que elija otro.
      const choque = e instanceof Error && e.message.startsWith("Ese horario");
      if (choque) { setHora(""); void cargarSlots(true); }  // refresca slots: el ocupado ya no aparece
      toast.error(choque ? (e as Error).message : "No pudimos registrar la visita. Intenta de nuevo.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Agendar visita"
        className="relative w-full max-w-md overflow-hidden rounded-2xl"
        style={{ background: "#FFFFFF", boxShadow: "0 25px 60px rgba(0,0,0,0.25)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Confirmación — recap tras enviar; cubre el formulario hasta "Listo". */}
        {enviado && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white px-8 py-10 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-full" style={{ background: "#E7F4EC" }}>
              <Check className="h-7 w-7" style={{ color: "#0F8A4F" }} />
            </div>
            <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif", color: "#111418" }}>
              ¡Listo, visita solicitada!
            </h3>
            <p className="text-sm font-medium capitalize" style={{ color: "#111418" }}>{enviado}</p>
            {nombreAgente && <p className="text-[13px]" style={{ color: "#5B5F5C" }}>{lang === "en" ? "With" : "Con"} <Name>{nombreAgente}</Name></p>}
            <p className="mt-1 text-[13px]" style={{ color: "#5B5F5C" }}>Pronto te contactamos para confirmar.</p>
            <button
              onClick={onClose}
              className="mt-4 rounded-xl px-6 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ background: "#0F8A4F" }}
            >
              Listo
            </button>
          </div>
        )}
        {/* Header con acento */}
        <div className="px-6 pt-6 pb-5" style={{ background: "linear-gradient(135deg, #0F8A4F 0%, #0A5C36 100%)" }}>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5 text-white">
              <Calendar className="h-5 w-5" />
              <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Agendar una visita
              </h3>
            </div>
            <button onClick={onClose} aria-label="Cerrar" type="button" className="grid h-7 w-7 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          {nombreAgente && (
            <p className="mt-1.5 text-[13px] text-white/85">
              {lang === "en" ? "With" : "Con"} <Name>{nombreAgente}</Name>{agenteVisita?.agencia_nombre ? ` · ${agenteVisita.agencia_nombre}` : ""}
            </p>
          )}
        </div>

        <div className="space-y-5 px-6 py-5">
          {/* Día — flechas laterales + ventana de días */}
          <div>
            <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Elige un día</div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                aria-label="Días anteriores"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition disabled:opacity-30"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#0F8A4F" }}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="grid flex-1 grid-cols-5 gap-1.5">
                {visibles.map((d) => {
                  const abs = dias.indexOf(d);
                  const sel = abs === diaIdx;
                  return (
                    <button
                      key={abs}
                      onClick={() => { setDiaIdx(abs); setHora(""); }}
                      aria-pressed={sel}
                      aria-label={`${d.largo} ${d.sub}`}
                      className="flex min-w-0 flex-col items-center rounded-xl py-2 text-center transition"
                      style={sel
                        ? { background: "#0F8A4F", color: "#FFFFFF", boxShadow: "0 2px 8px rgba(29,158,117,0.3)" }
                        : { background: "#F3F0E8", color: "#5B5F5C" }}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wide">{d.label}</span>
                      <span className="text-[13px] font-bold leading-tight">{d.date.getDate()}</span>
                      <span className="text-[9px] opacity-75">{cap(d.date.toLocaleDateString(lang === "en" ? "en-US" : "es-CO", { month: "short" }))}</span>
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
                disabled={page === maxPage}
                aria-label="Días siguientes"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition disabled:opacity-30"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#0F8A4F" }}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Hora — lista desplegable */}
          <div>
            <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Elige una hora</div>
            <div className="relative">
              <select
                value={hora}
                aria-label="Hora de la visita"
                onChange={(e) => setHora(e.target.value)}
                className="w-full appearance-none rounded-xl px-4 py-3 pr-10 text-sm font-medium transition focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: hora ? "#111418" : "#6E726E" }}
              >
                <option value="" disabled>Selecciona una hora</option>
                {horas.map((h) => (
                  <option key={h} value={h} style={{ color: "#111418" }}>{h}</option>
                ))}
              </select>
              <Clock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E726E]" />
            </div>
          </div>

          {/* Contacto del solicitante — para que el agente devuelva la llamada */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Tu nombre</div>
              <input
                value={nombre}
                aria-label="Tu nombre"
                autoComplete="name"
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre"
                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#111418" }}
              />
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Tu teléfono</div>
              <input
                value={telefono}
                aria-label="Tu teléfono"
                autoComplete="tel"
                onChange={(e) => setTelefono(e.target.value)}
                inputMode="tel"
                placeholder="300 000 0000"
                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#111418" }}
              />
            </div>
          </div>

          {!auth.get() && <HabeasCheckbox checked={habeas} onChange={setHabeas} />}

          {/* Calificación del lead — opcional, colapsada. Al agente le llega "con
              quién habla" (presupuesto/plazo/crédito); no obliga para no frenar. */}
          <div>
            <button
              type="button"
              onClick={() => setMostrarMas((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold uppercase tracking-wider transition"
              style={{ color: "#5B5F5C", background: mostrarMas ? "#F3F0E8" : "transparent" }}
            >
              <span>Cuéntanos más para preparar tu visita (opcional)</span>
              <ChevronRight className={`h-4 w-4 transition-transform ${mostrarMas ? "rotate-90" : ""}`} />
            </button>
            {mostrarMas && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <CampoSelect label="¿Para qué?" value={intencion} onChange={setIntencion}
                  opciones={[["vivir", "Para vivir"], ["invertir", "Para invertir"]]} />
                <CampoSelect label="Presupuesto" value={presupuesto} onChange={setPresupuesto}
                  opciones={[["<200M", "Menos de $200M"], ["200-500M", "$200M-$500M"], ["500-1000M", "$500M-$1.000M"], [">1000M", "Más de $1.000M"]]} />
                <CampoSelect label="¿Cuándo?" value={plazo} onChange={setPlazo}
                  opciones={[["ya", "Lo antes posible"], ["1-3m", "1 a 3 meses"], ["3-6m", "3 a 6 meses"], ["explorando", "Solo explorando"]]} />
                <CampoSelect label="Crédito" value={credito} onChange={setCredito}
                  opciones={[["contado", "De contado"], ["aprobado", "Crédito aprobado"], ["en_tramite", "En trámite"], ["no", "Aún no"]]} />
              </div>
            )}
          </div>

          <button
            onClick={confirmar}
            disabled={!puedeEnviar || enviando}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
            style={{ background: "#0F8A4F" }}
          >
            <Calendar className="h-4 w-4" />
            {enviando ? "Enviando…" : "Solicitar visita"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Tarjetas de contacto del realtor (columna 2) ───────────────────────────────

/** WhatsApp del agente o, si su número no lo tiene, la llamada. */
const contactoDe = (agente: ApiListingAgente, listingId: number) => waLink(agente, listingId) ?? llamarA(agente.telefono);

const medioDe = (tel: string) => (whatsappDe(tel) ? "wa" : "call");

function waLink(agente: ApiListingAgente, listingId: number): string | null {
  const link = `${window.location.origin}/map?listing=${listingId}`;
  const text = `Hola ${agente.nombre}, me interesa este inmueble (ID: ${listingId}): ${link}`;
  return whatsappDe(agente.telefono, text);
}

function licLabel(l: string | { entidad?: string | null; numero?: string | null }): string {
  if (typeof l === "string") return l;
  return [l.entidad, l.numero].filter(Boolean).join(" · ");
}

/** Sellos del agente en los bloques de zona: "Verificado" (si lo es) + los
 *  CERTIFICADOS que tiene (licencias, uno por chip). NO un badge genérico
 *  "Certificado". Se muestra en AMBOS bloques (comuna y barrio). */
/** Badge "Verificado" compacto para ponerlo AL LADO DEL NOMBRE del agente. */
function VerificadoBadge({ compact }: { compact?: boolean }) {
  const sz = compact ? "px-1.5 py-0.5 text-[9.5px]" : "px-2 py-0.5 text-[10px]";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold ${sz}`} style={{ background: "#E7F4EC", color: "#0A5C36" }}>
      <Shield className="h-2.5 w-2.5" /> Agente certificado
    </span>
  );
}

// Certificados del agente (licencias, uno por chip). "Verificado" ya va al lado del
// nombre (VerificadoBadge), así que acá solo los certificados. Se muestra en ambos bloques.
function AgenteSellos({ licencias, compact }: { licencias?: ApiListingAgente["licencias"]; compact?: boolean }) {
  const lics = (licencias ?? []).map(licLabel).filter(Boolean);
  if (lics.length === 0) return null;
  const sz = compact ? "px-1.5 py-0.5 text-[9.5px]" : "px-2 py-0.5 text-[10px]";
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {lics.map((l) => (
        <span key={l} className={`inline-flex items-center gap-1 rounded-full font-semibold ${sz}`} style={{ background: "#F3F0E8", color: "#5B5F5C" }}>
          <GraduationCap className="h-2.5 w-2.5" /> {l}
        </span>
      ))}
    </div>
  );
}

/** Href al perfil del agente con el inmueble en contexto (pre-llena el form + link al
 *  inmueble en el mensaje). null si el agente no tiene perfil (fuentes sin registrar).
 *  El perfil resuelve por slug o id. */
function agentePerfilHref(a: { slug?: string | null; id?: string | null }, listingId: number): string | null {
  const key = a.slug || a.id;
  return key ? `/agentes/${key}?listing=${listingId}` : null;
}

/** Envuelve el avatar en un enlace al perfil si lo hay; si no, un div (mismo look). */
function PerfilLinkWrap({ href, nombre, className, style, children }: {
  href: string | null; nombre: string; className: string; style: React.CSSProperties; children: React.ReactNode;
}) {
  return href
    ? <a href={href} aria-label={`Ver perfil de ${nombre}`} className={`${className} transition hover:opacity-90`} style={style}>{children}</a>
    : <div className={className} style={style}>{children}</div>;
}

/** Realtor de comuna — patrocinio principal ($1k), tarjeta prominente. El de
 *  barrio (secundario) aparece discreto como un botón al lado, estilo agendar. */
function RealtorPrimaryCard({
  listingId, agente, onSchedule, onContactWa,
}: { listingId: number; agente: ApiListingAgente; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null, medio?: "wa" | "call") => void }) {
  const esComuna = agente.zona_nivel === "comuna";
  // Agente de zona patrocinada con perfil → foto y nombre llevan a /agentes/<id> con
  // el inmueble en contexto (pre-llena el form + link al inmueble en el mensaje).
  const perfilHref = agentePerfilHref(agente, listingId);
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "1px solid #0F8A4F", background: "#FFFFFF", boxShadow: "0 4px 16px rgba(29,158,117,0.12)" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <PerfilLinkWrap href={perfilHref} nombre={agente.nombre} className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full" style={{ background: "#E7F4EC", border: "2px solid #0F8A4F" }}>
          {agente.foto_url
            ? <img src={agente.foto_url} alt={agente.nombre} className="h-full w-full object-cover" />
            : <User className="h-7 w-7" style={{ color: "#0F8A4F" }} />}
        </PerfilLinkWrap>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {perfilHref
              ? <a href={perfilHref} className="min-w-0 truncate text-base font-bold hover:underline" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></a>
              : <div className="min-w-0 truncate text-base font-bold" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></div>}
            {agente.verificado && <VerificadoBadge />}
          </div>
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: "#0A5C36" }}>
            <Shield className="h-3 w-3" /> Agente de la {esComuna ? "comuna" : "zona"}
          </div>
          <AgenteSellos licencias={agente.licencias} />
        </div>
      </div>
      <div className="space-y-2 px-4 pb-4">
        <Enlace
          href={contactoDe(agente, listingId)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onContactWa(agente.zona_nivel as "barrio" | "comuna", agente.id, medioDe(agente.telefono))}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          <Phone className="h-4 w-4" /> Contactar
        </Enlace>
        <button
          onClick={() => onSchedule()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}
        >
          <Calendar className="h-4 w-4" /> Agendar visita
        </button>
      </div>
    </div>
  );
}

/** Fallback sin patrocinio: contacto genérico del equipo. */
function RealtorFallbackCard({ waUrl, onSchedule, onContactWa }: { waUrl: string; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null, medio?: "wa" | "call") => void }) {
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full" style={{ background: "#E7F4EC" }}>
          <User className="h-6 w-6" style={{ color: "#0F8A4F" }} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold" style={{ color: "#111418" }}>Equipo Medellín Social</div>
          <div className="text-[11px]" style={{ color: "#5B5F5C" }}>Contacto</div>
        </div>
      </div>
      <div className="space-y-2 px-4 pb-4">
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onContactWa()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          <Phone className="h-4 w-4" /> Contactar
        </a>
        <button
          onClick={() => onSchedule()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}
        >
          <Calendar className="h-4 w-4" /> Agendar visita
        </button>
      </div>
    </div>
  );
}

/** Agente registrado que representa el anuncio (Programa de agentes): perfil, etiquetas
 *  de estado (enlazadas a la guía) y contacto. Reemplaza a los realtors de zona. */
function RepresentanteCard({ listingId, rep, onSchedule, onContactWa }: {
  listingId: number; rep: ApiListingRepresentante; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null, medio?: "wa" | "call") => void;
}) {
  const { lang } = useLang();
  const en = lang === "en";
  const certificado = rep.tipos.includes("certified");
  // Perfil del agente con el inmueble en contexto → el form de contacto se pre-llena
  // y el mensaje trae el link directo a ESTE inmueble. Foto y nombre llevan al perfil.
  const perfilHref = `/agentes/${rep.slug || rep.id}?listing=${listingId}`;
  return (
    <div className="overflow-hidden rounded-2xl" data-testid="agente-representante" style={{ border: "1px solid #0F8A4F", background: "#FFFFFF", boxShadow: "0 4px 16px rgba(29,158,117,0.12)" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <a href={perfilHref} aria-label={`Ver perfil de ${rep.nombre}`} className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full transition hover:opacity-90" style={{ background: "#E7F4EC", border: "2px solid #0F8A4F" }}>
          {rep.foto_url ? <img src={rep.foto_url} alt={rep.nombre} className="h-full w-full object-cover" /> : <User className="h-7 w-7" style={{ color: "#0F8A4F" }} />}
        </a>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <a href={perfilHref} className="min-w-0 truncate text-base font-bold hover:underline" style={{ color: "#111418" }}><Name>{rep.nombre}</Name></a>
            {(rep.verificado || certificado) && <VerificadoBadge />}
          </div>
          {rep.agencia_nombre && <div className="truncate text-[11px]" style={{ color: "#5B5F5C" }}><Name>{rep.agencia_nombre}</Name></div>}
          <div className="text-[11px] font-semibold" style={{ color: "#0A5C36" }}>
            {certificado ? (en ? "Listed by a certified agent" : "Publicado por un agente certificado") : (en ? "Representing agent" : "Agente representante")}
          </div>
          <AgenteSellos licencias={rep.licencias} />
        </div>
      </div>
      <div className="px-4 pb-2"><AgenteTipoBadges tipos={rep.tipos} preferente={rep.preferente} size="xs" linked /></div>
      <div className="space-y-2 px-4 pb-4 pt-1">
        <Enlace href={contactoDe({ nombre: rep.nombre, telefono: rep.telefono, zona_nivel: "barrio" }, listingId)} target="_blank" rel="noopener noreferrer" onClick={() => onContactWa(undefined, undefined, medioDe(rep.telefono))}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: "#0F8A4F" }}>
          <Phone className="h-4 w-4" /> {en ? "Contact" : "Contactar"}
        </Enlace>
        <button onClick={() => onSchedule()} className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}>
          <Calendar className="h-4 w-4" /> {en ? "Schedule a visit" : "Agendar visita"}
        </button>
      </div>
    </div>
  );
}

/** Dueño directo (sin realtor): mensaje fijo (SIN X de cerrar) + contacto del dueño
 *  que capturamos al subir el listing. No participa ningún agente. */
function DirectoDuenoCard({ directo, listingId }: { directo: ApiListingDirecto; listingId: number }) {
  const wa = whatsappDe(directo.telefono, `Hola, me interesa este inmueble (ID: ${listingId}): ${window.location.origin}/map?listing=${listingId}`);
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "1px solid #E5E0D5", background: "#FFFFFF" }}>
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-2 text-sm font-bold" style={{ color: "#111418" }}>
          <Home className="h-4 w-4" style={{ color: "#5B5F5C" }} /> Directo con el dueño
        </div>
        <p className="mt-1 text-[12.5px] leading-snug" style={{ color: "#5B5F5C" }}>
          Este inmueble lo vende directamente su propietario, sin agente inmobiliario. Escríbele:
        </p>
      </div>
      <div className="space-y-2 px-4 pb-4">
        {wa && (
          <a href={wa} target="_blank" rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: "#25D366" }}>
            <Phone className="h-4 w-4" /> WhatsApp{directo.nombre ? <> · <Name>{directo.nombre}</Name></> : ""}
          </a>
        )}
        {directo.telefono && (
          <Enlace href={llamarA(directo.telefono)} className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
            style={{ border: "1px solid #E5E0D5", color: "#111418" }}>
            <Phone className="h-4 w-4" style={{ color: "#5B5F5C" }} /> {directo.telefono}
          </Enlace>
        )}
        {directo.email && (
          <a href={`mailto:${directo.email}`} className="block w-full truncate text-center text-[13px] font-medium transition hover:opacity-80" style={{ color: "#5B5F5C" }}>
            {directo.email}
          </a>
        )}
      </div>
    </div>
  );
}

/** Bloque 2 (barrio): tarjeta más pequeña, debajo de la de comuna. Contactar +
 *  Agendar (botón chico y discreto — secundario frente al de comuna). */
function RealtorSecondaryCard({ listingId, agente, onSchedule, onContactWa }: { listingId: number; agente: ApiListingAgente; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null, medio?: "wa" | "call") => void }) {
  const perfilHref = agentePerfilHref(agente, listingId);
  return (
    <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}>
      <PerfilLinkWrap href={perfilHref} nombre={agente.nombre} className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full" style={{ background: "#F3F0E8" }}>
        {agente.foto_url ? <img src={agente.foto_url} alt={agente.nombre} className="h-full w-full object-cover" /> : <User className="h-4 w-4" style={{ color: "#5B5F5C" }} />}
      </PerfilLinkWrap>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {perfilHref
            ? <a href={perfilHref} className="min-w-0 truncate text-[13px] font-semibold hover:underline" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></a>
            : <div className="min-w-0 truncate text-[13px] font-semibold" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></div>}
          {agente.verificado && <VerificadoBadge compact />}
        </div>
        <div className="text-[11px]" style={{ color: "#6E726E" }}>Agente del barrio</div>
        <AgenteSellos licencias={agente.licencias} compact />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={() => onSchedule(agente)} aria-label={`Agendar visita con ${agente.nombre}`}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition hover:bg-black/[0.04]" style={{ border: "0.5px solid #E5E0D5", color: "#5B5F5C" }}>
          <Calendar className="h-3.5 w-3.5" /> Agendar
        </button>
        <Enlace href={contactoDe(agente, listingId)} target="_blank" rel="noopener noreferrer" onClick={() => onContactWa(agente.zona_nivel as "barrio" | "comuna", agente.id, medioDe(agente.telefono))}
          className="rounded-lg px-3 py-1.5 text-[12px] font-semibold transition hover:opacity-85" style={{ border: "1px solid #0F8A4F", color: "#0A5C36" }}>
          Contactar
        </Enlace>
      </div>
    </div>
  );
}

/** Columna 2 completa. Prioridad: dueño directo → agente representante → 2 bloques de
 *  zona (comuna arriba + barrio abajo más chico) → fallback. Más el aviso "agente no
 *  registrado" en anuncios importados. */
function RealtorColumn({
  listingId, agentes, waUrl, onSchedule, onContactWa, importado = false, onAgenteInfo,
}: { listingId: number; agentes?: ApiListingAgentes | null; waUrl: string; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null, medio?: "wa" | "call") => void;
     importado?: boolean; onAgenteInfo?: () => void }) {
  // 1) Dueño directo (sin realtor) — gana sobre todo, sin X.
  if (agentes?.directo) return <DirectoDuenoCard directo={agentes.directo} listingId={listingId} />;
  // 2) Agente representante del anuncio.
  const rep = agentes?.representante ?? null;
  if (rep) return <RepresentanteCard listingId={listingId} rep={rep} onSchedule={onSchedule} onContactWa={onContactWa} />;
  // 3) Dos bloques: comuna (arriba, principal) + barrio (abajo, más chico).
  const comuna = agentes?.comuna ?? null;
  const barrio = agentes?.barrio ?? null;
  let card: React.ReactNode;
  if (!comuna && !barrio) {
    card = <RealtorFallbackCard waUrl={waUrl} onSchedule={onSchedule} onContactWa={onContactWa} />;
  } else if (comuna) {
    card = (
      <div className="space-y-2">
        <RealtorPrimaryCard listingId={listingId} agente={comuna} onSchedule={onSchedule} onContactWa={onContactWa} />
        {barrio && <RealtorSecondaryCard listingId={listingId} agente={barrio} onSchedule={onSchedule} onContactWa={onContactWa} />}
      </div>
    );
  } else {
    // Solo barrio → sube a principal.
    card = <RealtorPrimaryCard listingId={listingId} agente={barrio!} onSchedule={onSchedule} onContactWa={onContactWa} />;
  }
  // Botón "Información del agente" eliminado por pedido: el card de realtor basta.
  // Debajo: aviso para agentes — este es justo el espacio que da la zona preferente.
  return (
    <>
      {card}
      <RealtorUpsell variante="linea" publico origen="listing" style={{ textAlign: "center", marginTop: 10 }} />
    </>
  );
}

// ─── main component ────────────────────────────────────────────────────────────

type Props = {
  listingId: number | null;
  onClose: () => void;
  // Llamado una vez cuando carga el listing (deep-link ?listing=): el mapa vuela
  // al pin Y selecciona su barrio; ver map.tsx. Opcional: abrir por click ya voló.
  onLocate?: (lat: number, lng: number, barrioId: number | null) => void;
};

export function ListingDrawer({ listingId, onClose, onLocate }: Props) {
  const { formatPrice, formatSecondary, formatPricePerArea } = usePriceFormat();
  const { lang } = useLang();
  const { unit } = useUnit();
  const isMobile = useIsMobile();
  const dragControls = useDragControls();
  const navigate = useNavigate();
  const { isFav, toggle: toggleFav } = useFavoritosListings();
  const isPro = useIsPro();
  const { addListing, removeListing, isSelected: isInComparador, canAdd: canAddToComparador } = useComparadorStore();
  const closedRef = useRef(false);
  const [showAlertModal, setShowAlertModal] = useState(false);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  // Agente elegido al abrir la agenda: null = usa agenteContacto (comuna/rep). El
  // bloque de barrio lo setea para mostrar "Con <agente de barrio>". El ruteo del
  // lead lo decide el servidor por zona (comuna tiene prioridad), igual que siempre.
  const [scheduleAgente, setScheduleAgente] = useState<ApiListingAgente | null>(null);
  const [showReclamar, setShowReclamar] = useState(false);
  const [showAgenteInfo, setShowAgenteInfo] = useState(false);

  const { data: agentes } = useQuery<ApiListingAgentes>({
    queryKey: ["listing-agente", listingId],
    queryFn: () => apiFetch<ApiListingAgentes>(API_ENDPOINTS.listingAgente(listingId!)),
    enabled: listingId != null,
    staleTime: 300_000,
  });
  // Realtor para el modal de agenda: comuna (principal) o barrio si no hay comuna.
  // El agente representante del anuncio (Programa de agentes) tiene prioridad.
  const rep = agentes?.representante ?? null;
  const agenteContacto: ApiListingAgente | null = rep
    ? { nombre: rep.nombre, telefono: rep.telefono, foto_url: rep.foto_url ?? null, zona_nivel: "barrio" }
    : agentes?.comuna ?? agentes?.barrio ?? null;

  const { data: listing, isLoading } = useQuery<ApiListingDetail>({
    queryKey: ["listing-drawer", listingId],
    queryFn: () => apiFetch(API_ENDPOINTS.listing(listingId!)),
    enabled: listingId != null,
    staleTime: 60_000,
  });

  const { data: similares } = useQuery<SimilarListing[]>({
    queryKey: ["listing-similares", listingId],
    queryFn: () => apiFetch(API_ENDPOINTS.listingSimilares(listingId!)),
    enabled: listingId != null && !!listing,
    staleTime: 120_000,
  });

  // Regla de negocio: inmueble = público; inteligencia de barrio/mercado = solo realtor.
  // useIsAgente() cubre plan==='agente' Y filas aprobadas (esAgente). Ya NO se infiere
  // de buena_oferta/pct_bajo_mediana: desde #2 esos son públicos (los ve todo el mundo),
  // así que usarlos como señal de realtor abriría la sección paga a usuarios gratis.
  const isRealtor = useIsAgente();
  const isRegistered = useIsRegistered();  // nivel inversionista: rentabilidad/yields
  const isSuscriptor = useIsSuscriptor();  // = registrado (hoy no hay tier de pago): valor estimado + detalle entorno

  useEffect(() => {
    if (!listingId) return;
    closedRef.current = false;
    apiFetch(API_ENDPOINTS.listingVista(listingId), { method: "POST", body: JSON.stringify({}) }).catch(() => {});
    return () => { closedRef.current = true; };
  }, [listingId]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [onClose]);

  // Avisa coords + barrio al padre cuando el listing carga (deep-link vuela al pin y selecciona el barrio).
  useEffect(() => {
    if (listing?.lat != null && listing?.lon != null) onLocate?.(listing.lat, listing.lon, listing.barrio_id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listing?.lat, listing?.lon]);

  useEffect(() => {
    // Lock page scroll while the drawer is open at ANY breakpoint (a viewport flip while
    // open can no longer leave overflow:hidden stuck or fail to lock).
    if (listingId) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      // iOS: the map canvas under the sheet kept receiving touches (pan/zoom behind the
      // drawer). styles.css turns map pointer events off while this class is set.
      document.body.classList.add("drawer-open");
      return () => {
        document.body.style.overflow = prev;
        document.body.classList.remove("drawer-open");
      };
    }
  }, [listingId]);

  // Update meta tags while popup is open
  useEffect(() => {
    if (!listing) return;
    const prevTitle = document.title;
    const price = formatPrice(listing.precio_cop);
    const tipo  = (listing.tipo_inmueble ?? "Inmueble").replace(/_/g, " ");
    const barrio = listing.barrio_nombre ?? "Medellín";
    const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
    const en = lang === "en";
    const tipoT = en ? translateString(cap(tipo)) : cap(tipo);
    document.title = `${tipoT} ${en ? "in" : "en"} ${barrio} | ${price} | Medellín Social`;
    const metaEl = document.querySelector('meta[name="description"]');
    const prevDesc = metaEl?.getAttribute("content") ?? null;
    metaEl?.setAttribute("content", (en
      ? `${tipoT} in ${barrio} for ${price}. See photos, analysis and contact the agent.`
      : `${tipoT} en ${barrio} por ${price}. Ver fotos, análisis y contactar agente.`));
    return () => {
      document.title = prevTitle;
      if (metaEl && prevDesc) metaEl.setAttribute("content", prevDesc);
    };
  }, [listing, lang, formatPrice]);

  if (!listingId) return null;

  const tipoOp = normalizeTipoOp(listing?.tipo_operacion);
  const lat    = listing?.lat;
  const lon    = listing?.lon;

  const heroMapUrl =
    lat != null && lon != null
      ? `https://api.mapbox.com/styles/v1/mapbox/light-v11/static/pin-l+1D9E75(${lon},${lat})/${lon},${lat},15,0/560x220@2x?access_token=${MAPBOX_TOKEN}`
      : null;

  const waUrl = whatsappEquipo(
    `Hola, me interesa este inmueble en ${listing?.barrio_nombre ?? "Medellín"} por ${formatPrice(listing?.precio_cop)}. ID: ${listingId} ${window.location.origin}/map?listing=${listingId}`,
  );
  const telEquipo = `tel:+${WHATSAPP_EQUIPO}`;

  // Lead (capa 4): click a "Contactar" (WhatsApp al agente) = el realtor recibe
  // un lead. event_type='listing_contact_wa' (no _click → va a Lead, no Intención).
  const onContactWa = (zona?: "barrio" | "comuna", agentId?: string | null, medio: "wa" | "call" = "wa") => {
    track(`listing_contact_${medio}`, {
      entity_type: "listing", entity_id: listing?.url ?? undefined,
      barrio_id: listing?.barrio_id ?? undefined,
      metadata: { tipo_inmueble: listing?.tipo_inmueble ?? null, operacion: listing?.tipo_operacion ?? null },
    });
    // Conteo por agente para el reporte mensual (el servidor resuelve el agente).
    if (zona && listingId != null) {
      apiFetch(API_ENDPOINTS.listingAgenteClick(listingId), {
        method: "POST", body: JSON.stringify({ zona_nivel: zona, agent_id: agentId ?? undefined }),
      }).catch(() => {});
    }
  };

  function handleShare() {
    const url = `${window.location.origin}/map?listing=${listingId}`;
    void copyText(url).then((ok) => (ok ? toast.success("Link copiado ✅") : toast.error("No se pudo copiar el link")));
  }

  // Barra de contacto FIJA inferior en móvil (siempre visible, sin scroll): Llamar +
  // Mensaje. Mismo destino y atribución que la tarjeta del cuerpo (RealtorColumn):
  // dueño directo → representante → agente de zona (comuna→barrio) → línea central.
  const onContactCall = () => track("listing_contact_call", {
    entity_type: "listing", entity_id: listing?.url ?? undefined,
    barrio_id: listing?.barrio_id ?? undefined,
    metadata: { tipo_inmueble: listing?.tipo_inmueble ?? null, operacion: listing?.tipo_operacion ?? null },
  });
  const contacto = (() => {
    const directo = agentes?.directo ?? null;
    const zona = agentes?.comuna ?? agentes?.barrio ?? null;  // comuna tiene prioridad
    const msg = (ID: number | null | undefined) => `Hola, me interesa este inmueble (ID: ${ID}): ${window.location.origin}/map?listing=${ID}`;
    if (llamarA(directo?.telefono) && directo) {
      return {
        call: llamarA(directo.telefono),
        wa: whatsappDe(directo.telefono, msg(listingId)),
        onWa: () => onContactWa(),  // dueño: no es agente de zona, sin atribución
      };
    }
    if (rep && !directo && llamarA(rep.telefono)) {
      return {
        call: llamarA(rep.telefono),
        wa: listingId != null ? waLink({ nombre: rep.nombre, telefono: rep.telefono, zona_nivel: "barrio" }, listingId) : waUrl,
        onWa: () => onContactWa(),  // representante del anuncio: sin atribución de zona
      };
    }
    if (zona && !directo && !rep && llamarA(zona.telefono)) {
      return {
        call: llamarA(zona.telefono),
        wa: listingId != null ? waLink(zona, listingId) : waUrl,
        onWa: () => onContactWa(zona.zona_nivel as "barrio" | "comuna", zona.id),  // atribución al agente de zona (reporte mensual)
      };
    }
    return { equipo: true, call: telEquipo, wa: waUrl, onWa: () => onContactWa() };  // sin un número que sirva, atiende el equipo y el botón lo dice
  })();
  const mobileContactBar = listing ? (
    <div
      className="flex shrink-0 items-stretch gap-2.5 border-t px-4 pt-3"
      style={{ borderColor: "#E5E0D5", background: "#FFFFFF", paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
    >
      <Enlace
        href={contacto.call}
        onClick={onContactCall}
        className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-bold transition active:scale-[0.98]"
        style={{ border: "1.5px solid #0F8A4F", color: "#0A5C36", background: "#FFFFFF" }}
      >
        <Phone className="h-[18px] w-[18px]" /> {contacto.equipo ? (lang === "en" ? "Call our team" : "Llamar al equipo") : lang === "en" ? "Call agent" : "Llamar agente"}
      </Enlace>
      <Enlace
        href={contacto.wa}
        target="_blank"
        rel="noopener noreferrer"
        onClick={contacto.onWa}
        className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-bold text-white transition active:scale-[0.98]"
        style={{ background: "#0F8A4F" }}
      >
        <MessageCircle className="h-[18px] w-[18px]" /> {contacto.equipo ? (lang === "en" ? "Message our team" : "Escribir al equipo") : lang === "en" ? "Message" : "Mensaje"}
      </Enlace>
    </div>
  ) : null;

  // ─── Reusable fragments ────────────────────────────────────────────────────

  const tourSrc = toEmbedSrc(listing?.tour_url) ?? toEmbedSrc(listing?.video_url);
  const tourSection = tourSrc ? (
    <div className="space-y-2">
      <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>
        Tour 3D / Video
      </h3>
      <div className="overflow-hidden rounded-xl" style={{ border: "0.5px solid #E5E0D5", aspectRatio: "16 / 9" }}>
        <iframe
          src={tourSrc}
          title="Tour 3D"
          className="h-full w-full"
          style={{ border: 0 }}
          loading="lazy"
          referrerPolicy="no-referrer"
          allow="fullscreen; xr-spatial-tracking; gyroscope; accelerometer"
          allowFullScreen
        />
      </div>
    </div>
  ) : null;

  const esDestacado = listing?.fuente_display === "propio_pro" || listing?.fuente_display === "agente_verificado";
  // Sello de due diligence: solo aplica a publicaciones propias (modelo unificado).
  const esPropio = listing?.fuente === "propio";
  const badgesRow = listing ? (
    <div className="flex flex-wrap items-center gap-1.5">
      {esPropio && (
        listing.verificado ? (
          <span className="rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider" style={{ background: "#0A5C36", color: "#FFFFFF" }}>
            ✓ Documentos verificados
          </span>
        ) : (
          <span className="rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider" style={{ background: "#F3F0E8", color: "#8A7A64", border: "1px solid #E5E0D5" }}>
            Documentos sin verificar
          </span>
        )
      )}
      {esDestacado && (
        <span className="rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider" style={{ background: "#FCD116", color: "#111418" }}>
          ★ Destacado
        </span>
      )}
      <span
        className="rounded-md px-2.5 py-1 text-xs font-bold uppercase tracking-wider"
        style={{ background: tipoOp === "arriendo" ? "#0F8A4F" : "#CE1126", color: "#FFFFFF" }}
      >
        {tipoOp === "arriendo" ? "Arriendo" : "Venta"}
      </span>
      {listing.tipo_inmueble && (
        <span
          className="rounded-md px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider capitalize"
          style={{ background: TIPO_INMUEBLE_COLOR[listing.tipo_inmueble] ?? "#6E726E", color: "#FFFFFF" }}
        >
          {listing.tipo_inmueble.replace(/_/g, " ")}
        </span>
      )}
    </div>
  ) : null;

  // Specs inline — van a la derecha del precio (mismo nivel), estilo Zillow.
  const specsInline = listing && (listing.area_m2 != null || listing.habitaciones != null || listing.banos != null) ? (
    <div className="flex items-center gap-2 text-sm font-medium" style={{ color: "#111418" }}>
      {listing.area_m2 != null && <span className="flex items-center gap-1"><Maximize2 className="h-3.5 w-3.5 text-[#5B5F5C]" />{formatArea(listing.area_m2, unit)}</span>}
      {listing.habitaciones != null && <span className="flex items-center gap-1"><Bed className="h-3.5 w-3.5 text-[#5B5F5C]" />{listing.habitaciones === 0 ? "Studio" : `${listing.habitaciones} hab`}</span>}
      {listing.banos != null && <span className="flex items-center gap-1"><Bath className="h-3.5 w-3.5 text-[#5B5F5C]" />{listing.banos} baños</span>}
    </div>
  ) : null;

  // Tabla de datos estilo Zillow (2 columnas). Cada celda solo si hay dato.
  const precioM2Label = (v: number) => formatPricePerArea(v);
  const facts: { icon: React.ReactNode; text: string }[] = [];
  if (listing?.tipo_inmueble) facts.push({ icon: <Home className="h-4 w-4" />, text: listing.tipo_inmueble.replace(/_/g, " ") });
  if (listing?.nombre_edificio) facts.push({ icon: <Building2 className="h-4 w-4" />, text: listing.nombre_edificio });
  const antiguedadTxt = formatAntiguedad(listing?.antiguedad, lang);
  if (antiguedadTxt) facts.push({ icon: <Clock className="h-4 w-4" />, text: antiguedadTxt });
  if (listing?.tipo_operacion === "venta" && listing?.precio_m2) facts.push({ icon: <BarChart2 className="h-4 w-4" />, text: `${precioM2Label(listing.precio_m2)}` });
  if (listing?.parqueaderos != null && listing.parqueaderos > 0) facts.push({ icon: <Car className="h-4 w-4" />, text: `${listing.parqueaderos} parqueadero${listing.parqueaderos === 1 ? "" : "s"}` });
  if (listing?.estrato_real != null) facts.push({ icon: <Shield className="h-4 w-4" />, text: `Estrato ${listing.estrato_real}` });
  if (listing?.piso != null) facts.push({ icon: <Layers className="h-4 w-4" />, text: `Piso ${listing.piso}` });
  if (listing?.uso_suelo_pot) facts.push({ icon: <Map className="h-4 w-4" />, text: POT_LABEL[listing.uso_suelo_pot] ?? listing.uso_suelo_pot });
  if (listing?.estado_inmueble) facts.push({ icon: <Check className="h-4 w-4" />, text: listing.estado_inmueble.toLowerCase() });
  const factsTable = facts.length > 0 ? (
    <div className="grid grid-cols-2 overflow-hidden rounded-xl" style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}>
      {facts.map((f, i) => (
        <div
          key={i}
          className="flex items-center gap-2 px-4 py-3 text-sm capitalize"
          style={{
            color: "#111418",
            borderRight: i % 2 === 0 ? "0.5px solid #F3F0E8" : "none",
            borderBottom: i < facts.length - (facts.length % 2 === 0 ? 2 : 1) ? "0.5px solid #F3F0E8" : "none",
          }}
        >
          <span className="shrink-0 text-[#0F8A4F]">{f.icon}</span>
          <span className="font-medium">{f.text}</span>
        </div>
      ))}
    </div>
  ) : null;

  // Franja de actividad estilo Zillow ("X days on Zillow | Y views | Z saves"): números
  // grandes, arriba, bajo la dirección. Lo secundario (portales, liquidez) va en texto chico.
  const stats: { n: string; label: string }[] = [];
  if (listing?.dias_en_mercado != null && listing.dias_en_mercado >= 0)
    stats.push(listing.dias_en_mercado === 0
      ? { n: "Hoy", label: "publicado" }
      : { n: formatNumber(listing.dias_en_mercado, lang), label: listing.dias_en_mercado === 1 ? "día publicado" : "días publicado" });
  if (listing) {
    const v = listing.vistas ?? 0, g = listing.favoritos_count ?? 0;
    stats.push({ n: formatNumber(v, lang), label: v === 1 ? "vista" : "vistas" });
    stats.push({ n: formatNumber(g, lang), label: g === 1 ? "guardado" : "guardados" });
  }
  const activityParts: string[] = [];
  // #9: agrupamos duplicados cross-portal (cache.py geo+características) → n_duplicados.
  // Dato ya calculado y expuesto, antes sin pintar. Hash perceptual de fotos = diferido.
  if (listing?.n_duplicados != null && listing.n_duplicados > 1)
    activityParts.push(lang === "en" ? `seen on ${listing.n_duplicados} portals` : `visto en ${listing.n_duplicados} portales`);
  // Solo afirmamos "se vende más rápido" cuando el barrio es realmente líquido
  // (score ≥ 65, por encima del promedio); si no, no hacemos la afirmación.
  if (isRealtor && listing?.liquidez_score != null && listing.liquidez_score >= 65)
    activityParts.push(`se vende más rápido que ${Math.round(listing.liquidez_score)}% de la zona`);
  const activityLine = stats.length > 0 || activityParts.length > 0 ? (
    <div className="space-y-1.5" data-testid="listing-activity">
      {stats.length > 0 && (
        <div className="flex items-stretch rounded-xl border bg-white" style={{ borderColor: "#E5E0D5" }}>
          {stats.map((s, i) => (
            <div key={s.label} className="flex flex-1 flex-col items-center justify-center px-2 py-2.5 text-center"
                 style={i > 0 ? { borderLeft: "0.5px solid #E5E0D5" } : undefined}>
              <span className="text-lg font-bold leading-none tabular-nums" style={{ color: "#111418" }}>{s.n}</span>
              <span className="mt-1 text-[11px] leading-none" style={{ color: "#5B5F5C" }}>{s.label}</span>
            </div>
          ))}
        </div>
      )}
      {activityParts.length > 0 && (
        <div className="text-xs" style={{ color: "#5B5F5C" }}>{activityParts.join("  ·  ")}</div>
      )}
    </div>
  ) : null;

  // Plano: se pinta en analysisContent (entre entorno y valor estimado) + ancla para
  // el botón "Plano" de la galería.
  const planoPub = planoPublico(listing?.caracteristicas);
  const tienePlano = !!planoPub;
  const tour3d = readTour3D(listing?.caracteristicas);
  const planoSection = listing && tienePlano ? (
    <div id="listing-plano" style={{ scrollMarginTop: 12 }}>
      <FloorplanViewer c={listing.caracteristicas} />
      {/* Vista 3D: el API solo manda tour3d.on a las agencias con patrocinio de comuna. */}
      {tour3d && planoPub?.plan && (
        <div className="mt-5">
          <Floorplan3D
            plan={planoPub.plan}
            media={tour3d.media}
            info={{
              titulo: `${(listing.tipo_inmueble ?? "Inmueble").replace(/_/g, " ").replace(/^./, (ch) => ch.toUpperCase())}${listing.barrio_nombre ? ` · ${listing.barrio_nombre}` : ""}`,
              zona: listing.barrio_nombre ?? null,
              hab: listing.habitaciones ?? null,
              banos: listing.banos ?? null,
              area: listing.area_m2 ?? null,
              precio: listing.precio_cop ? formatPrice(listing.precio_cop) : null,
            }}
            onAgendar={() => { setScheduleAgente(null); setShowScheduleModal(true); }}
          />
        </div>
      )}
    </div>
  ) : null;
  const verPlanoButton = tienePlano ? (
    <button
      type="button"
      onClick={() => document.getElementById("listing-plano")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      className="absolute bottom-3 left-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-xs font-semibold text-[#111418] shadow-md transition hover:bg-white"
    >
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
        <rect x="1.5" y="1.5" width="13" height="13" rx="1" /><path d="M1.5 8h6M7.5 8v6.5M7.5 4.5V8M11 8h3.5" />
      </svg>
      {lang === "en" ? "Floor plan" : "Plano"}
    </button>
  ) : null;

  // Favorito arriba, junto al precio — grande y visible sin scroll (antes vivía
  // enterrado al fondo del drawer, en ctaButtons).
  const favButton = listing ? (
    <button
      onClick={() => {
        // Gate en getToken() (la MISMA fuente que usa toggleFav/la query de ids):
        // auth.get() lee el user en localStorage, que sobrevive a un clearToken()
        // por 401 → quedaba truthy sin token → el guard pasaba pero toggleFav
        // early-return silencioso = "el corazón no se deja marcar, sin aviso".
        if (!getToken()) { toast.info("Inicia sesión para guardar"); return; }
        // Intención (capa 3): guardar = señal fuerte. Solo al marcar (no al quitar).
        if (!isFav(favKey(listing))) {
          track("listing_save", {
            entity_type: "listing", entity_id: favKey(listing) ?? undefined,
            barrio_id: listing.barrio_id ?? undefined,
            metadata: { tipo_inmueble: listing.tipo_inmueble ?? null, operacion: listing.tipo_operacion ?? null },
          });
        }
        toggleFav(favKey(listing), listing.barrio_id);
      }}
      title={isFav(favKey(listing)) ? "Quitar de favoritos" : "Guardar"}
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition"
      style={{ border: "0.5px solid #E5E0D5", background: isFav(favKey(listing)) ? "#FCE8EA" : "#FFFFFF" }}
    >
      <Heart className="h-5 w-5" style={{ color: isFav(favKey(listing)) ? "#CE1126" : "#374151" }} />
    </button>
  ) : null;

  // Compartir arriba, junto al corazón (antes solo estaba enterrado abajo).
  const shareButton = listing ? (
    <button
      onClick={handleShare}
      title="Compartir"
      aria-label="Compartir"
      className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:scale-105"
      style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}
    >
      <Share2 className="h-5 w-5" style={{ color: "#5B5F5C" }} />
    </button>
  ) : null;

  // Comparar + Simular (solo realtors) — arriba, junto al corazón/compartir (igual
  // que la tarjeta del listado). Antes vivían enterrados abajo en ctaButtons.
  const realtorTopActions = listing && isRealtor ? (
    <>
      <button
        onClick={() => {
          const inComp = isInComparador(listing.id);
          if (inComp) { removeListing(listing.id); toast.success("Quitado del comparador"); }
          else if (canAddToComparador) { addListing(listing); toast.success("Agregado al comparador"); }
          else { toast.info(`Máximo ${MAX_COMPARADOR} inmuebles en el comparador`); }
        }}
        title={isInComparador(listing.id) ? "Quitar del comparador" : "Agregar a comparación"}
        aria-label={isInComparador(listing.id) ? "Quitar del comparador" : "Agregar a comparación"}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:scale-105"
        style={isInComparador(listing.id)
          ? { background: "#E7F4EC", color: "#0A5C36", border: "1px solid #0F8A4F" }
          : { border: "0.5px solid #0F8A4F", color: "#0F8A4F", background: "#FFFFFF" }}
      >
        {isInComparador(listing.id) ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
      </button>
      {listing.tipo_operacion === "venta" && (
        <button
          onClick={() => { onClose(); navigate({ to: "/simulador", search: { listing_id: listing.id } }); }}
          title="Simular esta propiedad"
          aria-label="Simular esta propiedad"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full transition hover:scale-105"
          style={{ border: "0.5px solid #0F8A4F", color: "#0A5C36", background: "#FFFFFF" }}
        >
          <BarChart2 className="h-5 w-5" />
        </button>
      )}
    </>
  ) : null;

  // Descripción — subida bajo la ubicación (antes enterrada en analysisContent).
  const descriptionBlock = listing?.descripcion ? (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-[#111418]">Descripción</h3>
      <CollapsibleDescription
        text={listing.descripcion_src_lang && listing.descripcion_src_lang !== lang && listing.descripcion_trad
          ? listing.descripcion_trad
          : cleanDescripcion(listing.descripcion)}
        fuenteUrl={listing.fuente !== "propio" ? listing.url : null}
        fuenteNombre={listing.fuente_display}
        en={lang === "en"}
      />
    </div>
  ) : null;

  // Contactar/agendar viven en la columna de realtores. ctaButtons = acciones secundarias.
  const ctaButtons = listing ? (
    <div className="space-y-2.5">
      <p className="text-[10px] leading-relaxed" style={{ color: "#9A8B76" }}>
        Información publicada por fuentes externas y propietarios. Medellín Social no
        garantiza la exactitud de precios, disponibilidad ni detalles. Verifica con el
        agente antes de decidir.
      </p>
      {/* ponytail: notificador de alertas no existe (ningún cron lee alertas_precio);
          botón escondido para no prometer avisos que nunca llegan. Flip a true cuando
          salga el cron de match + canal de envío (email/GHL). */}
      {ALERTAS_NOTIFIER_READY && isPro && listing.barrio_id && (
        <button
          onClick={() => setShowAlertModal(true)}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold transition hover:opacity-90"
          style={{ border: "0.5px solid #0F8A4F", background: "#E7F4EC", color: "#0A5C36" }}
        >
          <Bell className="h-3.5 w-3.5" />
          Alertarme cuando baje de precio
        </button>
      )}
    </div>
  ) : null;

  // Analysis sections (left col + mobile)
  const analysisContent = listing ? (
    <>
      {/* Ficha del inmueble — caracteristicas ricas (solo listings propios) */}
      <FichaCaracteristicas c={listing.caracteristicas} />

      {/* El plano va más abajo: entre el entorno y "Valor estimado" (ver planoSection). */}

      {/* Qué tiene — amenidades */}
      {listing.amenidades && listing.amenidades.length > 0 && (
        <Amenidades items={listing.amenidades} />
      )}

      {/* Descripción: ahora se pinta arriba (descriptionBlock), bajo la ubicación. */}

      {/* Historial de precio — todos los targets */}
      {(() => {
        const historia = listing.precio_historia ?? [];
        const fmtFecha = (d: Date) => formatDate(d, lang);
        const estrato = listing.estrato_real ?? null;
        const precioActual = listing.precio_cop ?? 0;

        // Umbral: solo con >3 cambios de precio propios la gráfica del inmueble tiene
        // suficientes puntos para ser útil; con ≤3 se usa la TENDENCIA DE LA ZONA (DANE,
        // modelo por estrato) — no son ventas de este inmueble, va etiquetada.
        if (historia.length <= 3) {
          const fechaListado =
            listing.dias_en_mercado != null && listing.dias_en_mercado >= 0
              ? new Date(Date.now() - listing.dias_en_mercado * 86400000)
              : listing.fecha_scraping
                ? new Date(`${listing.fecha_scraping}T00:00:00`)
                : null;
          // Tendencia DANE = valorización de VENTA: no aplica a arriendo (el canon
          // no "valoriza" igual). Solo venta con estrato válido (1-6) y precio real.
          const esVenta = normalizeTipoOp(listing.tipo_operacion) === "venta";
          const puntosZona = esVenta && estrato != null && estrato >= 1 && estrato <= 6 && precioActual > 0
            ? zonePriceTrend(precioActual, estrato)
            : null;
          const zona = puntosZona ? puntosZona.map((p) => ({ label: String(p.year), precio: p.precio })) : null;
          // El resumen sale de la misma serie que se dibuja: primer y último año de la gráfica.
          const stats = puntosZona && puntosZona.length > 1
            ? {
                acumulado: Math.round((puntosZona[puntosZona.length - 1].precio / puntosZona[0].precio - 1) * 100),
                desde: puntosZona[0].year,
                hasta: puntosZona[puntosZona.length - 1].year,
                estimados: puntosZona.filter((p) => p.estimado).map((p) => p.year),
              }
            : null;
          return (
            <div className="space-y-3">
              <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>Historial de precio</h3>
              <div className="flex items-baseline justify-between border-b pb-3" style={{ borderColor: "#E5E0D5" }}>
                <div>
                  <div className="text-[13px]" style={{ color: "#111418" }}>Publicado en venta</div>
                  {fechaListado && <div className="text-[11px]" style={{ color: "#6E726E" }}>{fmtFecha(fechaListado)}</div>}
                </div>
                <div className="text-[15px] font-semibold tabular-nums" style={{ color: "#111418" }}>
                  {formatPrice(listing.precio_cop)}
                </div>
              </div>
              <p className="text-[11px] leading-relaxed" style={{ color: "#6E726E" }}>
                {historia.length === 0
                  ? "Aún no hay cambios de precio registrados para este inmueble."
                  : "Pocos cambios registrados aún, así que te mostramos la tendencia de la zona."}
              </p>
              {zona && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-[12px] font-semibold tracking-tight" style={{ color: "#111418" }} data-i18n-skip="true">📈 Tendencia de la zona</h4>
                    {stats && (
                      <span className="text-[11px] font-semibold tabular-nums" style={{ color: "#B4462F" }}>
                        ▲ {stats.acumulado}% <span className="font-normal" style={{ color: "#8A8E8A" }}>{stats.desde}-{stats.hasta}</span>
                      </span>
                    )}
                  </div>
                  <PriceAreaChart data={zona} highlightLabel={zona[zona.length - 1].label} lang={lang} gradId="zonaFill" />
                  <p className="text-[10px] leading-relaxed" style={{ color: "#8A8E8A" }}>
                    Cómo ha valorizado la zona (DANE, estrato {estrato}), anclada al precio de hoy. No es el historial de ventas de este inmueble.
                    {stats && stats.estimados.length > 0 && (
                      <> {stats.estimados.length === 1 ? `El dato de ${stats.estimados[0]}` : `Los datos de ${stats.estimados[0]}-${stats.estimados[stats.estimados.length - 1]}`} es una estimación: DANE aún no publica esa variación y se usa el promedio de los últimos 5 años.</>
                    )}
                  </p>
                </div>
              )}
            </div>
          );
        }

        // Con historial real (≥1 cambio) → gráfica del precio del inmueble en el tiempo.
        const sorted = [...historia].sort((a, b) => a.fecha.localeCompare(b.fecha));
        const hoyLabel = lang === "en" ? "Today" : "Hoy";
        const chartData = [
          ...sorted.map((h) => ({ label: h.fecha.slice(5, 10).replace("-", "/"), precio: h.precio })),
          { label: hoyLabel, precio: precioActual },
        ];
        // % neto desde el primer precio registrado hasta hoy (resumen sobre la gráfica).
        const primerPrecio = sorted[0]?.precio ?? null;
        const netPct = primerPrecio && primerPrecio > 0 ? ((precioActual - primerPrecio) / primerPrecio) * 100 : null;
        const subeNet = (netPct ?? 0) >= 0;

        return (
          <div className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[13px] font-semibold tracking-tight" style={{ color: "#111418" }}>Historial de precio</h3>
              {netPct != null && Math.abs(netPct) >= 0.5 && (
                <span className="text-[11px] font-semibold tabular-nums" style={{ color: subeNet ? "#B4462F" : "#0F8A4F" }}>
                  {subeNet ? "▲" : "▼"} {Math.abs(netPct).toFixed(0)}% {lang === "en" ? "since listed" : "desde publicación"}
                </span>
              )}
            </div>
            <PriceAreaChart data={chartData} highlightLabel={hoyLabel} lang={lang} gradId="priceFill" />
          </div>
        );
      })()}

      {/* Entorno — Walk/Transit score + colegios cercanos (público) */}
      {listingId != null && <GettingAround listingId={listingId} barrioId={listing.barrio_id} parqueaderos={listing.parqueaderos} tipoInmueble={listing.tipo_inmueble} />}

      {/* Plano — debajo del entorno (movilidad/servicios/seguridad), sobre "Valor estimado".
          Conserva el ancla #listing-plano del botón "Plano" de la galería. */}
      {planoSection}

      {/* Valor estimado de mercado (Zestimate) — nivel REGISTRADO (suscrito=registro) */}
      {isSuscriptor && <ValorEstimado listing={listing} />}

      {/* CTA registro (solo anónimo) — bajo "Valor estimado", sobre "Ubicación".
          El entorno/historial del detalle está gated a nivel registrado gratis. */}
      {!isRegistered && (
        <a
          href="/register"
          onClick={() => { try { localStorage.setItem("registro_origen", "mls"); } catch { /* storage bloqueado */ } }}
          className="block rounded-xl p-4 text-center transition hover:opacity-95"
          style={{ background: "#E7F4EC", border: "1px solid #0F8A4F" }}
        >
          <div className="text-[14px] font-bold" style={{ color: "#0A5C36" }}>
            {lang === "en" ? "Want the full picture?" : "¿Quieres ver más para decidir mejor?"}
          </div>
          <div className="mt-1 text-[12px] leading-snug" style={{ color: "#0A5C36" }}>
            {lang === "en"
              ? "Sign up free to see neighborhood detail (safety, services, commute times) and investment returns."
              : "Regístrate gratis y mira el detalle del entorno (servicios, obras, tiempos de viaje) y la rentabilidad."}
          </div>
          <span className="mt-3 inline-flex items-center justify-center gap-1 rounded-lg px-5 py-2 text-[13px] font-bold text-white" style={{ background: "#0F8A4F" }}>
            {lang === "en" ? "Sign up free" : "Regístrate gratis"} <ChevronRight className="h-4 w-4" />
          </span>
        </a>
      )}

      {/* Temperatura del mercado (#15) — solo realtor; se auto-oculta para el resto/sin barrio */}
      {listing.barrio_id && (
        <TemperaturaMercado barrioId={listing.barrio_id} municipio={listing.municipio}
          barrio={listing.barrio_display ?? listing.barrio_nombre} tiempoVentaBarrio={listing.tiempo_estimado_venta} />
      )}

      {/* Sin bloques por modo (inversionista/arrendador): hoy esos modos no existen,
          todos ven la misma ficha. El cuadro "Si arriendas esta propiedad" se quitó
          porque sus cifras no eran reales (renta del barrio sin tamaño, ×1.35 inventado). */}

      {/* CTA único para usuarios free */}
      {!isPro && (
        <a
          href="/planes"
          className="flex w-full items-center justify-center rounded-xl py-3 text-[13px] font-semibold transition hover:opacity-90"
          style={{ background: "#111418", color: "#FFFFFF" }}
        >
          Mira el análisis completo con MLS Pro
        </a>
      )}

      {/* Mini mapa */}
      {heroMapUrl && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[#111418]">Ubicación</h3>
          <div className="overflow-hidden rounded-xl" style={{ border: "0.5px solid #E5E0D5" }}>
            <img src={heroMapUrl} alt={lang === "en" ? `Location in ${listing.barrio_nombre}` : `Ubicación en ${listing.barrio_nombre}`} className="h-40 w-full object-cover" loading="lazy" />
            <div className="flex items-center gap-1.5 px-3 py-2 text-xs text-[#5B5F5C]" style={{ borderTop: "0.5px solid #E5E0D5", background: "#FAFAFA" }}>
              <MapPin className="h-3 w-3 shrink-0" />
              {listing.barrio_nombre && <span><Name>{listing.barrio_nombre}</Name></span>}
              {listing.estrato_real != null && <span>· Estrato {listing.estrato_real}</span>}
            </div>
          </div>
        </div>
      )}
    </>
  ) : null;

  const similaresSection = similares && similares.length > 0 ? (
    <div className="space-y-3 border-t pb-6" style={{ borderColor: "#E5E0D5", paddingTop: 20 }}>
      <h3 className="text-base font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif", color: "#111418" }}>
        Propiedades similares
      </h3>
      <div className="grid grid-cols-2 gap-2.5">
        {similares.slice(0, 4).map((s) => (
          <button
            key={s.id}
            onClick={() => onClose()}
            onClickCapture={() => { window.dispatchEvent(new CustomEvent("open-listing-drawer", { detail: { id: s.id } })); }}
            className="group flex flex-col overflow-hidden rounded-xl text-left transition hover:shadow-md"
            style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}
          >
            <div className="relative h-36 overflow-hidden" style={{ background: "#F3F0E8" }}>
              {s.foto_principal ? (
                <img src={s.foto_principal} alt={s.tipo_inmueble ?? "Foto"} className="h-full w-full object-cover transition group-hover:scale-105" loading="lazy" />
              ) : (
                <div className="flex h-full w-full items-center justify-center" style={{ background: "linear-gradient(135deg, #0F8A4F 0%, #0A5C36 100%)" }}>
                  <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" style={{ width: 28, height: 28, opacity: 0.45 }}>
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
            </div>
            <div className="space-y-0.5 p-2.5">
              <div className="text-sm font-semibold" style={{ color: "#111418" }}>{formatPrice(s.precio_cop)}</div>
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "#5B5F5C" }}>
                {s.area_m2 != null && <span>{formatArea(s.area_m2, unit)}</span>}
                {s.habitaciones != null && <span>· {s.habitaciones} hab</span>}
                {s.banos != null && <span>· {s.banos} baños</span>}
              </div>
              {s.barrio_nombre && (
                <div className="flex items-center gap-1 text-[11px]" style={{ color: "#5B5F5C" }}>
                  <MapPin className="h-2.5 w-2.5 shrink-0" />
                  <Name>{s.barrio_nombre}</Name>
                </div>
              )}
              {s.dias_en_mercado != null && <div className="text-[10px]" style={{ color: "#5B5F5C" }}>{diasLabel(s.dias_en_mercado, lang) ?? `${s.dias_en_mercado}d`}</div>}
            </div>
          </button>
        ))}
      </div>
    </div>
  ) : null;

  const modalStyle = {
    "--background": "#FFFFFF",
    "--foreground": "#111418",
    "--muted-foreground": "#5B5F5C",
    "--border": "rgb(184 164 138 / 50%)",
  } as React.CSSProperties;

  const loadingSpinner = (
    <div className="flex h-40 items-center justify-center">
      <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#0F8A4F] border-t-transparent" />
    </div>
  );

  // ── Mobile: bottom sheet ────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <>
        <AnimatePresence>
          {listingId && (
            <>
              <motion.div
                key="drawer-backdrop-mobile"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-40 bg-black/40 backdrop-blur-md"
                onClick={onClose}
              />
              <motion.div
                key="listing-drawer-mobile"
                data-tour="listing-drawer"
                initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
                transition={{ type: "spring", damping: 32, stiffness: 300 }}
                drag="y"
                dragControls={dragControls}
                dragListener={false}
                dragConstraints={{ top: 0, bottom: 0 }}
                dragElastic={{ top: 0, bottom: 0.4 }}
                onDragEnd={(_, info) => { if (info.offset.y > 120 || info.velocity.y > 600) onClose(); }}
                className="fixed inset-x-0 bottom-0 z-50 flex flex-col overflow-hidden rounded-t-2xl shadow-2xl"
                style={{ height: "90dvh", background: "#FAF8F3", ...modalStyle }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  className="relative flex shrink-0 items-center justify-center py-3"
                  onPointerDown={(e) => dragControls.start(e)}
                  style={{ touchAction: "none", cursor: "grab" }}
                >
                  <div className="h-1 w-10 rounded-full bg-[#C9C4B8]" />
                  <button onClick={onClose} onPointerDown={(e) => e.stopPropagation()} aria-label="Cerrar" className="absolute right-4 grid h-7 w-7 place-items-center rounded-lg text-[#5B5F5C] transition hover:bg-[#F3F0E8]">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex-1 overflow-y-auto" style={{ overscrollBehavior: "contain" }}>
                  <div className="relative">
                    <PhotoGallery fotos={listing?.fotos} titulo={listing?.tipo_inmueble ?? undefined} />
                    {verPlanoButton}
                  </div>
                  <div className="space-y-5 px-5 py-5">
                    {isLoading && loadingSpinner}
                    {listing && (
                      <>
                        {/* Precio + badges */}
                        <div className="space-y-2">
                          <div className="flex items-start justify-between gap-3">
                            <div data-i18n-skip="true">
                              <div className="font-display text-2xl font-bold leading-tight" style={{ fontFamily: "'Fraunces', Georgia, serif", color: "#111418" }}>
                                {formatPrice(listing.precio_cop)}
                              </div>
                              {listing.precio_cop && (
                                <div className="text-xs text-[#5B5F5C]">
                                  {formatSecondary(listing.precio_cop)}
                                </div>
                              )}
                            </div>
                            <div className="flex flex-wrap items-start justify-end gap-2">
                              {badgesRow}
                              {shareButton}
                              {favButton}
                              {realtorTopActions}
                            </div>
                          </div>
                          <OriginalListingLink listing={listing} className="w-full" />
                          {(listing.barrio_nombre || listing.municipio) && (
                            <div className="flex items-center gap-1 text-xs text-[#5B5F5C]">
                              <MapPin className="h-3 w-3 shrink-0" />
                              {[
                                listing.barrio_display ?? listing.barrio_nombre,
                                listing.comuna_nombre,
                                listing.municipio_display ?? listing.municipio,
                              ].filter(Boolean).join(" · ")}
                            </div>
                          )}
                        </div>
                        {activityLine}
                        {descriptionBlock}
                        {specsInline}
                        {factsTable}
                        <div data-tour="drawer-contacto">
                        <RealtorColumn
                          listingId={listing.id}
                          agentes={agentes}
                          waUrl={waUrl}
                          onSchedule={(a) => { setScheduleAgente(a ?? null); setShowScheduleModal(true); }}
                          onContactWa={onContactWa}
                          importado={!esPropio}
                          onAgenteInfo={() => setShowAgenteInfo(true)}
                        />
                        </div>
                        {analysisContent}
                        {similaresSection}
                        {ctaButtons}
                      </>
                    )}
                  </div>
                </div>
                {mobileContactBar}
              </motion.div>
            </>
          )}
        </AnimatePresence>
        {showAlertModal && listing && <AlertModal listing={listing} onClose={() => setShowAlertModal(false)} />}
        {showScheduleModal && <ScheduleVisitModal agente={scheduleAgente ?? agenteContacto} agenteElegidoId={scheduleAgente?.id ?? null} listingId={listing?.id ?? null} listingUrl={listing?.url ?? (listing?.listing_uid ? listing.listing_uid.replace(/_ls$/, "") : null) ?? listing?.fav_key ?? null} barrioId={listing?.barrio_id ?? null} onClose={() => { setShowScheduleModal(false); setScheduleAgente(null); }} />}
        {showReclamar && listingId && <ReclamarListingModal listingId={listingId} onClose={() => setShowReclamar(false)} />}
        {showAgenteInfo && listing && (
          <AgenteNoRegistradoModal listing={listing} barrio={listing.barrio_display ?? listing.barrio_nombre}
            comuna={listing.comuna_nombre} onClose={() => setShowAgenteInfo(false)} />
        )}
      </>
    );
  }

  // ── Desktop: 2-column Zillow-style modal ────────────────────────────────────

  // Columna 2 — SOLO realtores de la zona: comuna (principal) + barrio (secundario).
  const rightColContent = listing ? (
    <div className="px-4 py-5" data-tour="drawer-contacto">
      <RealtorColumn
        listingId={listing.id}
        agentes={agentes}
        waUrl={waUrl}
        onSchedule={(a) => { setScheduleAgente(a ?? null); setShowScheduleModal(true); }}
        onContactWa={onContactWa}
        importado={!esPropio}
        onAgenteInfo={() => setShowAgenteInfo(true)}
      />
    </div>
  ) : null;

  // Left column (galería va full-width arriba, fuera de las columnas)
  const leftColContent = (
    <div>
      {isLoading && loadingSpinner}
      {listing && (
        <div className="space-y-5 px-5 py-5">
          {/* Header: precio (izq) + specs (der) al mismo nivel */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <div data-i18n-skip="true">
                <div className="font-display text-3xl font-bold leading-tight" style={{ fontFamily: "'Fraunces', Georgia, serif", color: "#111418" }}>
                  {formatPrice(listing.precio_cop)}
                </div>
                {listing.precio_cop && (
                  <div className="text-xs text-[#5B5F5C]">
                    {formatSecondary(listing.precio_cop)}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 flex-wrap items-start justify-end gap-2 pt-1.5">
                {specsInline}
                {shareButton}
                {favButton}
                {realtorTopActions}
              </div>
            </div>
            <OriginalListingLink listing={listing} className="mt-3 w-full" />
            <div className="mt-2 space-y-2">
              {badgesRow}
              {(listing.barrio_nombre || listing.municipio) && (
                <div className="flex items-center gap-1 text-sm text-[#5B5F5C]">
                  <MapPin className="h-4 w-4 shrink-0" />
                  <span className="font-medium">
                    {[
                      listing.barrio_display ?? listing.barrio_nombre,
                      listing.comuna_nombre,
                      listing.municipio_display ?? listing.municipio,
                    ].filter(Boolean).join(" · ")}
                  </span>
                </div>
              )}
            </div>
          </div>
          {activityLine}
          {descriptionBlock}
          {factsTable}
          {tourSection}
          {analysisContent}
          {similaresSection}
          {ctaButtons}
        </div>
      )}
    </div>
  );

  return (
    <>
      <AnimatePresence>
        {listingId && (
          <>
            <motion.div
              key="drawer-backdrop"
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-md"
              onClick={onClose}
            />
            <motion.div
              key="listing-drawer"
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              transformTemplate={(_, generated) => `translate(-50%, -50%) ${generated}`}
              data-tour="listing-drawer"
              className="fixed z-50 flex flex-col overflow-hidden rounded-2xl shadow-2xl"
              style={{
                top: "50%",
                left: "50%",
                width: "min(1400px, 98vw)",
                height: "90dvh",
                background: "#FAF8F3",
                border: "0.5px solid #E5E0D5",
                boxShadow: "0 25px 60px rgba(0,0,0,0.3)",
                ...modalStyle,
              } as React.CSSProperties}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header bar */}
              <div
                className="sticky top-0 z-10 flex shrink-0 items-center justify-between bg-[#FAF8F3] px-5 py-3.5"
                style={{ borderBottom: "0.5px solid #E5E0D5" }}
              >
                <span className="text-[11px] font-medium uppercase tracking-widest text-[#5B5F5C]">
                  Detalle del inmueble
                </span>
                <button
                  onClick={onClose}
                  aria-label="Cerrar"
                  className="grid h-11 w-11 place-items-center rounded-lg text-[#5B5F5C] transition hover:bg-[#F3F0E8] hover:text-[#111418]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Body: galería full-width arriba, luego 2 columnas (Zillow) */}
              <div className="flex-1 overflow-y-auto" style={{ overscrollBehavior: "contain" }}>
                <div className="relative">
                  <PhotoGallery fotos={listing?.fotos} titulo={listing?.tipo_inmueble ?? undefined} height={420} />
                  {verPlanoButton}
                </div>
                <div className="flex items-start">
                  {/* Columna 1 — información */}
                  <div className="flex-1" style={{ borderRight: "0.5px solid #E5E0D5" }}>
                    {leftColContent}
                  </div>
                  {/* Columna 2 — contacto realtor + agendar visita (sticky) */}
                  <div className="shrink-0 self-stretch" style={{ width: "28%" }}>
                    <div className="sticky top-0">{rightColContent}</div>
                  </div>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
      {showAlertModal && listing && <AlertModal listing={listing} onClose={() => setShowAlertModal(false)} />}
      {showScheduleModal && <ScheduleVisitModal agente={agenteContacto} listingId={listing?.id ?? null} listingUrl={listing?.url ?? (listing?.listing_uid ? listing.listing_uid.replace(/_ls$/, "") : null) ?? listing?.fav_key ?? null} barrioId={listing?.barrio_id ?? null} onClose={() => setShowScheduleModal(false)} />}
      {showReclamar && listingId && <ReclamarListingModal listingId={listingId} onClose={() => setShowReclamar(false)} />}
        {showAgenteInfo && listing && (
          <AgenteNoRegistradoModal listing={listing} barrio={listing.barrio_display ?? listing.barrio_nombre}
            comuna={listing.comuna_nombre} onClose={() => setShowAgenteInfo(false)} />
        )}
    </>
  );
}
