// Ficha del inmueble: helpers, descripción, características, amenidades, valor estimado y alerta.
// Extraído tal cual de ListingDrawer.tsx (dic 2026, refactor mecánico).
import { useEffect, useState } from "react";
import { X, Phone, ChevronDown, ChevronUp, Building2, Bell, BellRing, Check, Home, Car, Waves, Elevator, Dumbbell, Camera, Train, Trees, WashingMachine, Users, Wind, Utensils, Lock, Baby, GraduationCap, ShoppingBag, Binoculars, Flame, Package, BookOpen, Drop, Road, Sun, Star } from "@/lib/icons";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { formatCOP } from "@/lib/format";
import { toast } from "sonner";
import type { ApiListingDetail, ListingCaracteristicas } from "@/lib/adapters";

// ─── helpers ──────────────────────────────────────────────────────────────────

export const TIPO_INMUEBLE_COLOR: Record<string, string> = {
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

export function diasLabel(dias: number | null | undefined, lang: string): string | null {
  if (dias == null || dias < 0) return null;
  const en = lang === "en";
  if (dias === 0) return en ? "Posted today" : "Publicado hoy";
  if (dias === 1) return en ? "1 day ago" : "Hace 1 día";
  if (dias < 7) return en ? `${dias} days ago` : `Hace ${dias} días`;
  if (dias < 30) { const w = Math.floor(dias / 7); return en ? `${w} wk ago` : `Hace ${w} sem.`; }
  if (dias < 365) { const m = Math.floor(dias / 30); return en ? `${m} mo ago` : `Hace ${m} mes${m > 1 ? "es" : ""}`; }
  const y = Math.floor(dias / 365); return en ? `${y}+ yr ago` : `Hace +${y} año${y > 1 ? "s" : ""}`;
}

export function normalizeTipoOp(val: string | null | undefined): "arriendo" | "venta" {
  if (!val) return "venta";
  const v = val.toLowerCase();
  if (v.includes("arriend") || v === "rent" || v === "rental" || v === "long-term rental") return "arriendo";
  return "venta";
}

/** Limpia descripciones del scraper: mojibake, símbolos sueltos, espaciado.
 *  Espejo de clean() en scripts/traductor.py — cambiar los dos a la vez. */
export function cleanDescripcion(text: string): string {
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

export function CollapsibleDescription({ text, fuenteUrl, fuenteNombre, en }: { text: string; fuenteUrl?: string | null; fuenteNombre?: string | null; en?: boolean }) {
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

export const POT_LABEL: Record<string, string> = {
  "Áreas de baja mixtura":              "Zona residencial tranquila",
  "Áreas y corredores de media mixtura":"Zona mixta (residencial + comercio)",
  "Áreas y corredores de alta mixtura": "Zona activa (comercio, oficinas, restaurantes)",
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

export function FichaCaracteristicas({ c }: { c?: ListingCaracteristicas | null }) {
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

export function Amenidades({ items }: { items: string[] }) {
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

export function ValorEstimado({ listing }: { listing: ApiListingDetail }) {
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
            <div className="mt-1 text-[20px] font-bold leading-none tabular-nums" style={{ color: "#0F8A4F" }}>{formatCOP(rangoMin!)} – {formatCOP(rangoMax!)}</div>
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
              tip={`Estimado con el catastro de Medellín: ${listing.avaluo_n_predios ?? "cientos de"} ${tipologia} de la comuna con tamaño parecido, ajustado por la ubicación del barrio${listing.avaluo_catastral_p25 && listing.avaluo_catastral_p75 ? ` (rango típico ${formatCOP(listing.avaluo_catastral_p25)} – ${formatCOP(listing.avaluo_catastral_p75)})` : ""}. Es la base del predial y suele ser menor al precio de mercado${valor ? ` — aquí cerca del ${Math.round((avaluo / valor) * 100)}% del valor estimado` : ""}. El oficial sale en la factura del predial.`} />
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

export function AlertModal({ listing, onClose }: { listing: ApiListingDetail; onClose: () => void }) {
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
