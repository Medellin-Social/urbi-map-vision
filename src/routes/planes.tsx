import { seo } from "@/lib/seo";
import type { ReactNode } from "react";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES as PP } from "@/config/ghl";
import { K } from "@/design/tokens";
import { Faq, LinkButton, PK_MAX, PlanHero, PlanStyles, CheckIcon, TriBar, buttonStyle } from "@/components/planes/PlanKit";
import { ArrowRight } from "lucide-react";
import { useT } from "@/lib/i18n";
import { BuyLink } from "@/components/ventas/ProductCta";
import { RealtorUpsell } from "@/components/agentes/RealtorUpsell";

type Audience = "realtors" | "businesses";

type T = (es: string, en: string) => string;

const preguntas = (t: T) => [
  {
    q: t("¿Cuánto dura el precio de lanzamiento?", "How long does the special launch price last?"),
    a: t("Es por tiempo limitado. Si te suscribes ahora, conservas ese precio mientras tu plan siga activo.", "The special price is for a limited time. If you subscribe during this period, you keep that price while your plan stays active."),
  },
  {
    q: t("¿Qué incluye el costo de inicio?", "What does the setup fee include?"),
    a: t("La configuración de tu teléfono, WhatsApp, los agentes de IA y la conexión de tu página web. Se paga una sola vez.", "Dedicated phone setup, WhatsApp integration, AI agents and website connection. It is a one-time payment: it does not repeat monthly."),
  },
  {
    q: t("¿El consumo está incluido?", "Are usage prices included?"),
    a: t("No. Las llamadas, los mensajes, los correos y la IA se cobran según el uso, al costo y sin recargo.", "No. Calls, SMS, emails and AI are billed by usage on every product. These are carrier costs passed through with no markup."),
  },
  {
    q: t("¿Qué son las promociones de Hot Spot?", "What are Hot Spot promotions?"),
    a: t("Un lugar destacado para tu negocio en Medellín Social, por barrio, comuna o ciudad. Te confirmamos los cupos por WhatsApp.", "Featured placement for your business on Medellín Social, by neighborhood, commune or city. We confirm availability with you on WhatsApp."),
  },
  {
    q: t("¿Necesito un Hot Spot para publicar un Deal?", "Does a Deal require a Hot Spot?"),
    a: t(`No. Cualquier negocio con perfil aprobado puede publicar un Deal por ${PP.deal!.special} USD al mes por oferta activa.`, `No. Any business with an approved profile can publish a Deal for ${PP.deal!.special} USD/mo per active deal.`),
  },
];

export const Route = createFileRoute("/planes")({
  head: () => seo({ title: "Plans & Pricing · Medellín Social", description: "Plans for agents, businesses and owners: list, feature your properties and reach buyers and investors in Medellín.", path: "/planes" }),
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
      {/* Los dos idiomas van con t(): el diccionario automático queda fuera. */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          tone="ink"
          eyebrow={t("Medellín Social · Planes", "Medellín Social · Plans")}
          title={t("Planes y precios", "Plans & pricing")}
          lede={t("Para agentes inmobiliarios y negocios del Valle de Aburrá. Escoge el que más te sirva y cámbialo cuando quieras.", "Products for real estate agents and local businesses in the Aburrá Valley. Pick the one that fits, upgrade any time.")}
        />

        {/* Audience filter */}
        <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}`, position: "sticky", top: 0, zIndex: 5 }}>
          <div role="tablist" aria-label={t("Filtrar los planes", "Filter plans by audience")} style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "0 24px", display: "flex", gap: 28, overflowX: "auto" }}>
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
              <RealtorUpsell variante="tarjeta" publico origen="planes" style={{ marginBottom: 28 }} />
            )}
            {showRealtors && (
              <Group title={t("Para agentes inmobiliarios", "For real estate agents")} note={t("CRM, comunicación y marketing conectados con los inmuebles del Valle de Aburrá.", "CRM, communications and marketing tools integrated with the Aburrá Valley MLS.")}>
                {/* Listing Member oculto (22-dic-2026): no tiene producto ni checkout en GHL. Su página sigue en /planes/listing-member. */}
                <ProductCard
                  name="Featured Realtor"
                  tagline={t("Que te encuentren primero.", "Be the agent people find first.")}
                  description={t("Sé el agente de referencia en tu zona. Nosotros manejamos tu página web, los agentes de IA responden a toda hora y tienes herramientas de marketing.", "Become the go-to agent in your area. Managed website, AI agents that answer leads 24/7 and a full digital marketing suite.")}
                  highlights={[t("Página web manejada", "Managed website"), t("Agentes de IA por voz, chat y texto", "AI voice, chat and text agents"), t("Campañas por correo y texto", "Email and text marketing"), t("Embudos y automatizaciones", "Funnels and automations")]}
                  regularPrice={PP.featured_realtor!.regular!}
                  specialPrice={PP.featured_realtor!.special}
                  setup={t(`${PP.featured_realtor!.setup} de inicio, una sola vez`, `${PP.featured_realtor!.setup} one-time setup`)}
                  cta={t("Ver Featured Realtor", "View Featured Realtor")}
                  href="/planes/featured-realtor"
                  featured
                  badge={t("El más elegido", "Most popular")}
                />
              </Group>
            )}

            {showNegocios && (
              <Group title={t("Para negocios locales", "For local businesses")} note={t("Para restaurantes, tiendas, rooftops y cualquier negocio de la zona.", "For restaurants, shops, rooftops and any business in the area.")}>
                <ProductCard
                  name="Hot Spot"
                  tagline={t("Que te encuentren por lo que haces mejor.", "Get found for what you do best.")}
                  description={t("Un lugar en «Lo mejor del barrio», donde la gente busca happy hour, música en vivo, comida económica o un café para trabajar.", "A place in “Best of the neighborhood”, where people look for happy hour, live music, low-cost meals or a café to work from.")}
                  highlights={[t("Tu categoría en Descubre", "Your category in Discover"), t("El equipo confirma lo que ofreces", "The team confirms what you offer"), t("Lo cambias desde tu perfil", "Change it from your profile"), t("Incluye herramientas de mensajes y campañas", "Includes messaging and campaign tools")]}
                  regularPrice={PP.hot_spot!.regular!}
                  specialPrice={PP.hot_spot!.special}
                  setup={<><s style={{ color: K.tertiary }}>$99</s> $49 {t("de inicio, una sola vez", "one-time setup")}</>}
                  cta={t("Ver Hot Spot", "View Hot Spot")}
                  href="/planes/hot-spot"
                  tone="blue"
                />
                <ProductCard
                  name="Deal"
                  tagline={t("Más gente en tus horas más lentas.", "More people during your slower periods.")}
                  description={t("Publica una oferta y atrae a vecinos y visitantes que buscan qué hacer. Cada cliente recibe su cupón con código.", "Publish a deal and bring in locals and visitors looking for things to do. Each customer gets a coupon with a code.")}
                  highlights={[t("En la página de tu negocio y, por turnos, en Descubre y en tu barrio", "On your business page and, in turns, in Discover and your neighborhood"), t("Cupón con código y QR", "Coupon with a code and QR"), t("Ves cuántos la usaron", "See how many people used it"), t("Sin costo de inicio", "No setup fee")]}
                  regularPrice={null}
                  specialPrice={PP.deal!.special}
                  setup={t("Por oferta activa · sin costo de inicio", "Per active deal · no setup fee")}
                  cta={t("Ver Deal", "View Deal")}
                  href="/planes/deal"
                  tone="blue"
                  buy={<BuyLink plan="deal" origen="planes" style={{ ...buttonStyle("primary", "blue"), textDecoration: "none" }}>{t("Publicar mi oferta", "Publish my deal")} <ArrowRight size={16} aria-hidden /></BuyLink>}
                />
                <ProductCard
                  name="Featured Business"
                  tagline={t("Destaca en tu barrio.", "Stand out in your neighborhood.")}
                  description={t("Tu negocio destacado en el directorio y en la página de tu barrio, con distintivo.", "Your business featured in the directory and on your neighborhood page, with a featured-business badge.")}
                  highlights={[t("Destacado en el directorio", "Featured in the directory"), t("Destacado en la página de tu barrio", "Featured on your neighborhood page"), t("Distintivo de negocio destacado", "Featured-business badge"), t("Más visibilidad ante vecinos y visitantes", "More visibility with residents and visitors")]}
                  regularPrice={null}
                  specialPrice={PP.business_pro!.special}
                  setup={t("Al mes · sin costo de inicio", "Per month · no setup fee")}
                  cta={t("Ver Negocio Destacado", "View Featured Business")}
                  href="/negocios/unirse"
                  tone="blue"
                  buy={<BuyLink plan="business_pro" origen="planes" style={{ ...buttonStyle("primary", "blue"), textDecoration: "none" }}>{t("Destacar mi negocio", "Feature my business")} <ArrowRight size={16} aria-hidden /></BuyLink>}
                />
              </Group>
            )}

            <p style={{ margin: "0 0 40px", fontSize: 15, color: K.ink }}>{t("¿No sabes cuál es para ti?", "Not sure which one is for you?")}{" "}
              <a href="/para" style={{ color: K.azul, fontWeight: 600 }}>{t("Mira qué puede hacer cada persona en Medellín Social", "See what each person can do on Medellín Social")}</a>
            </p>

            {/* Affiliates */}
            <section style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 20, padding: "24px 0", borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}`, marginBottom: 64 }}>
              <div style={{ maxWidth: 560 }}>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.azul }}>{t("Afiliados y embajadores", "Affiliates & Ambassadors")}</p>
                <h2 style={{ margin: "0 0 6px", fontFamily: K.serif, fontSize: "1.3rem", fontWeight: 600, color: K.ink }}>{t("Refiere y gana comisión", "Refer and earn commission")}</h2>
                <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.6 }}>
                  {t("¿Conoces negocios o agentes que deberían estar en Medellín Social? Refiérelos y gana comisión por cada venta.", "Know businesses or agents that should be on Medellín Social? Refer them and earn commission on every sale.")}
                </p>
              </div>
              <a href="/afiliado" className="pk-btn"
                style={{ padding: "12px 22px", border: `1px solid ${K.azul}`, borderRadius: 6, color: K.azul, fontWeight: 600, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap" }}>
                {t("Ver cómo funciona", "See how it works")}
              </a>
            </section>

            <div style={{ maxWidth: 720 }}>
              <Faq items={preguntas(t)} />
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

function ProductCard({ name, tagline, description, highlights, regularPrice, specialPrice, setup, cta, href, featured = false, badge, tone = "green", buy }: {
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
  /** Botón de compra directa (va arriba del enlace de detalle). */
  buy?: ReactNode;
}) {
  const t = useT();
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
          <span style={{ fontSize: 13, color: K.muted }}>{t("USD al mes", "USD/mo")}</span>
          {regularPrice && <span style={{ fontSize: 13, color: K.tertiary, textDecoration: "line-through", marginLeft: 4, fontVariantNumeric: "tabular-nums" }}>{regularPrice}</span>}
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 12.5, color: K.muted }}>
          {regularPrice ? t("Precio de lanzamiento · ", "Special launch price · ") : ""}{setup}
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

      <div style={{ marginTop: "auto", display: "grid", gap: 10 }}>
        {buy}
        <LinkButton href={href} kind={buy ? "secondary" : featured ? "primary" : "secondary"} tone={tone}>{cta}</LinkButton>
      </div>
    </article>
  );
}
