// Primitivas visuales del editor de planos. Un solo sistema: alturas 40/44px,
// radios 10/12px, bordes cálidos finos, foco con anillo verde, números tabulares.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Minus, Plus } from "@/lib/icons";

export const T = {
  ink: "#15191C", ink2: "#3B423F", muted: "#6B716C", faint: "#9AA09A",
  line: "#E5E0D5", line2: "#EEEAE2", bg: "#FFFFFF", canvas: "#F2EFE7", soft: "#F8F6F1", field: "#FCFBF8",
  brand: "#0F8A4F", brandDark: "#0B6E3F", brandSoft: "rgba(15,138,79,0.08)", ring: "0 0 0 3px rgba(15,138,79,0.18)",
  bad: "#C2362C", badSoft: "#FCEDEB", warn: "#8F6210", warnSoft: "#FBF2DF",
  shadow: "0 1px 2px rgba(20,24,22,0.06), 0 4px 16px rgba(20,24,22,0.06)",
  shadowLg: "0 8px 30px rgba(20,24,22,0.16), 0 2px 6px rgba(20,24,22,0.08)",
};

export function useIsDesktop() {
  const q = "(min-width: 768px)";
  const [is, setIs] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setIs(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return is;
}

type BtnVariant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ variant = "secondary", size = "md", full, className = "", children, ...rest }:
  { variant?: BtnVariant; size?: "sm" | "md" | "lg"; full?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const h = size === "sm" ? "min-h-[34px] px-3 text-[13px]" : size === "lg" ? "min-h-[46px] px-5 text-[15px]" : "min-h-[40px] px-4 text-sm";
  const v: Record<BtnVariant, React.CSSProperties> = {
    primary: { background: T.brand, color: "#fff", boxShadow: "0 1px 0 rgba(255,255,255,0.15) inset, 0 1px 2px rgba(11,110,63,0.3)" },
    secondary: { background: T.bg, color: T.ink, border: `1px solid ${T.line}`, boxShadow: "0 1px 1px rgba(20,24,22,0.04)" },
    ghost: { background: "transparent", color: T.ink2 },
    danger: { background: "transparent", color: T.bad, border: `1px solid ${T.line}` },
  };
  return (
    <button
      className={`inline-flex select-none items-center justify-center gap-1.5 rounded-[10px] font-semibold transition-[background,box-shadow,transform,opacity] duration-150 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:[box-shadow:0_0_0_3px_rgba(15,138,79,0.25)] ${variant === "primary" ? "hover:brightness-[1.06]" : "hover:bg-black/[0.035]"} ${h} ${full ? "w-full" : ""} ${className}`}
      style={v[variant]}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({ label, children, active, className = "", ...rest }:
  { label: string; active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button aria-label={label} title={label}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-[10px] transition duration-150 hover:bg-black/[0.05] active:scale-95 disabled:pointer-events-none disabled:opacity-30 focus-visible:outline-none focus-visible:[box-shadow:0_0_0_3px_rgba(15,138,79,0.25)] ${className}`}
      style={{ color: active ? T.brand : T.ink2, background: active ? T.brandSoft : undefined }}
      {...rest}
    >{children}</button>
  );
}

export function Section({ title, aside, children, className = "" }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={className}>
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <h4 className="text-[11.5px] font-semibold uppercase tracking-[0.06em]" style={{ color: T.muted }}>{title}</h4>
        {aside && <div className="text-[12px] tabular-nums" style={{ color: T.muted }}>{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export const Divider = () => <div className="h-px" style={{ background: T.line2 }} />;

export function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[12px] leading-snug" style={{ color: T.muted }}>{children}</p>;
}

/** Input de texto del sistema: 44px, fondo cálido, anillo verde al enfocar. */
export function TextField({ className = "", big, ...rest }: { big?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`w-full min-w-0 rounded-[10px] border px-3.5 outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[#A9AEA8] focus:border-[#0F8A4F] focus:[box-shadow:0_0_0_3px_rgba(15,138,79,0.18)] ${big ? "min-h-[46px] text-[16px] font-semibold" : "min-h-[42px] text-[15px]"} ${className}`}
      style={{ borderColor: T.line, background: T.field, color: T.ink }}
      {...rest}
    />
  );
}

/** Stepper numérico: −/+ con auto-repetición al mantener presionado, edición directa, unidad. */
export function NumberField({ label, value, onChange, step = 0.1, min = 0, unit = "m", disabled }:
  { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; unit?: string; disabled?: boolean }) {
  const [txt, setTxt] = useState(value.toFixed(2));
  const [focus, setFocus] = useState(false);
  useEffect(() => { if (!focus) setTxt(value.toFixed(2)); }, [value, focus]);
  const latest = useRef(value); latest.current = value;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => { if (timer.current) clearTimeout(timer.current); timer.current = null; };
  useEffect(() => stop, []);
  const bump = (dir: 1 | -1) => {
    const go = (delay: number) => {
      const next = Math.max(min, Math.round((latest.current + dir * step) * 100) / 100);
      onChange(next);
      timer.current = setTimeout(() => go(Math.max(55, delay * 0.8)), delay);
    };
    go(380);
  };
  const apply = () => {
    setFocus(false);
    const v = Number(txt.replace(",", "."));
    if (isFinite(v) && v > min) onChange(Math.round(v * 100) / 100); else setTxt(value.toFixed(2));
  };
  const stepBtn = (dir: 1 | -1) => (
    <button type="button" aria-label={`${dir > 0 ? "Más" : "Menos"} ${label.toLowerCase()}`} disabled={disabled}
            onPointerDown={(e) => { e.preventDefault(); bump(dir); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onChange(Math.max(min, Math.round((value + dir * step) * 100) / 100)); } }}
            className="grid w-11 shrink-0 place-items-center transition-colors hover:bg-black/[0.04] active:bg-black/[0.07] disabled:opacity-30"
            style={{ color: T.ink2 }}>
      {dir > 0 ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
    </button>
  );
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium" style={{ color: T.muted }}>{label}</span>
      <div className="flex h-[46px] items-stretch overflow-hidden rounded-[12px] border transition-[border-color,box-shadow] duration-150"
           style={{ borderColor: focus ? T.brand : T.line, background: T.field, boxShadow: focus ? T.ring : "none", opacity: disabled ? 0.5 : 1 }}>
        {stepBtn(-1)}
        <div className="flex min-w-0 flex-1 items-center justify-center gap-1 border-x" style={{ borderColor: T.line2 }}>
          <input inputMode="decimal" value={txt} disabled={disabled}
                 onFocus={(e) => { setFocus(true); e.currentTarget.select(); }} onChange={(e) => setTxt(e.target.value)} onBlur={apply}
                 onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { setTxt(value.toFixed(2)); e.currentTarget.blur(); } }}
                 className="w-[4.2ch] min-w-0 bg-transparent text-right text-[16px] font-semibold tabular-nums outline-none" style={{ color: T.ink }} />
          <span className="text-[13px]" style={{ color: T.faint }}>{unit}</span>
        </div>
        {stepBtn(1)}
      </div>
    </label>
  );
}

export function Segmented<V extends string>({ value, options, onChange, label }:
  { value: V; options: { v: V; label: string; icon?: ReactNode; disabled?: boolean }[]; onChange: (v: V) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-[12px] p-1" style={{ background: T.soft, border: `1px solid ${T.line2}` }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button key={o.v} type="button" role="radio" aria-checked={on} aria-label={o.label} title={o.label} disabled={o.disabled}
                  onClick={() => onChange(o.v)}
                  className="flex min-h-[36px] flex-1 items-center justify-center gap-1 rounded-[9px] text-[13px] font-semibold transition-all duration-150 disabled:opacity-25"
                  style={on ? { background: T.bg, color: T.brand, boxShadow: "0 1px 3px rgba(20,24,22,0.12)" } : { color: T.ink2 }}>
            {o.icon ?? o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Chip({ children, onClick, active }: { children: ReactNode; onClick?: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150 hover:bg-black/[0.03] active:scale-[0.98]"
            style={{ borderColor: active ? T.brand : T.line, color: active ? T.brand : T.ink2, background: active ? T.brandSoft : T.bg }}>
      {children}
    </button>
  );
}

/** Tile de tipo de cuarto: ícono en cuadro con el color de la zona. */
export function TypeTile({ icon, label, color, active, onClick, disabled, title }: { icon: ReactNode; label: string; color: string; active?: boolean; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} title={title ?? label} disabled={disabled}
            className="group flex min-h-[66px] flex-col items-center justify-center gap-1.5 rounded-[12px] border px-1 transition-all duration-150 hover:-translate-y-px hover:shadow-sm active:translate-y-0 disabled:pointer-events-none disabled:opacity-35"
            style={{ borderColor: active ? T.brand : T.line2, background: active ? T.brandSoft : T.bg, boxShadow: active ? `0 0 0 1px ${T.brand} inset` : undefined }}>
      <span className="grid h-7 w-7 place-items-center rounded-[8px]" style={{ background: color, color: active ? T.brand : T.ink2, boxShadow: "inset 0 0 0 1px rgba(42,51,46,0.12)" }}>{icon}</span>
      <span className="max-w-full truncate text-[11px] font-medium leading-none" style={{ color: active ? T.brand : T.ink2 }}>{label}</span>
    </button>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-[5px] border px-1.5 py-px font-sans text-[11px] font-semibold" style={{ borderColor: T.line, background: T.bg, color: T.ink2, boxShadow: `0 1px 0 ${T.line}` }}>{children}</kbd>;
}

export function Toast({ msg, action, onAction, onDone }: { msg: string; action?: string; onAction?: () => void; onDone: () => void }) {
  useEffect(() => { const t = setTimeout(onDone, 4200); return () => clearTimeout(t); }, [msg, onDone]);
  return (
    <div role="status" aria-live="polite"
         className="pointer-events-auto flex items-center gap-3 rounded-[12px] py-2.5 pl-4 pr-2 text-[14px] text-white animate-in fade-in slide-in-from-bottom-2 duration-200"
         style={{ background: "#1C2320", boxShadow: T.shadowLg }}>
      <span>{msg}</span>
      {action && <button onClick={() => { onAction?.(); onDone(); }} className="rounded-lg px-2.5 py-1 text-[14px] font-semibold transition hover:bg-white/10" style={{ color: "#6EE7B0" }}>{action}</button>}
    </div>
  );
}
