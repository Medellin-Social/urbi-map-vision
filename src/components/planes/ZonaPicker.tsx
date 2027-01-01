import { useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, MapPin, Search, X } from "lucide-react";
import { K } from "@/design/tokens";
import { useT } from "@/lib/i18n";
import { TriBar } from "@/components/planes/PlanKit";

export type Nivel = "barrio" | "comuna";
export type Zona = {
  zona_nivel: Nivel; zona_codigo: string; nombre: string; nivel: string;
  precio_mensual: number; cuota_activacion?: number; primer_pago?: number; cupos: number; municipio?: string; moneda?: string;
};
export type ZonasOut = { barrios: Zona[]; comunas: Zona[]; capacidad: Record<Nivel, number> };

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO") + " COP";
// La tabla de precios mezcla zonas reales (USD) y de ejemplo (COP); formatea por zona.
export const money = (n: number, moneda?: string) =>
  moneda === "USD" ? "$" + Math.round(n).toLocaleString("en-US") + " USD" : cop(n);

const R = 6;
type Sort = "default" | "name" | "spots";

const css = `
.zp-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:20px;align-items:start}
@media(min-width:900px){.zp-grid{grid-template-columns:minmax(0,1fr) 400px;gap:32px}.zp-aside{position:sticky;top:24px}}
@media(max-width:479px){.zp-row{padding:13px 14px 13px 12px;gap:4px 10px}}
.zp-row{width:100%;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 16px;align-items:center;padding:14px 18px 14px 16px;border:none;border-bottom:1px solid ${K.line};border-left:3px solid transparent;background:#fff;text-align:left;font-family:inherit;cursor:pointer;transition:background .12s}
.zp-row:hover:not(:disabled){background:${K.paper}}
.zp-row[aria-pressed=true]{background:${K.azulLight};border-left-color:${K.azul}}
.zp-row:disabled{cursor:not-allowed}
.zp-row:focus-visible,.zp-seg button:focus-visible,.zp-in:focus-visible,.zp-cta:focus-visible{outline:2px solid ${K.azul};outline-offset:-2px}
.zp-seg{display:flex;border:1px solid ${K.line};border-radius:${R}px;overflow:hidden;background:#fff}
.zp-seg button{flex:1;padding:9px 6px;white-space:nowrap;border:none;background:#fff;font:inherit;font-size:13.5px;font-weight:500;color:${K.muted};cursor:pointer;transition:background .12s,color .12s}
.zp-seg button+button{border-left:1px solid ${K.line}}
.zp-seg button[aria-pressed=true]{background:${K.azul};color:#fff;font-weight:600}
.zp-cta{transition:filter .12s}.zp-cta:hover:not(:disabled){filter:brightness(.94)}
`;

/** Cupos como casillas: ocupados llenos, libres vacíos. */
function Seats({ total, free, size = 9 }: { total: number; free: number; size?: number }) {
  const taken = Math.max(0, total - free);
  return (
    <span aria-hidden style={{ display: "inline-flex", gap: 3 }}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} style={{ width: size, height: size, borderRadius: 2, boxSizing: "border-box", background: i < taken ? K.tertiary : "transparent", border: `1.5px solid ${i < taken ? K.tertiary : K.teal}` }} />
      ))}
    </span>
  );
}

export function ZonaPicker({ data, isLoading, isError, nivel, onNivel, sel, onSel, onBuy, busy, msg, loggedIn, referral }: {
  data?: ZonasOut; isLoading: boolean; isError: boolean;
  nivel: Nivel; onNivel: (n: Nivel) => void;
  sel: string | null; onSel: (code: string) => void;
  onBuy: () => void; busy: boolean; msg: { ok: boolean; text: string } | null;
  loggedIn: boolean; referral: ReactNode;
}) {
  const t = useT();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("default");
  const [tope, setTope] = useState(80);
  const aside = useRef<HTMLDivElement>(null);

  const all = (nivel === "barrio" ? data?.barrios : data?.comunas) ?? [];
  const cap = data?.capacidad?.[nivel] ?? (nivel === "barrio" ? 2 : 4);
  const filtradas = useMemo(() => {
    const f = q.trim().toLowerCase();
    const rows = f ? all.filter((z) => z.nombre.toLowerCase().includes(f)) : all.slice();
    // Los asentamientos van al final del orden recomendado; el resto conserva el de la API.
    if (sort === "default") rows.sort((a, b) => Number(/^asentamiento/i.test(a.nombre)) - Number(/^asentamiento/i.test(b.nombre)));
    if (sort === "name") rows.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    if (sort === "spots") rows.sort((a, b) => b.cupos - a.cupos);
    return rows;
  }, [all, q, sort]);
  const lista = filtradas.slice(0, tope);
  const zona = all.find((z) => z.zona_codigo === sel) ?? null;
  const libres = all.filter((z) => z.cupos > 0).length;

  const pick = (code: string) => {
    onSel(code);
    // En pantallas angostas el resumen queda debajo de la lista: llévalo a la vista.
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 899px)").matches) {
      requestAnimationFrame(() => aside.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
    }
  };
  const muni = (z: Zona) => (z.municipio && z.municipio !== "MEDELLIN" ? z.municipio.charAt(0) + z.municipio.slice(1).toLowerCase() : null);
  const unidad = nivel === "barrio" ? t("barrios", "neighborhoods") : t("comunas", "communes");

  return (
    <section id="zona" style={{ scrollMarginTop: 16 }}>
      <style>{css}</style>
      <div style={{ marginBottom: 20 }}>
        <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.rojo }}>
          {t("Cupos limitados", "Limited spots")}
        </p>
        <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.6rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink }}>
          {t("Elige tu zona", "Choose your zone")}
        </h2>
        <p style={{ margin: "6px 0 0", fontSize: 14.5, color: K.muted, lineHeight: 1.55 }}>
          {t(`Máximo ${data?.capacidad?.barrio ?? 2} agentes por barrio y ${data?.capacidad?.comuna ?? 4} por comuna. Escoge dónde quieres que te vean primero.`,
             `At most ${data?.capacidad?.barrio ?? 2} agents per neighborhood and ${data?.capacidad?.comuna ?? 4} per commune. Pick where you want to be seen first.`)}
        </p>
      </div>

      <div className="zp-grid">
        {/* ── Lista ── */}
        <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: R, overflow: "hidden" }}>
          <div style={{ padding: 16, borderBottom: `1px solid ${K.line}`, display: "grid", gap: 12 }}>
            <div className="zp-seg" role="group" aria-label={t("Nivel de zona", "Zone level")}>
              {(["barrio", "comuna"] as Nivel[]).map((n) => (
                <button key={n} type="button" aria-pressed={nivel === n} onClick={() => { onNivel(n); setQ(""); }}>
                  {n === "barrio" ? t("Barrio", "Neighborhood") : t("Comuna", "Commune")}
                  {data && <span style={{ marginLeft: 6, opacity: 0.7, fontVariantNumeric: "tabular-nums" }}>{(n === "barrio" ? data.barrios : data.comunas).length}</span>}
                </button>
              ))}
            </div>
            <div style={{ position: "relative" }}>
              <Search size={16} aria-hidden style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: K.tertiary }} />
              <input
                className="zp-in" value={q} onChange={(e) => setQ(e.target.value)}
                placeholder={t("Buscar por nombre…", "Search by name…")} aria-label={t("Buscar zona", "Search zone")}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 36px 10px 36px", border: `1px solid ${K.line}`, borderRadius: R, fontSize: 14, fontFamily: "inherit", background: "#fff", color: K.ink }}
              />
              {q && (
                <button type="button" onClick={() => setQ("")} aria-label={t("Borrar búsqueda", "Clear search")}
                  style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", width: 28, height: 28, border: "none", background: "none", cursor: "pointer", color: K.muted, display: "grid", placeItems: "center" }}>
                  <X size={16} aria-hidden />
                </button>
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 12.5, color: K.muted }}>
              <span aria-live="polite">
                {data ? t(`${lista.length} de ${all.length} ${unidad} · ${libres} con cupo`, `${lista.length} of ${all.length} ${unidad} · ${libres} with spots`) : " "}
              </span>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <span>{t("Ordenar", "Sort")}</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="zp-in"
                  style={{ padding: "5px 8px", border: `1px solid ${K.line}`, borderRadius: R, fontFamily: "inherit", fontSize: 12.5, color: K.ink, background: "#fff" }}>
                  <option value="default">{t("Recomendado", "Recommended")}</option>
                  <option value="name">{t("Nombre A–Z", "Name A–Z")}</option>
                  <option value="spots">{t("Más cupos", "Most spots")}</option>
                </select>
              </label>
            </div>
          </div>

          <div role="group" aria-label={t("Zonas disponibles", "Available zones")} style={{ maxHeight: 460, overflowY: "auto" }}>
            {isLoading && Array.from({ length: 5 }, (_, i) => (
              <div key={i} aria-hidden style={{ padding: "16px 18px", borderBottom: `1px solid ${K.line}` }}>
                <div style={{ height: 14, width: `${50 + (i % 3) * 12}%`, background: K.surface, borderRadius: 3 }} />
                <div style={{ height: 10, width: "28%", background: K.surface, borderRadius: 3, marginTop: 8 }} />
              </div>
            ))}
            {isError && <p style={{ margin: 0, padding: 18, color: K.rojo, fontSize: 14 }}>{t("No pudimos cargar las zonas. Recarga la página.", "We couldn't load the zones. Reload the page.")}</p>}
            {!isLoading && !isError && lista.length === 0 && (
              <div style={{ padding: "28px 18px", textAlign: "center", color: K.muted, fontSize: 14 }}>
                {t("Ninguna zona coincide con", "No zone matches")} <strong style={{ color: K.ink }}>“{q}”</strong>.{" "}
                <button type="button" onClick={() => setQ("")} style={{ border: "none", background: "none", padding: 0, color: K.tealDeep, fontWeight: 600, cursor: "pointer", font: "inherit", textDecoration: "underline" }}>{t("Ver todas", "Show all")}</button>
              </div>
            )}
            {lista.map((z) => {
              const lleno = z.cupos === 0;
              const ultimo = z.cupos === 1;
              return (
                <button key={z.zona_codigo} type="button" className="zp-row" disabled={lleno} aria-pressed={z.zona_codigo === sel} onClick={() => pick(z.zona_codigo)} style={{ opacity: lleno ? 0.55 : 1 }}>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: K.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{z.nombre}</span>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 4, fontSize: 12.5, color: K.muted }}>
                      <Seats total={cap} free={z.cupos} />
                      <span>
                        {lleno ? t("Sin cupos", "Full")
                          : ultimo ? <strong style={{ color: K.rojo, fontWeight: 600 }}>{t("Último cupo", "Last spot")}</strong>
                          : t(`${z.cupos} de ${cap} cupos`, `${z.cupos} of ${cap} spots`)}
                      </span>
                      {muni(z) && <span>· {muni(z)}</span>}
                    </span>
                  </span>
                  <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    <span style={{ display: "block", fontSize: 15, fontWeight: 600, color: K.ink, fontVariantNumeric: "tabular-nums" }}>{money(z.precio_mensual, z.moneda)}</span>
                    <span style={{ fontSize: 12, color: K.muted }}>{t("por mes", "per month")}</span>
                  </span>
                </button>
              );
            })}
            {filtradas.length > lista.length && (
              <button type="button" onClick={() => setTope((n) => n + 80)} style={{ width: "100%", minHeight: 48, border: "none", background: "none", color: K.azul, fontFamily: "inherit", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
                {t(`Ver más (${filtradas.length - lista.length})`, `Show more (${filtradas.length - lista.length})`)}
              </button>
            )}
          </div>
        </div>

        {/* ── Resumen ── */}
        <div ref={aside} className="zp-aside" style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: R, overflow: "hidden" }}>
         {zona ? <TriBar /> : <div aria-hidden style={{ height: 3, background: K.line }} />}
         <div style={{ padding: 24 }}>
          {!zona ? (
            <div style={{ textAlign: "center", padding: "20px 4px" }}>
              <MapPin size={28} aria-hidden style={{ color: K.tertiary }} />
              <p style={{ margin: "12px 0 4px", fontFamily: K.serif, fontSize: "1.15rem", fontWeight: 600, color: K.ink }}>{t("Elige una zona", "Pick a zone")}</p>
              <p style={{ margin: 0, fontSize: 13.5, color: K.muted, lineHeight: 1.55 }}>
                {t("Verás aquí el precio, los cupos libres y el total antes de pagar.", "You'll see the price, free spots and total here before you pay.")}
              </p>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 20 }}>
              <div>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: K.muted }}>
                  {zona.zona_nivel === "barrio" ? t("Barrio", "Neighborhood") : t("Comuna", "Commune")}{zona.nivel ? ` · ${t("Nivel", "Level")} ${zona.nivel}` : ""}
                </p>
                <h3 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.5rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink, lineHeight: 1.15 }}>{zona.nombre}</h3>
                {muni(zona) && <p style={{ margin: "2px 0 0", fontSize: 13, color: K.muted }}>{muni(zona)}</p>}
                <p style={{ margin: "10px 0 0", display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: K.muted }}>
                  <Seats total={cap} free={zona.cupos} size={10} />
                  {t(`Quedan ${zona.cupos} de ${cap} cupos`, `${zona.cupos} of ${cap} spots left`)}
                </p>
              </div>

              <dl style={{ margin: 0, borderTop: `1px solid ${K.line}` }}>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", fontSize: 13.5, color: K.muted }}>
                  <dt>{t("Precio mensual", "Monthly price")}</dt>
                  <dd style={{ margin: 0, color: K.ink, fontVariantNumeric: "tabular-nums" }}>{money(zona.precio_mensual, zona.moneda)}</dd>
                </div>
                {!!zona.cuota_activacion && !!zona.primer_pago && (<>
                <div style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", fontSize: 13.5, color: K.muted, borderTop: `1px solid ${K.line}` }}>
                  <dt>{t("Activación, una sola vez", "One-time activation")}</dt>
                  <dd style={{ margin: 0, color: K.ink, fontVariantNumeric: "tabular-nums" }}>{money(zona.cuota_activacion, zona.moneda)}</dd>
                </div>
                <div data-testid="primer-pago" style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", fontSize: 15, fontWeight: 600, color: K.ink, borderTop: `1px solid ${K.line}` }}>
                  <dt>{t("Hoy pagas", "You pay today")}</dt>
                  <dd style={{ margin: 0, fontVariantNumeric: "tabular-nums" }}>{money(zona.primer_pago, zona.moneda)}</dd>
                </div>
                </>)}
              </dl>

              {referral}

              <div>
                <button type="button" className="zp-cta" onClick={onBuy} disabled={busy}
                  style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, background: K.teal, color: "#fff", border: "none", borderRadius: R, minHeight: 48, fontWeight: 600, fontSize: 15, cursor: busy ? "wait" : "pointer", fontFamily: "inherit" }}>
                  {busy ? t("Un momento…", "One moment…") : loggedIn ? t("Pagar y activar", "Pay and activate") : t("Inicia sesión para continuar", "Sign in to continue")}
                  {!busy && <ArrowRight size={16} aria-hidden />}
                </button>
                {!loggedIn && (
                  <p style={{ margin: "10px 0 0", fontSize: 12.5, color: K.muted, textAlign: "center" }}>
                    {t("¿Aún no eres agente?", "Not an agent yet?")} <a href="/agentes/registro" style={{ color: K.tealDeep, fontWeight: 600 }}>{t("Regístrate", "Sign up")}</a>
                  </p>
                )}
                {msg && <p role="status" style={{ margin: "12px 0 0", fontSize: 13, color: msg.ok ? K.tealDeep : K.rojo, lineHeight: 1.5 }}>{msg.text}</p>}
              </div>

              <p style={{ margin: 0, display: "flex", gap: 6, alignItems: "flex-start", fontSize: 12, color: K.tertiary, lineHeight: 1.5 }}>
                <Check size={14} aria-hidden style={{ flexShrink: 0, marginTop: 1 }} />
                {t("Pago mensual seguro con Stripe. La moneda se indica junto a cada zona.", "Secure monthly payment via Stripe. The currency is shown next to each zone.")}
              </p>
            </div>
          )}
         </div>
        </div>
      </div>
    </section>
  );
}
