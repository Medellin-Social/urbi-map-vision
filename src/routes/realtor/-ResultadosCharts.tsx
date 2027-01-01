// Gráficas de Resultados (vista periódica, no la rutina diaria — ver AGENTS.md).
// Misma idea que el panel de Embajador (barras por mes + embudo), en la paleta del
// dashboard (_kit C: categórica validada CVD). Cada gráfica responde "¿y qué hago?".
import type { ReactNode } from "react";
import type { Resultados, ResultadosMes, ResultadosListing } from "@/hooks/useRealtorDashboard";
import { useLang } from "@/lib/i18n";
import { C, fmt, fmtCOP } from "./_kit";

const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const mesCorto = (m: string) => MES[Number(m.slice(5, 7)) - 1] ?? m;
const GRIS = "#B9BDB9"; // "promedio"/referencia: neutro, nunca un color de serie

/** Ir a otra sección del dashboard (el dashboard lee ?section= al cargar). */
export const irA = (section: string) => `/realtor/dashboard?section=${section}`;

function Panel({ titulo, sub, derecha, children }: { titulo: string; sub?: string; derecha?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl p-5" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-[13.5px] font-semibold tracking-tight" style={{ color: C.ink }}>{titulo}</h3>
          {sub && <p className="mt-0.5 text-[11.5px] leading-snug" style={{ color: C.muted }}>{sub}</p>}
        </div>
        {derecha}
      </div>
      {children}
    </section>
  );
}

function Leyenda({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-[11.5px]" style={{ color: C.sub }}>
      {items.map((s) => (
        <span key={s.label} className="inline-flex items-center gap-1.5">
          <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: s.color }} />{s.label}
        </span>
      ))}
    </div>
  );
}

// ── Barras agrupadas por mes (6 meses) ───────────────────────────────────────
type Serie = { key: keyof ResultadosMes; label: string; color: string };

export function MesBars({ titulo, sub, data, series, pie }: {
  titulo: string; sub?: string; data: ResultadosMes[]; series: Serie[]; pie?: ReactNode;
}) {
  const val = (d: ResultadosMes, k: keyof ResultadosMes) => Number(d[k] ?? 0);
  const max = Math.max(1, ...data.flatMap((d) => series.map((s) => val(d, s.key))));
  const hay = data.some((d) => series.some((s) => val(d, s.key) > 0));
  // Etiqueta directa en el último mes CON datos (el mes en curso suele ir en cero).
  const ult = [...data].reverse().find((d) => series.some((s) => val(d, s.key) > 0));
  return (
    <Panel titulo={titulo} sub={sub} derecha={series.length > 1 ? <Leyenda items={series} /> : undefined}>
      <div
        role="img"
        aria-label={data.map((d) => `${mesCorto(d.mes)}: ${series.map((s) => `${val(d, s.key)} ${s.label}`).join(", ")}`).join("; ")}
        className="grid items-end gap-2"
        style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)`, height: 132, borderBottom: `1px solid ${C.line}` }}
      >
        {data.map((d) => (
          <div key={d.mes} className="flex h-full items-end justify-center gap-[2px]">
            {series.map((s) => {
              const v = val(d, s.key);
              const esUlt = d === ult;
              return (
                <div key={String(s.key)} className="group relative flex h-full w-[38%] max-w-[22px] flex-col justify-end"
                  title={`${mesCorto(d.mes)} · ${s.label}: ${fmt(v)}`}>
                  {/* Etiqueta directa solo en el mes actual (selectiva, no en cada barra). */}
                  {esUlt && v > 0 && (
                    <span className="mb-0.5 text-center text-[10px] font-semibold tabular-nums" style={{ color: C.ink }}>{fmt(v)}</span>
                  )}
                  <div className="w-full rounded-t-[4px] transition-opacity group-hover:opacity-80"
                    style={{ height: `${v ? Math.max(4, (v / max) * 100) : 2}%`, background: v ? s.color : C.line }} />
                  <span className="pointer-events-none absolute -top-7 left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-white group-hover:block"
                    style={{ background: C.ink }}>{s.label}: {fmt(v)}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div aria-hidden className="mt-1.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>
        {data.map((d) => <span key={d.mes} className="text-center text-[11px] capitalize" style={{ color: C.muted }}>{mesCorto(d.mes)}</span>)}
      </div>
      {!hay ? (
        <p className="mt-3 text-[12px]" style={{ color: C.muted }}>Aún sin movimiento en estos 6 meses.</p>
      ) : pie ? <div className="mt-3 text-[12px] leading-snug" style={{ color: C.sub }}>{pie}</div> : null}
    </Panel>
  );
}

// ── Tiempo de respuesta por mes, con la meta de 4 h ─────────────────────────
export function RespuestaMes({ data }: { data: ResultadosMes[] }) {
  const META = 4;
  const vals = data.map((d) => d.resp_horas);
  const hay = vals.some((v) => v != null);
  const max = Math.max(META * 2, ...vals.map((v) => v ?? 0));
  const metaPct = (META / max) * 100;
  const ultimo = [...vals].reverse().find((v) => v != null) ?? null;
  return (
    <Panel titulo="Qué tan rápido respondes las visitas"
      sub="Horas desde que piden la visita hasta que respondes (mediana del mes). Menos es mejor."
      derecha={<Leyenda items={[{ label: "Tus horas", color: C.cat[0] }, { label: "Meta: 4 h", color: C.ink }]} />}>
      <div className="relative" style={{ height: 132, borderBottom: `1px solid ${C.line}` }}>
        <div className="absolute inset-x-0 border-t-2 border-dashed" style={{ bottom: `${metaPct}%`, borderColor: C.ink, opacity: 0.55 }} />
        <span className="absolute right-0 text-[10px] font-semibold" style={{ bottom: `calc(${metaPct}% + 2px)`, color: C.ink }}>4 h</span>
        <div className="relative grid h-full items-end gap-2" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}
          role="img" aria-label={data.map((d) => `${mesCorto(d.mes)}: ${d.resp_horas ?? "sin visitas"} horas`).join("; ")}>
          {data.map((d) => (
            <div key={d.mes} className="group relative flex h-full items-end justify-center" title={`${mesCorto(d.mes)}: ${d.resp_horas == null ? "sin visitas" : `${d.resp_horas} h`}`}>
              <div className="w-[40%] max-w-[26px] rounded-t-[4px]"
                style={{ height: d.resp_horas == null ? "2%" : `${Math.max(4, (d.resp_horas / max) * 100)}%`, background: d.resp_horas == null ? C.line : C.cat[0] }} />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden className="mt-1.5 grid gap-2" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>
        {data.map((d) => <span key={d.mes} className="text-center text-[11px] capitalize" style={{ color: C.muted }}>{mesCorto(d.mes)}</span>)}
      </div>
      <p className="mt-3 text-[12px] leading-snug" style={{ color: C.sub }}>
        {!hay ? "Aún no has respondido visitas en estos meses."
          : ultimo! <= META ? <>✅ Vas en <strong>{ultimo} h</strong>: dentro de la meta. Así los clientes llegan calientes.</>
          : <>Vas en <strong>{ultimo} h</strong>. Bajar de 4 h es lo que más sube tu puntaje (hasta 35 puntos): activa avisos y responde desde la Bandeja.</>}
      </p>
    </Panel>
  );
}

// ── Tú vs el promedio de los realtors ───────────────────────────────────────
type Comp = { label: string; yo: number | null; prom: number | null; fmt: (v: number) => string; menorMejor?: boolean; tope?: number; nota: string };

export function VsPromedio({ r }: { r: Resultados }) {
  const vp = r.vs_promedio;
  const filas = ([
    { label: "Aceptas los clientes que te llegan", yo: vp.aceptacion_pct.yo, prom: vp.aceptacion_pct.promedio, fmt: (v) => `${Math.round(v)}%`, tope: 100, nota: "Toma los leads antes de que vuelvan al pool." },
    { label: "Horas en responder una visita", yo: vp.respuesta_horas.yo, prom: vp.respuesta_horas.promedio, fmt: (v) => `${v.toFixed(1)} h`, menorMejor: true, nota: "Responde desde el celular apenas llegue el aviso." },
    { label: "Clientes que sí llegan a la visita", yo: vp.asistencia_pct.yo, prom: vp.asistencia_pct.promedio, fmt: (v) => `${Math.round(v)}%`, tope: 100, nota: "Confirma por WhatsApp el día antes. No baja tu puntaje." },
    { label: "Cierres reportados (12 meses)", yo: vp.cierres_12m.yo, prom: vp.cierres_12m.promedio, fmt: (v) => `${Math.round(v)}`, nota: "Repórtalos con matrícula y cédula catastral." },
  ] satisfies Comp[] as Comp[]).filter((f) => f.yo != null || f.prom != null);
  if (filas.length === 0) return null;
  return (
    <Panel titulo="Tú frente a los demás realtors"
      sub={vp.n_realtors >= 2 ? `Promedio de ${vp.n_realtors} realtors activos en la plataforma (90 días; cierres en 12 meses).` : "Aún hay pocos realtors activos para un promedio confiable."}
      derecha={<Leyenda items={[{ label: "Tú", color: C.cat[0] }, { label: "Promedio", color: GRIS }]} />}>
      <div className="flex flex-col gap-4">
        {filas.map((f) => {
          const max = f.tope ?? Math.max(1, (f.yo ?? 0), (f.prom ?? 0)) * 1.15;
          const mejor = f.yo != null && f.prom != null ? (f.menorMejor ? f.yo <= f.prom : f.yo >= f.prom) : null;
          const bar = (v: number | null, col: string, who: string) => (
            <div className="flex items-center gap-2">
              <span className="w-[62px] shrink-0 text-[11px]" style={{ color: C.muted }}>{who}</span>
              <div className="h-3 flex-1 overflow-hidden rounded-[4px]" style={{ background: C.soft }}>
                {v != null && <div className="h-full rounded-[4px]" style={{ width: `${Math.max(2, Math.min(100, (v / max) * 100))}%`, background: col }} />}
              </div>
              <span className="w-[52px] shrink-0 text-right text-[12px] font-semibold tabular-nums" style={{ color: C.ink }}>{v == null ? "Sin dato" : f.fmt(v)}</span>
            </div>
          );
          return (
            <div key={f.label}>
              <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-[12.5px] font-semibold" style={{ color: C.ink }}>{f.label}</span>
                {mejor != null && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold" style={{ color: C.ink }}>
                    <span style={{ color: mejor ? C.good : C.bad }}>{mejor ? "▲" : "▼"}</span>
                    {mejor ? "Mejor que el promedio" : "Por debajo del promedio"}
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                {bar(f.yo, C.cat[0], "Tú")}
                {bar(f.prom, GRIS, "Promedio")}
              </div>
              {mejor === false && <p className="mt-1 text-[11px]" style={{ color: C.sub }}>💡 {f.nota}</p>}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

// ── De dónde sale tu puntaje (puntos ganados vs posibles) ───────────────────
const PARTES: { k: "cierres" | "velocidad" | "aceptacion"; label: string; tip: string; ir: string }[] = [
  { k: "cierres", label: "Cierres reportados", tip: "Cada cierre reportado (hasta 5 en 12 meses) suma. Con cédula catastral suma un poco más.", ir: "listings" },
  { k: "velocidad", label: "Velocidad de respuesta", tip: "Responder las visitas en menos de 4 h da el máximo.", ir: "bandeja" },
  { k: "aceptacion", label: "Aceptación de clientes", tip: "Toma los clientes que te asignan antes de que vuelvan al pool.", ir: "bandeja" },
];

export function PuntajePartes({ r }: { r: Resultados }) {
  const p = r.puntaje.partes;
  if (!p) return null;
  const total = PARTES.reduce((s, x) => s + p[x.k].puntos, 0);
  const peor = [...PARTES].sort((a, b) => (p[b.k].max - p[b.k].puntos) - (p[a.k].max - p[a.k].puntos))[0];
  return (
    <Panel titulo="De dónde sale tu puntaje"
      sub={r.puntaje.tiene ? `Hoy sumas ${Math.round(total)} de 100 puntos.` : "Aún no tienes actividad suficiente para un puntaje oficial; así se vería hoy."}>
      {/* Barra apilada: cuánto aporta cada parte de los 100 puntos (2px de separación). */}
      <div className="mb-4 flex h-4 w-full gap-[2px] overflow-hidden rounded-[4px]" style={{ background: C.soft }}
        role="img" aria-label={PARTES.map((x) => `${x.label}: ${p[x.k].puntos} de ${p[x.k].max}`).join("; ")}>
        {PARTES.map((x, i) => p[x.k].puntos > 0 && (
          <div key={x.k} title={`${x.label}: ${p[x.k].puntos} pts`} style={{ width: `${p[x.k].puntos}%`, background: C.cat[i] }} />
        ))}
      </div>
      <div className="flex flex-col gap-3">
        {PARTES.map((x, i) => {
          const { puntos, max } = p[x.k];
          const falta = Math.max(0, max - puntos);
          return (
            <div key={x.k}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold" style={{ color: C.ink }}>
                  <i className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: C.cat[i] }} />{x.label}
                </span>
                <span className="text-[12px] tabular-nums" style={{ color: C.sub }}><strong style={{ color: C.ink }}>{Math.round(puntos)}</strong> / {max} pts</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-[4px]" style={{ background: C.soft }}>
                <div className="h-full rounded-[4px]" style={{ width: `${(puntos / max) * 100}%`, background: C.cat[i] }} />
              </div>
              {falta >= 1 && <p className="mt-1 text-[11px]" style={{ color: C.muted }}>Te faltan {Math.round(falta)} pts. {x.tip}</p>}
            </div>
          );
        })}
      </div>
      {p[peor.k].max - p[peor.k].puntos >= 5 && (
        <a href={irA(peor.ir)} className="mt-4 inline-flex min-h-[40px] items-center rounded-xl px-4 text-[13px] font-semibold text-white" style={{ background: C.brand }}>
          Subir «{peor.label.toLowerCase()}» →
        </a>
      )}
    </Panel>
  );
}

// ── Tus inmuebles: cuáles atraen y cuáles no ───────────────────────────────
function diagnostico(l: ResultadosListing): { txt: string; tono: "bien" | "mal" | "neutro" } {
  if (l.visitas_30d > 0) return { txt: `${l.visitas_30d} pidieron visita este mes`, tono: "bien" };
  if (l.vistas_30d === 0 && l.dias_publicado >= 14) return { txt: "Nadie lo vio en 30 días: revisa precio, fotos y título", tono: "mal" };
  if (l.vistas_30d >= 5) return { txt: "Lo ven pero nadie pide visita: mejora fotos o ajusta precio", tono: "mal" };
  return { txt: "Poca actividad aún", tono: "neutro" };
}

/** Mensaje para el dueño del inmueble: cifras reales del mes y el siguiente paso, listo para WhatsApp. */
export function reporteDueno(l: ResultadosListing, lang: "es" | "en" = "es"): string {
  const t = (es: string, en: string) => (lang === "en" ? en : es);
  const n = (x: number, uno: string, varios: string) => `${x} ${x === 1 ? uno : varios}`;
  const paso = l.visitas_30d > 0 ? t("Sigo coordinando las visitas y te cuento cómo van.", "I'm coordinating the viewings and will keep you posted.")
    : l.vistas_30d >= 5 ? t("Hay interés pero nadie ha pedido visita. Te propongo revisar juntos fotos y precio.", "There's interest, but nobody has asked for a viewing. I suggest we review the photos and price together.")
    : l.dias_publicado >= 14 ? t("Se está viendo poco. Te propongo mejorar título y fotos, y revisar el precio.", "It isn't getting many views. I suggest improving the title and photos, and reviewing the price.")
    : t("Lleva poco tiempo publicado. En unos días tendremos una idea más clara.", "It hasn't been listed long. We'll have a clearer picture in a few days.");
  return [`*${l.titulo}*`, t("Últimos 30 días en Medellín Social:", "Last 30 days on Medellín Social:"),
    `• ${n(l.vistas_30d, t("vista del detalle", "listing view"), t("vistas del detalle", "listing views"))}`,
    `• ${n(l.favoritos, t("persona lo tiene guardado en total", "person has it saved in total"), t("personas lo tienen guardado en total", "people have it saved in total"))}`,
    `• ${n(l.visitas_30d, t("visita pedida", "viewing requested"), t("visitas pedidas", "viewings requested"))}`,
    `• ${n(l.dias_publicado, t("día publicado", "day listed"), t("días publicado", "days listed"))}`, "", paso].join("\n");
}

export function TusInmuebles({ items }: { items: ResultadosListing[] }) {
  const { lang } = useLang();
  if (items.length === 0) return null;
  const max = Math.max(1, ...items.map((l) => l.vistas_30d));
  const malos = items.filter((l) => diagnostico(l).tono === "mal").length;
  return (
    <Panel titulo="Tus inmuebles: cuáles atraen y cuáles no"
      sub="Vistas del detalle en los últimos 30 días, con favoritos y visitas pedidas."
      derecha={malos > 0 ? <a href={irA("listings")} className="text-[12px] font-semibold" style={{ color: C.brand }}>Mejorar {malos} →</a> : undefined}>
      <ul className="flex flex-col gap-3">
        {items.map((l) => {
          const dg = diagnostico(l);
          return (
            <li key={l.id} className="flex items-center gap-3">
              <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg" style={{ background: C.soft }}>
                {l.cover_url ? <img src={l.cover_url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="grid h-full w-full place-items-center">🏠</div>}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[12.5px] font-semibold" style={{ color: C.ink }} title={l.titulo}>{l.titulo}</span>
                  <span className="shrink-0 text-[11px] tabular-nums" style={{ color: C.muted }}>{l.precio ? `${fmtCOP(l.precio)} COP` : ""}</span>
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-[4px]" style={{ background: C.soft }} title={`${l.vistas_30d} vistas en 30 días`}>
                    <div className="h-full rounded-[4px]" style={{ width: `${l.vistas_30d ? Math.max(3, (l.vistas_30d / max) * 100) : 0}%`, background: C.cat[0] }} />
                  </div>
                  <span className="w-[86px] shrink-0 text-right text-[11px] tabular-nums" style={{ color: C.sub }}>
                    {l.vistas_30d} vistas · ♥ {l.favoritos}
                  </span>
                </div>
                <div className="mt-0.5 text-[11px]" style={{ color: C.sub }}>
                  <span style={{ color: dg.tono === "bien" ? C.good : dg.tono === "mal" ? C.bad : C.muted }}>{dg.tono === "bien" ? "▲" : dg.tono === "mal" ? "●" : "○"}</span>{" "}
                  {dg.txt} · {l.dias_publicado} días publicado
                  {" · "}<a href={`https://wa.me/?text=${encodeURIComponent(reporteDueno(l, lang))}`} target="_blank" rel="noopener noreferrer" className="inline-block py-1.5 font-semibold underline" style={{ color: C.brand }}>Enviar reporte al dueño</a>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

// ── Qué estás haciendo bien / qué mejorar (resumen accionable arriba) ───────
type Consejo = { bien: boolean; txt: ReactNode; ir?: { label: string; section: string } };

export function QueHacer({ r }: { r: Resultados }) {
  const out: Consejo[] = [];
  const vp = r.vs_promedio;
  const m = r.por_mes;
  const act = m[m.length - 1], ant = m[m.length - 2];

  const resp = vp.respuesta_horas.yo;
  if (resp != null) out.push(resp <= 4
    ? { bien: true, txt: <>Respondes las visitas en <strong>{resp} h</strong>: dentro de la meta de 4 h.</> }
    : { bien: false, txt: <>Tardas <strong>{resp} h</strong> en responder visitas{vp.respuesta_horas.promedio != null ? ` (el promedio es ${vp.respuesta_horas.promedio} h)` : ""}. Es lo que más puntaje te da.</>, ir: { label: "Responder", section: "bandeja" } });

  const acep = vp.aceptacion_pct.yo;
  if (acep != null) out.push(acep >= 80
    ? { bien: true, txt: <>Tomas el <strong>{Math.round(acep)}%</strong> de los clientes que te llegan.</> }
    : { bien: false, txt: <>Solo tomas el <strong>{Math.round(acep)}%</strong> de los clientes que te llegan; los demás vuelven al pool.</>, ir: { label: "Ver clientes", section: "bandeja" } });

  const cierres = vp.cierres_12m.yo ?? 0;
  if (cierres === 0) out.push({ bien: false, txt: <>No has reportado cierres en 12 meses. Reportarlos vale hasta <strong>35 puntos</strong>.</>, ir: { label: "Reportar", section: "listings" } });
  else out.push({ bien: true, txt: <>Llevas <strong>{cierres}</strong> cierre{cierres === 1 ? "" : "s"} reportado{cierres === 1 ? "" : "s"} este año.</> });

  const ped = m.reduce((s, x) => s + x.visitas_pedidas, 0), ofe = m.reduce((s, x) => s + x.ofertas, 0);
  if (ped >= 3) out.push(ofe > 0
    ? { bien: true, txt: <>De <strong>{ped}</strong> visitas pedidas en 6 meses salieron <strong>{ofe}</strong> oferta{ofe === 1 ? "" : "s"}.</> }
    : { bien: false, txt: <>Van <strong>{ped}</strong> visitas pedidas en 6 meses y ninguna oferta. Haz seguimiento a quienes ya visitaron.</>, ir: { label: "Seguimiento", section: "bandeja" } });

  const sinVistas = r.listings.filter((l) => l.vistas_30d === 0 && l.dias_publicado >= 14).length;
  if (sinVistas > 0) out.push({ bien: false, txt: <><strong>{sinVistas}</strong> inmueble{sinVistas === 1 ? "" : "s"} sin vistas en 30 días: revisa precio y fotos.</>, ir: { label: "Mis listings", section: "listings" } });

  if (act && ant && ant.vistas > 0 && act.vistas > ant.vistas) out.push({ bien: true, txt: <>Tus inmuebles tienen más vistas que el mes pasado ({ant.vistas} → {act.vistas}).</> });

  if (out.length === 0) return null;
  const bien = out.filter((c) => c.bien), mal = out.filter((c) => !c.bien);
  const col = (titulo: string, items: Consejo[], ok: boolean) => items.length > 0 && (
    <div className="flex-1">
      <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: C.sub }}>
        <span style={{ color: ok ? C.good : C.bad }}>{ok ? "▲" : "▼"}</span> {titulo}
      </div>
      <ul className="flex flex-col gap-2">
        {items.map((c, i) => (
          <li key={i} className="flex items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-[12.5px] leading-snug"
            style={{ background: C.soft, color: C.ink }}>
            <span>{c.txt}</span>
            {c.ir && <a href={irA(c.ir.section)} className="shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white" style={{ background: C.brand }}>{c.ir.label}</a>}
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <Panel titulo="Cómo vas y qué mejorar" sub="Lo más importante de tus números, en una línea cada uno.">
      <div className="flex flex-col gap-5 md:flex-row">
        {col("A mejorar", mal, false)}
        {col("Vas bien", bien, true)}
      </div>
    </Panel>
  );
}
