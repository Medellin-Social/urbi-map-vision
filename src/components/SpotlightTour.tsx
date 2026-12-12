import { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "@/lib/icons";
import { useLang } from "@/lib/i18n";
import { useTourTooltipStyle } from "@/lib/tourTooltipPosition";

// Motor genérico de tour con spotlight. Lo usan RealtorTourModal (dashboard) y
// AgentesTourModal (directorio público). Cada paso resalta un elemento y explica
// qué es; la página se mueve sola. Nada específico de una página vive aquí.
const PAD = 8; // padding del anillo del spotlight alrededor del rect objetivo
const FIND_TIMEOUT_MS = 2500;

/** Primer elemento VISIBLE que coincide. Un selector puede existir dos veces (p.ej.
 *  la sección en la barra superior de escritorio y en la barra inferior del celular,
 *  una de las dos oculta): querySelector devolvía el oculto (rect 0×0) y el spotlight
 *  quedaba en la esquina. */
function findVisible(sel: string): HTMLElement | null {
  const all = document.querySelectorAll<HTMLElement>(sel);
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

export type LocStr = { es: string; en: string };
// selector      = elemento que ilumina el spotlight.
// clickSelector = elemento que el tour clickea al entrar (p.ej. una sub-pestaña,
//                 para cambiar el contenido que luego ilumina `selector`). Puede
//                 ser el mismo que `selector` o distinto.
// section       = (opcional) se pasa a onSection al entrar al paso (cambia de
//                 sección antes de buscar el selector).
// tocar         = paso INTERACTIVO: el usuario debe tocar `selector` para seguir
//                 (no hay "Siguiente"; los toques fuera de lo iluminado se ignoran).
//                 El texto es la instrucción ("Toca «Leads por visita»"). Si el
//                 objetivo no aparece (p. ej. sin datos), vuelve el botón Siguiente.
// listo         = paso de "HAZLO TÚ" (con `tocar` como instrucción): el usuario usa la
//                 pantalla libremente (elegir en una lista, tocar varios botones, escribir)
//                 y el tour avanza solo cuando listo() da true. No bloquea toques.
export type TourStep = { title: LocStr; body: LocStr; selector?: string; icon?: string; section?: string; clickSelector?: string; tocar?: LocStr; listo?: () => boolean };

export function SpotlightTour({
  steps,
  storageKey,
  onSection,
  replayEvent = "replay-tour",
  autoShow = true,
}: {
  steps: TourStep[];
  storageKey: string;
  onSection?: (s: string) => void;
  replayEvent?: string;
  // autoShow=false → nunca aparece solo en la primera visita; solo por replayEvent.
  // Lo usa un segundo tour en una página que ya tiene su tour auto-show (p.ej.
  // el tour de Herramientas convive con RealtorTourModal en /realtor/dashboard).
  autoShow?: boolean;
}) {
  const [step, setStep] = useState(0);
  const [show, setShow] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const onSectionRef = useRef(onSection);
  onSectionRef.current = onSection;
  const { lang } = useLang();
  const tr = (o: LocStr) => (lang === "es" ? o.es : o.en);
  const tt = (es: string, en: string) => (lang === "es" ? es : en);

  useEffect(() => {
    if (!autoShow) return;
    if (localStorage.getItem(storageKey) === "true") return;
    const t = setTimeout(() => setShow(true), 600);
    return () => clearTimeout(t);
  }, [storageKey, autoShow]);

  // Botón "Tutorial" del navbar — escucha su evento para repetir la guía.
  useEffect(() => {
    const h = () => { setStep(0); setRect(null); setShow(true); };
    window.addEventListener(replayEvent, h);
    return () => window.removeEventListener(replayEvent, h);
  }, [replayEvent]);

  // Best-effort spotlight: poll for the target, scroll it into view, keep tracking.
  useEffect(() => {
    if (!show) return;
    const stepDef = steps[step];
    // Cambia de sección (si aplica). El poll primero clickea `clickSelector` (si
    // hay) para cambiar el contenido, y luego ilumina `selector`.
    if (stepDef?.section) onSectionRef.current?.(stepDef.section);
    const clickSel = stepDef?.clickSelector;
    const spotSel = stepDef?.selector;
    if (!spotSel && !clickSel) { setRect(null); return; }
    let raf = 0;
    let cancelled = false;
    let scrolled = false;
    let clicked = !clickSel;  // sin clickSelector → nada que clickear
    const start = performance.now();
    const tick = () => {
      if (cancelled) return;
      // 1) Clic (una vez) para cambiar el contenido debajo.
      if (!clicked) {
        const c = findVisible(clickSel!);
        if (c) { c.click(); clicked = true; }
      }
      // 2) Ilumina el objetivo, ya con el contenido correcto montado.
      if (clicked) {
        if (!spotSel) { setRect(null); return; }
        const el = findVisible(spotSel);
        if (el) {
          if (!scrolled) { el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" }); scrolled = true; }
          setRect(el.getBoundingClientRect());
          raf = requestAnimationFrame(tick);
          return;
        }
      }
      if (performance.now() - start < FIND_TIMEOUT_MS) raf = requestAnimationFrame(tick);
      else setRect(null); // se rindió — tooltip centrado
    };
    tick();
    return () => { cancelled = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, show]);

  const finish = () => {
    setShow(false);
    setRect(null);
    try { localStorage.setItem(storageKey, "true"); } catch { /* storage blocked */ }
  };

  // Paso interactivo: espera el toque del usuario en lo iluminado. Escucha en captura
  // (antes que la app): un toque en el objetivo pasa a la app y avanza el tour; uno
  // fuera (y fuera de la tarjeta) se descarta para que no se pierda el hilo.
  useEffect(() => {
    if (!show) return;
    const st = steps[step];
    if (!st?.tocar || !st.selector || st.listo) return; // los pasos `listo` no bloquean
    const sel = st.selector;
    const onTap = (e: MouseEvent) => {
      const t = e.target as Node;
      if (tooltipRef.current?.contains(t)) return;
      const el = findVisible(sel);
      if (!el) return; // no apareció: el tour ya muestra "Siguiente"
      if (el.contains(t)) {
        // Deja que la app reaccione (cambie de pestaña/vista) y luego avanza.
        window.setTimeout(() => {
          if (step === steps.length - 1) finish();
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

  // Paso "hazlo tú": revisa cada 300 ms si ya lo hizo y entonces avanza solo.
  useEffect(() => {
    if (!show) return;
    const st = steps[step];
    if (!st?.listo) return;
    const id = window.setInterval(() => {
      let ok = false;
      try { ok = st.listo!(); } catch { /* DOM a medio montar */ }
      if (!ok) return;
      window.clearInterval(id);
      window.setTimeout(() => {
        if (step === steps.length - 1) finish();
        else setStep((n) => (n === step ? n + 1 : n));
      }, 450);
    }, 300);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show, step]);

  const s = steps[step];
  const isLast = step === steps.length - 1;
  const esperaToque = (!!s?.tocar || !!s?.listo) && !!rect; // con objetivo visible → se avanza haciéndolo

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
        aria-label={tt("Cerrar guía", "Close guide")}
        className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full text-[#5B5F5C] transition hover:bg-[#E5E0D5] hover:text-[#111418]"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      <div className="p-5 pb-4">
        <div className="h-1 w-full overflow-hidden rounded-full" style={{ background: "#E5E0D5" }}>
          <div className="h-full rounded-full transition-all" style={{ width: `${((step + 1) / steps.length) * 100}%`, background: "#0F8A4F" }} />
        </div>

        <h2 data-i18n-skip className="mt-3 font-display text-lg font-semibold leading-tight text-[#111418]">{tr(s.title)}</h2>
        <p data-i18n-skip className="mt-1.5 text-sm text-[#5B5F5C]">{tr(s.body)}</p>
        {s.icon && <div className="mt-3 text-center text-3xl">{s.icon}</div>}
        {esperaToque && (
          <p data-i18n-skip className="mt-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{ background: "#E7F4EC", color: "#0C7A45", border: "1px solid #BFE3CD" }} role="status">
            <span aria-hidden className="text-base">👆</span>{tr(s.tocar!)}
          </p>
        )}

        <div className="mt-4 flex items-center justify-between">
          <button
            onClick={finish}
            className="text-xs font-medium text-[#5B5F5C] transition hover:text-[#111418] hover:underline"
          >
            {tt("Saltar recorrido", "Skip tour")}
          </button>
          <div className="flex gap-2">
            {step > 0 && (
              <button
                onClick={() => setStep((n) => n - 1)}
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-[#5B5F5C] transition hover:bg-[#E5E0D5]"
              >
                {tt("Atrás", "Back")}
              </button>
            )}
            {esperaToque && !isLast && (
              // Salida por si no puede hacerlo (p. ej. el barrio no tiene inmuebles).
              <button onClick={() => setStep((n) => n + 1)}
                className="rounded-lg px-2 py-1.5 text-xs font-medium text-[#5B5F5C] underline-offset-2 transition hover:text-[#111418] hover:underline">
                {tt("Saltar este paso", "Skip this step")}
              </button>
            )}
            {!esperaToque && (
              <button
                onClick={() => (isLast ? finish() : setStep((n) => n + 1))}
                className="rounded-lg px-4 py-1.5 text-sm font-semibold text-white transition hover:opacity-90"
                style={{ background: "#0F8A4F" }}
              >
                {isLast ? tt("Entendido", "Got it") : tt("Siguiente", "Next")}
              </button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );

  return (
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
  );
}
