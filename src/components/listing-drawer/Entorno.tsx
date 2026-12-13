// Entorno del inmueble: cómo moverse, gráfico de precios y temperatura del mercado.
// Extraído tal cual de ListingDrawer.tsx (dic 2026, refactor mecánico).
import { AreaChart, Area, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceDot } from "recharts";
import { motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { Shield, Car, Train, Trees } from "@/lib/icons";
import { useIsAgente, useIsSuscriptor } from "@/components/LockedField";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { scaleRatio } from "@/lib/entornoScale";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { TermometroMercado } from "@/components/TermometroMercado";
import { useLang } from "@/lib/i18n";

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
export function PriceAreaChart({ data, highlightLabel, lang, gradId }: {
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

export function GettingAround({ listingId, barrioId, parqueaderos, tipoInmueble }: { listingId: number; barrioId?: number | null; parqueaderos?: number | null; tipoInmueble?: string | null }) {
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
export function TemperaturaMercado({ barrioId, municipio, barrio, tiempoVentaBarrio }: {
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
