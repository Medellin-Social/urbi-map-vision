// Átomos y utilidades compartidos por las pestañas del panel. Extraído de dashboard.tsx (dic 2026).
import { createContext } from "react";
import { Info, AlertTriangle, XCircle } from "@/lib/icons";
import { Skeleton } from "@/components/ui/skeleton";
import { C } from "./_kit";
import { TONE } from "./-ui";
import { type VisitaSolicitud } from "@/lib/realtorApi";

// ── Atoms ──────────────────────────────────────────────────────────────────────

export type Section = "inicio" | "listings" | "bandeja" | "mercado" | "herramientas" | "cuenta";


// ── «Cómo funciona»: abre el tutorial propio de una sección ────────────────────
// Mismo botón en Bandeja, Mis listings y Herramientas. Celular: solo el ícono
// (44px, no empuja el layout); escritorio: ícono + texto.
export function TourReplayButton({ event, tourId }: { event: string; tourId: string }) {
  return (
    <button
      type="button"
      data-tour={tourId}
      onClick={() => window.dispatchEvent(new CustomEvent(event))}
      aria-label="Cómo funciona"
      title="Cómo funciona"
      className="flex h-11 w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-[12px] font-semibold transition hover:bg-[#F3F0E8] sm:h-auto sm:min-h-[36px] sm:w-auto sm:px-3"
      style={{ background: C.card, color: C.brand, border: `1px solid ${C.line}` }}
    >
      <Info size={16} /> <span className="hidden sm:inline">Cómo funciona</span>
    </button>
  );
}


// Navegación entre secciones desde cualquier hijo (p.ej. "Reportar un cierre" en
// Mercado lleva a Mis listings).
export const GoToSection = createContext<(s: Section) => void>(() => {});

export function horaVisita(v: VisitaSolicitud): number {
  return v.fecha_visita ? new Date(v.fecha_visita).getTime() : Number.POSITIVE_INFINITY;
}

export function slaVencido(v: VisitaSolicitud): boolean {
  const limite = v.es_pro ? 4 : 24;
  return v.horas_pendiente != null && v.horas_pendiente >= limite;
}


// Estado de error de sección: card con icono + título + mensaje útil + reintentar.
// Pro y tranquilizador (no "Could not load X" a secas); onRetry si hay refetch.
export function SectionError({ title = "No pudimos cargar esta sección", msg, onRetry }: { title?: string; msg: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border px-6 py-10 text-center" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
      <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: TONE.warn.bg, color: TONE.warn.fg }}>
        <AlertTriangle className="h-6 w-6" />
      </span>
      <p className="mt-3 text-[15px] font-semibold" style={{ color: C.ink }}>{title}</p>
      <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed" style={{ color: C.muted }}>{msg}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-4 inline-flex min-h-[40px] items-center rounded-xl px-5 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: C.brand }}>
          Reintentar
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ n }: { n: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: n }).map((_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-lg" />
      ))}
    </div>
  );
}

// ── Utils ──────────────────────────────────────────────────────────────────────


export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60_000);
  if (min < 1)  return "ahora";
  if (min < 60) return `hace ${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24)   return `hace ${h}h`;
  const d = Math.floor(h / 24);
  return `hace ${d}d`;
}

// Error de campo en línea (cierre de venta y editor de ficha).
export function CierreErr({ msg }: { msg: string }) {
  return <p className="mt-1 flex items-center gap-1 text-[11px]" style={{ color: C.bad }}><XCircle className="h-3 w-3 shrink-0" />{msg}</p>;
}
