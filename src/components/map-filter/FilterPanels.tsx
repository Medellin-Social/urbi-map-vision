// Paneles desplegables de la barra de filtros (precio, habitaciones, tipo, amenidades).
// Extraído tal cual de MapFilterBar.tsx (dic 2026, refactor mecánico).
import { useState, useRef, useEffect, useMemo } from "react";
import { UtensilsCrossed, Wind, WashingMachine, Snowflake, ArrowUpDown, Building2, Users, Dumbbell, Waves, Car, DoorClosed, Shield, Camera, Trees, Baby, TrainFront, Sofa } from "@/lib/icons";
import { CurrencyToggle } from "@/components/CurrencyToggle";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { C, PriceFmt, REQUISITO_OPTIONS, SharedFilters, tipoOptionsFor } from "./filterHelpers";

// ─── Dropdown panels ──────────────────────────────────────────────────────────

export const panelBase: React.CSSProperties = {
  background: "#fff", borderRadius: 12,
  border: `1px solid ${C.border}`,
  boxShadow: "0 8px 24px rgba(0,0,0,0.10)",
  padding: 16, minWidth: 240,
};

export const labelSm: React.CSSProperties = {
  fontSize: 10, color: C.muted, fontWeight: 700,
  textTransform: "uppercase", letterSpacing: "0.6px",
  marginBottom: 8, display: "block",
};

/** Chips de "Requisitos para arrendar" (multi, AND). Compartido por el panel de
 *  escritorio y la hoja móvil. */
export function RequisitosChips({ current, onChange, touch }: {
  current: string[];
  onChange: (next: string[] | null) => void;
  touch?: boolean;
}) {
  return (
    <>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {REQUISITO_OPTIONS.map(({ key, label }) => {
          const active = current.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              data-testid={`requisito-${key}`}
              onClick={() => {
                const next = active ? current.filter((k) => k !== key) : [...current, key];
                onChange(next.length === 0 ? null : next);
              }}
              style={{
                minHeight: touch ? 44 : 34, padding: "6px 12px", borderRadius: 8, fontSize: 12,
                border: `1px solid ${active ? C.teal : C.border}`,
                background: active ? C.teal : C.white, color: active ? "#fff" : C.ink, cursor: "pointer",
              }}
            >
              {label}
            </button>
          );
        })}
      </div>
      <p style={{ fontSize: 11, color: C.muted, margin: "8px 0 0", lineHeight: 1.4 }}>
        Solo muestra inmuebles cuyo anunciante dijo qué pide para arrendar.
      </p>
    </>
  );
}

function BtnGroup({
  options, current, onChange,
}: {
  options: { value: number | null; label: string }[];
  current: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
      {options.map((o) => (
        <button
          key={String(o.value)}
          onClick={() => onChange(o.value)}
          style={{
            padding: "5px 12px", borderRadius: 8, fontSize: 12,
            border: `1px solid ${current === o.value ? C.teal : C.border}`,
            background: current === o.value ? C.teal : C.white,
            color: current === o.value ? "#fff" : C.ink,
            cursor: "pointer", fontWeight: current === o.value ? 600 : 400,
            transition: "all 0.1s",
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

type PriceField = { text: string; handleChange: (raw: string) => void };

export function PrecioPanel({
  filters, isRent, onChange, onClose, lang, fmtPrice, minField, maxField, currency,
}: {
  minField?: PriceField;
  maxField?: PriceField;
  currency?: string;
  filters: SharedFilters;
  isRent: boolean;
  onChange: (f: Partial<SharedFilters>) => void;
  onClose: () => void;
  lang: string;
  fmtPrice: PriceFmt;
}) {
  // Escala hasta el precio MÁXIMO REAL de la base (/listings/precio-rango). Antes
  // había un techo fijo (2.000M venta / 50M arriendo) y >10% de la venta quedaba
  // encima: un mínimo tecleado por encima del techo dejaba las dos manijas al final
  // ("de máximo a máximo"). Con un máximo real de decenas de miles de millones la
  // escala lineal/potencia aplasta la franja típica → escala logarítmica: cada
  // orden de magnitud ocupa el mismo largo y la mediana queda cerca del centro.
  const { data: rango } = useQuery<Record<string, { max: number; q: number[] }>>({
    queryKey: ["listings-precio-rango"],
    queryFn: () => apiFetch(API_ENDPOINTS.listingsPrecioRango),
    staleTime: 60 * 60_000,
  });
  const dist = rango?.[isRent ? "arriendo" : "venta"];
  const LO = isRent ? 300_000 : 20_000_000; // inicio de la escala (posición 0 = "Mín", sin mínimo)
  // Fallback mientras carga ≈ máximos actuales de lo que el mapa muestra.
  const HI = Math.max(LO * 10, dist?.max ?? (isRent ? 50_000_000 : 47_000_000_000));
  const SPAN = Math.log(HI / LO);

  const trackRef = useRef<HTMLDivElement>(null);

  // Local drag state: the thumb follows the pointer every frame, but the
  // committed filter (→ onChange → map refetch) only updates on release.
  // Firing onChange per pointermove was pushing a full viewport refetch on
  // every pixel of drag, which is what made the slider itself feel laggy.
  // localMin 0 = sin mínimo; localMax null = sin máximo ("Máx").
  const [localMin, setLocalMin] = useState(filters.precioMin ?? 0);
  const [localMax, setLocalMax] = useState<number | null>(filters.precioMax);

  useEffect(() => {
    setLocalMin(filters.precioMin ?? 0);
    setLocalMax(filters.precioMax);
  }, [filters.precioMin, filters.precioMax, isRent]);

  // 2 cifras significativas: 734.123.456 → 730M, 1.234.567 → 1,2M.
  const nice = (v: number) => {
    const mag = Math.pow(10, Math.floor(Math.log10(v)) - 1);
    return Math.round(v / mag) * mag;
  };
  const toR = (v: number) => (v <= LO ? 0 : Math.min(1, Math.log(v / LO) / SPAN));
  const fromR = (r: number) => nice(LO * Math.exp(r * SPAN));

  const minR = toR(localMin);
  const maxR = localMax === null ? 1 : toR(localMax);

  const getRatio = (e: React.PointerEvent) => {
    if (!trackRef.current) return 0;
    const rect = trackRef.current.getBoundingClientRect();
    return Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  };

  const BARS = 30;
  const hist = useMemo(() => {
    const q = dist?.q;
    let raw: number[];
    if (q && q.length > 1) {
      // Histograma REAL: % de inmuebles en cada barra, interpolando la CDF entre
      // cuantiles (en log). La 1ª barra también se lleva lo que queda bajo LO.
      const cdf = (v: number) => {
        if (v <= q[0]) return 0;
        if (v >= q[q.length - 1]) return 1;
        let k = 0;
        while (k < q.length - 2 && q[k + 1] <= v) k++;
        const a = Math.log(q[k]), b = Math.log(q[k + 1]);
        const f = b > a ? (Math.log(v) - a) / (b - a) : 0;
        return (k + f) / (q.length - 1);
      };
      raw = Array.from({ length: BARS }, (_, i) => {
        const lo = i === 0 ? 0 : cdf(LO * Math.exp((i / BARS) * SPAN));
        return cdf(LO * Math.exp(((i + 1) / BARS) * SPAN)) - lo;
      });
    } else {
      // Mientras carga: campana aproximada centrada en la mediana típica.
      const peak = toR(isRent ? 4_500_000 : 700_000_000);
      raw = Array.from({ length: BARS }, (_, i) => Math.exp(-0.5 * (((i + 0.5) / BARS - peak) / 0.15) ** 2));
    }
    const maxH = Math.max(...raw) || 1;
    return raw.map((h) => h / maxH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dist, isRent, HI]);

  // Range labels van en spans data-i18n-skip → traducir aquí.
  const fmtMin = (v: number) => (v <= 0 ? (lang === "en" ? "Min" : "Mín") : fmtPrice(v));
  const fmtMax = (v: number | null) => (v === null ? (lang === "en" ? "Max" : "Máx") : fmtPrice(v));

  const thumbStyle: React.CSSProperties = {
    position: "absolute", bottom: 2,
    width: 20, height: 20,
    background: "#fff", borderRadius: "50%",
    border: `2.5px solid ${C.teal}`,
    boxShadow: "0 1px 5px rgba(0,0,0,0.28)",
    cursor: "ew-resize", touchAction: "none", zIndex: 2,
    transform: "translateX(-50%)",
  };

  return (
    <div style={{ ...panelBase, minWidth: 300, userSelect: "none" }}>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 6 }}><CurrencyToggle compact /></div>
      {/* Range labels */}
      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
        <span data-i18n-skip="true" style={{ fontSize: 13, fontWeight: 700, color: C.teal }}>{fmtMin(localMin)}</span>
        <span data-i18n-skip="true" style={{ fontSize: 13, fontWeight: 700, color: C.teal }}>{fmtMax(localMax)}</span>
      </div>

      {/* Typed min/max (same parser + debounce as the mobile sheet); slider and inputs share filters */}
      {minField && maxField && (
        <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          {([["Mínimo", "Precio mínimo", minField], ["Máximo", "Precio máximo", maxField]] as const).map(([ph, aria, f]) => (
            <input
              key={aria}
              type="text" inputMode="numeric" autoComplete="off" data-i18n-skip="true"
              placeholder={currency ? `${ph} (${currency})` : ph} aria-label={aria}
              value={f.text}
              onChange={(e) => f.handleChange(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              style={{ flex: 1, minWidth: 0, boxSizing: "border-box", border: `1px solid ${C.border}`, borderRadius: 8, padding: "7px 10px", fontSize: 13, outline: "none", color: C.ink, background: "#fff", userSelect: "text" }}
            />
          ))}
        </div>
      )}

      {/* Histogram + dual slider */}
      <div ref={trackRef} style={{ position: "relative", height: 76, marginBottom: 4 }}>

        {/* Histogram bars */}
        <div style={{
          position: "absolute", top: 0, left: 0, right: 0, bottom: 24,
          display: "flex", alignItems: "flex-end", gap: 2,
        }}>
          {hist.map((h, i) => {
            const barR = (i + 0.5) / BARS;
            const inRange = barR >= minR && barR <= maxR;
            return (
              <div
                key={i}
                style={{
                  flex: 1,
                  height: `${Math.max(h * 100, 4)}%`,
                  background: inRange ? C.teal : "#D4CEC5",
                  borderRadius: "2px 2px 0 0",
                  opacity: inRange ? 0.8 : 0.3,
                  transition: "background 0.07s, opacity 0.07s",
                }}
              />
            );
          })}
        </div>

        {/* Track */}
        <div style={{
          position: "absolute", bottom: 8, left: 0, right: 0,
          height: 4, background: "#E5E0D5", borderRadius: 2,
        }}>
          <div style={{
            position: "absolute",
            left: `${minR * 100}%`,
            width: `${(maxR - minR) * 100}%`,
            height: "100%", background: C.teal, borderRadius: 2,
          }} />
        </div>

        {/* Min thumb */}
        <div
          style={{ ...thumbStyle, left: `${minR * 100}%` }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = Math.min(getRatio(e), maxR - 0.02); // nunca cruza la manija del máximo
            setLocalMin(r <= 0.005 ? 0 : fromR(r));
          }}
          onPointerUp={(e) => {
            e.currentTarget.releasePointerCapture(e.pointerId);
            onChange({ precioMin: localMin <= 0 ? null : localMin });
          }}
        />

        {/* Max thumb */}
        <div
          style={{ ...thumbStyle, left: `${maxR * 100}%` }}
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const r = Math.max(getRatio(e), minR + 0.02);
            setLocalMax(r >= 0.995 ? null : fromR(r)); // extremo derecho = sin máximo
          }}
          onPointerUp={(e) => {
            e.currentTarget.releasePointerCapture(e.pointerId);
            onChange({ precioMax: localMax });
          }}
        />
      </div>

      <button
        onClick={onClose}
        style={{
          width: "100%", padding: "8px", borderRadius: 8,
          background: C.teal, color: "#fff", border: "none",
          fontSize: 12, fontWeight: 600, cursor: "pointer",
        }}
      >
        Aplicar
      </button>
    </div>
  );
}

// ─── AreaPanel ────────────────────────────────────────────────────────────────

// ─── HabBanosPanel ───────────────────────────────────────────────────────────

export function HabBanosPanel({
  filters, onChange,
}: {
  filters: SharedFilters;
  onChange: (f: Partial<SharedFilters>) => void;
}) {
  const HAB_OPTS = [
    { value: null as number | null, label: "Cualquiera" },
    { value: 0, label: "Studio (0)" },
    { value: 1, label: "1" },
    { value: 2, label: "2" },
    { value: 3, label: "3" },
    { value: 4, label: "4+" },
  ];
  const OPTS = [
    { value: null as number | null, label: "Cualquiera" },
    { value: 1, label: "1" },
    { value: 2, label: "2" },
    { value: 3, label: "3" },
    { value: 4, label: "4+" },
  ];
  return (
    <div style={{ ...panelBase, minWidth: 240 }}>
      <span style={labelSm}>Habitaciones</span>
      <BtnGroup options={HAB_OPTS} current={filters.habitaciones} onChange={(v) => onChange({ habitaciones: v })} />
      <div style={{ marginTop: 14 }}>
        <span style={labelSm}>Baños</span>
        <BtnGroup options={OPTS} current={filters.banos} onChange={(v) => onChange({ banos: v })} />
      </div>
      {(filters.habitaciones !== null || filters.banos !== null) && (
        <div style={{ marginTop: 12, paddingTop: 10, borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end" }}>
          <button
            onClick={() => onChange({ habitaciones: null, banos: null })}
            style={{ fontSize: 12, color: C.muted, background: "none", border: "none", cursor: "pointer" }}
          >
            Limpiar
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Tipo de inmueble ───────────────────────────────────────────────────────────

export function TipoPanel({
  filters, onChange,
}: {
  filters: SharedFilters;
  onChange: (f: Partial<SharedFilters>) => void;
}) {
  const sel = filters.tipoInmueble ?? [];
  const toggle = (value: string) => {
    const next = sel.includes(value) ? sel.filter((v) => v !== value) : [...sel, value];
    onChange({ tipoInmueble: next.length === 0 ? null : next });
  };
  return (
    <div style={{ ...panelBase, minWidth: 200, padding: "12px 8px" }}>
      <span style={{ ...labelSm, padding: "0 8px" }}>Tipo de inmueble</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 2, marginTop: 8 }}>
        {tipoOptionsFor(filters.segmento).map((opt) => {
          const active = sel.includes(opt.value);
          return (
            <div
              key={opt.value}
              role="checkbox"
              aria-checked={active}
              onClick={() => toggle(opt.value)}
              style={{
                display: "flex", alignItems: "center", gap: 8,
                width: "100%", padding: "8px 10px", borderRadius: 7,
                cursor: "pointer", fontSize: 13, userSelect: "none",
                background: active ? C.teal : "transparent",
                color: active ? "#fff" : C.ink,
                fontWeight: active ? 600 : 400,
              }}
              onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = C.surface; }}
              onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = "transparent"; }}
            >
              <span style={{
                width: 16, height: 16, borderRadius: 4, flexShrink: 0,
                border: `2px solid ${active ? "#fff" : C.border}`,
                background: active ? "rgba(255,255,255,0.2)" : "transparent",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                {active && (
                  <svg width="9" height="7" viewBox="0 0 10 8" fill="none">
                    <path d="M1 4L3.5 6.5L9 1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                )}
              </span>
              {opt.label}
            </div>
          );
        })}
      </div>
      {sel.length > 0 && (
        <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px solid ${C.border}`, display: "flex", justifyContent: "flex-end" }}>
          <button
            onClick={() => onChange({ tipoInmueble: null })}
            style={{ fontSize: 12, color: C.muted, background: "none", border: "none", cursor: "pointer", padding: "0 8px" }}
          >
            Limpiar
          </button>
        </div>
      )}
    </div>
  );
}

// ─── Amenidades ───────────────────────────────────────────────────────────────

type AmenItem = { key: string; label: string; Icon: React.ElementType };

export const AMENIDADES_GROUPS: { id: string; label: string; items: AmenItem[] }[] = [
  {
    id: "interior",
    label: "INTERIOR",
    items: [
      { key: "amoblado",         label: "Amoblado",          Icon: Sofa },
      { key: "cocina_integral",  label: "Cocina integral",   Icon: UtensilsCrossed },
      { key: "aire_acondicionado", label: "Aire acondicionado", Icon: Snowflake },
      { key: "balcon",           label: "Balcón / Terraza",  Icon: Wind },
      { key: "lavanderia",       label: "Lavandería",        Icon: WashingMachine },
    ],
  },
  {
    id: "edificio",
    label: "EDIFICIO Y CONJUNTO",
    items: [
      { key: "ascensor",               label: "Ascensor",              Icon: ArrowUpDown },
      { key: "conjunto_cerrado",       label: "Conjunto cerrado",      Icon: Building2 },
      { key: "salon_comunal",          label: "Salón comunal",         Icon: Users },
      { key: "gimnasio",               label: "Gimnasio",              Icon: Dumbbell },
      { key: "piscina",                label: "Piscina",               Icon: Waves },
      { key: "parqueadero_visitantes", label: "Parqueadero visitantes",Icon: Car },
      { key: "porteria",               label: "Portería",              Icon: DoorClosed },
    ],
  },
  {
    id: "seguridad",
    label: "SEGURIDAD Y ENTORNO",
    items: [
      { key: "vigilancia",  label: "Vigilancia 24h",        Icon: Shield },
      { key: "camaras",     label: "Cámaras de seguridad",  Icon: Camera },
      { key: "zonas_verdes",label: "Zonas verdes",          Icon: Trees },
      { key: "zona_ninos",  label: "Zona de niños",         Icon: Baby },
      { key: "transporte",  label: "Cerca al transporte",   Icon: TrainFront },
    ],
  },
];

export function AmenidadesPanel({
  current,
  onChange,
  onClose,
}: {
  current: string[];
  onChange: (keys: string[]) => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState<string[]>(current);

  const toggleKey = (key: string) =>
    setPending((prev) => prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]);

  const clearAll = () => setPending([]);

  const apply = () => { onChange(pending); onClose(); };

  const ICON_COLOR = "#6E726E";

  return (
    <div style={{ ...panelBase, width: 320, padding: 0, display: "flex", flexDirection: "column" }}>
      {/* Scrollable body */}
      <div style={{ overflowY: "auto", maxHeight: "min(460px, 70dvh)", padding: "12px 16px 4px" }}>
        {AMENIDADES_GROUPS.map((group, gi) => (
          <div key={group.id}>
            <span style={{
              display: "block", fontSize: 10, fontWeight: 700, letterSpacing: "0.5px",
              textTransform: "uppercase", color: C.muted,
              padding: gi === 0 ? "4px 0 6px" : "10px 0 6px",
              borderTop: gi > 0 ? `1px solid ${C.border}` : "none",
            }}>
              {group.label}
            </span>
            {group.items.map(({ key, label, Icon }) => {
              const checked = pending.includes(key);
              return (
                <div
                  key={key}
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => toggleKey(key)}
                  style={{
                    display: "flex", alignItems: "center", gap: 10,
                    padding: "7px 6px", borderRadius: 7, cursor: "pointer",
                    userSelect: "none",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.background = C.surface; }}
                  onMouseLeave={(e) => { e.currentTarget.style.background = "transparent"; }}
                >
                  <Icon size={16} color={checked ? C.teal : ICON_COLOR} strokeWidth={1.8} />
                  <span style={{ flex: 1, fontSize: 13, color: C.ink }}>{label}</span>
                  <span style={{
                    width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                    border: `2px solid ${checked ? C.teal : C.border}`,
                    background: checked ? C.teal : "transparent",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    transition: "all 0.12s",
                  }}>
                    {checked && (
                      <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
                        <path d="M1 4L3.5 6.5L9 1" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {/* Footer */}
      <div style={{
        display: "flex", gap: 8, padding: "12px 16px",
        borderTop: `1px solid ${C.border}`,
        background: "#fff",
      }}>
        <button
          onClick={clearAll}
          style={{
            flex: 1, padding: "8px", borderRadius: 8,
            border: `1px solid ${C.border}`, background: "transparent",
            color: C.muted, fontSize: 12, cursor: "pointer",
          }}
        >
          Limpiar
        </button>
        <button
          onClick={apply}
          disabled={pending.length === 0 && current.length === 0}
          style={{
            flex: 1, padding: "8px", borderRadius: 8, border: "none",
            background: (pending.length > 0 || current.length > 0) ? C.teal : C.border,
            color: (pending.length > 0 || current.length > 0) ? "#fff" : C.muted,
            fontSize: 12, fontWeight: 600, cursor: "pointer",
          }}
        >
          {pending.length > 0 ? `Aplicar (${pending.length})` : "Aplicar"}
        </button>
      </div>
    </div>
  );
}
