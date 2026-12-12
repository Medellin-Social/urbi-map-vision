// "Inmuebles que cumplen": ventas reales del barrio (o comuna) dentro del presupuesto,
// evaluadas con la MISMA simulación (ingreso/m² de la modalidad × área, mismos costos
// y supuestos) y con quién las tiene — para que los realtors se pasen clientes.
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useInmueblesCumplen, type InmuebleCumple, type SimulacionResponse } from "@/hooks/useCalculadora";
import { C, fmtCOP, fmtCOPd } from "./_kit";
import { modelar, type Supuestos } from "./-simFinanzas";

type Costos = { admin: number; vac: number; mant: number; seguro: number; predialPct: number; fee: number; retencion: boolean; airbnb: boolean };

const FUENTES: Record<string, string> = {
  metrocuadrado: "Metrocuadrado", fincaraiz: "Fincaraíz", habi: "Habi", casadolcecasa: "Casa Dolce Casa", medellinliving: "Medellín Living",
};

/** Ingreso neto mensual del inmueble con la misma lógica de costos que la API.
 *  Bruto = canon de arriendos comparables × (modalidad / renta larga) del barrio. */
function netoMes(l: InmuebleCumple, factorModalidad: number, c: Costos): number | null {
  if (!l.renta_comps) return null;
  const bruto = l.renta_comps * factorModalidad;
  const post = bruto * (1 - c.vac / 100);
  const fee = c.airbnb ? post * c.fee / 100 : 0;
  const ret = c.retencion && post > 1_300_000 ? post * 0.035 : 0;
  const fijos = c.admin + l.precio * (c.mant + c.seguro + c.predialPct) / 100 / 12;
  return post - fee - ret - fijos;
}

const waNum = (t: string) => { const d = t.replace(/\D/g, ""); return d.length === 10 ? `57${d}` : d; };

export type CostosSim = Costos;

/** Tarjetas visibles antes de «Ver los N». */
const MOVIL_N = 3;
const ESCRITORIO_N = 6;
/** Botón de contacto: en celular se reparten el ancho (blanco grande para el pulgar). */
const BTN = "inline-flex min-h-[40px] flex-1 items-center justify-center whitespace-nowrap rounded-lg px-3 text-[12px] sm:flex-none";

export function InmueblesCumplen({ r, sup, costos, tirBase, modalidadLabel, barrioId, factorModalidad }: {
  r: SimulacionResponse; sup: Supuestos; costos: Costos; tirBase: number | null; modalidadLabel: string; barrioId: number | null;
  /** ingreso de la modalidad elegida / ingreso de renta larga en el barrio (1 = renta larga). */
  factorModalidad: number;
}) {
  const [verTodos, setVerTodos] = useState(false);
  const { data, isLoading } = useInmueblesCumplen(barrioId, r.presupuesto_cop);

  const evaluados = (data?.items ?? []).map((l) => {
    const neto = netoMes(l, factorModalidad, costos);
    const mdl = neto != null ? modelar(l.precio, neto, sup) : null;
    const vsBarrio = l.precio_m2_mediana_barrio ? ((l.precio / l.area_m2) / l.precio_m2_mediana_barrio - 1) * 100 : null;
    const cumple = mdl?.tirPct != null && tirBase != null && mdl.tirPct >= tirBase - 0.05;
    return { l, mdl, neto, vsBarrio, cumple };
  }).sort((a, b) => (b.mdl?.tirPct ?? -99) - (a.mdl?.tirPct ?? -99));
  const nCumplen = evaluados.filter((x) => x.cumple).length;
  const visibles = verTodos ? evaluados : evaluados.slice(0, ESCRITORIO_N);

  return (
    <section className="min-w-0 rounded-2xl p-3.5 sm:p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="mb-1 text-[13.5px] font-semibold tracking-tight" style={{ color: C.ink }}>Inmuebles en venta que cumplen</div>
      <p className="mb-1 text-[11.5px] leading-snug" style={{ color: C.muted }}>
        Ventas {data?.alcance === "comuna" ? `en la comuna de ${r.barrio}` : `en ${r.barrio}`} entre {data ? `${fmtCOP(data.rango[0])} y ${fmtCOP(data.rango[1])}` : "…"}.
        {" "}Si es de otro realtor, escríbele y trabajen juntos.
      </p>
      {/* El detalle del cálculo se pliega: en celular comía media pantalla antes de la primera tarjeta. */}
      <details className="mb-3 text-[11.5px] leading-snug" style={{ color: C.muted }}>
        <summary className="cursor-pointer py-1 font-semibold" style={{ color: C.brand }}>¿Cómo se calcula?</summary>
        Con esta misma simulación ({modalidadLabel.toLowerCase()}, mismos costos y supuestos) y con el arriendo de inmuebles parecidos a cada uno.
        {tirBase != null && <> <strong style={{ color: C.ink }}>«Cumple»</strong> = rinde igual o más que el escenario de arriba ({tirBase.toFixed(1)}% al año).</>}
      </details>

      {isLoading && <div className="py-6 text-center text-[12.5px]" style={{ color: C.muted }}>Buscando inmuebles…</div>}
      {!isLoading && evaluados.length === 0 && (
        <div className="rounded-xl px-4 py-6 text-center text-[12.5px]" style={{ background: C.soft, color: C.muted }}>
          No hay ventas de vivienda en ese rango de precio en la zona. Prueba otro presupuesto o barrio.
        </div>
      )}
      {evaluados.length > 0 && (
        <div className="mb-3 text-[12px]" style={{ color: C.sub }}>
          <strong style={{ color: C.ink }}>{nCumplen}</strong> de {evaluados.length} cumplen.
        </div>
      )}

      {/* grid-cols-1 = minmax(0,1fr): sin esto la columna toma el ancho del texto truncado y la tarjeta se sale en celular. */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {visibles.map(({ l, mdl, vsBarrio, cumple }, i) => {
          const deRealtor = !!l.agente_nombre;
          const msg = encodeURIComponent(`Hola ${l.agente_nombre ?? ""}, soy realtor en Medellín Social. Tengo un cliente para tu inmueble en ${l.barrio_nombre} de ${fmtCOP(l.precio)}. ¿Lo trabajamos juntos?`);
          // Plegado: en celular 3 tarjetas, en escritorio 6; el resto con «Ver los N».
          const ocultoMovil = !verTodos && i >= MOVIL_N;
          return (
            <article key={l.id} className={`${ocultoMovil ? "hidden md:flex" : "flex"} min-w-0 flex-col gap-2.5 rounded-xl p-3`}
              style={{ border: `1.5px solid ${cumple ? C.brand : C.line}`, background: C.card }}>
              <div className="flex min-w-0 gap-3">
                <div className="h-[68px] w-[80px] shrink-0 overflow-hidden rounded-lg sm:h-[76px] sm:w-[92px]" style={{ background: C.soft }}>
                  {l.foto ? <img src={l.foto} alt="" loading="lazy" className="h-full w-full object-cover" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} />
                    : <div className="grid h-full w-full place-items-center text-xl">🏠</div>}
                </div>
                {/* Todo hace salto de línea (nada de truncate/shrink-0): en celular a esta
                    columna le quedan ~180px y la etiqueta junto al precio se salía del cuadro. */}
                <div className="min-w-0 flex-1 break-words">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[15px] font-bold tabular-nums" style={{ color: C.ink }}>{fmtCOP(l.precio)}</span>
                    {cumple
                      ? <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold" style={{ background: "#EAF5EF", color: "#0A5C36" }}>✓ Cumple</span>
                      : <span className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold" style={{ background: C.soft, color: C.sub }}>{mdl ? "Rinde menos" : "Sin datos de arriendo"}</span>}
                  </div>
                  <div className="mt-0.5 text-[12px] leading-snug" style={{ color: C.sub }}>
                    {l.tipo_inmueble ? l.tipo_inmueble[0].toUpperCase() + l.tipo_inmueble.slice(1) : "Inmueble"} · {Math.round(l.area_m2)} m²
                    {l.habitaciones ? ` · ${l.habitaciones} hab` : ""}{l.banos ? ` · ${l.banos} ${l.banos === 1 ? "baño" : "baños"}` : ""}
                  </div>
                  <div className="text-[11.5px] leading-snug" style={{ color: C.muted }}>
                    {l.barrio_nombre.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
                    {vsBarrio != null && ` · ${Math.abs(vsBarrio).toFixed(0)}% ${vsBarrio <= 0 ? "más barato" : "más caro"} que el barrio`}
                    {l.dias_en_mercado != null && ` · ${l.dias_en_mercado} días`}
                  </div>
                </div>
              </div>

              {mdl ? (
                <div className="rounded-lg px-2.5 py-2" style={{ background: C.soft }}>
                  {/* Celular: una cifra por renglón (dato a la izquierda, valor a la derecha) para
                      que se lea completa. Desde sm: las 3 en columnas. */}
                  <dl className="flex flex-col gap-1 text-[11.5px] sm:grid sm:grid-cols-3 sm:gap-2 sm:text-[11px]">
                    {[
                      ["Rentabilidad al año", mdl.tirPct != null ? `${mdl.tirPct.toFixed(1)}%` : "—"],
                      ["Te queda al mes", mdl.flujoMes < 0 ? `−${fmtCOPd(-mdl.flujoMes)}` : fmtCOPd(mdl.flujoMes)],
                      ["Plata que pones", fmtCOP(mdl.capitalPropio)],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-baseline justify-between gap-2 sm:block">
                        <dt style={{ color: C.muted }}>{k}</dt>
                        <dd className="whitespace-nowrap text-[13px] font-bold tabular-nums" style={{ color: C.ink }}>{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-1.5 text-[10.5px] leading-snug" style={{ color: C.muted }}>
                    Arriendo estimado {fmtCOPd(l.renta_comps! * factorModalidad)}/mes · {l.renta_comps_n} arriendos parecidos en {l.renta_comps_nivel === "comuna" ? "la comuna" : "el barrio"}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg px-2.5 py-2 text-[11px]" style={{ background: C.soft, color: C.muted }}>
                  No hay suficientes arriendos parecidos (mismo tipo, habitaciones y tamaño) para estimar cuánto rentaría.
                </div>
              )}

              {/* De quién es y cómo contactarlo */}
              {/* Celular: quién es arriba y botones a lo ancho abajo (pulgar). Escritorio: en una fila. */}
              <div className="flex flex-col gap-2 border-t pt-2.5 sm:flex-row sm:items-center sm:justify-between" style={{ borderColor: C.line }}>
                <div className="flex min-w-0 items-center gap-2">
                  {deRealtor && (l.agente_foto
                    ? <img src={l.agente_foto} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" />
                    : <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[12px] font-bold" style={{ background: "#EAF5EF", color: "#0A5C36" }}>{l.agente_nombre!.trim()[0]}</span>)}
                  <div className="min-w-0 leading-tight">
                    <div className="truncate text-[12.5px] font-semibold" style={{ color: C.ink }}>
                      {deRealtor ? l.agente_nombre : l.directo_dueno ? "Directo con el dueño" : FUENTES[l.fuente ?? ""] ?? l.fuente ?? "Portal"}
                    </div>
                    <div className="text-[10.5px]" style={{ color: C.muted }}>
                      {deRealtor ? "Realtor en Medellín Social" : l.directo_dueno ? "Publicado en la plataforma" : "Anuncio de portal"}
                    </div>
                  </div>
                </div>
                <div className="flex w-full gap-1.5 sm:w-auto sm:shrink-0">
                  {deRealtor && l.agente_telefono && (
                    <>
                      <a href={`https://wa.me/${waNum(l.agente_telefono)}?text=${msg}`} target="_blank" rel="noopener noreferrer"
                        className={`${BTN} font-bold text-white`} style={{ background: C.brand }}>WhatsApp</a>
                      <a href={`tel:${l.agente_telefono}`} className={`${BTN} font-semibold`}
                        style={{ border: `1px solid ${C.line}`, color: C.ink }}>Llamar</a>
                    </>
                  )}
                  {!deRealtor && l.url && (
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className={`${BTN} font-semibold`}
                      style={{ border: `1px solid ${C.line}`, color: C.ink }}>Ver anuncio ↗</a>
                  )}
                  <Link to="/listing/$id" params={{ id: String(l.id) }} className={`${BTN} font-semibold`}
                    style={{ border: `1px solid ${C.line}`, color: C.brand }}>Ficha</Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {evaluados.length > MOVIL_N && (
        <button type="button" onClick={() => setVerTodos((v) => !v)}
          className={`${evaluados.length > ESCRITORIO_N ? "" : "md:hidden"} mt-3 min-h-[44px] w-full rounded-lg text-[12.5px] font-semibold md:w-auto md:px-4`}
          style={{ color: C.brand, border: `1px solid ${C.line}` }}>
          {verTodos ? "Ver menos" : `Ver los ${evaluados.length}`}
        </button>
      )}
    </section>
  );
}
