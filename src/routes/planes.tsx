import { seo } from "@/lib/seo";
import type { ReactNode } from "react";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES as PP } from "@/config/ghl";
import { K } from "@/design/tokens";
import { Faq, LinkButton, PK_MAX, PlanHero, PlanStyles, CheckIcon, TriBar } from "@/components/planes/PlanKit";
import { ZonaProductos } from "@/components/planes/ZonaProductos";
import { useT } from "@/lib/i18n";

type Audience = "realtors" | "businesses";

type T = (es: string, en: string) => string;

// Fuente en español (el sitio es ES); el inglés va al lado con t(es, en).
const faq = (t: T) => [
  {
    q: t("¿Cuánto dura el precio especial de lanzamiento?", "How long does the special launch price last?"),
    a: t("El precio especial es por tiempo limitado. Si te suscribes en este periodo, conservas ese precio mientras tu plan siga activo.",
      "The special price is for a limited time. If you subscribe during this period, you keep that price while your plan stays active."),
  },
  {
    q: t("¿Qué incluye el pago de instalación?", "What does the setup fee include?"),
    a: t("Configuración de un teléfono dedicado, integración con WhatsApp, agentes de IA y conexión con tu sitio web. Es un pago único: no se repite cada mes.",
      "Dedicated phone setup, WhatsApp integration, AI agents and website connection. It is a one-time payment — it does not repeat monthly."),
  },
  {
    q: t("¿Están incluidos los cobros por uso?", "Are usage prices included?"),
    a: t("No. Llamadas, SMS, correos e IA se cobran por uso en todos los productos. Son costos del operador que se trasladan sin recargo.",
      "No. Calls, SMS, emails and AI are billed by usage on every product. These are carrier costs passed through with no markup."),
  },
  {
    q: t("¿Cuál es la diferencia entre el patrocinio exclusivo de zona y el Agente Inmobiliario Preferido?", "What is the difference between exclusive zone sponsorship and Preferred Realtor?"),
    a: t("Son dos productos distintos. El patrocinio exclusivo es un solo agente por barrio o comuna y se cobra en pesos (COP). El Preferido son pocos cupos por zona que rotan en orden fijo y se cobra en dólares (USD). Puedes tener uno o los dos.",
      "They are two different products. Exclusive sponsorship is a single agent per neighborhood or commune, billed in Colombian pesos (COP). Preferred Realtor is a few spots per zone that rotate in a fixed order, billed in US dollars (USD). You can have one or both."),
  },
  {
    q: t("¿Qué son las promociones Hot Spot?", "What are Hot Spot Promotions?"),
    a: t("Ubicación exclusiva de tu negocio en el mapa de Medellín Social, a nivel de barrio, comuna o ciudad. Un cupo por nivel.",
      "Exclusive placement of your business on the Medellín Social map — at neighborhood, commune or city level. One slot per level."),
  },
  {
    q: t("¿Un Deal requiere un Hot Spot?", "Does a Deal require a Hot Spot?"),
    a: t(`No. Cualquier negocio puede publicar un Deal por su cuenta por ${PP.deal!.special}/mes por oferta activa, sin ningún otro producto.`,
      `No. Any business can publish a Deal on its own for ${PP.deal!.special}/mo per active deal, with no other product required.`),
  },
];

export const Route = createFileRoute("/planes")({
  head: () => seo({ title: "Planes y precios · Medellín Social", description: "Planes para agentes, negocios y propietarios: publica, destaca tus inmuebles y llega a compradores e inversionistas en Medellín.", path: "/planes" }),
  validateSearch: (s: Record<string, unknown>): { audience?: Audience; audiencia?: string } => {
    // ?audience=realtors|businesses. Legacy ?audiencia=agente (links from /simulador, /comparador) maps to realtors.
    const out: { audience?: Audience; audiencia?: string } = {};
    if (s.audience === "realtors" || s.audience === "businesses") out.audience = s.audience;
    if (typeof s.audiencia === "string") out.audiencia = s.audiencia;
    return out;
  },
  component: PlanesPage,
  errorComponent: RouteError,
  pendingComponent: RoutePending,
});

function PlanesPage() {
  const t = useT();
  const search = Route.useSearch();
  const audience: Audience | undefined = search.audience ?? (search.audiencia === "agente" ? "realtors" : undefined);
  const navigate = useNavigate({ from: "/planes" });
  const showRealtors = audience !== "businesses";
  const showNegocios = audience !== "realtors";
  const options: { v: Audience | undefined; label: string }[] = [
    { v: undefined, label: t("Todos los planes", "All plans") },
    { v: "realtors", label: t("Agentes inmobiliarios", "Real estate agents") },
    { v: "businesses", label: t("Negocios locales", "Local businesses") },
  ];

  return (
    <ComunidadLayout>
      {/* Copy con t(es, en): ya sale en el idioma correcto. El pase de diccionario ES→EN se
          deja fuera (sobre texto ya traducido corrompe palabras como "local"). */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          tone="ink"
          eyebrow={t("Medellín Social · Planes", "Medellín Social · Plans")}
          title={t("Planes y precios", "Plans & pricing")}
          lede={t("Productos para agentes inmobiliarios y negocios locales del Valle de Aburrá. Elige el que te sirva y cambia cuando quieras.",
            "Products for real estate agents and local businesses in the Aburrá Valley. Pick the one that fits, upgrade any time.")}
        />

        {/* Audience filter */}
        <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}`, position: "sticky", top: 0, zIndex: 5 }}>
          <div role="tablist" aria-label={t("Filtrar planes por público", "Filter plans by audience")} style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "0 24px", display: "flex", gap: 28, overflowX: "auto" }}>
            {options.map((o) => {
              const active = audience === o.v;
              return (
                <button
                  key={o.label}
                  role="tab"
                  aria-selected={active}
                  className="pk-tab"
                  data-testid={`plans-filter-${o.v ?? "all"}`}
                  onClick={() => navigate({ search: o.v ? { audience: o.v } : {}, replace: true })}
                  style={{
                    padding: "16px 0 13px", background: "none", border: "none", whiteSpace: "nowrap",
                    borderBottom: `3px solid ${active ? K.amarillo : "transparent"}`,
                    color: active ? K.ink : K.muted, fontWeight: active ? 700 : 500,
                    fontSize: 14, cursor: "pointer", fontFamily: "inherit",
                  }}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </div>

        <div style={{ background: K.paper, minHeight: "60vh" }}>
          <div style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "56px 24px 88px" }}>

            {showRealtors && (
              <Group title={t("Para agentes inmobiliarios", "For real estate agents")} note={t("CRM, comunicaciones y herramientas de mercadeo integradas con el MLS del Valle de Aburrá.", "CRM, communications and marketing tools integrated with the Aburrá Valley MLS.")}>
                <ProductCard
                  t={t}
                  name="Listing Member"
                  tagline={t("Empieza a publicar con un CRM incluido.", "Start listing with a CRM built in.")}
                  description={t("Publica tus inmuebles en el MLS con CRM incluido, calendario de citas y comunicación de ida y vuelta por SMS, correo y WhatsApp.", "List your properties on the MLS with a built-in CRM, appointment calendar and 2-way text, email and WhatsApp communication.")}
                  highlights={[t("CRM + automatización de calendario", "CRM + Calendar Automation"), t("SMS y correo de ida y vuelta", "2-Way Text & Email"), t("Mensajes de Google Business", "Google Business Messaging"), t("Gestión de reputación", "Reputation Management")]}
                  regularPrice={PP.listing_member!.regular!}
                  specialPrice={PP.listing_member!.special}
                  setup={t(`${PP.listing_member!.setup} de instalación (pago único)`, `${PP.listing_member!.setup} one-time setup`)}
                  cta={t("Ver Listing Member", "View Listing Member")}
                  href="/planes/listing-member"
                />
                <ProductCard
                  t={t}
                  name="Featured Realtor"
                  tagline={t("Sé el agente que la gente encuentra primero.", "Be the agent people find first.")}
                  description={t("Conviértete en el agente de referencia de tu zona. Sitio web administrado, agentes de IA que responden leads 24/7 y una suite completa de mercadeo digital.", "Become the go-to agent in your area. Managed website, AI agents that answer leads 24/7 and a full digital marketing suite.")}
                  highlights={[t("Sitio web administrado", "Managed website"), t("Agentes de IA por voz, chat y texto", "AI Voice, Chat & Text Agents"), t("Mercadeo por correo y SMS", "Email + SMS Marketing"), t("Embudos y automatizaciones", "Funnels and automations")]}
                  regularPrice={PP.featured_realtor!.regular!}
                  specialPrice={PP.featured_realtor!.special}
                  setup={t(`${PP.featured_realtor!.setup} de instalación (pago único)`, `${PP.featured_realtor!.setup} one-time setup`)}
                  cta={t("Ver Featured Realtor", "View Featured Realtor")}
                  href="/planes/featured-realtor"
                  featured
                  badge={t("El más elegido", "Most popular")}
                />
              </Group>
            )}

            {showRealtors && (
              <section id="zonas" style={{ marginBottom: 64 }}>
                <ZonaProductos
                  ctaExclusivo={{ href: "/realtor/dashboard?tab=zonas", label: t("Comprar en mi panel", "Buy in my dashboard") }}
                  ctaPreferido={{ href: "/planes/featured-realtor#zona", label: t("Ver cupos de mi zona", "See spots in my zone") }}
                />
              </section>
            )}

            {showNegocios && (
              <Group title={t("Para negocios locales", "For local businesses")} note={t("Visibilidad en el mapa para restaurantes, tiendas, rooftops y cualquier negocio de la zona.", "Map visibility for restaurants, shops, rooftops and any business in the area.")}>
                <ProductCard
                  t={t}
                  name="Hot Spot"
                  tagline={t("Adueñate de tu esquina del mapa.", "Own your corner of the map.")}
                  description={t("Posiciona tu negocio como la referencia del sector en el mapa: comunidades, membresías, gestor de afiliados y ubicación exclusiva por barrio, comuna o ciudad.", "Position your business as the local reference on the map: communities, memberships, affiliate manager and exclusive neighborhood, commune or city placement.")}
                  highlights={[t("Ubicación exclusiva en el mapa", "Exclusive map placement"), t("Comunidades + membresías", "Communities + Memberships"), t("Gestor de afiliados", "Affiliate Manager"), t("Procesamiento de pagos", "Payment Processing")]}
                  regularPrice={PP.hot_spot!.regular!}
                  specialPrice={PP.hot_spot!.special}
                  setup={<><s style={{ color: K.tertiary }}>$99</s> {t(`${PP.hot_spot!.setup} de instalación (pago único)`, `${PP.hot_spot!.setup} one-time setup`)}</>}
                  cta={t("Ver Hot Spot", "View Hot Spot")}
                  href="/planes/hot-spot"
                  tone="blue"
                />
                <ProductCard
                  t={t}
                  name="Deal"
                  tagline={t("Una oferta, sin ataduras.", "One offer, no strings.")}
                  description={t("Publica una oferta especial en el mapa: un descuento, una alianza o una promoción, visible para compradores e inversionistas activos de tu zona.", "Publish a special offer on the map: a discount, partnership or promotion, visible to active buyers and investors in your area.")}
                  highlights={[t("Oferta visible en el mapa", "Offer visible on the map"), t("Alcance por barrio, comuna o ciudad", "Neighborhood, commune or city reach"), t("Se administra desde tu panel", "Managed from your dashboard"), t("Sin pago de instalación", "No setup fee")]}
                  regularPrice={null}
                  specialPrice={PP.deal!.special}
                  setup={t("Por oferta activa · sin pago de instalación", "Per active deal · no setup fee")}
                  cta={t("Ver Deal", "View Deal")}
                  href="/planes/deal"
                  tone="blue"
                />
              </Group>
            )}

            {/* Affiliates */}
            <section style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 20, padding: "24px 0", borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}`, marginBottom: 64 }}>
              <div style={{ maxWidth: 560 }}>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.azul }}>{t("Afiliados y embajadores", "Affiliates & Ambassadors")}</p>
                <h2 style={{ margin: "0 0 6px", fontFamily: K.serif, fontSize: "1.3rem", fontWeight: 600, color: K.ink }}>{t("Refiere y gana comisión", "Refer and earn commission")}</h2>
                <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.6 }}>
                  {t("¿Conoces negocios o agentes que deberían estar en Medellín Social? Refiérelos y gana comisión automática por cada conversión.", "Know businesses or agents that should be on Medellín Social? Refer them and earn automatic commission on every conversion.")}
                </p>
              </div>
              <a href={`mailto:hola@medellin.social?subject=${encodeURIComponent(t("Quiero ser afiliado", "I want to be an affiliate"))}`} className="pk-btn"
                style={{ padding: "12px 22px", border: `1px solid ${K.azul}`, borderRadius: 6, color: K.azul, fontWeight: 600, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap" }}>
                {t("Contáctanos", "Contact us")}
              </a>
            </section>

            <div style={{ maxWidth: 720 }}>
              <Faq items={faq(t)} title={t("Preguntas frecuentes", "Frequently asked questions")} />
            </div>
          </div>
        </div>
      </div>
    </ComunidadLayout>
  );
}

function Group({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 64 }}>
      <div style={{ marginBottom: 24 }}>
        <h2 style={{ margin: "0 0 6px", fontFamily: K.serif, fontSize: "1.6rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink }}>{title}</h2>
        <p style={{ margin: 0, fontSize: 14.5, color: K.muted, lineHeight: 1.6 }}>{note}</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 24 }}>{children}</div>
    </section>
  );
}

function ProductCard({ t, name, tagline, description, highlights, regularPrice, specialPrice, setup, cta, href, featured = false, badge, tone = "green" }: {
  t: T;
  tone?: "green" | "blue";
  name: string;
  tagline: string;
  description: string;
  highlights: string[];
  regularPrice: string | null;
  specialPrice: string;
  setup: ReactNode;
  cta: string;
  href: string;
  featured?: boolean;
  badge?: string;
}) {
  const accent = tone === "blue" ? K.azul : K.teal;
  return (
    <article
      className="pk-card"
      style={{
        position: "relative", overflow: "hidden",
        background: "#fff", border: `1px solid ${featured ? K.ink : K.line}`, borderRadius: 6,
        padding: "31px 28px 28px", display: "flex", flexDirection: "column",
      }}
    >
      <div style={{ position: "absolute", top: 0, left: 0, right: 0 }}>
        {featured ? <TriBar /> : <div aria-hidden style={{ height: 3, background: accent }} />}
      </div>
      <header style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h3 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{name}</h3>
          {badge && (
            <span style={{ padding: "3px 8px", borderRadius: 3, background: K.amarillo, color: K.ink, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase" }}>{badge}</span>
          )}
        </div>
        <p style={{ margin: "4px 0 0", fontSize: 14, fontWeight: 500, color: tone === "blue" ? K.azul : K.tealDeep }}>{tagline}</p>
      </header>

      <div style={{ paddingBottom: 18, marginBottom: 18, borderBottom: `1px solid ${K.line}` }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontFamily: K.serif, fontSize: "2.4rem", fontWeight: 600, lineHeight: 1, letterSpacing: "-0.03em", color: K.ink, fontVariantNumeric: "tabular-nums" }}>{specialPrice}</span>
          {regularPrice && <span style={{ fontSize: 13, color: K.muted }}>{t("/mes", "/mo")}</span>}
          {regularPrice && <span style={{ fontSize: 13, color: K.tertiary, textDecoration: "line-through", marginLeft: 4, fontVariantNumeric: "tabular-nums" }}>{regularPrice}</span>}
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 12.5, color: K.muted }}>
          {regularPrice ? t("Precio especial de lanzamiento · ", "Special launch price · ") : ""}{setup}
        </p>
      </div>

      <p style={{ margin: "0 0 16px", fontSize: 14, color: K.muted, lineHeight: 1.65 }}>{description}</p>

      <ul style={{ listStyle: "none", margin: "0 0 28px", padding: 0, display: "grid", gap: 10 }}>
        {highlights.map((h) => (
          <li key={h} style={{ display: "flex", gap: 10, fontSize: 14, color: K.ink, lineHeight: 1.4 }}>
            <CheckIcon />
            <span>{h}</span>
          </li>
        ))}
      </ul>

      <div style={{ marginTop: "auto" }}>
        <LinkButton href={href} kind={featured ? "primary" : "secondary"} tone={tone}>{cta}</LinkButton>
      </div>
    </article>
  );
}
