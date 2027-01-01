// /para/<persona>: la misma plantilla para todas. El contenido vive en src/lib/paraQuien.ts.
import { ArrowRight } from "lucide-react";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { BuyLink } from "@/components/ventas/ProductCta";
import { K } from "@/design/tokens";
import { useT } from "@/lib/i18n";
import { paraQuien, PERSONAS_PARA, type PersonaPara, type Producto } from "@/lib/paraQuien";
import { buttonStyle, Faq, LinkButton, PlanHero, PlanLayout, PlanStyles, PricePanel, SectionTitle } from "./PlanKit";
import { CompararBarrios } from "./CompararBarrios";
import { VideoPlan } from "./VideoPlan";
import "./persona.css";

export function PaginaPersona({ persona }: { persona: PersonaPara }) {
  const t = useT();
  const todas = paraQuien(t);
  const p = todas[persona];
  const tono = p.tono === "blue" ? "blue" : "green";
  return (
    <ComunidadLayout>
      <div data-i18n-skip data-testid={`para-${persona}`}>
        <PlanStyles />
        <PlanHero foto={p.foto} tone={p.tono} eyebrow={p.eyebrow} title={p.titulo} lede={p.lede}>
          <a href={p.cta.href} className="pk-btn pp-hero-cta">{p.cta.texto} <ArrowRight size={16} aria-hidden /></a>
        </PlanHero>
        <PlanLayout
          aside={
            <PricePanel caption={p.panel.caption} unit={p.panel.unidad} special={p.panel.precio} rows={p.panel.filas.map(([label, value]) => ({ label, value }))}>
              <LinkButton href={p.cta.href} tone={tono}>{p.cta.texto}</LinkButton>
            </PricePanel>
          }
        >
          <section className="pp-intro">
            <VideoPlan video={p.video} />
            <div>
              <SectionTitle>{p.quien.titulo}</SectionTitle>
              {p.quien.parrafos.map((x) => <p key={x} className="pp-texto">{x}</p>)}
              <h3 className="pp-h3">{t("Cómo empezar", "How to start")}</h3>
              <ol className="pp-pasos">{p.pasos.map((x) => <li key={x}>{x}</li>)}</ol>
            </div>
          </section>

          <section className="pp-bloque">
            <SectionTitle>{t("Qué puedes hacer", "What you can do")}</SectionTitle>
            <ul className="pp-puede">
              {p.puede.map((x) => (
                <li key={x.titulo}>
                  {x.href ? <a href={x.href}>{x.titulo}<ArrowRight size={15} aria-hidden /></a> : <strong>{x.titulo}</strong>}
                  <p>{x.texto}</p>
                </li>
              ))}
            </ul>
          </section>

          {persona === "vivienda" && <CompararBarrios />}

          <section className="pp-bloque" id="planes">
            <SectionTitle>{p.productos.titulo}</SectionTitle>
            <p className="pp-texto">{p.productos.nota}</p>
            <ul className="pp-productos">{p.productos.lista.map((x) => <FilaProducto key={x.nombre} p={x} origen={`para-${persona}`} tono={tono} />)}</ul>
          </section>

          <Faq title={t("Preguntas frecuentes", "Frequently asked questions")} items={p.preguntas} />

          <nav className="pp-otras" aria-label={t("Otras formas de participar", "Other ways to take part")}>
            <h2>{t("¿También eres…?", "Are you also…?")}</h2>
            <ul>{PERSONAS_PARA.filter((x) => x !== persona).map((x) => <li key={x}><a href={`/para/${x}`}>{todas[x].eyebrow}</a></li>)}</ul>
          </nav>
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}

function FilaProducto({ p, origen, tono }: { p: Producto; origen: string; tono: "green" | "blue" }) {
  const t = useT();
  return (
    <li>
      <div>
        <h3>{p.nombre}</h3>
        <p>{p.texto}</p>
      </div>
      <p className="pp-precio"><strong>{p.precio}</strong>{p.unidad}</p>
      <div className="pp-acciones">
        {p.compra && <BuyLink plan={p.compra} origen={origen} style={{ ...buttonStyle("primary", tono), minHeight: 44 }}>{t("Comprar", "Buy")}</BuyLink>}
        <a href={p.href} className="pp-ver" style={{ color: K.azul }}>{p.cta}</a>
      </div>
    </li>
  );
}
