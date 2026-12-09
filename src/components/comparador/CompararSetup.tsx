import { useState } from "react";
import type { BarrioOption } from "@/lib/adapters";
import { localMatches } from "@/lib/barrioSearch";

const BRAND = "#0F8A4F";
const INK = "#111418";
const MUTED = "#6E726E";
const LINE = "#E7E2D6";
const SOFT = "#F3F0E8";

/** Paso extra al llegar al mapa desde el comparador (?comparar=1): en vez de soltar
 *  al realtor en el mapa completo, le pregunta lo mínimo — ¿venta o arriendo? ¿qué
 *  barrio? — y lo deja parado en esa zona, con la lista abierta y la bandeja lista.
 *  Hoja inferior en celular, tarjeta centrada en escritorio. */
export function CompararSetup({ allBarrios, onConfirm, onExplorar, onCerrar }: {
  allBarrios: BarrioOption[];
  onConfirm: (op: "venta" | "arriendo", barrio: BarrioOption) => void;
  /** Sin barrio: mapa completo, igual en modo comparar. */
  onExplorar: (op: "venta" | "arriendo") => void;
  onCerrar: () => void;
}) {
  const [op, setOp] = useState<"venta" | "arriendo">("venta");
  const [q, setQ] = useState("");
  const [barrio, setBarrio] = useState<BarrioOption | null>(null);
  const sugerencias = !barrio && q.trim().length >= 2 ? localMatches(allBarrios, q, 6) : [];

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center" data-testid="comparar-setup">
      <div className="absolute inset-0" style={{ background: "rgba(17,20,24,.45)" }} onClick={onCerrar} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="comparar-setup-h"
        className="relative w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl"
        style={{ background: "#FFFFFF", paddingBottom: "calc(20px + env(safe-area-inset-bottom))", boxShadow: "0 -8px 40px rgba(17,20,24,.18)" }}
      >
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full sm:hidden" style={{ background: "#D9D4C7" }} aria-hidden />
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: BRAND }}>Comparar inmuebles</div>
            <h2 id="comparar-setup-h" className="mt-1 text-[19px] font-bold leading-tight" style={{ color: INK }}>¿Qué está buscando tu cliente?</h2>
          </div>
          <button type="button" onClick={onCerrar} aria-label="Cerrar"
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-[18px]" style={{ color: MUTED, background: SOFT }}>
            ×
          </button>
        </div>

        {/* 1. Operación */}
        <div className="mt-5">
          <div className="mb-2 text-[13px] font-semibold" style={{ color: INK }}>1. ¿Venta o arriendo?</div>
          <div className="flex gap-1 rounded-xl p-1" style={{ background: SOFT, border: `1px solid ${LINE}` }}>
            {(["venta", "arriendo"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setOp(v)} aria-pressed={op === v}
                className="min-h-[44px] flex-1 rounded-lg text-[14px] font-semibold transition"
                style={op === v ? { background: BRAND, color: "#fff", boxShadow: "0 3px 10px -2px rgba(15,138,79,.35)" } : { color: "#5B5F5C" }}>
                {v === "venta" ? "Venta" : "Arriendo"}
              </button>
            ))}
          </div>
        </div>

        {/* 2. Barrio */}
        <div className="mt-4">
          <div className="mb-2 text-[13px] font-semibold" style={{ color: INK }}>2. ¿En qué barrio?</div>
          {barrio ? (
            <div className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5" style={{ background: SOFT, border: `1px solid ${LINE}` }}>
              <div className="min-w-0">
                <div className="truncate text-[14px] font-bold" style={{ color: INK }}>{barrio.nombre}</div>
                <div className="truncate text-[11.5px]" style={{ color: MUTED }}>{[barrio.comuna, barrio.municipio].filter(Boolean).join(" · ")}</div>
              </div>
              <button type="button" onClick={() => { setBarrio(null); setQ(""); }}
                className="min-h-[40px] shrink-0 rounded-lg px-3 text-[13px] font-semibold" style={{ color: BRAND }}>
                Cambiar
              </button>
            </div>
          ) : (
            <div className="relative">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Escribe un barrio (ej. Laureles)" autoComplete="off"
                aria-label="Buscar barrio" data-testid="comparar-setup-barrio"
                className="w-full rounded-xl border bg-white px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-[#0F8A4F]/30"
                style={{ borderColor: LINE, color: INK }} />
              {sugerencias.length > 0 && (
                <ul className="absolute inset-x-0 top-full z-10 mt-1 max-h-60 overflow-auto rounded-xl bg-white shadow-lg" style={{ border: `1px solid ${LINE}` }}>
                  {sugerencias.map((s) => (
                    <li key={s.id}>
                      <button type="button" onClick={() => { setBarrio(s); setQ(""); }}
                        className="flex min-h-[48px] w-full flex-col justify-center px-3 py-2 text-left hover:bg-[#F3F0E8]">
                        <span className="text-[14px] font-semibold" style={{ color: INK }}>{s.label}</span>
                        <span className="text-[11.5px]" style={{ color: MUTED }}>{[s.comuna, s.municipio].filter(Boolean).join(" · ")}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <button type="button" disabled={!barrio} onClick={() => barrio && onConfirm(op, barrio)} data-testid="comparar-setup-ir"
          className="mt-5 min-h-[50px] w-full rounded-2xl text-[15px] font-bold text-white transition disabled:opacity-50"
          style={{ background: BRAND, boxShadow: barrio ? "0 8px 20px -8px rgba(15,138,79,.6)" : "none" }}>
          Ver inmuebles para comparar
        </button>
        <button type="button" onClick={() => onExplorar(op)}
          className="mt-2 min-h-[44px] w-full rounded-2xl text-[13.5px] font-semibold" style={{ color: "#5B5F5C" }}>
          Prefiero moverme por el mapa
        </button>
      </div>
    </div>
  );
}
