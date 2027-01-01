import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowUpRight, Building2, CalendarDays, Check, Copy, MapPin, Search, Share2, Store, UserRound, Users,
} from "lucide-react";
import { Qr } from "@/components/Qr";
import "@/components/perfil/resumen-cuenta.css";
import { K } from "@/design/tokens";
import { useLang, useT } from "@/lib/i18n";
import { useTrm } from "@/hooks/useTrm";
import { BARRIOS } from "@/components/comunidad/BarrioContext";
import { TriBar } from "@/components/planes/PlanKit";
import { esAjuste, estaPagando } from "@/lib/comisionesPrograma";

/**
 * Bloques compartidos de los paneles de Afiliado y Embajador.
 * Mismo lenguaje que /planes: franja tricolor, esquinas de 6px, líneas finas, números tabulares.
 * Verde = dinero/confirmado · azul = información y enlaces · amarillo = pendiente · rojo = alerta.
 * Bilingüe con t(es, en); la página que lo usa va dentro de data-i18n-skip (no pasa por el diccionario).
 */

/* ── Tipos (todos los campos nuevos son opcionales: la API vieja sigue funcionando) ── */
export type AgenteRef = { id: string; slug: string | null; nombre: string; foto_url: string | null; agencia: string | null; estado?: string | null };
export type NegocioRef = { id: number; nombre: string; categoria: string | null; activo: boolean; barrio_id: number | null; barrio_nombre: string | null };
export type Entidad =
  | { tipo: "negocio"; id: number; nombre: string; categoria: string | null; barrio_id: number | null; barrio_nombre: string | null }
  | { tipo: "evento"; id: number; nombre: string; fecha: string | null; barrio_id: number | null; barrio_nombre: string | null }
  | { tipo: "zona"; nivel: string; codigo: string; nombre: string; barrio_id: number | null }
  | { tipo: "plan"; nombre: string | null };
/** Lo que ganó la persona por UN pago: monto del cliente, % y comisión en USD (null = el equipo aún confirma el valor). */
export type Comision = {
  /** "ajuste" = comisión negativa por un reembolso del cliente. */
  pago_tipo?: "primero" | "recurrente" | "override" | "ajuste" | null;
  liquidacion?: "por_pagar" | "pagada" | "anulada" | null;
  /** El cliente pidió su plata de vuelta: esta comisión ya no cuenta. */
  reembolsado?: boolean | null;
  monto_usd?: number | null; comision_pct?: number | null; comision_usd?: number | null;
};
export type Esquema = {
  primero_pct: number; recurrente_pct: number; override_pct?: number;
  /** Solo embajador: a los N meses del primer pago de un cliente la comisión baja a estos porcentajes. */
  meses_tarifa_inicial?: number; recurrente_despues_pct?: number; override_despues_pct?: number;
};
export type Ganancias = {
  total_usd: number; por_cobrar_usd: number; cobrado_usd: number; sin_monto: number; ventas: number;
  /** Reembolsos de clientes que aún no se descuentan de un pago (≥ 0). */
  descuentos_usd?: number;
  /** Desde cuántos dólares pagamos. Lo que está debajo se acumula. */
  minimo_pago_usd?: number;
};
/** Un pago que ya le hicimos a la persona. */
export type PagoHecho = {
  id: number; fecha: string; monto_usd: number; monto_cop: number | null; neto_cop: number | null;
  metodo: string | null; referencia: string | null;
};
export type Referido = Comision & {
  nombre: string; estado: string; producto: string | null; fecha: string | null;
  es_atribucion?: boolean; producto_ref?: string | null; entidad?: Entidad | null;
  agente?: AgenteRef | null; negocios?: NegocioRef[]; tipo_cuenta?: "agente" | "negocio" | "usuario"; usuario_desde?: string | null;
};
export type Venta = Comision & { producto: string | null; ref: string | null; fecha: string | null; entidad?: Entidad | null };
export type Mes = { mes: string; registros: number; pagos: number };

const R = 6;
const MESES = {
  es: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
};
type T = (es: string, en: string) => string;

/* ── Utilidades ── */
export const titleCase = (s?: string | null) =>
  (s ?? "").toLowerCase().replace(/(^|\s|-)(\p{L})/gu, (_, a, b) => a + b.toUpperCase());

/** Formato de fechas y tiempos relativos en el idioma activo. */
export function useFmt() {
  const t = useT();
  const { lang } = useLang();
  const loc = lang === "en" ? "en-US" : "es-CO";
  const fecha = (iso?: string | null) =>
    iso ? new Date(iso).toLocaleDateString(loc, { day: "numeric", month: "short", year: "numeric" }) : "";
  const hace = (iso?: string | null): string => {
    if (!iso) return "";
    const d = Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);
    if (d <= 0) return t("hoy", "today");
    if (d === 1) return t("ayer", "yesterday");
    if (d < 30) return t(`hace ${d} días`, `${d} days ago`);
    const m = Math.floor(d / 30);
    if (m < 12) return t(`hace ${m} ${m === 1 ? "mes" : "meses"}`, `${m} ${m === 1 ? "month" : "months"} ago`);
    const y = Math.floor(m / 12);
    return t(`hace ${y} ${y === 1 ? "año" : "años"}`, `${y} ${y === 1 ? "year" : "years"} ago`);
  };
  const mes = (clave: string) => MESES[lang === "en" ? "en" : "es"][Number(clave.slice(5)) - 1];
  return { t, lang, fecha, hace, mes };
}

/** Dólares y su equivalente en pesos con la TRM vigente (public.trm). Sin TRM cargada, solo dólares. */
export function useDinero() {
  const { lang } = useLang();
  const { valor } = useTrm();
  const loc = lang === "en" ? "en-US" : "es-CO";
  const usd = (n: number) => `US$${n.toLocaleString(loc, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const cop = (n: number): string => {
    if (!valor) return "";
    const v = Math.round(n * valor).toLocaleString("es-CO");
    return lang === "en" ? `about COP $${v}` : `aprox. $${v} COP`;
  };
  return { usd, cop, trm: valor };
}

export const slugDeBarrio = (id?: number | null) => (id == null ? undefined : BARRIOS.find((b) => b.barrio_id === id)?.slug);
export const hrefAgente = (a: AgenteRef) => `/agentes/${a.slug || a.id}`;
export const hrefNegocio = (n: { id: number; barrio_id: number | null }) => `/local-business/${slugDeBarrio(n.barrio_id) ?? "todos"}?negocio=${n.id}`;

function labelProducto(tipo: string | null | undefined, t: T): string | null {
  switch (tipo) {
    case "negocio_featured": return t("Negocio destacado", "Featured business");
    case "evento_destacado": return t("Evento destacado", "Featured event");
    case "suscripcion": return t("Suscripción", "Subscription");
    case "realtor_slot": return t("Agente preferente de zona", "Preferred agent of a zone");
    case "plan": return t("Contrató", "Bought");
    case "certificacion": return t("Certificación de agente", "Agent certification");
    case "inmueble_destacado": return t("Inmueble destacado", "Featured property");
    case "zona_patrocinada": return t("Zona patrocinada", "Sponsored zone");
    case "vista_3d": return t("Vista 3D", "3D view");
    default: return tipo ?? null;
  }
}

function hrefEntidad(e: Entidad | null | undefined, t: T): { href: string; label: string } | null {
  if (!e) return null;
  if (e.tipo === "negocio") return { href: hrefNegocio(e), label: t("Ver negocio", "View business") };
  if (e.tipo === "evento") return { href: `/eventos/${slugDeBarrio(e.barrio_id) ?? "todos"}`, label: t("Ver evento", "View event") };
  if (e.tipo === "zona" && slugDeBarrio(e.barrio_id)) return { href: `/barrio/${slugDeBarrio(e.barrio_id)}`, label: t("Ver barrio", "View neighborhood") };
  return null;
}

export const PANEL_CSS = `
.pn-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
@media(min-width:900px){.pn-stats{grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}}
.pn-cols{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;align-items:start}
@media(min-width:1020px){.pn-cols{grid-template-columns:minmax(0,1fr) 340px;gap:36px}.pn-side{position:sticky;top:24px}}
.pn-btn{transition:background .15s,filter .15s,border-color .15s}
.pn-btn:hover{filter:brightness(.95)}
.pn-btn:focus-visible,.pn-in:focus-visible,.pn-tab:focus-visible{outline:2px solid ${K.azul};outline-offset:2px}
.pn-row{transition:border-color .15s}
.pn-row:hover{border-color:${K.tertiary}}
.pn-tab{background:none;border:none;cursor:pointer;font:inherit;padding:14px 0 11px;white-space:nowrap}
.pn-detail{display:flex;align-items:center;gap:12px;padding:10px 12px;background:${K.paper};border:1px solid ${K.line};border-radius:${R}px;flex-wrap:wrap}
`;

/* ── Estructura ── */
const HERO = { green: K.tealDeep, blue: K.azul, ink: K.ink } as const;

export function PanelHeader({ eyebrow, title, children, tone = "blue", aside }: {
  eyebrow: string; title: string; children?: ReactNode; tone?: keyof typeof HERO; aside?: ReactNode;
}) {
  return (
    <header>
      <div style={{ background: HERO[tone] }}>
        <div style={{ maxWidth: 1200, margin: "0 auto", padding: "40px 24px 36px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 24, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: "0 0 10px", fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.amarillo }}>{eyebrow}</p>
            <h1 style={{ margin: 0, fontFamily: K.serif, fontSize: "clamp(1.8rem, 4vw, 2.6rem)", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.1, color: "#fff" }}>{title}</h1>
            {children && <div style={{ marginTop: 12, fontSize: 15, lineHeight: 1.55, color: "rgba(255,255,255,0.82)", maxWidth: 560 }}>{children}</div>}
          </div>
          {aside}
        </div>
      </div>
      <TriBar height={4} />
    </header>
  );
}

export function PanelBody({ children }: { children: ReactNode }) {
  return (
    <div style={{ background: K.paper, minHeight: "60vh" }}>
      <style>{PANEL_CSS}</style>
      <div style={{ maxWidth: 1200, margin: "0 auto", padding: "32px 24px 88px", display: "grid", gap: 32 }}>{children}</div>
    </div>
  );
}

export function Card({ children, style, accent }: { children: ReactNode; style?: CSSProperties; accent?: string }) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: R, overflow: "hidden", ...style }}>
      {accent && <div aria-hidden style={{ height: 3, background: accent }} />}
      {children}
    </div>
  );
}

export function SectionHead({ kicker, title, right }: { kicker?: string; title: string; right?: ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, margin: "0 0 14px", flexWrap: "wrap" }}>
      <div>
        {kicker && <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.azul }}>{kicker}</p>}
        <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.35rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink }}>{title}</h2>
      </div>
      {right}
    </div>
  );
}

/** Pestaña guardada en el #hash: se puede enlazar, funciona «atrás» y el enlace «#perfil» de Ganancias la abre. */
export function usePanelTab<T extends string>(ids: readonly T[]): [T, (t: T) => void] {
  const [tab, setTab] = useState<T>(ids[0]);
  useEffect(() => {
    const leer = () => setTab(ids.find((x) => `#${x}` === window.location.hash) ?? ids[0]);
    leer();
    window.addEventListener("hashchange", leer);
    return () => window.removeEventListener("hashchange", leer);
  }, [ids]);
  return [tab, (x) => { window.location.hash = x; setTab(x); }];
}

export function PanelTabs<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (t: T) => void; options: { v: T; label: string; n?: number }[]; label: string;
}) {
  return (
    <nav aria-label={label} style={{ display: "flex", gap: 28, borderBottom: `1px solid ${K.line}`, overflowX: "auto" }}>
      {options.map((o) => {
        const on = o.v === value;
        return (
          <button key={o.v} type="button" aria-current={on ? "page" : undefined} className="pn-tab" onClick={() => onChange(o.v)}
            style={{ borderBottom: `3px solid ${on ? K.amarillo : "transparent"}`, color: on ? K.ink : K.muted, fontWeight: on ? 700 : 500, fontSize: 15 }}>
            {o.label}{o.n != null && <span style={{ marginLeft: 6, color: K.muted, fontVariantNumeric: "tabular-nums" }}>{o.n}</span>}
          </button>
        );
      })}
    </nav>
  );
}

export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <p style={{ margin: 0, fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.muted }}>{children}</p>
);

/* ── Enlace para compartir ── */
export function LinkCard({ label, link, codigo, esquema, activo, nota }: {
  label: string; link: string; codigo: string; esquema: Esquema; activo: boolean; nota: string;
}) {
  const t = useT();
  const [ok, setOk] = useState(false);
  const copy = () => navigator.clipboard?.writeText(link).then(() => { setOk(true); setTimeout(() => setOk(false), 2000); });
  // Cada canal lleva su utm_source: así sabes cuál te trae gente (se guarda con cada referido).
  const linkWa = `${link}?utm_source=whatsapp`;
  const msg = t(`Únete a Medellín Social: ${linkWa}`, `Join Medellín Social: ${linkWa}`);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <Card accent={activo ? K.teal : K.rojo}>
      <div style={{ padding: 22, display: "grid", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
          <Eyebrow>{label}</Eyebrow>
          <p style={{ margin: 0, fontSize: 13, color: K.muted }}>
            {t("Código", "Code")} <strong style={{ color: K.ink, letterSpacing: "0.04em" }}>{codigo}</strong> · {t("ganas", "you earn")} <strong style={{ color: K.tealDeep }}>{esquema.primero_pct}%</strong> {t("del primer pago y", "of the first payment and")} <strong style={{ color: K.tealDeep }}>{esquema.recurrente_pct}%</strong> {t("de los siguientes", "of the following ones")}
            {!activo && <span style={{ color: K.rojo, fontWeight: 600 }}> · {t("cuenta inactiva", "inactive account")}</span>}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <input readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={label} className="pn-in"
            style={{ flex: "1 1 260px", minWidth: 0, padding: "12px 14px", border: `1px solid ${K.line}`, borderRadius: R, fontSize: 14, color: K.ink, background: K.paper, boxSizing: "border-box", fontFamily: "inherit" }} />
          <button type="button" onClick={copy} className="pn-btn"
            style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 20px", border: "none", borderRadius: R, background: ok ? K.tealDeep : K.teal, color: "#fff", fontWeight: 600, fontSize: 14.5, cursor: "pointer", fontFamily: "inherit" }}>
            {ok ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}{ok ? t("Copiado", "Copied") : t("Copiar enlace", "Copy link")}
          </button>
          <a href={`https://wa.me/?text=${encodeURIComponent(msg)}`} target="_blank" rel="noopener noreferrer" className="pn-btn"
            style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 18px", border: `1px solid ${K.azul}`, borderRadius: R, background: "#fff", color: K.azul, fontWeight: 600, fontSize: 14.5, textDecoration: "none" }}>
            <Share2 size={16} aria-hidden />WhatsApp
          </a>
          {canShare && (
            <button type="button" className="pn-btn" onClick={() => navigator.share({ title: "Medellín Social", text: t("Únete a Medellín Social", "Join Medellín Social"), url: `${link}?utm_source=compartir` }).catch(() => {})}
              style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 18px", border: `1px solid ${K.line}`, borderRadius: R, background: "#fff", color: K.ink, fontWeight: 600, fontSize: 14.5, cursor: "pointer", fontFamily: "inherit" }}>
              {t("Compartir…", "Share…")}
            </button>
          )}
        </div>
        <p style={{ margin: 0, fontSize: 13, color: K.muted, lineHeight: 1.5 }}>{nota}</p>
        <Canales link={link} />
      </div>
    </Card>
  );
}

const CANALES = ["instagram", "tiktok", "facebook", "correo", "volante"] as const;

/** Un enlace y un QR por canal: cada referido queda guardado con el canal que lo trajo. */
function Canales({ link }: { link: string }) {
  const t = useT();
  const [c, setC] = useState<string>("instagram");
  const [ok, setOk] = useState(false);
  const url = `${link}?utm_source=${c}`;
  const nombre = (x: string) => x === "correo" ? t("Correo", "Email") : x === "volante" ? t("Volante impreso", "Printed flyer") : x === "tiktok" ? "TikTok" : x[0].toUpperCase() + x.slice(1);
  return (
    <details className="pn-canales" data-testid="canales">
      <summary>{t("Mi QR y un enlace por canal", "My QR and a link per channel")}</summary>
      <div className="pn-canales-cuerpo">
        <Qr texto={url} lado={168} etiqueta={t(`QR para ${nombre(c)}`, `QR for ${nombre(c)}`)} />
        <div style={{ display: "grid", gap: 12, alignContent: "start", minWidth: 0 }}>
          <div className="pf-chips" role="group" aria-label={t("Canal", "Channel")}>{CANALES.map((x) => <button key={x} type="button" aria-pressed={c === x} onClick={() => { setC(x); setOk(false); }}>{nombre(x)}</button>)}</div>
          <p style={{ margin: 0, fontSize: 14, color: K.ink, overflowWrap: "anywhere" }}>{url}</p>
          <button type="button" className="pf-link" onClick={() => navigator.clipboard?.writeText(url).then(() => setOk(true))}>{ok ? t("Copiado", "Copied") : t("Copiar este enlace", "Copy this link")}</button>
          <p style={{ margin: 0, fontSize: 13, color: K.muted, lineHeight: 1.5 }}>{t("Usa uno distinto en cada sitio. En Mis referidos verás de dónde llegó cada persona.", "Use a different one in each place. My referrals shows where each person came from.")}</p>
        </div>
      </div>
    </details>
  );
}

/* ── Métricas ── */
export type Stat = { label: string; value: ReactNode; hint?: string; color: string };
export function StatGrid({ stats }: { stats: Stat[] }) {
  return (
    <div className="pn-stats">
      {stats.map((s) => (
        <Card key={s.label} accent={s.color}>
          <div style={{ padding: "16px 18px 18px" }}>
            <div style={{ fontFamily: K.serif, fontSize: "2.2rem", fontWeight: 600, lineHeight: 1, letterSpacing: "-0.02em", color: K.ink, fontVariantNumeric: "tabular-nums" }}>{s.value}</div>
            <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 600, color: K.ink }}>{s.label}</div>
            {s.hint && <div style={{ marginTop: 2, fontSize: 12.5, color: K.muted, lineHeight: 1.4 }}>{s.hint}</div>}
          </div>
        </Card>
      ))}
    </div>
  );
}

/** Embudo: de cuántos se registraron a cuántos pagan. */
export function Funnel({ total, pagando }: { total: number; pagando: number }) {
  const t = useT();
  const pct = total ? Math.round((100 * pagando) / total) : 0;
  return (
    <Card>
      <div style={{ padding: 20 }}>
        <div style={{ marginBottom: 12 }}><Eyebrow>{t("De registro a pago", "From sign-up to payment")}</Eyebrow></div>
        <div role="img" aria-label={t(`${pagando} de ${total} referidos ya pagan (${pct}%)`, `${pagando} of ${total} referrals already pay (${pct}%)`)}
          style={{ height: 12, borderRadius: 3, background: K.surface, overflow: "hidden", display: "flex" }}>
          <div style={{ width: `${pct}%`, background: K.teal, transition: "width .4s" }} />
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10, fontSize: 13, color: K.muted }}>
          <span><strong style={{ color: K.ink, fontVariantNumeric: "tabular-nums" }}>{pagando}</strong> {t("pagando", "paying")}</span>
          <span><strong style={{ color: K.ink, fontVariantNumeric: "tabular-nums" }}>{Math.max(0, total - pagando)}</strong> {t("sin pagar aún", "not paid yet")}</span>
        </div>
        <p style={{ margin: "12px 0 0", fontSize: 13, color: K.muted, lineHeight: 1.5 }}>
          {total === 0 ? t("Cuando alguien se registre con tu enlace lo verás aquí.", "When someone signs up with your link you'll see them here.")
            : pct >= 50 ? t(`${pct}% de tus referidos ya paga. ¡Vas muy bien, sigue así!`, `${pct}% of your referrals already pay. Keep it up.`)
            : t("Escríbeles a quienes se registraron y aún no pagan: un mensajito suele bastar.", "Message the people who signed up but haven't paid: a note is often enough.")}
        </p>
      </div>
    </Card>
  );
}

/** Actividad de los últimos meses: registros (azul) y pagos (verde). */
export function MonthBars({ data, titulo, leyendas, una = false }: { data: Mes[]; titulo?: string; leyendas?: string[]; una?: boolean }) {
  const { t, mes } = useFmt();
  const ley = leyendas ?? [t("Registros", "Sign-ups"), t("Pagos", "Payments")];
  const max = Math.max(1, ...data.flatMap((d) => [d.registros, d.pagos]));
  const hay = data.some((d) => d.registros || d.pagos);
  return (
    <Card>
      <div style={{ padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 14, gap: 8, flexWrap: "wrap" }}>
          <Eyebrow>{titulo ?? t("Actividad", "Activity")} · {t("6 meses", "6 months")}</Eyebrow>
          <span style={{ display: "inline-flex", gap: 12, fontSize: 12, color: K.muted }}>
            <span><i style={{ display: "inline-block", width: 8, height: 8, background: K.azul, borderRadius: 2, marginRight: 5 }} />{ley[0]}</span>
            {!una && <span><i style={{ display: "inline-block", width: 8, height: 8, background: K.teal, borderRadius: 2, marginRight: 5 }} />{ley[1]}</span>}
          </span>
        </div>
        <div role="img" aria-label={data.map((d) => `${mes(d.mes)}: ${d.registros} ${ley[0]}${una ? "" : `, ${d.pagos} ${ley[1]}`}`).join("; ")}
          style={{ display: "grid", gridTemplateColumns: `repeat(${data.length}, 1fr)`, gap: 8, alignItems: "end", height: 110, borderBottom: `1px solid ${K.line}` }}>
          {data.map((d) => (
            <div key={d.mes} style={{ display: "flex", gap: 3, alignItems: "flex-end", justifyContent: "center", height: "100%" }}>
              <i title={`${d.registros}`} style={{ width: "36%", maxWidth: 18, height: `${Math.max(d.registros ? 6 : 2, (d.registros / max) * 100)}%`, background: d.registros ? K.azul : K.line, borderRadius: "2px 2px 0 0" }} />
              {!una && <i title={`${d.pagos}`} style={{ width: "36%", maxWidth: 18, height: `${Math.max(d.pagos ? 6 : 2, (d.pagos / max) * 100)}%`, background: d.pagos ? K.teal : K.line, borderRadius: "2px 2px 0 0" }} />}
            </div>
          ))}
        </div>
        <div aria-hidden style={{ display: "grid", gridTemplateColumns: `repeat(${data.length}, 1fr)`, gap: 8, marginTop: 6 }}>
          {data.map((d) => <span key={d.mes} style={{ textAlign: "center", fontSize: 11.5, color: K.muted, textTransform: "capitalize" }}>{mes(d.mes)}</span>)}
        </div>
        {!hay && <p style={{ margin: "12px 0 0", fontSize: 13, color: K.muted }}>{t("Aún no hay movimiento. Compartir tu enlace es el primer paso.", "No activity yet. Sharing your link is the first step.")}</p>}
      </div>
    </Card>
  );
}

/* ── Chips ── */
export function Chip({ children, tone = "gray" }: { children: ReactNode; tone?: "green" | "yellow" | "blue" | "red" | "gray" }) {
  const c = {
    green: { bg: K.tealLight, fg: K.tealDeep }, yellow: { bg: "#FFF6CC", fg: "#6B5300" }, blue: { bg: K.azulLight, fg: K.azul },
    red: { bg: K.coralLight, fg: K.rojo }, gray: { bg: K.surface, fg: K.muted },
  }[tone];
  return <span style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 3, background: c.bg, color: c.fg, fontSize: 11.5, fontWeight: 600, whiteSpace: "nowrap" }}>{children}</span>;
}

function Avatar({ r }: { r: Referido }) {
  const tipo = r.tipo_cuenta ?? "usuario";
  const foto = r.agente?.foto_url;
  const base: CSSProperties = { width: 44, height: 44, borderRadius: 6, flexShrink: 0, display: "grid", placeItems: "center", overflow: "hidden" };
  if (foto) return <img src={foto} alt="" style={{ ...base, objectFit: "cover" }} />;
  const ini = (r.nombre || "?").trim().split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
  const bg = tipo === "agente" ? K.tealLight : tipo === "negocio" ? K.azulLight : K.surface;
  const fg = tipo === "agente" ? K.tealDeep : tipo === "negocio" ? K.azul : K.muted;
  return <div aria-hidden style={{ ...base, background: bg, color: fg, fontWeight: 700, fontSize: 15 }}>{ini}</div>;
}

function LinkBtn({ href, children, tone = "blue" }: { href: string; children: ReactNode; tone?: "blue" | "green" }) {
  const c = tone === "green" ? K.tealDeep : K.azul;
  return (
    <a href={href} className="pn-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 36, padding: "0 12px", border: `1px solid ${c}`, borderRadius: R, color: c, background: "#fff", fontSize: 13, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
      {children}<ArrowUpRight size={14} aria-hidden />
    </a>
  );
}

function Detail({ icon, title, sub, action }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="pn-detail">
      <span style={{ color: K.muted, display: "grid", placeItems: "center" }}>{icon}</span>
      <div style={{ flex: "1 1 200px", minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: K.ink, overflowWrap: "anywhere" }}>{title}</div>
        {sub && <div style={{ fontSize: 12.5, color: K.muted, marginTop: 1 }}>{sub}</div>}
      </div>
      {action}
    </div>
  );
}

function entidadTexto(e: Entidad, t: T, fecha: (s?: string | null) => string): { titulo: string; sub?: string; Icon: typeof Store } {
  switch (e.tipo) {
    case "negocio": return { titulo: e.nombre, sub: [titleCase(e.categoria), titleCase(e.barrio_nombre)].filter(Boolean).join(" · "), Icon: Store };
    case "evento": return { titulo: e.nombre, sub: [e.fecha ? fecha(e.fecha.replace(" ", "T")) : "", titleCase(e.barrio_nombre)].filter(Boolean).join(" · "), Icon: CalendarDays };
    case "zona": return { titulo: titleCase(e.nombre), sub: e.nivel === "comuna" ? t("Comuna", "Commune") : t("Barrio", "Neighborhood"), Icon: MapPin };
    default: return { titulo: e.nombre ? t(`Plan ${e.nombre}`, `${e.nombre} plan`) : t("Plan", "Plan"), Icon: Users };
  }
}

/* ── Tarjeta de un referido ── */
/* ── Lo que ganas por un pago (dólares + pesos) ── */
export function ComisionLinea({ c, privado = false }: { c: Comision; privado?: boolean }) {
  const { t } = useFmt();
  const { usd, cop } = useDinero();
  if (!c.liquidacion) return null;
  if (esAjuste(c)) {
    const monto = c.comision_usd != null ? `−${usd(Math.abs(c.comision_usd))}` : null;
    return (
      <div style={{ display: "flex", gap: "6px 12px", alignItems: "center", flexWrap: "wrap", padding: "10px 12px", background: K.coralLight, borderRadius: R }}>
        <span style={{ fontSize: 13.5, color: K.ink, fontVariantNumeric: "tabular-nums" }}>
          {monto
            ? <>{t("Un cliente pidió su reembolso y te descontamos", "A customer asked for a refund and we deducted")} <strong style={{ color: K.rojo }}>{monto}</strong>.</>
            : <>{t("Un cliente pidió su reembolso.", "A customer asked for a refund.")}</>}
          {c.comision_usd != null && cop(Math.abs(c.comision_usd)) ? <span style={{ color: K.muted }}>{` · ${cop(Math.abs(c.comision_usd))}`}</span> : null}
        </span>
        <span style={{ marginLeft: "auto" }}><Chip tone="red">{t("Reembolso", "Refund")}</Chip></span>
      </div>
    );
  }
  const estado = {
    por_pagar: { tone: "yellow" as const, label: t("Por cobrar", "To collect") },
    pagada: { tone: "green" as const, label: t("Cobrada", "Collected") },
    anulada: { tone: "gray" as const, label: t("Anulada", "Voided") },
  }[c.liquidacion];
  const cuando = c.pago_tipo === "primero" ? t("del primer pago", "of the first payment")
    : c.pago_tipo === "override" ? t("de una venta en tu barrio", "of a sale in your area")
    : t("de este pago", "of this payment");
  const base = !privado && c.monto_usd != null ? ` (${usd(c.monto_usd)})` : "";
  return (
    <div style={{ display: "flex", gap: "6px 12px", alignItems: "center", flexWrap: "wrap", padding: "10px 12px", background: c.liquidacion === "pagada" ? K.tealLight : K.surface, borderRadius: R }}>
      {c.comision_usd == null ? (
        <span style={{ fontSize: 13.5, color: K.ink }}>
          <strong>{t("Comisión por confirmar.", "Commission to be confirmed.")}</strong>{" "}
          <span style={{ color: K.muted }}>{t("Estamos confirmando el valor de este pago; apenas esté se suma a tus ganancias.", "We're confirming the value of this payment; once it's in, it adds to your earnings.")}</span>
        </span>
      ) : (
        <span style={{ fontSize: 13.5, color: K.ink, fontVariantNumeric: "tabular-nums" }}>
          {t("Ganas", "You earn")} <strong style={{ color: K.tealDeep }}>{usd(c.comision_usd)}</strong>{" "}
          <span style={{ color: K.muted }}>
            {c.comision_pct != null ? `${c.comision_pct}% ` : ""}{cuando}{base}
            {cop(c.comision_usd) ? ` · ${cop(c.comision_usd)}` : ""}
          </span>
        </span>
      )}
      <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6, flexWrap: "wrap" }}>
        {c.reembolsado && <Chip tone="red">{t("Reembolsado", "Refunded")}</Chip>}
        <Chip tone={c.comision_usd == null ? "yellow" : estado.tone}>{c.comision_usd == null ? t("Por confirmar", "To confirm") : estado.label}</Chip>
      </span>
    </div>
  );
}

export function ReferidoCard({ r }: { r: Referido }) {
  const { t, fecha, hace } = useFmt();
  const ajuste = esAjuste(r);
  const pagando = estaPagando(r);
  const tipo = { agente: { label: t("Agente inmobiliario", "Real estate agent"), Icon: Building2, tone: "green" as const },
    negocio: { label: t("Negocio", "Business"), Icon: Store, tone: "blue" as const },
    usuario: { label: t("Usuario", "User"), Icon: UserRound, tone: "gray" as const } }[r.tipo_cuenta ?? "usuario"];
  const ent = r.entidad ? entidadTexto(r.entidad, t, fecha) : null;
  const entLink = hrefEntidad(r.entidad, t);
  const prodLabel = labelProducto(r.producto, t);
  // Si lo que pagó es uno de sus negocios, no lo repetimos abajo.
  const negociosExtra = (r.negocios ?? []).filter((n) => !(r.entidad?.tipo === "negocio" && r.entidad.id === n.id)).slice(0, 3);
  return (
    <article className="pn-row" style={{ background: "#fff", border: `1px solid ${K.line}`, borderLeft: `4px solid ${ajuste ? K.rojo : pagando ? K.teal : K.amarillo}`, borderRadius: R, padding: 16, display: "grid", gap: 12 }}>
      <div style={{ display: "flex", gap: "8px 12px", alignItems: "center", flexWrap: "wrap" }}>
        <Avatar r={r} />
        <div style={{ flex: "1 1 150px", minWidth: 0 }}>
          <div style={{ fontSize: 16, fontWeight: 600, color: K.ink, overflowWrap: "break-word" }}>{r.nombre}</div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 5 }}>
            {ajuste
              ? <Chip tone="red">{t("Reembolso", "Refund")}</Chip>
              : <Chip tone={pagando ? "green" : "yellow"}>{pagando ? t("Pagando", "Paying") : t("Registrado", "Signed up")}</Chip>}
            {r.reembolsado && !ajuste && <Chip tone="red">{t("Reembolsado", "Refunded")}</Chip>}
            <Chip tone={tipo.tone}><tipo.Icon size={12} aria-hidden />{tipo.label}</Chip>
            {r.es_atribucion === false && <Chip tone="gray">{t("Renovación o pago extra", "Renewal or extra payment")}</Chip>}
          </div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0, marginLeft: "auto" }}>
          <div style={{ fontSize: 13, color: K.ink, fontWeight: 500 }}>{hace(r.fecha)}</div>
          <div style={{ fontSize: 12, color: K.muted }}>{fecha(r.fecha)}</div>
        </div>
      </div>

      {r.liquidacion && <ComisionLinea c={r} />}

      {(r.agente || ent || prodLabel || negociosExtra.length > 0 || !pagando) && (
        <div style={{ display: "grid", gap: 8 }}>
          {ent && (
            <Detail icon={<ent.Icon size={18} aria-hidden />}
              title={<><span style={{ color: K.muted, fontWeight: 500 }}>{prodLabel ?? t("Pagó", "Paid")} · </span>{ent.titulo}</>}
              sub={ent.sub}
              action={entLink && <LinkBtn href={entLink.href}>{entLink.label}</LinkBtn>} />
          )}
          {!ent && prodLabel && <Detail icon={<Users size={18} aria-hidden />} title={prodLabel} />}
          {r.agente && (
            <Detail icon={<Building2 size={18} aria-hidden />}
              title={r.agente.nombre}
              sub={[r.agente.agencia, r.agente.estado && r.agente.estado !== "activo" ? t(`perfil ${r.agente.estado}`, `profile ${r.agente.estado}`) : null].filter(Boolean).join(" · ") || t("Agente inmobiliario", "Real estate agent")}
              action={<LinkBtn href={hrefAgente(r.agente)} tone="green">{t("Ver perfil", "View profile")}</LinkBtn>} />
          )}
          {negociosExtra.map((n) => (
            <Detail key={n.id} icon={<Store size={18} aria-hidden />} title={n.nombre}
              sub={[titleCase(n.categoria), titleCase(n.barrio_nombre), n.activo ? null : t("pendiente de aprobación", "pending approval")].filter(Boolean).join(" · ")}
              action={<LinkBtn href={hrefNegocio(n)}>{t("Ver negocio", "View business")}</LinkBtn>} />
          ))}
          {!pagando && !ajuste && !r.reembolsado && !ent && !r.agente && negociosExtra.length === 0 && (
            <p style={{ margin: 0, fontSize: 13, color: K.muted }}>{t("Se registró con tu enlace y aún no ha pagado. Un mensajito tuyo puede ayudarle a decidirse.", "They signed up with your link and haven't paid yet. A message from you can help them decide.")}</p>
          )}
        </div>
      )}
    </article>
  );
}

/* ── Venta cerrada en el barrio del embajador ── */
export function VentaCard({ v }: { v: Venta }) {
  const { t, fecha, hace } = useFmt();
  const ent = v.entidad ? entidadTexto(v.entidad, t, fecha) : null;
  const link = hrefEntidad(v.entidad, t);
  return (
    <article className="pn-row" style={{ background: "#fff", border: `1px solid ${K.line}`, borderLeft: `4px solid ${K.teal}`, borderRadius: R, padding: 16, display: "grid", gap: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {esAjuste(v)
            ? <Chip tone="red">{t("Reembolso", "Refund")}</Chip>
            : <Chip tone="green">{t("Venta en tu barrio", "Sale in your area")}</Chip>}
          {v.reembolsado && !esAjuste(v) && <Chip tone="red">{t("Reembolsado", "Refunded")}</Chip>}
          <span style={{ fontSize: 15, fontWeight: 600, color: K.ink }}>{labelProducto(v.producto, t) ?? t("Venta", "Sale")}</span>
        </div>
        <div style={{ textAlign: "right" }}>
          <span style={{ fontSize: 13, color: K.ink, fontWeight: 500 }}>{hace(v.fecha)}</span>
          <span style={{ fontSize: 12, color: K.muted }}> · {fecha(v.fecha)}</span>
        </div>
      </div>
      {ent && (
        <Detail icon={<ent.Icon size={18} aria-hidden />} title={ent.titulo} sub={ent.sub}
          action={link && <LinkBtn href={link.href}>{link.label}</LinkBtn>} />
      )}
      {v.liquidacion && <ComisionLinea c={v} privado />}
    </article>
  );
}

/* ── Lista con filtros ── */
export function ReferidosList({ items, vacio }: { items: Referido[]; vacio: ReactNode }) {
  const t = useT();
  const [f, setF] = useState<"todos" | "pagando" | "registrado">("todos");
  const [q, setQ] = useState("");
  const n = { todos: items.length, pagando: items.filter(estaPagando).length, registrado: items.filter((i) => !estaPagando(i) && !esAjuste(i)).length };
  const lista = useMemo(() => {
    const s = q.trim().toLowerCase();
    return items.filter((i) => (f === "todos" || (f === "pagando" ? estaPagando(i) : !estaPagando(i) && !esAjuste(i)))
      && (!s || [i.nombre, i.agente?.nombre, i.entidad && "nombre" in i.entidad ? i.entidad.nombre : "", ...(i.negocios ?? []).map((x) => x.nombre)].join(" ").toLowerCase().includes(s)));
  }, [items, f, q]);
  if (items.length === 0) return <>{vacio}</>;
  const tabs = [["todos", t("Todos", "All")], ["pagando", t("Pagando", "Paying")], ["registrado", t("Sin pagar", "Unpaid")]] as const;
  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
        <div role="group" aria-label={t("Filtrar referidos", "Filter referrals")} style={{ display: "flex", border: `1px solid ${K.line}`, borderRadius: R, overflow: "hidden", background: "#fff" }}>
          {tabs.map(([k, l], i) => (
            <button key={k} type="button" aria-pressed={f === k} onClick={() => setF(k)} className="pn-tab"
              style={{ padding: "9px 14px", borderLeft: i ? `1px solid ${K.line}` : "none", background: f === k ? K.azul : "#fff", color: f === k ? "#fff" : K.muted, fontSize: 13.5, fontWeight: f === k ? 600 : 500 }}>
              {l} <span style={{ opacity: 0.75, fontVariantNumeric: "tabular-nums" }}>{n[k]}</span>
            </button>
          ))}
        </div>
        <div style={{ position: "relative", flex: "1 1 200px", maxWidth: 300 }}>
          <Search size={15} aria-hidden style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)", color: K.tertiary }} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar por nombre…", "Search by name…")} aria-label={t("Buscar referido", "Search referral")} className="pn-in"
            style={{ width: "100%", boxSizing: "border-box", padding: "9px 12px 9px 32px", border: `1px solid ${K.line}`, borderRadius: R, fontSize: 14, fontFamily: "inherit", background: "#fff" }} />
        </div>
      </div>
      {lista.length === 0
        ? <p style={{ margin: 0, padding: "24px 0", textAlign: "center", color: K.muted, fontSize: 14 }}>{t("Ningún referido coincide con ese filtro.", "No referral matches that filter.")}</p>
        : lista.map((r, i) => <ReferidoCard key={`${r.nombre}-${r.fecha}-${i}`} r={r} />)}
    </div>
  );
}

/* ── Vacío guiado ── */
export function EmptyGuide({ titulo, pasos, children }: { titulo: string; pasos: string[]; children?: ReactNode }) {
  const t = useT();
  return (
    <Card>
      <div style={{ padding: "28px 24px", display: "grid", gap: 18 }}>
        <div>
          <h3 style={{ margin: "0 0 4px", fontFamily: K.serif, fontSize: "1.25rem", fontWeight: 600, color: K.ink }}>{titulo}</h3>
          <p style={{ margin: 0, fontSize: 14, color: K.muted }}>{t("Así arrancas:", "Here's how to start:")}</p>
        </div>
        <ol style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 10 }}>
          {pasos.map((p, i) => (
            <li key={p} style={{ display: "flex", gap: 12, alignItems: "flex-start", fontSize: 14.5, color: K.ink, lineHeight: 1.45 }}>
              <span aria-hidden style={{ flexShrink: 0, width: 24, height: 24, borderRadius: "50%", background: [K.amarillo, K.azul, K.rojo][i % 3], color: i % 3 === 0 ? K.ink : "#fff", display: "grid", placeItems: "center", fontSize: 12, fontWeight: 700 }}>{i + 1}</span>
              <span>{p}</span>
            </li>
          ))}
        </ol>
        {children}
      </div>
    </Card>
  );
}

export function Aviso({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "error" }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} style={{ padding: "18px 20px", background: "#fff", border: `1px solid ${K.line}`, borderLeft: `4px solid ${tone === "error" ? K.rojo : K.amarillo}`, borderRadius: `0 ${R}px ${R}px 0`, color: K.ink, fontSize: 14.5, lineHeight: 1.55 }}>
      {children}
    </div>
  );
}

export function PrimaryLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="pn-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 22px", background: K.teal, color: "#fff", borderRadius: R, fontWeight: 600, fontSize: 15, textDecoration: "none" }}>
      {children}<ArrowUpRight size={16} aria-hidden />
    </a>
  );
}

export function Skeleton() {
  const t = useT();
  const b: CSSProperties = { background: K.surface, borderRadius: R };
  return (
    <div aria-busy="true" aria-label={t("Cargando tu panel", "Loading your dashboard")} style={{ display: "grid", gap: 20 }}>
      <div style={{ ...b, height: 150 }} />
      <div className="pn-stats">{[0, 1, 2, 3].map((i) => <div key={i} style={{ ...b, height: 104 }} />)}</div>
      <div style={{ ...b, height: 220 }} />
    </div>
  );
}
