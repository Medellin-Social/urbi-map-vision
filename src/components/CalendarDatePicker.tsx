import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, Clock } from "lucide-react";

// Calendario desplegable propio (sin dependencias): reemplaza el <input type="date">
// nativo que se ve distinto en cada navegador. Devuelve "YYYY-MM-DD".
// Paleta paper/teal — igual en /publicar y en el dashboard del realtor (ambos light).

const P = {
  ink: "#111418",
  muted: "#6E726E",
  line: "#E5E0D5",
  paper: "#FFFFFF",
  soft: "#F3F0E8",
  teal: "#0F8A4F",
  tealSoft: "#E7F4EC",
};

const DIAS = ["L", "M", "M", "J", "V", "S", "D"];
const pad = (n: number) => String(n).padStart(2, "0");
const toKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// Parse "YYYY-MM-DD" como fecha LOCAL (no UTC — `new Date("YYYY-MM-DD")` es UTC y
// corre el día un huso atrás en Colombia).
function parseKey(s?: string): Date | null {
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
// Lunes=0 … Domingo=6 (getDay da Domingo=0).
const colOf = (d: Date) => (d.getDay() + 6) % 7;

function fmtLargo(d: Date): string {
  const s = d.toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
  return s.replace(/\./g, "").replace(/\b\p{L}/u, (c) => c.toUpperCase());
}

export function CalendarDatePicker({
  value,
  onChange,
  placeholder = "Elige una fecha",
  min,
  max,
  className,
  style,
  clearable = true,
}: {
  value: string; // "YYYY-MM-DD" o ""
  onChange: (v: string) => void;
  placeholder?: string;
  min?: string; // "YYYY-MM-DD" inclusive
  max?: string; // "YYYY-MM-DD" inclusive
  className?: string;
  style?: React.CSSProperties;
  clearable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const sel = useMemo(() => parseKey(value), [value]);
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const [view, setView] = useState<Date>(() => {
    const b = sel ?? today;
    return new Date(b.getFullYear(), b.getMonth(), 1);
  });

  useEffect(() => {
    if (sel) setView(new Date(sel.getFullYear(), sel.getMonth(), 1));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open]);

  const minD = parseKey(min),
    maxD = parseKey(max);
  const disabled = (d: Date) => (minD != null && d < minD) || (maxD != null && d > maxD);

  // Celdas del mes (con huecos iniciales para alinear el día 1 a su columna).
  const cells: (Date | null)[] = [];
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  for (let i = 0; i < colOf(first); i++) cells.push(null);
  const daysIn = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
  for (let d = 1; d <= daysIn; d++) cells.push(new Date(view.getFullYear(), view.getMonth(), d));

  const monthLabel = view
    .toLocaleDateString("es-CO", { month: "long", year: "numeric" })
    .replace(/\b\p{L}/u, (c) => c.toUpperCase());

  return (
    <div ref={ref} className={`relative ${className ?? ""}`} style={style}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-sm outline-none transition focus:ring-2"
        style={{
          borderColor: open ? P.teal : P.line,
          background: P.paper,
          color: sel ? P.ink : P.muted,
          boxShadow: open ? `0 0 0 2px ${P.teal}33` : undefined,
        }}
      >
        <CalendarIcon className="h-4 w-4 shrink-0" style={{ color: P.teal }} />
        <span className="flex-1 truncate">{sel ? fmtLargo(sel) : placeholder}</span>
        {clearable && sel && (
          <span
            role="button"
            tabIndex={-1}
            aria-label="Limpiar fecha"
            onClick={(e) => {
              e.stopPropagation();
              onChange("");
            }}
            className="shrink-0 rounded px-1 text-[13px] leading-none transition hover:bg-black/10"
            style={{ color: P.muted }}
          >
            ×
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute z-50 mt-1 w-[17rem] rounded-xl border p-3 shadow-xl"
          style={{ borderColor: P.line, background: P.paper }}
        >
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="Mes anterior"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
              className="grid h-7 w-7 place-items-center rounded-lg transition hover:bg-black/5"
              style={{ color: P.teal }}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-[13px] font-bold" style={{ color: P.ink }}>
              {monthLabel}
            </span>
            <button
              type="button"
              aria-label="Mes siguiente"
              onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
              className="grid h-7 w-7 place-items-center rounded-lg transition hover:bg-black/5"
              style={{ color: P.teal }}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 gap-0.5">
            {DIAS.map((d, i) => (
              <div
                key={i}
                className="grid h-6 place-items-center text-[10px] font-bold uppercase"
                style={{ color: P.muted }}
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {cells.map((d, i) => {
              if (!d) return <div key={i} />;
              const isSel = sel != null && toKey(d) === toKey(sel);
              const isToday = toKey(d) === toKey(today);
              const dis = disabled(d);
              return (
                <button
                  key={i}
                  type="button"
                  disabled={dis}
                  onClick={() => {
                    onChange(toKey(d));
                    setOpen(false);
                  }}
                  className="grid h-8 place-items-center rounded-lg text-[13px] tabular-nums transition disabled:cursor-not-allowed disabled:opacity-25"
                  style={
                    isSel
                      ? { background: P.teal, color: "#fff", fontWeight: 700 }
                      : {
                          color: P.ink,
                          fontWeight: isToday ? 700 : 400,
                          background: isToday ? P.tealSoft : undefined,
                        }
                  }
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <div
            className="mt-2 flex items-center justify-between border-t pt-2"
            style={{ borderColor: P.line }}
          >
            <button
              type="button"
              onClick={() => {
                onChange(toKey(today));
                setOpen(false);
              }}
              className="text-[12px] font-semibold transition hover:underline"
              style={{ color: P.teal }}
            >
              Hoy
            </button>
            {clearable && (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="text-[12px] font-medium transition hover:underline"
                style={{ color: P.muted }}
              >
                Limpiar
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// Lista de horas cada 30 min (8:00 AM – 6:00 PM) para el selector de hora.
function horas(): string[] {
  const out: string[] = [];
  for (let h = 8; h <= 18; h++)
    for (const m of [0, 30]) {
      if (h === 18 && m === 30) break;
      const ampm = h < 12 ? "AM" : "PM";
      out.push(`${h <= 12 ? h : h - 12}:${pad(m)} ${ampm}`);
    }
  return out;
}

// Fecha + hora en un solo control: calendario (arriba) + hora desplegable (abajo).
// value/onChange en ISO (datetime). Sin límites de fecha: una visita manual puede
// ser pasada (ya ocurrió) o futura (agendada).
export function CalendarDateTimePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (iso: string) => void;
}) {
  const d = value ? new Date(value) : null;
  const fecha = d ? toKey(d) : "";
  const horaActual = d
    ? (() => {
        const hh = d.getHours();
        const mm = d.getMinutes();
        const ampm = hh < 12 ? "AM" : "PM";
        return `${hh % 12 === 0 ? 12 : hh % 12}:${pad(mm)} ${ampm}`;
      })()
    : "";
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayKey = toKey(today);

  function emit(fechaKey: string, horaStr: string) {
    if (!fechaKey) {
      onChange("");
      return;
    }
    const base = parseKey(fechaKey)!;
    if (horaStr) {
      const [hm, ampm] = horaStr.split(" ");
      const [hh, mm] = hm.split(":").map(Number);
      base.setHours(
        ampm === "PM" && hh !== 12 ? hh + 12 : ampm === "AM" && hh === 12 ? 0 : hh,
        mm,
        0,
        0,
      );
    } else {
      base.setHours(12, 0, 0, 0);
    }
    onChange(base.toISOString());
  }

  return (
    <div className="flex flex-col gap-2">
      <CalendarDatePicker
        value={fecha}
        clearable
        onChange={(f) => emit(f, horaActual)}
        placeholder="Elige la fecha"
      />
      <div className="relative">
        <select
          value={horaActual}
          onChange={(e) => emit(fecha || todayKey, e.target.value)}
          disabled={!fecha}
          className="w-full appearance-none rounded-lg border px-3 py-2.5 pr-9 text-sm outline-none transition focus:ring-2 disabled:opacity-50"
          style={{ borderColor: P.line, background: P.paper, color: horaActual ? P.ink : P.muted }}
        >
          <option value="">Hora (opcional)</option>
          {horas().map((h) => (
            <option key={h} value={h} style={{ color: P.ink }}>
              {h}
            </option>
          ))}
        </select>
        <Clock
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2"
          style={{ color: P.muted }}
        />
      </div>
    </div>
  );
}
