// Kit visual compartido del centro de agente (Resumen / Simulador / Comparador).
// Paleta validada con el script de dataviz (colorblind-safe sobre el paper-theme).
import { useState, useEffect } from "react";

export const C = {
  ink: "#111418", sub: "#5B5F5C", muted: "#6E726E", line: "#E7E2D6",
  card: "#FFFFFF", soft: "#F6F3EC", brand: "#0F8A4F",
  good: "#0ca30c", warn: "#fab219", bad: "#d03b3b",
  // rampa azul ordinal (etapas/tiempo) y categórica fija (zonas/series) — no ciclar.
  ramp: ["#86b6ef", "#3987e5", "#256abf", "#0f3f7e"],
  cat: ["#2a78d6", "#1baf7a", "#eda100", "#4a3aa7", "#eb6834", "#e87ba4"],
};

export const fmt = (n: number | null | undefined) =>
  n == null ? "Sin dato" : Math.abs(n) >= 1000 ? Math.round(n).toLocaleString("es-CO") : String(n);
export const fmtCOP = (n: number | null | undefined) =>
  n == null ? "Sin dato" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}MM` : n >= 1e6 ? `$${(n / 1e6).toFixed(0)}M` : `$${Math.round(n).toLocaleString("es-CO")}`;
// Un decimal en el tramo de millones — para métricas densas (precio/m², arriendo) donde
// valores cercanos (4.1M vs 4.8M) colapsarían a "$4M / $5M" con fmtCOP y se verían iguales.
export const fmtCOPd = (n: number | null | undefined) =>
  n == null ? "Sin dato" : n >= 1e9 ? `$${(n / 1e9).toFixed(2)}MM` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n).toLocaleString("es-CO")}`;
export const pct1 = (v: number | null | undefined, mult = 1) =>
  v == null ? "Sin dato" : `${(v * mult).toFixed(1)}%`;

// ⓘ con explicación en lenguaje llano (burbuja al tocar). Reusa el patrón del popup
// del mapa. Se cierra al tocar fuera. Pensado para explicar KPIs/gráficas al realtor.
export function InfoDot({ text, side = "up" }: { text: React.ReactNode; side?: "up" | "down" }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);
  return (
    <span className="relative inline-flex align-middle">
      <button
        type="button"
        aria-label="Qué significa"
        aria-expanded={open}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="grid h-4 w-4 shrink-0 place-items-center rounded-full text-[10px] font-bold leading-none transition"
        style={{ border: `1px solid ${C.line}`, color: open ? C.brand : C.muted, background: C.card, cursor: "pointer" }}
      >
        i
      </button>
      {open && (
        <span
          role="tooltip"
          onClick={(e) => e.stopPropagation()}
          className="absolute left-0 z-50 block rounded-xl p-3 shadow-2xl"
          style={{ [side === "up" ? "bottom" : "top"]: "calc(100% + 8px)", width: "min(260px, 76vw)", background: C.ink, textTransform: "none", letterSpacing: "normal" }}
        >
          <span className="block text-left text-[11px] font-normal normal-case leading-relaxed" style={{ color: "rgba(255,255,255,0.9)" }}>{text}</span>
        </span>
      )}
    </span>
  );
}

export function Card({ title, info, children, className = "", tour }: { title?: string; info?: React.ReactNode; children: React.ReactNode; className?: string; /** data-tour para los tutoriales */ tour?: string }) {
  return (
    <div className={`rounded-2xl p-5 ${className}`} style={{ background: C.card, border: `1px solid ${C.line}` }} data-tour={tour}>
      {title && <div className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold tracking-tight" style={{ color: C.ink }}>{title}{info && <InfoDot text={info} />}</div>}
      {children}
    </div>
  );
}

// Gauge circular 0..100 (arco por nivel: verde/ámbar/rojo).
export function Gauge({ value, label, sub, suffix = "" }: { value: number | null; label: string; sub?: string; suffix?: string }) {
  const v = value == null ? null : Math.max(0, Math.min(100, value));
  const R = 30, CIRC = 2 * Math.PI * R;
  const dash = v == null ? 0 : CIRC * (v / 100);
  const col = v == null ? C.muted : v >= 66 ? C.brand : v >= 33 ? C.warn : C.bad;
  return (
    <div className="flex flex-col items-center rounded-2xl px-3 py-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="relative" style={{ width: 84, height: 84 }}>
        <svg width={84} height={84} viewBox="0 0 84 84">
          <circle cx={42} cy={42} r={R} fill="none" stroke={C.soft} strokeWidth={7} />
          {v != null && (
            <circle cx={42} cy={42} r={R} fill="none" stroke={col} strokeWidth={7} strokeLinecap="round"
              strokeDasharray={`${dash} ${CIRC}`} transform="rotate(-90 42 42)" />
          )}
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className={`${v == null ? "text-[13px]" : "text-[19px]"} font-bold leading-none tabular-nums`} style={{ color: C.ink }}>
            {v == null ? "Sin dato" : `${Math.round(v)}${suffix}`}
          </span>
        </div>
      </div>
      <div className="mt-2 text-center text-[12px] font-semibold" style={{ color: C.ink }}>{label}</div>
      {sub && <div className="text-center text-[10.5px]" style={{ color: C.muted }}>{sub}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: string }) {
  return (
    <div className="flex flex-col justify-center rounded-2xl px-4 py-4" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>{label}</div>
      <div className="mt-1 text-[26px] font-bold leading-none tabular-nums" style={{ color: accent ?? C.ink }}>{value}</div>
      {sub && <div className="mt-1 text-[11px] leading-snug" style={{ color: C.sub }}>{sub}</div>}
    </div>
  );
}

// Chips segmentados (filtros tipo pill).
export function Segmented<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { v: T; label: string }[];
}) {
  return (
    <div className="inline-flex rounded-xl p-1" style={{ background: C.soft, border: `1px solid ${C.line}` }}>
      {options.map((o) => (
        <button key={o.v} onClick={() => onChange(o.v)}
          className="rounded-lg px-4 py-2 text-[12px] font-semibold transition"
          style={value === o.v ? { background: C.card, color: C.ink, boxShadow: "0 2px 6px -1px rgba(17,20,24,0.12)" } : { color: C.muted }}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
