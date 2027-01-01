import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth";
import { PlanCta } from "@/components/PlanCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { Faq, FeatureList, PlanHero, PlanLayout, PlanStyles, PricePanel, SectionTitle } from "@/components/planes/PlanKit";
import { CATEGORIAS_HOTSPOT, categoriasHotspot } from "@/lib/hotspots";
import { useT } from "@/lib/i18n";
import "@/components/planes/persona.css";
import { VideoPlan } from "@/components/planes/VideoPlan";

type T = (es: string, en: string) => string;

const base = (t: T) => [
  t("CRM incluido", "Built-in CRM"),
  t("Agenda automática de citas", "Calendar automation"),
  t("Mensajes de texto y correo de ida y vuelta", "2-way text and email"),
  t("Mensajes de redes sociales en un solo lugar", "Social messages in one place"),
  t("Mensajes de Google y seguimiento de llamadas", "Google Business messages and call tracking"),
  t("Manejo de reseñas", "Reputation management"),
  t("Chat para tu página web", "Web chat"),
];

const marketing = (t: T) => [
  t("Página web a tu medida, manejada por nosotros", "Managed, customized website"),
  t("Contenido para redes con IA y programación", "AI social media content and scheduler"),
  t("Agentes de IA por voz, chat y texto", "AI voice, chat and text agents"),
  t("Campañas por correo", "Email marketing"),
  t("Campañas por mensaje de texto", "Text marketing"),
  t("Plantillas de mensajes y correos", "SMS and email templates"),
  t("Formularios y encuestas a tu medida", "Customizable forms and surveys"),
  t("Páginas de aterrizaje y embudos", "Landing pages and funnels"),
  t("Automatizaciones y flujos a tu medida", "Customizable automations and workflows"),
];

const plataforma = (t: T) => [
  t("Cobros recurrentes y descuentos", "Payment processing (recurring and discounts)"),
  t("Membresías", "Memberships"),
  t("Venta de cursos", "Course sales page and tools"),
  t("Comunidades", "Communities"),
  t("Blogs", "Blogs"),
  t("Gestión de afiliados", "Affiliate manager"),
  t("Oportunidades de venta y pronóstico", "Opportunity management and forecasting"),
  t("Promoción de ofertas especiales", "Special offer promotions"),
  t("Eventos destacados por barrio, comuna o ciudad", "Featured events by neighborhood, commune or city"),
  t("Agente destacado por barrio, comuna o ciudad", "Featured realtor by neighborhood, commune or city"),
];

const niveles = (t: T) => [t("Barrio", "Neighborhood"), t("Comuna", "Commune"), t("Ciudad", "City")];
const alcances = (t: T): { cat: string; unit: string; prices: [string, string, string] }[] => [
  { cat: t("Ofertas especiales", "Special offers"), unit: t("/mes", "/mo"), prices: ["$49", "$199", "$499"] },
  { cat: t("Eventos destacados", "Featured events"), unit: t("/evento", "/event"), prices: ["$79", "$249", "$599"] },
  { cat: t("Agente destacado", "Featured realtor"), unit: t("/mes", "/mo"), prices: ["$199", "$999", "$2,499"] },
];

const preguntas = (t: T) => [
  { q: t("¿Qué es un Hot Spot?", "What is a Hot Spot?"), a: t("Un lugar en «Lo mejor del barrio», la sección de Descubre donde la gente busca algo concreto: happy hour, música en vivo, comida económica o un café para trabajar.", "A place in “Best of the neighborhood”, the Discover section where people look for something specific: happy hour, live music, low-cost meals or a café to work from.") },
  { q: t("¿Puedo crear mi propia categoría?", "Can I create my own category?"), a: t("No. La lista es corta a propósito, para que cada categoría tenga buenos lugares. Si te falta una, cuéntanos por WhatsApp.", "No. The list is short on purpose, so each category has good places. If yours is missing, tell us on WhatsApp.") },
  { q: t("¿Quién decide si aparezco?", "Who decides if I appear?"), a: t("Nuestro equipo confirma que de verdad ofreces lo de esa categoría. Pagar no compra una opinión: tu Hot Spot sale marcado como «Patrocinado».", "Our team confirms you really offer what the category says. Paying doesn't buy an opinion: your Hot Spot is marked “Sponsored”.") },
  { q: t("¿En qué se diferencia de un Deal?", "How is it different from a Deal?"), a: t("Un Deal es una oferta puntual. Un Hot Spot dice por qué te conocen: «aquí hay música en vivo los viernes».", "A Deal is a specific offer. A Hot Spot says what you're known for: “live music here on Fridays”.") },
  { q: t("¿Cuánto cuesta?", "How much does it cost?"), a: t("$199 USD al mes (precio normal: $299). El inicio cuesta $49 una sola vez (precio normal: $99).", "$199 USD/mo (regular price $299). The one-time setup fee is $49 (regular price $99).") },
];

export const Route = createFileRoute("/planes_/hot-spot")({
  head: () => seo({ title: "Hot Spot · Medellín Social", description: "Get found when people look for the best happy hour, live music, low-cost lunch or café to work from in your Medellín neighborhood.", path: "/planes/hot-spot" }),
  component: HotSpotPage,
});

function HotSpotPage() {
  const t = useT();
  const NIVELES = niveles(t);
  const CAT = categoriasHotspot(t);
  const user = typeof window !== "undefined" ? auth.get() : null;
  const email: Record<string, string> = user?.email ? { email: user.email } : {};
  const th: React.CSSProperties = { padding: "10px 12px", textAlign: "right", fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: K.muted };
  const td: React.CSSProperties = { padding: "13px 12px", textAlign: "right", fontSize: 14, fontWeight: 600, color: K.ink, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <ComunidadLayout>
      {/* Los dos idiomas van con t(): el diccionario automático queda fuera. */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
        foto="/hero/concierto-noche.jpg"
          tone="blue"
          eyebrow={t("Hot Spot · Para negocios locales", "Hot Spot · For local businesses")}
          title={t("Que te encuentren por lo que haces mejor", "Get found for what you do best")}
          lede={t("La gente busca el mejor happy hour, la música en vivo o el almuerzo económico del barrio. Con un Hot Spot, apareces ahí.", "People look for the neighborhood's best happy hour, live music or low-cost lunch. With a Hot Spot, you show up there.")}
        />
        <PlanLayout
          aside={
            <PricePanel
              caption={t("Precio especial · cupos limitados", "Special price · limited availability")}
              unit={t("USD al mes", "USD/mo")}
              special="$199"
              regular="$299"
              rows={[{ label: t("Inicio, una sola vez", "One-time setup"), value: <><s style={{ color: K.tertiary, fontWeight: 400 }}>$99</s> $49</> }, { label: t("Cobro", "Billing"), value: t("Mensual", "Monthly") }]}
            >
              <PlanCta plan="hot_spot" planLabel="Hot Spot" label={t("Hablar sobre Hot Spot", "Contact us about Hot Spot")} params={email} tone="blue" />
            </PricePanel>
          }
        >
          <section className="pp-intro">
            <VideoPlan video="hotspot" />
            <div>
              <SectionTitle>{t("¿Por qué te conocen en el barrio?", "What does the neighborhood know you for?")}</SectionTitle>
              <p className="pp-texto">{t("Quien sale un viernes no busca «restaurante». Busca dónde hay música en vivo. Quien trabaja cerca busca un almuerzo bueno y barato.", "Someone going out on a Friday doesn't search for “restaurant”. They look for live music. Someone working nearby looks for a good, low-cost lunch.")}</p>
              <p className="pp-texto">{t("Eliges la categoría en la que eres fuerte y apareces cuando la buscan.", "Pick the category you're strong in and show up when people look for it.")}</p>
              <h3 className="pp-h3">{t("Cómo funciona", "How it works")}</h3>
              <ol className="pp-pasos">
                <li>{t("Contratas el plan y eliges tu categoría.", "Get the plan and pick your category.")}</li>
                <li>{t("Escribes qué ofreces, con días y horas.", "Write what you offer, with days and times.")}</li>
                <li>{t("El equipo lo confirma y sales en Descubre.", "The team confirms it and you appear in Discover.")}</li>
              </ol>
            </div>
          </section>

          <section className="pp-bloque">
            <SectionTitle>{t("Las categorías", "The categories")}</SectionTitle>
            <ul className="pp-puede">{CATEGORIAS_HOTSPOT.map((c) => <li key={c}><strong>{CAT[c].nombre}</strong><p>{CAT[c].busca}</p></li>)}</ul>
          </section>

          <details className="pp-bloque pp-mas">
            <summary>{t("Herramientas que también trae el plan", "Tools that also come with the plan")}</summary>
            <FeatureList items={[...base(t), ...marketing(t), ...plataforma(t)]} muted />
            <section>
            <SectionTitle kicker={t("Adicionales, en USD", "Add-ons, in USD")}>{t("Alcance de la promoción", "Promotion reach")}</SectionTitle>
            <div style={{ overflowX: "auto", borderTop: `1px solid ${K.line}` }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 420 }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${K.line}` }}>
                    <th scope="col" style={{ ...th, textAlign: "left", paddingLeft: 0 }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("Promoción", "Promotion")}</span></th>
                    {NIVELES.map((l) => <th key={l} scope="col" style={th}>{l}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {alcances(t).map(({ cat, unit, prices }) => (
                    <tr key={cat} style={{ borderBottom: `1px solid ${K.line}` }}>
                      <th scope="row" style={{ padding: "13px 12px 13px 0", textAlign: "left", fontSize: 14, fontWeight: 500, color: K.ink }}>{cat}</th>
                      {prices.map((p, i) => (
                        <td key={NIVELES[i]} style={td}>{p}<span style={{ fontWeight: 400, color: K.muted, fontSize: 11 }}>{unit}</span></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          </details>

          <Faq title={t("Preguntas frecuentes", "Frequently asked questions")} items={preguntas(t)} />
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}
