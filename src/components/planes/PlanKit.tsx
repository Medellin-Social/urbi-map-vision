import { useT } from "@/lib/i18n";
import { whatsappEquipo } from "@/lib/whatsapp";
import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Check, Plus } from "lucide-react";
import { K } from "@/design/tokens";

/**
 * Shared building blocks for /planes and its detail pages.
 * One visual language: flat deep-green masthead, hairline rules, square-ish
 * 6px corners, tabular numerals, no gradients, no pill buttons, no emoji glyphs.
 */

const R = 6;
export const PK_MAX = 1200;

const css = `
.pk-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:32px;align-items:start}
.pk-aside{order:-1}
@media(min-width:900px){
  .pk-grid{grid-template-columns:minmax(0,1fr) 340px;gap:56px}
  .pk-aside{order:0;position:sticky;top:24px}
}
.pk-cols{display:grid;grid-template-columns:minmax(0,1fr);column-gap:40px}
@media(min-width:640px){.pk-cols.two{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pk-btn{transition:background .15s,border-color .15s,color .15s}
.pk-btn:hover{filter:brightness(.94)}
.pk-btn:focus-visible,.pk-faq:focus-visible,.pk-tab:focus-visible{outline:2px solid ${K.azul};outline-offset:2px}
.pk-card{transition:border-color .15s,box-shadow .15s}
.pk-card:hover{border-color:${K.tealDeep}}
`;

export function PlanStyles() {
  return <style>{css}</style>;
}

/** Franja tricolor de la marca (amarillo · azul · rojo, 2:1:1), igual que la del menú. */
export function TriBar({ height = 3 }: { height?: number }) {
  return (
    <div aria-hidden style={{ display: "flex", height }}>
      <i style={{ flex: 2, background: K.amarillo }} />
      <i style={{ flex: 1, background: K.azul }} />
      <i style={{ flex: 1, background: K.rojo }} />
    </div>
  );
}

/* ── Masthead ───────────────────────────────────────────── */
// verde = agentes inmobiliarios · azul = negocios · negro = general (como el menú)
const HERO_BG = { green: K.tealDeep, blue: K.azul, ink: K.ink } as const;

export function PlanHero({ eyebrow, title, lede, children, tone = "green", foto }: {
  eyebrow: string; title: string; lede: string; children?: ReactNode; tone?: keyof typeof HERO_BG; foto?: string;
}) {
  return (
    <header>
      <div style={{ background: foto ? `linear-gradient(90deg, rgba(17,20,24,.94) 0%, rgba(17,20,24,.82) 48%, rgba(17,20,24,.38) 100%), url("${foto}") center 58% / cover, ${HERO_BG[tone]}` : HERO_BG[tone] }}>
        <div style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "56px 24px 48px" }}>
          <p style={{ margin: "0 0 14px", fontSize: 12, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.amarillo }}>
            {eyebrow}
          </p>
          <h1 style={{ margin: 0, fontFamily: K.serif, fontSize: "clamp(2rem, 4.6vw, 3.1rem)", fontWeight: 600, letterSpacing: "-0.02em", lineHeight: 1.08, color: "#fff", maxWidth: 720 }}>
            {title}
          </h1>
          <p style={{ margin: "16px 0 0", maxWidth: 560, fontSize: 16, lineHeight: 1.6, color: "rgba(255,255,255,0.8)" }}>
            {lede}
          </p>
          {children}
        </div>
      </div>
      <TriBar height={4} />
    </header>
  );
}

/** Content + sticky purchase column. */
export function PlanLayout({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <div style={{ background: K.paper }}>
      <div style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "48px 24px 88px" }}>
        <div className="pk-grid">
          <div>{children}</div>
          <aside className="pk-aside">{aside}</aside>
        </div>
      </div>
    </div>
  );
}

/* ── Price + CTA panel ──────────────────────────────────── */
export function PricePanel({ special, regular, unit = "/mo", caption, rows, children }: {
  special: string;
  regular?: string | null;
  unit?: string | null;
  caption?: string;
  rows?: { label: string; value: ReactNode }[];
  children: ReactNode; // the CTA
}) {
  return (
    <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: R }}>
     {/* Solo la franja recorta: el menú «¿Para cuál negocio?» del botón debe poder salirse del panel. */}
     <div style={{ borderRadius: `${R}px ${R}px 0 0`, overflow: "hidden" }}><TriBar /></div>
     <div style={{ padding: 24 }}>
      {caption && (
        <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: K.muted }}>
          {caption}
        </p>
      )}
      <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
        <span style={{ fontFamily: K.serif, fontSize: "3rem", fontWeight: 600, lineHeight: 1, letterSpacing: "-0.03em", color: K.ink, fontVariantNumeric: "tabular-nums" }}>
          {special}
        </span>
        {unit && <span style={{ fontSize: 14, color: K.muted }}>{unit}</span>}
        {regular && (
          <span style={{ fontSize: 14, color: K.tertiary, textDecoration: "line-through", marginLeft: 4, fontVariantNumeric: "tabular-nums" }}>
            {regular}
          </span>
        )}
      </div>
      {rows && rows.length > 0 && (
        <dl style={{ margin: "20px 0 0", borderTop: `1px solid ${K.line}` }}>
          {rows.map((r) => (
            <div key={r.label} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 0", borderBottom: `1px solid ${K.line}`, fontSize: 13 }}>
              <dt style={{ color: K.muted }}>{r.label}</dt>
              <dd style={{ margin: 0, fontWeight: 600, color: K.ink, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div style={{ marginTop: 20 }}>{children}</div>
     </div>
    </div>
  );
}

/* ── Sections ───────────────────────────────────────────── */
export function SectionTitle({ children, kicker }: { children: ReactNode; kicker?: string }) {
  return (
    <div style={{ margin: "0 0 18px" }}>
      {kicker && (
        <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.azul }}>{kicker}</p>
      )}
      <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.45rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink }}>{children}</h2>
    </div>
  );
}

export function CheckIcon({ muted = false }: { muted?: boolean }) {
  return <Check size={16} strokeWidth={2.4} aria-hidden style={{ flexShrink: 0, marginTop: 2, color: muted ? K.tertiary : K.teal }} />;
}

/** Feature list on hairline rows; two columns on wide screens when `columns` is 2. */
export function FeatureList({ title, kicker, items, columns = 2, muted = false }: {
  title?: string; kicker?: string; items: string[]; columns?: 1 | 2; muted?: boolean;
}) {
  return (
    <section style={{ marginBottom: 48 }}>
      {title && <SectionTitle kicker={kicker}>{title}</SectionTitle>}
      <ul className={`pk-cols${columns === 2 ? " two" : ""}`} style={{ listStyle: "none", margin: 0, padding: 0, borderTop: `1px solid ${K.line}` }}>
        {items.map((f) => (
          <li key={f} style={{ display: "flex", gap: 12, padding: "13px 0", borderBottom: `1px solid ${K.line}`, fontSize: 14.5, lineHeight: 1.45, color: muted ? K.muted : K.ink }}>
            <CheckIcon muted={muted} />
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Callout({ title, body, href, cta }: { title: string; body: string; href: string; cta: string }) {
  return (
    <aside style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, padding: "20px 24px", marginBottom: 48, background: K.surface, borderLeft: `4px solid ${K.amarillo}`, borderRadius: `0 ${R}px ${R}px 0` }}>
      <div style={{ minWidth: 220, flex: 1 }}>
        <p style={{ margin: "0 0 2px", fontSize: 15, fontWeight: 600, color: K.ink }}>{title}</p>
        <p style={{ margin: 0, fontSize: 13.5, color: K.muted, lineHeight: 1.5 }}>{body}</p>
      </div>
      <a href={href} className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 600, color: K.azul, textDecoration: "none", whiteSpace: "nowrap" }}>
        {cta} <ArrowRight size={15} aria-hidden />
      </a>
    </aside>
  );
}

/* ── Buttons ────────────────────────────────────────────── */
export function buttonStyle(kind: "primary" | "secondary", tone: "green" | "blue" = "green"): CSSProperties {
  const main = tone === "blue" ? K.azul : K.teal;
  const deep = tone === "blue" ? K.azul : K.tealDeep;
  const base: CSSProperties = {
    display: "flex", alignItems: "center", justifyContent: "center", gap: 8, width: "100%", boxSizing: "border-box",
    minHeight: 46, padding: "0 20px", borderRadius: R, fontSize: 14.5, fontWeight: 600, fontFamily: "inherit",
    textDecoration: "none", cursor: "pointer",
  };
  return kind === "primary"
    ? { ...base, background: main, color: "#fff", border: `1px solid ${main}` }
    : { ...base, background: "#fff", color: deep, border: `1px solid ${deep}` };
}

export function LinkButton({ href, children, kind = "primary", tone = "green" }: { href: string; children: ReactNode; kind?: "primary" | "secondary"; tone?: "green" | "blue" }) {
  return (
    <a href={href} className="pk-btn" style={buttonStyle(kind, tone)}>
      {children}
      <ArrowRight size={16} aria-hidden />
    </a>
  );
}

/* ── FAQ ────────────────────────────────────────────────── */
export function Faq({ items, title = "Frequently asked questions" }: { items: { q: string; a: string }[]; title?: string }) {
  const t = useT();
  const [open, setOpen] = useState<number | null>(null);
  const uid = useId();
  return (
    <section>
      <SectionTitle>{title}</SectionTitle>
      <div style={{ borderTop: `1px solid ${K.line}` }}>
        {items.map((item, i) => {
          const isOpen = open === i;
          return (
            <div key={item.q} style={{ borderBottom: `1px solid ${K.line}` }}>
              <button
                type="button"
                className="pk-faq"
                aria-expanded={isOpen}
                aria-controls={`${uid}-${i}`}
                onClick={() => setOpen(isOpen ? null : i)}
                style={{ width: "100%", textAlign: "left", background: "none", border: "none", padding: "18px 0", cursor: "pointer", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, fontFamily: "inherit" }}
              >
                <span style={{ fontWeight: 600, fontSize: 15, color: K.ink }}>{item.q}</span>
                <Plus size={18} aria-hidden style={{ flexShrink: 0, color: isOpen ? K.rojo : K.azul, transition: "transform .15s", transform: isOpen ? "rotate(45deg)" : "none" }} />
              </button>
              {isOpen && (
                <p id={`${uid}-${i}`} style={{ margin: "0 0 18px", maxWidth: 620, fontSize: 14, color: K.muted, lineHeight: 1.7 }}>{item.a}</p>
              )}
            </div>
          );
        })}
      </div>
      <p style={{ marginTop: 20, fontSize: 13.5, color: K.muted }}>
        {t("¿Te quedó alguna duda?", "Still have questions?")}{" "}
        <a href={whatsappEquipo(t("Hola, tengo una pregunta sobre los planes de Medellín Social.", "Hi, I have a question about the Medellín Social plans."))} target="_blank" rel="noopener noreferrer" style={{ color: K.azul, fontWeight: 600 }}>{t("Escríbenos por WhatsApp", "Message us on WhatsApp")}</a>
      </p>
    </section>
  );
}
