import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "@/lib/icons";
import { SCORE_PALETTES } from "@/config/mapColors";
import { useTourTooltipStyle } from "@/lib/tourTooltipPosition";

const LS_KEY = "map_tour_seen";
const PAD = 8; // spotlight ring padding around target rect
const FIND_TIMEOUT_MS = 2500;

type TourStep = {
  title: string;
  body: string;
  selector?: string; // CSS selector for the real element to spotlight — best-effort
  autoClickSelector?: string | string[]; // clicked once when found (in order), to drive the app into the state `selector` spotlights
  icon?: string;      // shown when there's no live target to point at
  onEnter?: () => void;
  mobileOnly?: boolean; // step only makes sense with the mobile map/list toggle
  // Paso INTERACTIVO (mismo patrón que SpotlightTour.tocar): el usuario toca `selector`
  // para seguir; sin «Siguiente» y los toques fuera se ignoran. Si el objetivo no
  // aparece, vuelve «Siguiente».
  tocar?: string;
  // Paso "HAZLO TÚ": no bloquea toques; el tour avanza solo cuando listo() da true
  // (p. ej. la leyenda quedó abierta). `tocar` es la instrucción.
  listo?: () => boolean;
};

const palette = SCORE_PALETTES.urbi;

// Varios anchors data-tour se renderizan 2× (desktop/compacto, uno con display:none)
// → querySelector devolvería el oculto (rect 0×0) y el spotlight apuntaría a la nada.
// Toma el primero con tamaño real; si ninguno, cae al primer match.
function findVisible(selector: string): HTMLElement | null {
  const els = document.querySelectorAll<HTMLElement>(selector);
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return els[0] ?? null;
}

type Props = {
  isMobile: boolean;
  dataReady: boolean;
  activeComunaName: string | null;
  onSelectLaureles: () => void;
  onShowMobileList: () => void;
  onShowMobileMap: () => void;
  onDemoZoom: () => void;
  onZoomToBarrio: () => void;
  onCloseListingDetail: () => void;
  onBackToComunas: () => void;
  onFlushBackToComunas: () => void;
};

export function MapTourModal({ isMobile, dataReady, activeComunaName, onSelectLaureles, onShowMobileList, onShowMobileMap, onDemoZoom, onZoomToBarrio, onCloseListingDetail, onBackToComunas, onFlushBackToComunas }: Props) {
  const [step, setStep] = useState(0);
  const [show, setShow] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);

  const ALL_STEPS: TourStep[] = [
    {
      title: "Así funciona el mapa",
      body: "Un recorrido rápido por cada parte del mapa. En los pasos con 👆 tocas tú la parte iluminada para seguir.",
      icon: "🗺️",
    },
    {
      title: "Comunas y barrios",
      body: "Mira: puedes hacer zoom en cualquier parte del mapa para ver el detalle por barrio, y alejarlo para volver a la vista general por comunas.",
      onEnter: onDemoZoom,
    },
    {
      title: "Elige una zona",
      body: `Seleccionamos ${activeComunaName ?? "una comuna"} como ejemplo. Puedes hacer click en cualquier comuna del mapa para explorarla.`,
      onEnter: onSelectLaureles,
    },
    {
      // Paso LIBRE (sin `tocar`): el menú tiene dos elecciones (Comprar/Arrendar y
      // Residencial/Comercial), así que se deja usar con calma y se sigue con «Siguiente».
      title: "Comprar o arrendar",
      body: "Lo primero: toca este botón y elige si buscas para comprar o para arrendar, y si es residencial (vivienda) o comercial (locales, oficinas, bodegas). El mapa y la lista cambian según lo que elijas. Cuando termines, toca «Siguiente».",
      selector: '[data-tour="tabs-comprar-arrendar"]',
    },
    {
      title: "Filtra tu búsqueda",
      body: "Afina por precio, habitaciones, tipo de inmueble, estrato y más. Si no quieres ver los destacados, también los puedes ocultar.",
      selector: '[data-tour="filters"]',
    },
    {
      title: "Inmuebles en el mapa",
      body: "Aquí aparecen los inmuebles según tus filtros. Los dorados son destacados por su agente inmobiliario.",
      selector: '[data-tour="map-canvas"]',
    },
    {
      title: "Ver la lista",
      body: "También puedes ver los mismos inmuebles en una lista.",
      selector: '[data-tour="mobile-toggle-view"]',
      tocar: "Toca «Lista»",
      // Por si se vuelve aquí desde el paso siguiente, que ya la dejó en modo lista.
      onEnter: onShowMobileMap,
      mobileOnly: true,
    },
    {
      title: "Lista de inmuebles",
      body: isMobile
        ? "Aquí ves todos los inmuebles disponibles. Se filtran igual que en el mapa."
        : "En esta lista ves todos los inmuebles disponibles — también se filtra igual que el mapa.",
      selector: '[data-tour="listing-panel"]',
      onEnter: () => { if (isMobile) onShowMobileList(); },
    },
    {
      title: "Guarda los que te gusten",
      body: "Con el corazón guardas un inmueble en tus favoritos para volver a verlo. Te avisamos si baja de precio o se vende.",
      selector: '[data-tour="card-guardar"]',
      onEnter: () => { if (isMobile) onShowMobileList(); },
    },
    {
      title: "Volver al mapa",
      body: "Y desde aquí vuelves al mapa.",
      selector: '[data-tour="mobile-toggle-view"]',
      tocar: "Toca «Mapa»",
      // Por si se vuelve aquí desde un paso posterior, reabre la lista para
      // que el botón muestre de nuevo el estado "Mapa".
      onEnter: onShowMobileList,
      mobileOnly: true,
    },
    {
      title: "Acércate a un barrio",
      body: "Al hacer zoom dentro de una comuna, aparecen los inmuebles individuales en el mapa.",
      selector: '[data-tour="map-canvas"]',
      // El paso anterior solo mostraba el botón — el click real (volver al
      // mapa) ocurre acá, igual que el patrón de "volver a comunas".
      onEnter: () => { onShowMobileMap(); onZoomToBarrio(); },
    },
    {
      title: "Colores por tipo de inmueble",
      body: "Cada color del mapa es un tipo de inmueble. Ábrelo para ver cuál es cuál.",
      selector: '[data-tour="legend"]',
      tocar: "Toca «Tipos»",
      // Avanza cuando el panel quedó abierto (la píldora es <button>, el panel es <div>).
      listo: () => !!document.querySelector('div[data-tour="legend"]'),
    },
    {
      title: "Qué significa cada color",
      body: "Verde apartamento, rojo casa, y los comerciales (lote, local, oficina, bodega) en sus propios colores. Solo salen los tipos de lo que elegiste (residencial o comercial). Los dorados son «Premium»: destacados por su agente inmobiliario. Ciérralo con la ✕ cuando quieras.",
      selector: 'div[data-tour="legend"]',
    },
    {
      title: "Abre un inmueble",
      body: "Si te genera curiosidad un inmueble, tócalo y verás un resumen con lo esencial.",
      // En móvil reabre la lista (el paso "Acércate a un barrio" la había cerrado) y
      // cierra el drawer si se volvió aquí desde un paso posterior.
      onEnter: () => { onShowMobileList(); onCloseListingDetail(); },
      selector: '[data-tour="listing-card"]',
      tocar: "Toca un inmueble de la lista",
    },
    {
      title: "Resumen rápido",
      body: "Precio, medidas y fotos de un vistazo. Para ver todo, ábrelo completo.",
      // Sin autoClick: el popup ya lo abrió el toque del usuario en el paso anterior
      // (un clic automático aquí lo volvería a cerrar).
      selector: '[data-tour="listing-popup"]',
      tocar: "Toca el resumen para abrir la ficha completa",
    },
    {
      title: "Toda la información",
      body: "Aquí está todo el inmueble: fotos, características, plano, cuánto vale y cuánto rentaría según inmuebles parecidos, y cómo es la zona.",
      // Lo abrió el toque del usuario en el resumen (paso anterior).
      selector: '[data-tour="listing-drawer"]',
    },
    {
      title: "Contacta o agenda una visita",
      body: "Escríbele al agente inmobiliario del inmueble por WhatsApp o agenda una visita eligiendo día y hora. Él te confirma.",
      selector: '[data-tour="drawer-contacto"]',
    },
    {
      title: "Volver a comunas",
      body: "Este botón, junto a la lista, te regresa a la vista general de comunas.",
      selector: '[data-tour="breadcrumb-back"]',
      tocar: "Toca para volver a las comunas",
      // Repone la comuna + lista (en móvil este botón vive en el panel de
      // lista) + cierra el drawer, por si se volvió aquí desde el paso
      // siguiente (que ya limpió todo el mapa).
      onEnter: () => { onSelectLaureles(); onShowMobileList(); onCloseListingDetail(); },
    },
    {
      title: "Buscar en todo el Valle",
      body: "Si aplicas filtros sin elegir una zona antes, este botón busca en todo el Valle de Aburrá.",
      icon: "🔎",
      // Simula el click del paso anterior: zoom-out lento y mapa limpio, como al empezar.
      onEnter: onBackToComunas,
    },
    {
      title: "¿Necesitas repasar esto?",
      body: "Puedes volver a ver esta guía cuando quieras con este botón.",
      selector: '[data-tour="tour-replay"]',
    },
  ];

  const STEPS = ALL_STEPS.filter((s) => !s.mobileOnly || isMobile);

  // First-time gate: wait for real data (barrios) instead of a blind timer,
  // so step 2's auto-select doesn't fire against an empty dataset.
  useEffect(() => {
    if (localStorage.getItem(LS_KEY) === "true") return;
    if (!dataReady) return;
    const t = setTimeout(() => setShow(true), 400);
    return () => clearTimeout(t);
  }, [dataReady]);

  // Drive the app state each step expects (e.g. select Laureles, open mobile list).
  // Flushea primero cualquier reset diferido (el de "volver a comunas") — correrlo
  // ya (no cancelarlo) ANTES del onEnter de este paso deja un estado consistente:
  // cancelarlo dejaba mapView="listings" tras switchToComunas → zoom sin barrios.
  useEffect(() => {
    if (!show) return;
    onFlushBackToComunas();
    STEPS[step]?.onEnter?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, show]);

  // Drive the app into the state this step wants to show — click the element
  // once it mounts (e.g. open a listing card's popup, then its "ver más").
  useEffect(() => {
    if (!show) return;
    const raw = STEPS[step]?.autoClickSelector;
    if (!raw) return;
    const selectors = Array.isArray(raw) ? raw : [raw];
    let raf = 0;
    let cancelled = false;
    const tick = (i: number, start: number) => {
      if (cancelled || i >= selectors.length) return;
      const el = findVisible(selectors[i]);
      if (el) {
        el.click();
        if (i + 1 < selectors.length) raf = requestAnimationFrame(() => tick(i + 1, performance.now()));
        return;
      }
      if (performance.now() - start < FIND_TIMEOUT_MS) raf = requestAnimationFrame(() => tick(i, start));
    };
    tick(0, performance.now());
    return () => { cancelled = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, show]);

  // Best-effort spotlight: poll for the target (it mounts a render or two after
  // onEnter, sometimes after an async fetch) and keep tracking it while animating.
  useEffect(() => {
    if (!show) return;
    const selector = STEPS[step]?.selector;
    if (!selector) { setRect(null); return; }
    let raf = 0;
    let cancelled = false;
    const start = performance.now();
    const tick = () => {
      if (cancelled) return;
      const el = findVisible(selector);
      if (el) {
        setRect(el.getBoundingClientRect());
        raf = requestAnimationFrame(tick);
      } else if (performance.now() - start < FIND_TIMEOUT_MS) {
        raf = requestAnimationFrame(tick);
      } else {
        setRect(null); // gave up — fall back to a centered tooltip
      }
    };
    tick();
    return () => { cancelled = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, show]);

  const finish = () => {
    setShow(false);
    setRect(null);
    localStorage.setItem(LS_KEY, "true");
  };

  // El botón de replay ahora vive en el navbar — escucha su evento.
  useEffect(() => {
    const h = () => { setStep(0); setRect(null); setShow(true); };
    window.addEventListener("replay-tour", h);
    return () => window.removeEventListener("replay-tour", h);
  }, []);

  // Paso interactivo: espera el toque en lo iluminado (captura, antes que el mapa).
  // Toque en el objetivo → pasa a la app y el tour avanza; fuera → se descarta.
  useEffect(() => {
    if (!show) return;
    const st = STEPS[step];
    if (!st?.tocar || !st.selector || st.listo) return; // los pasos `listo` no bloquean
    const sel = st.selector;
    const onTap = (e: MouseEvent) => {
      const t = e.target as Node;
      if (tooltipRef.current?.contains(t)) return;
      const el = findVisible(sel);
      if (!el || el.getBoundingClientRect().width === 0) return; // no está: ya se ve «Siguiente»
      if (el.contains(t)) {
        window.setTimeout(() => {
          if (step === STEPS.length - 1) finish();
          else setStep((n) => (n === step ? n + 1 : n));
        }, 350);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", onTap, true);
    return () => document.removeEventListener("click", onTap, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, step]);

  // Paso "hazlo tú": revisa cada 300 ms si ya quedó hecho y avanza solo.
  useEffect(() => {
    if (!show) return;
    const st = STEPS[step];
    if (!st?.listo) return;
    const id = window.setInterval(() => {
      let ok = false;
      try { ok = st.listo!(); } catch { /* DOM a medio montar */ }
      if (!ok) return;
      window.clearInterval(id);
      window.setTimeout(() => {
        if (step === STEPS.length - 1) finish();
        else setStep((n) => (n === step ? n + 1 : n));
      }, 450);
    }, 300);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, step]);

  const s = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const esperaToque = !!s?.tocar && !!rect; // con objetivo visible → se avanza haciéndolo

  // Wrapper positions the tooltip (plain div, no transform) so Framer Motion's
  // own scale/opacity transform on the card never collides with a centering one.
  const wrapperStyle = useTourTooltipStyle(rect, tooltipRef, step);

  const card = (
    <motion.div
      ref={tooltipRef}
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ duration: 0.2 }}
      className="pointer-events-auto w-[320px] max-w-[92vw] rounded-2xl shadow-2xl"
      style={{ background: "#FAF8F3", border: "1px solid #E5E0D5" }}
    >
      <button
        onClick={finish}
        aria-label="Cerrar guía"
        className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full text-[#5B5F5C] transition hover:bg-[#E5E0D5] hover:text-[#111418]"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      <div className="p-5 pb-4">
        <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: "#E5E0D5" }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${((step + 1) / STEPS.length) * 100}%`, background: palette.alto }} />
        </div>

        <h2 className="mt-3 font-display text-lg font-semibold leading-tight text-[#111418]">{s.title}</h2>
        <p className="mt-1.5 text-sm text-[#5B5F5C]">{s.body}</p>
        {s.icon && <div className="mt-3 text-center text-3xl">{s.icon}</div>}
        {esperaToque && (
          <p className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold" role="status"
            style={{ background: "#E7F4EC", color: "#0C7A45", border: "1px solid #BFE3CD" }}>
            <span aria-hidden className="text-base">👆</span>{s.tocar}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between">
          <button
            onClick={finish}
            className="text-xs font-medium text-[#5B5F5C] transition hover:text-[#111418] hover:underline"
          >
            Saltar recorrido
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button
                onClick={() => setStep((n) => n - 1)}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5B5F5C] transition hover:bg-[#E5E0D5]"
              >
                Atrás
              </button>
            )}
            {esperaToque && !isLast && (
              // Salida por si no puede hacerlo (p. ej. sin inmuebles en la zona).
              <button onClick={() => setStep((n) => n + 1)}
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-[#5B5F5C] underline-offset-2 transition hover:text-[#111418] hover:underline">
                Saltar este paso
              </button>
            )}
            {!esperaToque && (
              <button
                onClick={() => (isLast ? finish() : setStep((n) => n + 1))}
                className="rounded-lg px-4 py-1.5 text-sm font-semibold text-white transition hover:opacity-90"
                style={{ background: "#0F8A4F" }}
              >
                {isLast ? "Entendido" : "Siguiente"}
              </button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );

  return (
    <>
      <AnimatePresence>
        {show && (
          <>
            {rect ? (
              <div
                className="pointer-events-none fixed z-[9998] rounded-xl border-2"
                style={{
                  left: rect.left - PAD, top: rect.top - PAD,
                  width: rect.width + PAD * 2, height: rect.height + PAD * 2,
                  borderColor: "#0F8A4F",
                  boxShadow: "0 0 0 9999px rgba(20,18,8,0.55)",
                  transition: "left .2s ease, top .2s ease, width .2s ease, height .2s ease",
                }}
              />
            ) : (
              <div className="pointer-events-none fixed inset-0 z-[9998]" style={{ background: "rgba(20,18,8,0.45)" }} />
            )}
            {/* Paso interactivo: anillo que late sobre lo que hay que tocar. */}
            {rect && esperaToque && (
              <div
                className="pointer-events-none fixed z-[9998] animate-ping rounded-xl border-2"
                style={{ left: rect.left - PAD, top: rect.top - PAD, width: rect.width + PAD * 2, height: rect.height + PAD * 2,
                  borderColor: "#FCD116", animationDuration: "1.6s" }}
              />
            )}

            <div className="pointer-events-none fixed z-[9999]" style={wrapperStyle}>
              {card}
            </div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
