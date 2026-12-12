import { tipoInmuebleLabel } from "@/lib/tipoInmueble";
import { Name } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bath, Bed, Building2, Calculator, Check, Heart, MapPin, Maximize2, Plus, Share2 } from "@/lib/icons";
import { useNavigate } from "@tanstack/react-router";
import { useIsAgente } from "@/components/LockedField";
import { useComparadorStore, MAX_COMPARADOR } from "@/hooks/useComparadorStore";
import { toast } from "sonner";
import { apiFetch, getToken } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { formatNumber, M2_PER_FT2 } from "@/lib/format";
import type { ApiListing, ApiListingDetail } from "@/lib/adapters";
import { useIsMobile } from "@/hooks/use-mobile";
import { useFavoritosListings, favKey } from "@/hooks/useFavoritosListings";
import { PopupGallery } from "./PopupGallery";
import { FloorplanSvg, FLOORPLAN_ESTIMATE_NOTE } from "@/components/FloorplanSvg";
import { planoPublico } from "@/lib/floorplan";

const POPUP_WIDTH = 300;


/** Pin data comes ALL CAPS (barrio_nombre "ALEJANDRIA") — sentence-case it while
 *  the detail (which has *_display already cased) loads. */
function titleCase(s?: string | null): string | null {
  if (!s) return null;
  return s.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

type Props = {
  listing: ApiListing; // pin data — instant header, never blank
  onClose: () => void;
  onViewMore: (id: number) => void;
  /** Split-view: el mapa ocupa el 60% derecho → el popup se limita a esa región. */
  splitLayout?: boolean;
  /** Coords de pantalla del pin clickeado → el popup se ancla arriba/abajo de él. */
  anchorX?: number;
  anchorY?: number;
};

export function ListingPopup({ listing, onClose, onViewMore, splitLayout = false, anchorX, anchorY }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Guard de galería: distingue tap (abre detalle) de swipe/flecha (solo navega).
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const wasDrag = useRef(false);
  // Móvil: deslizar el sheet hacia abajo lo cierra (antes la "rayita" prometía
  // arrastre pero el gesto movía la página de fondo).
  const scrollBodyRef = useRef<HTMLDivElement>(null);
  const [sheetY, setSheetY] = useState(0);
  const [sheetDragging, setSheetDragging] = useState(false);
  const suppressClick = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const { formatPrice, formatSecondary, formatPricePerArea, unit, lang } = usePriceFormat();
  const { isFav, toggle } = useFavoritosListings();
  const favK = favKey(listing);
  const isRealtor = useIsAgente();
  const navigate = useNavigate();
  const { addListing, removeListing, isSelected, canAdd } = useComparadorStore();
  const enComparador = isSelected(listing.id);

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/map?listing=${listing.id}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: "Medellín Social", url: shareUrl });
      } else {
        await navigator.clipboard.writeText(shareUrl);
        toast.success(lang === "en" ? "Link copied" : "Link copiado");
      }
    } catch { /* el usuario canceló el share nativo */ }
  };

  const handleFav = () => {
    if (!getToken()) { toast.info(lang === "en" ? "Sign in to save" : "Inicia sesión para guardar"); return; }
    toggle(favK, listing.barrio_id);
  };

  // Same queryKey as ListingDrawer → shared cache; opening the drawer after is free.
  const { data: detail, isLoading } = useQuery<ApiListingDetail>({
    queryKey: ["listing-drawer", listing.id],
    queryFn: () => apiFetch(API_ENDPOINTS.listing(listing.id)),
    staleTime: 60_000,
  });

  // Popup = solo datos del inmueble (igual para todos). La inteligencia de
  // mercado/barrio del realtor vive en el dashboard, no aquí.

  // Esc closes; focus moves into the popup and returns to the trigger on unmount.
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    containerRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab") return;
      // ponytail: minimal focus trap — cycle within the popup's focusables
      const nodes = containerRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);

  // Desktop: tarjeta flotante centrada sobre el mapa visible. Móvil: bottom
  // sheet anclado abajo (más intuitivo, refiere claro al pin tocado).
  const isMobile = useIsMobile();

  // Swipe-down-to-close (solo móvil). Listeners nativos con passive:false para
  // poder preventDefault → el gesto ya no arrastra la página/mapa de fondo.
  // Horizontal = galería (no se toca). Vertical hacia abajo arrastra el sheet salvo
  // que el cuerpo tenga scroll y no esté arriba del todo (ahí scrollea normal).
  useEffect(() => {
    const el = containerRef.current;
    if (!isMobile || !el) return;
    let start: { x: number; y: number; t: number; inBody: boolean } | null = null;
    let axis: "x" | "y" | null = null;
    let dragging = false;
    let dy = 0;
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { start = null; return; }
      const t = e.touches[0];
      const body = scrollBodyRef.current;
      start = { x: t.clientX, y: t.clientY, t: performance.now(), inBody: !!body && body.contains(e.target as Node) };
      axis = null; dragging = false; dy = 0;
      suppressClick.current = false; // un arrastre previo sin click no debe tragarse este tap
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      dy = t.clientY - start.y;
      if (!axis) {
        if (Math.hypot(dx, dy) < 8) return;
        axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
      }
      if (axis !== "y") return;
      const body = scrollBodyRef.current;
      const bodyScrollable = !!body && body.scrollHeight > body.clientHeight + 1;
      if (start.inBody && bodyScrollable && !dragging) {
        // Cuerpo con scroll: solo arrastra el sheet si está arriba y el gesto es hacia abajo.
        if (dy <= 0 || body!.scrollTop > 0) return;
      }
      e.preventDefault(); // nunca mover la página de fondo
      if (!dragging) { dragging = true; setSheetDragging(true); }
      setSheetY(Math.max(0, dy));
    };
    const onEnd = () => {
      if (!start) return;
      const v = dy / Math.max(1, performance.now() - start.t); // px/ms
      if (dragging) {
        suppressClick.current = true;
        setSheetDragging(false);
        if (dy > 90 || (dy > 30 && v > 0.5)) {
          setSheetY(window.innerHeight);
          window.setTimeout(() => onCloseRef.current(), 180);
        } else {
          setSheetY(0);
        }
      }
      start = null; axis = null; dragging = false;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [isMobile]);

  // Split: el mapa es el 60% derecho, desde (header + filterbar 48px) hasta abajo.
  // El popup se centra arriba de ESA región y acota su alto → nunca sale del mapa.
  const headerH = (typeof window !== "undefined"
    ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--map-header-h")) : 0) || 53;
  const mapTop = headerH + 48;
  let posStyle: React.CSSProperties;
  if (isMobile) {
    // never taller than the space under the header + filter row (short / landscape
    // phones put the sheet's top over the header after a fly-to)
    posStyle = { left: 8, right: 8, bottom: 12, width: "auto", maxHeight: "min(72dvh, calc(100dvh - var(--map-header-h, 53px) - 80px))" };
  } else if (splitLayout) {
    const mapLeft = window.innerWidth * 0.45;
    const mapW = window.innerWidth * 0.55;
    const w = Math.min(320, mapW - 24);
    const pad = 10, gap = 14;
    // Horizontal: centrado en el pin, acotado a la región del mapa.
    const ax = anchorX ?? mapLeft + mapW / 2;
    const left = Math.max(mapLeft + 8, Math.min(ax - w / 2, window.innerWidth - 8 - w));
    // Vertical estilo Zillow: SIEMPRE debajo del pin; solo arriba si abajo no cabe.
    // anchorY=0 (click sintético del tour desde la lista) o un pin arriba del mapa
    // empujaría el popup sobre los filtros → ánclalo dentro de la región del mapa.
    const ay = anchorY && anchorY >= mapTop ? anchorY : mapTop + 12;
    const spaceBelow = window.innerHeight - ay - gap - pad;
    const spaceAbove = ay - mapTop - gap - pad;
    const below = spaceBelow >= 260 || spaceBelow >= spaceAbove;
    posStyle = below
      ? { left, top: ay + gap, width: w, maxHeight: `${Math.max(160, spaceBelow)}px` }
      : { left, bottom: window.innerHeight - ay + gap, width: w, maxHeight: `${Math.max(160, spaceAbove)}px` };
  } else {
    const width = Math.min(POPUP_WIDTH, window.innerWidth - 24);
    const left = Math.max(12, (window.innerWidth - 380 - width) / 2);
    posStyle = { left, top: 72, width, maxHeight: "calc(100dvh - 120px)" };
  }

  // Header fields: prefer detail (proper *_display casing), fall back to pin.
  const d = detail;
  const tipoOp = d?.tipo_operacion ?? listing.tipo_operacion;
  const precioCop = d?.precio_cop ?? listing.precio_cop;
  const habitaciones = d?.habitaciones ?? listing.habitaciones;
  const banos = d?.banos ?? listing.banos;
  const areaM2 = d?.area_m2 ?? listing.area_m2;
  const precioM2 = d?.precio_m2 ?? listing.precio_m2;
  const barrio = d?.barrio_display ?? titleCase(listing.barrio_nombre);
  const municipio = d?.municipio_display ?? titleCase(listing.municipio);
  const ubicacion = [barrio, municipio].filter(Boolean).join(", ");
  const tipoInmueble = titleCase(d?.tipo_inmueble ?? listing.tipo_inmueble);
  const planoPub = planoPublico(d?.caracteristicas); // solo si el realtor marcó "Mostrar"
  const plano = planoPub?.plan;

  // Proyecto con precio variable → "Desde $X" (rango de cluster)
  const desdePrecio =
    d?.precio_variable && d?.precio_min_cluster && d.precio_min_cluster > 0 &&
    d.precio_min_cluster !== d.precio_max_cluster
      ? d.precio_min_cluster
      : null;

  return (
    <>
      {/* Backdrop — atenuado en móvil (señala el sheet), transparente en desktop.
          En split cubre SOLO la región del mapa (derecha) → la lista de la izquierda
          queda navegable con el popup abierto; click en el mapa lo cierra. */}
      <div
        className={`fixed z-40 ${isMobile ? "bg-black/30" : ""}`}
        onClick={onClose}
        style={splitLayout && !isMobile
          ? { left: "45%", right: 0, top: "calc(var(--map-header-h, 53px) + var(--filter-bar-h, 48px))", bottom: 0 }
          : { inset: 0, ...(isMobile ? { touchAction: "none", opacity: 1 - Math.min(1, sheetY / 300) } : {}) }}
      />

      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={lang === "en" ? `Listing details in ${ubicacion || "the map"}` : `Detalle de listing en ${ubicacion || "el mapa"}`}
        tabIndex={-1}
        data-tour="listing-popup"
        className="fixed z-50 flex cursor-pointer flex-col overflow-hidden outline-none rounded-2xl"
        style={{
          ...posStyle,
          background: "#FAF8F3",
          border: "0.5px solid #E5E0D5",
          boxShadow: "0 2px 6px rgba(26,18,8,0.10), 0 24px 48px -20px rgba(26,18,8,0.45)",
          ...(isMobile ? {
            transform: `translateY(${sheetY}px)`,
            transition: sheetDragging ? "none" : "transform 180ms ease-out",
          } : {}),
        }}
        // Un click en el popup abre el detalle completo (share/fav/cerrar hacen stopPropagation).
        // Tras un arrastre del sheet no se abre el detalle.
        onClick={(e) => {
          e.stopPropagation();
          if (suppressClick.current) { suppressClick.current = false; return; }
          onViewMore(listing.id);
        }}
      >
        {isMobile && (
          <div className="flex shrink-0 justify-center pt-2.5 pb-1.5" style={{ touchAction: "none", cursor: "grab" }}>
            <div className="h-1 w-10 rounded-full" style={{ background: "#C9C4B8" }} />
          </div>
        )}
        {/* 1. Gallery — pin photo instantly, fotos[] from the detail when loaded.
            Guard: tap en la imagen SÍ abre el detalle (burbujea al container); pero un
            swipe (arrastre) o un click en una flecha/control NO abre, solo navega. */}
        <div
          className="relative shrink-0"
          onPointerDown={(e) => { dragStart.current = { x: e.clientX, y: e.clientY }; wasDrag.current = false; }}
          onPointerMove={(e) => {
            const s = dragStart.current;
            if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) wasDrag.current = true;
          }}
          onClick={(e) => {
            // swipe o control (flecha/compartir/guardar) → no abrir detalle
            if (wasDrag.current || (e.target as HTMLElement).closest("button")) e.stopPropagation();
            wasDrag.current = false;
            // tap en la imagen → deja burbujear al onClick del container (abre detalle)
          }}
        >
          <PopupGallery
            fotos={d?.fotos}
            fallbackFoto={listing.foto_principal}
            loading={isLoading}
            alt={lang === "en"
              ? `${tipoInmuebleLabel(d?.tipo_inmueble ?? listing.tipo_inmueble, "en")} in ${ubicacion || "Medellín"}`
              : `${tipoInmueble ?? "Inmueble"} en ${ubicacion || "Medellín"}`}
          />
          {/* Acciones arriba: compartir + guardar (corazón) + cerrar. Círculos
              blancos/oscuros sobre la foto → contraste claro (antes el corazón se
              perdía). Compartir arriba para que se entienda y sea fácil. */}
          <div className="absolute right-2 top-2 z-10 flex items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleShare(); }}
              aria-label={lang === "en" ? "Share" : "Compartir"}
              title={lang === "en" ? "Share" : "Compartir"}
              className="grid h-8 w-8 place-items-center rounded-full bg-white/95 text-[#111418] shadow-md transition hover:bg-white hover:scale-105"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleFav(); }}
              aria-label={isFav(favK) ? "Quitar de guardados" : "Guardar"}
              title={isFav(favK) ? (lang === "en" ? "Remove from saved" : "Quitar de guardados") : (lang === "en" ? "Save" : "Guardar")}
              className="grid h-8 w-8 place-items-center rounded-full bg-white/95 shadow-md transition hover:bg-white hover:scale-105"
            >
              <Heart className="h-4 w-4" style={{ color: isFav(favK) ? "#CE1126" : "#374151" }} />
            </button>
          </div>
          {tipoOp && (
            <span
              className="absolute left-2 top-2 z-10 rounded px-2 py-0.5 text-[10px] font-bold"
              style={{
                background: tipoOp === "arriendo" ? "#E7F4EC" : "#FCE8EA",
                color: tipoOp === "arriendo" ? "#0F8A4F" : "#CE1126",
              }}
            >
              {tipoOp === "arriendo" ? "Arriendo" : "Venta"}
            </span>
          )}
          {/* Sello de verificación — solo publicaciones propias (modelo unificado). */}
          {listing.fuente === "propio" && (
            <span
              className="absolute left-2 top-9 z-10 rounded px-2 py-0.5 text-[10px] font-bold"
              style={
                listing.verificado
                  ? { background: "#0A5C36", color: "#FFFFFF" }
                  : { background: "rgba(0,0,0,0.55)", color: "#FFFFFF" }
              }
            >
              {listing.verificado ? "✓ Documentos verificados" : "Documentos sin verificar"}
            </span>
          )}
        </div>

        {/* Scrollable body */}
        <div ref={scrollBodyRef} className="min-h-0 space-y-3 overflow-y-auto p-3" style={{ overscrollBehavior: "contain" }}>
          {/* 2. Price */}
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-xl font-bold leading-tight" style={{ color: "#111418" }}>
                {desdePrecio ? `${lang === "en" ? "From" : "Desde"} ${formatPrice(desdePrecio)}` : formatPrice(precioCop)}
              </span>
              {!desdePrecio && formatSecondary(precioCop) && (
                <span className="text-[11px]" style={{ color: "#6E726E" }}>
                  {formatSecondary(precioCop)}
                </span>
              )}
            </div>

            {/* 3. Specs — each hidden individually when missing */}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: "#5B5F5C" }}>
              {habitaciones != null && (
                <span className="flex items-center gap-1"><Bed className="h-3.5 w-3.5 shrink-0" />{habitaciones} hab</span>
              )}
              {banos != null && (
                <span className="flex items-center gap-1"><Bath className="h-3.5 w-3.5 shrink-0" />{Math.round(banos)} baños</span>
              )}
              {areaM2 != null && (
                <span className="flex items-center gap-1"><Maximize2 className="h-3.5 w-3.5 shrink-0" />{unit === "sqft" ? `${formatNumber(Math.round(areaM2 * M2_PER_FT2), lang)} ft²` : `${formatNumber(Math.round(areaM2), lang)} m²`}</span>
              )}
              {precioM2 != null && precioM2 > 0 && (
                <span>{formatPricePerArea(precioM2)}</span>
              )}
            </div>

            {/* 4. Location — never direccion_raw (corrupt text from the scraper) */}
            {ubicacion && (
              <div className="mt-1.5 flex items-center gap-1 text-[11px]" style={{ color: "#6E726E" }}>
                <MapPin className="h-3 w-3 shrink-0" />{ubicacion}
              </div>
            )}
            {d?.nombre_edificio && (
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium" style={{ color: "#5B5F5C" }}>
                <Building2 className="h-3 w-3 shrink-0" /><Name>{d.nombre_edificio}</Name>
              </div>
            )}

            {/* Actividad: días publicado · vistas · guardados (mismos datos que el drawer).
                Vistas/guardados llegan con el detalle; los días salen del pin mientras carga. */}
            {(() => {
              const dias = d?.dias_en_mercado ?? listing.dias_en_mercado;
              const parts: string[] = [];
              if (dias != null && dias >= 0)
                parts.push(dias === 0 ? (lang === "en" ? "Listed today" : "Publicado hoy")
                  : lang === "en" ? `${dias} ${dias === 1 ? "day" : "days"} listed` : `${dias} ${dias === 1 ? "día" : "días"} publicado`);
              if (d) {
                const v = d.vistas ?? 0, g = d.favoritos_count ?? 0;
                parts.push(lang === "en" ? `${formatNumber(v, lang)} ${v === 1 ? "view" : "views"}` : `${formatNumber(v, lang)} ${v === 1 ? "vista" : "vistas"}`);
                parts.push(lang === "en" ? `${formatNumber(g, lang)} ${g === 1 ? "save" : "saves"}` : `${formatNumber(g, lang)} ${g === 1 ? "guardado" : "guardados"}`);
              }
              return parts.length > 0 ? (
                <div className="mt-1.5 text-[11px]" style={{ color: "#6E726E" }} data-testid="popup-actividad">
                  {parts.join("  ·  ")}
                </div>
              ) : null;
            })()}
          </div>

          {/* 5. Plano — primer piso en miniatura (el detalle trae todos los pisos y "Ampliar").
              Si es estimado (auto) lo decimos claro: no es el plano real ni está comprobado. */}
          {planoPub?.foto && (
            <div className="rounded-xl border bg-white p-2" style={{ borderColor: "#E6E6E6" }}>
              <div className="mb-1 text-[11px] font-semibold" style={{ color: "#1F1F1F" }}>{lang === "en" ? "Floor plan" : "Plano"}</div>
              <img src={planoPub.foto} alt={lang === "en" ? "Floor plan" : "Plano"} loading="lazy" className="mx-auto block max-h-64 max-w-full object-contain" />
            </div>
          )}
          {plano && (
            <div className="rounded-xl border bg-white p-2" style={{ borderColor: "#E6E6E6" }}>
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold" style={{ color: "#1F1F1F" }}>
                  {lang === "en" ? "Floor plan" : "Plano"}
                  {plano.levels.length > 1 && (
                    <span className="font-normal" style={{ color: "#8A8A8A" }}>
                      {" · "}{plano.levels[0].n}{lang === "en" ? ` (+${plano.levels.length - 1} more)` : ` (+${plano.levels.length - 1} más)`}
                    </span>
                  )}
                </span>
                {plano.auto && (
                  <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: "#FFF3D6", color: "#7A5A00" }}>
                    {lang === "en" ? "Estimate" : "Estimado"}
                  </span>
                )}
              </div>
              {/* El aviso va ANTES del dibujo: en móvil el plano empuja lo de abajo fuera de vista. */}
              {plano.auto && (
                <p className="mb-1.5 rounded-md px-2 py-1.5 text-[10.5px] leading-snug" style={{ background: "#FFF8E6", color: "#7A5A00" }}>
                  {FLOORPLAN_ESTIMATE_NOTE[lang === "en" ? "en" : "es"]}
                </p>
              )}
              <FloorplanSvg plan={{ ...plano, levels: [plano.levels[0]] }} />
            </div>
          )}

          {/* Características, engagement, amenidades, descripción y atribución viven
              en Popup2 (drawer). Popup1 = resumen mínimo: precio + specs + ubicación.
              El CTA se eliminó: un click en todo el popup abre el detalle (drawer). */}
        </div>

        {/* Realtor: Comparar + Simular desde el PRIMER popup (antes había que abrir la
            ficha completa). Pie fijo → siempre visible aunque el cuerpo scrollee. Los
            botones no abren el detalle (stopPropagation). */}
        {isRealtor && (
          <div className="flex shrink-0 gap-2 border-t p-2.5" style={{ borderColor: "#E5E0D5", background: "#FFFFFF", paddingBottom: isMobile ? "calc(10px + env(safe-area-inset-bottom))" : undefined }}
            onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              data-testid="popup-comparar"
              onClick={(e) => {
                e.stopPropagation();
                if (enComparador) { removeListing(listing.id); toast.success(lang === "en" ? "Removed from comparison" : "Quitado del comparador"); }
                else if (canAdd) { addListing(listing); toast.success(lang === "en" ? "Added to comparison" : "Agregado al comparador"); }
                else toast.info(`Máximo ${MAX_COMPARADOR} inmuebles en el comparador`);
              }}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-bold transition active:scale-[0.98]"
              style={enComparador
                ? { background: "#E7F4EC", color: "#0A5C36", border: "1px solid #0F8A4F" }
                : { background: "#0F8A4F", color: "#FFFFFF" }}
            >
              {enComparador ? <><Check className="h-4 w-4" /> En comparación</> : <><Plus className="h-4 w-4" /> Comparar</>}
            </button>
            <button
              type="button"
              data-testid="popup-simular"
              onClick={(e) => {
                e.stopPropagation();
                navigate({ to: "/simulador", search: { barrio: listing.barrio_id ?? undefined, precio: precioCop ?? undefined } as never });
              }}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl text-[13.5px] font-bold transition active:scale-[0.98]"
              style={{ background: "#FFFFFF", color: "#0A5C36", border: "1px solid #0F8A4F" }}
            >
              <Calculator className="h-4 w-4" /> Simular
            </button>
          </div>
        )}
      </div>
    </>
  );
}
