import { formatAntiguedad } from "@/lib/antiguedad";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { X, Heart, Phone, MessageCircle, ChevronRight, MapPin, Clock, Building2, Bed, Bath, Maximize2, Share2, Shield, Bell, BarChart2, Plus, Check, Home, Car, Layers, Map } from "@/lib/icons";
import { useIsPro, useIsAgente, useIsRegistered, useIsSuscriptor } from "@/components/LockedField";
import { apiFetch, getToken } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { MAPBOX_TOKEN } from "@/lib/mapboxToken";
import { zonePriceTrend, calcValorizStats } from "@/lib/valoriz";
import { useIsMobile } from "@/hooks/use-mobile";
import { favKey, useFavoritosListings } from "@/hooks/useFavoritosListings";
import { track } from "@/lib/tracking";
import { ReclamarListingModal } from "@/components/ReclamarListingModal";
import { FloorplanViewer } from "@/components/FloorplanSvg";
import { planoPublico } from "@/lib/floorplan";
import { formatNumber } from "@/lib/format";
import { AgenteNoRegistradoModal } from "@/components/AgenteNoRegistradoModal";
import { toast } from "sonner";
import { copyText } from "@/lib/clipboard";
import type { ApiListingDetail, ApiListingAgente, ApiListingAgentes, SimilarListing } from "@/lib/adapters";
import { toEmbedSrc } from "@/lib/embed";
import { PhotoGallery } from "@/components/PhotoGallery";
import { useComparadorStore, MAX_COMPARADOR } from "@/hooks/useComparadorStore";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { OriginalListingLink } from "@/components/OriginalListingLink";
import { formatDate } from "@/lib/format";
import { useLang, translateString, Name } from "@/lib/i18n";
import { useUnit, formatArea } from "@/hooks/useUnit";
import { AlertModal, Amenidades, CollapsibleDescription, FichaCaracteristicas, POT_LABEL, TIPO_INMUEBLE_COLOR, ValorEstimado, cleanDescripcion, diasLabel, normalizeTipoOp } from "./listing-drawer/FichaSecciones";
import { GettingAround, PriceAreaChart, TemperaturaMercado } from "./listing-drawer/Entorno";
import { ScheduleVisitModal } from "./listing-drawer/ScheduleVisitModal";
import { RealtorColumn, waLink } from "./listing-drawer/RealtorCards";

// #4 / To-do §1.2: el cron notificador existe (scripts/alertas_notificar.py,
// Dockerfile.cron 14:00 UTC) PERO la alerta no llega end-to-end: api/utils/email
// cae en [EMAIL STUB] (no hay SMTP_USER/PASS ni Gmail API configurado → imprime,
// no envía) y el social-cron no está redeployado. Botón OCULTO hasta que:
//   1) email transport real (SMTP_USER/PASS o Gmail OAuth) esté configurado, y
//   2) social-cron redeployado, y 3) una alerta de prueba llegue de verdad.
// Probado 2026-10-26: send_email a ADMIN_EMAIL → [EMAIL STUB], no se entregó.
const ALERTAS_NOTIFIER_READY = false;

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
    document.title = `${tipoT} ${en ? "in" : "en"} ${barrio} | ${price} — Medellín Social`;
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

  const waText = encodeURIComponent(
    `Hola, me interesa este inmueble en ${listing?.barrio_nombre ?? "Medellín"} por ${formatPrice(listing?.precio_cop)}. ID: ${listingId} ${window.location.origin}/map?listing=${listingId}`,
  );
  const waUrl = `https://wa.me/+573122502394?text=${waText}`;

  // Lead (capa 4): click a "Contactar" (WhatsApp al agente) = el realtor recibe
  // un lead. event_type='listing_contact_wa' (no _click → va a Lead, no Intención).
  const onContactWa = (zona?: "barrio" | "comuna", agentId?: string | null) => {
    track("listing_contact_wa", {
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
  const telNorm = (t?: string | null) => {
    const d = (t ?? "").replace(/\D/g, "");
    return d.startsWith("57") ? d : `57${d}`;
  };
  const onContactCall = () => track("listing_contact_call", {
    entity_type: "listing", entity_id: listing?.url ?? undefined,
    barrio_id: listing?.barrio_id ?? undefined,
    metadata: { tipo_inmueble: listing?.tipo_inmueble ?? null, operacion: listing?.tipo_operacion ?? null },
  });
  const contacto = (() => {
    const directo = agentes?.directo ?? null;
    const zona = agentes?.comuna ?? agentes?.barrio ?? null;  // comuna tiene prioridad
    const msg = (ID: number | null | undefined) => `Hola, me interesa este inmueble (ID: ${ID}).`;
    if (directo) {
      const num = telNorm(directo.telefono);
      return {
        call: directo.telefono ? `tel:${directo.telefono}` : "tel:+573122502394",
        wa: directo.telefono ? `https://wa.me/+${num}?text=${encodeURIComponent(msg(listingId))}` : waUrl,
        onWa: () => onContactWa(),  // dueño: no es agente de zona, sin atribución
      };
    }
    if (rep) {
      return {
        call: `tel:+${telNorm(rep.telefono)}`,
        wa: listingId != null ? waLink({ nombre: rep.nombre, telefono: rep.telefono, zona_nivel: "barrio" }, listingId) : waUrl,
        onWa: () => onContactWa(),  // representante del anuncio: sin atribución de zona
      };
    }
    if (zona) {
      return {
        call: `tel:+${telNorm(zona.telefono)}`,
        wa: listingId != null ? waLink(zona, listingId) : waUrl,
        onWa: () => onContactWa(zona.zona_nivel as "barrio" | "comuna", zona.id),  // atribución al agente de zona (reporte mensual)
      };
    }
    return { call: "tel:+573122502394", wa: waUrl, onWa: () => onContactWa() };
  })();
  const mobileContactBar = listing ? (
    <div
      className="flex shrink-0 items-stretch gap-2.5 border-t px-4 pt-3"
      style={{ borderColor: "#E5E0D5", background: "#FFFFFF", paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
    >
      <a
        href={contacto.call}
        onClick={onContactCall}
        className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-bold transition active:scale-[0.98]"
        style={{ border: "1.5px solid #0F8A4F", color: "#0A5C36", background: "#FFFFFF" }}
      >
        <Phone className="h-[18px] w-[18px]" /> {lang === "en" ? "Call agent" : "Llamar agente"}
      </a>
      <a
        href={contacto.wa}
        target="_blank"
        rel="noopener noreferrer"
        onClick={contacto.onWa}
        className="flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-[15px] font-bold text-white transition active:scale-[0.98]"
        style={{ background: "#0F8A4F" }}
      >
        <MessageCircle className="h-[18px] w-[18px]" /> {lang === "en" ? "Message" : "Mensaje"}
      </a>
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
  const tienePlano = !!planoPublico(listing?.caracteristicas);
  const planoSection = listing && tienePlano ? (
    <div id="listing-plano" style={{ scrollMarginTop: 12 }}>
      <FloorplanViewer c={listing.caracteristicas} />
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
        garantiza la exactitud de precios, disponibilidad ni detalles — verifica con el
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
          const zona = esVenta && estrato != null && estrato >= 1 && estrato <= 6 && precioActual > 0
            ? zonePriceTrend(precioActual, estrato).map((p) => ({ label: String(p.year), precio: p.precio }))
            : null;
          const stats = estrato != null ? calcValorizStats(estrato) : null;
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
                  : "Pocos cambios registrados aún — mostramos la tendencia de la zona."}
              </p>
              {zona && (
                <div className="space-y-1.5 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-[12px] font-semibold tracking-tight" style={{ color: "#111418" }} data-i18n-skip="true">📈 Tendencia de la zona</h4>
                    {stats && (
                      <span className="text-[11px] font-semibold tabular-nums" style={{ color: "#B4462F" }}>
                        ▲ {stats.acumulado}% <span className="font-normal" style={{ color: "#8A8E8A" }}>2015–2025</span>
                      </span>
                    )}
                  </div>
                  <PriceAreaChart data={zona} highlightLabel={zona[zona.length - 1].label} lang={lang} gradId="zonaFill" />
                  <p className="text-[10px] leading-relaxed" style={{ color: "#8A8E8A" }}>
                    Cómo ha valorizado la zona (DANE, estrato {estrato}), anclada al precio de hoy. No es el historial de ventas de este inmueble.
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
              ? "Sign up free to unlock neighborhood detail (safety, services, commute times) and investment returns."
              : "Regístrate gratis y desbloquea el detalle del entorno (servicios, obras, tiempos de viaje) y la rentabilidad."}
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
          Desbloquea el análisis completo con MLS Pro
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
