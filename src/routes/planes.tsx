import { seo } from "@/lib/seo";
import type { ReactNode } from "react";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES as PP } from "@/config/ghl";
import { K } from "@/design/tokens";
import { Faq, LinkButton, PK_MAX, PlanHero, PlanStyles, CheckIcon, TriBar, buttonStyle } from "@/components/planes/PlanKit";
import { ArrowRight } from "lucide-react";
import { BuyLink } from "@/components/ventas/ProductCta";
import { RealtorUpsell } from "@/components/agentes/RealtorUpsell";

type Audience = "realtors" | "businesses";

const FAQ = [
  {
    q: "How long does the special launch price last?",
    a: "The special price is for a limited time. If you subscribe during this period, you keep that price while your plan stays active.",
  },
  {
    q: "What does the setup fee include?",
    a: "Dedicated phone setup, WhatsApp integration, AI agents and website connection. It is a one-time payment — it does not repeat monthly.",
  },
  {
    q: "Are usage prices included?",
    a: "No. Calls, SMS, emails and AI are billed by usage on every product. These are carrier costs passed through with no markup.",
  },
  {
    q: "What are Hot Spot Promotions?",
    a: "Exclusive placement of your business on the Medellín Social map — at neighborhood, commune or city level. One slot per level.",
  },
  {
    q: "Does a Deal require a Hot Spot?",
    a: "No. Any business can publish a Deal on its own for $149/mo per active deal, with no other product required.",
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
  const search = Route.useSearch();
  const audience: Audience | undefined = search.audience ?? (search.audiencia === "agente" ? "realtors" : undefined);
  const navigate = useNavigate({ from: "/planes" });
  const showRealtors = audience !== "businesses";
  const showNegocios = audience !== "realtors";
  const options: { v: Audience | undefined; label: string }[] = [
    { v: undefined, label: "All plans" },
    { v: "realtors", label: "Real estate agents" },
    { v: "businesses", label: "Local businesses" },
  ];

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          tone="ink"
          eyebrow="Medellín Social · Plans"
          title="Plans & pricing"
          lede="Products for real estate agents and local businesses in the Aburrá Valley. Pick the one that fits, upgrade any time."
        />

        {/* Audience filter */}
        <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}`, position: "sticky", top: 0, zIndex: 5 }}>
          <div role="tablist" aria-label="Filter plans by audience" style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "0 24px", display: "flex", gap: 28, overflowX: "auto" }}>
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
              <Group title="For real estate agents" note="CRM, communications and marketing tools integrated with the Aburrá Valley MLS.">
                <ProductCard
                  name="Listing Member"
                  tagline="Start listing with a CRM built in."
                  description="List your properties on the MLS with a built-in CRM, appointment calendar and 2-way text, email and WhatsApp communication."
                  highlights={["CRM + Calendar Automation", "2-Way Text & Email", "Google Business Messaging", "Reputation Management"]}
                  regularPrice={PP.listing_member!.regular!}
                  specialPrice={PP.listing_member!.special}
                  setup={`${PP.listing_member!.setup} one-time setup`}
                  cta="View Listing Member"
                  href="/planes/listing-member"
                />
                <ProductCard
                  name="Featured Realtor"
                  tagline="Be the agent people find first."
                  description="Become the go-to agent in your area. Managed website, AI agents that answer leads 24/7 and a full digital marketing suite."
                  highlights={["Managed website", "AI Voice, Chat & Text Agents", "Email + SMS Marketing", "Funnels and automations"]}
                  regularPrice={PP.featured_realtor!.regular!}
                  specialPrice={PP.featured_realtor!.special}
                  setup={`${PP.featured_realtor!.setup} one-time setup`}
                  cta="View Featured Realtor"
                  href="/planes/featured-realtor"
                  featured
                  badge="Most popular"
                />
              </Group>
            )}

            {showNegocios && (
              <Group title="For local businesses" note="Map visibility for restaurants, shops, rooftops and any business in the area.">
                <ProductCard
                  name="Hot Spot"
                  tagline="Own your corner of the map."
                  description="Position your business as the local reference on the map: communities, memberships, affiliate manager and exclusive neighborhood, commune or city placement."
                  highlights={["Exclusive map placement", "Communities + Memberships", "Affiliate Manager", "Payment Processing"]}
                  regularPrice={PP.hot_spot!.regular!}
                  specialPrice={PP.hot_spot!.special}
                  setup={<><s style={{ color: K.tertiary }}>$99</s> $49 one-time setup</>}
                  cta="View Hot Spot"
                  href="/planes/hot-spot"
                  tone="blue"
                />
                <ProductCard
                  name="Deal"
                  tagline="One offer, no strings."
                  description="Publish a special offer on the map: a discount, partnership or promotion, visible to active buyers and investors in your area."
                  highlights={["Offer visible on the map", "Neighborhood, commune or city reach", "Managed from your dashboard", "No setup fee"]}
                  regularPrice={null}
                  specialPrice={PP.deal!.special}
                  setup="Per active deal · no setup fee"
                  cta="View Deal"
                  href="/planes/deal"
                  tone="blue"
                  buy={<BuyLink plan="deal" origen="planes" style={{ ...buttonStyle("primary", "blue"), textDecoration: "none" }}>Publish my Deal <ArrowRight size={16} aria-hidden /></BuyLink>}
                />
                <ProductCard
                  name="Featured Business"
                  tagline="Stand out in your neighborhood."
                  description="Your business featured in the directory and on your neighborhood page, with a featured-business badge."
                  highlights={["Featured in the directory", "Featured on your neighborhood page", "Featured-business badge", "More visibility with residents and visitors"]}
                  regularPrice={null}
                  specialPrice={PP.business_pro!.special}
                  setup="Per month · no setup fee"
                  cta="View Featured Business"
                  href="/negocios/unirse"
                  tone="blue"
                  buy={<BuyLink plan="business_pro" origen="planes" style={{ ...buttonStyle("primary", "blue"), textDecoration: "none" }}>Feature my business <ArrowRight size={16} aria-hidden /></BuyLink>}
                />
              </Group>
            )}

            {/* Affiliates */}
            <section style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 20, padding: "24px 0", borderTop: `1px solid ${K.line}`, borderBottom: `1px solid ${K.line}`, marginBottom: 64 }}>
              <div style={{ maxWidth: 560 }}>
                <p style={{ margin: "0 0 6px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.azul }}>Affiliates & Ambassadors</p>
                <h2 style={{ margin: "0 0 6px", fontFamily: K.serif, fontSize: "1.3rem", fontWeight: 600, color: K.ink }}>Refer and earn commission</h2>
                <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.6 }}>
                  Know businesses or agents that should be on Medellín Social? Refer them and earn automatic commission on every conversion.
                </p>
              </div>
              <a href="mailto:hola@medellin.social?subject=I want to be an affiliate" className="pk-btn"
                style={{ padding: "12px 22px", border: `1px solid ${K.azul}`, borderRadius: 6, color: K.azul, fontWeight: 600, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap" }}>
                Contact us
              </a>
            </section>

            <div style={{ maxWidth: 720 }}>
              <Faq items={FAQ} />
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
          {regularPrice && <span style={{ fontSize: 13, color: K.muted }}>/mo</span>}
          {regularPrice && <span style={{ fontSize: 13, color: K.tertiary, textDecoration: "line-through", marginLeft: 4, fontVariantNumeric: "tabular-nums" }}>{regularPrice}</span>}
        </div>
        <p style={{ margin: "8px 0 0", fontSize: 12.5, color: K.muted }}>
          {regularPrice ? "Special launch price · " : ""}{setup}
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
