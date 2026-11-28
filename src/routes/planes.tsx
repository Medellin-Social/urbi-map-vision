import { seo } from "@/lib/seo";
import { useState } from "react";
import { RouteError, RoutePending } from "@/components/RouteStates";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES as PP } from "@/config/ghl";
import { K as TOKENS } from "@/design/tokens";

const K = TOKENS;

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
    a: "No. Any business can publish a Deal on its own for $29/mo per active deal, with no other product required.",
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
    { v: "realtors", label: "For Real Estate Agents" },
    { v: "businesses", label: "For Local Businesses" },
  ];

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
      {/* Hero */}
      <div style={{
        background: `linear-gradient(135deg, ${K.tealDeep} 0%, ${K.tealMid} 50%, ${K.teal} 100%)`,
        padding: "52px 20px 44px",
        textAlign: "center",
      }}>
        <h1 style={{ fontFamily: K.serif, fontSize: "clamp(1.6rem, 4vw, 2.3rem)", fontWeight: 900, color: "#fff", marginBottom: 10, lineHeight: 1.15 }}>
          Plans & pricing
        </h1>
        <p style={{ color: "rgba(255,255,255,0.75)", fontSize: 15, maxWidth: 440, margin: "0 auto", lineHeight: 1.6 }}>
          Different products for real estate agents and local businesses in the Aburrá Valley.
        </p>
      </div>

      {/* Always-visible filter bar */}
      <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}`, position: "sticky", top: 0, zIndex: 5 }}>
        <div role="tablist" aria-label="Filter plans by audience" style={{ maxWidth: 960, margin: "0 auto", padding: "12px 20px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase", color: K.muted, marginRight: 4 }}>Show</span>
          {options.map(o => {
            const active = audience === o.v;
            return (
              <button
                key={o.label}
                role="tab"
                aria-selected={active}
                data-testid={`plans-filter-${o.v ?? "all"}`}
                onClick={() => navigate({ search: o.v ? { audience: o.v } : {}, replace: true })}
                style={{
                  padding: "8px 16px", borderRadius: 99,
                  border: `2px solid ${active ? K.tealDeep : K.line}`,
                  background: active ? K.tealDeep : "#fff",
                  color: active ? "#fff" : K.ink,
                  fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit", transition: "all 0.15s",
                }}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{ background: K.paper, minHeight: "60vh" }}>
        <div style={{ maxWidth: 960, margin: "0 auto", padding: "52px 20px 80px" }}>

          {/* ── Agentes Inmobiliarios ── */}
          {showRealtors && (
            <>
              <AudienceLabel>For Real Estate Agents</AudienceLabel>
              <p style={{ fontSize: 13, color: K.muted, marginBottom: 24, lineHeight: 1.6 }}>
                CRM, communications and marketing tools integrated with the Aburrá Valley MLS.
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, marginBottom: 56 }}>
                <ProductCard
                  name="Listing Member"
                  description="List your properties on the MLS with built-in CRM, appointment calendar and 2-way text, email and WhatsApp communication."
                  highlights={["CRM + Calendar Automation", "2-Way Text & Email", "Google Business Messaging", "Reputation Management"]}
                  regularPrice={PP.listing_member!.regular!}
                  specialPrice={PP.listing_member!.special}
                  setup={`${PP.listing_member!.setup} setup fee`}
                  cta="View Listing Member →"
                  href="/planes/listing-member"
                  variant="neutral"
                />
                <ProductCard
                  name="Featured Realtor"
                  description="Become the go-to agent in your area. Managed website, AI agents that answer leads 24/7 and a full digital marketing suite."
                  highlights={["Managed website", "AI Voice, Chat & Text Agents", "Email + SMS Marketing", "Funnels and automations"]}
                  regularPrice={PP.featured_realtor!.regular!}
                  specialPrice={PP.featured_realtor!.special}
                  setup={`${PP.featured_realtor!.setup} setup fee`}
                  cta="View Featured Realtor →"
                  href="/planes/featured-realtor"
                  variant="featured"
                  badge="Most popular"
                />
              </div>
            </>
          )}

          {/* ── Negocios Locales ── */}
          {showNegocios && (
            <>
              <AudienceLabel>For Local Businesses</AudienceLabel>
              <p style={{ fontSize: 13, color: K.muted, marginBottom: 24, lineHeight: 1.6 }}>
                Map visibility for restaurants, shops, rooftops and any business in the area.
              </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, marginBottom: 56 }}>
            <ProductCard
              name="Hot Spot"
              description="Position your business as the local reference on the map. Full stack: communities, memberships, affiliate manager and exclusive neighborhood/commune/city placement."
              highlights={["Exclusive map placement", "Communities + Memberships", "Affiliate Manager", "Payment Processing"]}
              regularPrice={PP.hot_spot!.regular!}
              specialPrice={PP.hot_spot!.special}
              setup={<><s style={{ opacity: 0.6 }}>$99</s> $49 setup fee</>}
              cta="View Hot Spot →"
              href="/planes/hot-spot"
              variant="neutral"
            />
            <ProductCard
              name="Deal"
              description="Publish a special offer on the map — discount, partnership or promotion. Visible to active buyers and investors in your area. No extra commitments."
              highlights={["Offer visible on the map", "Neighborhood, commune or city reach", "Managed from your dashboard", "No setup fee"]}
              regularPrice={null}
              specialPrice={PP.deal!.special}
              setup="per active deal"
              cta="View Deal →"
              href="/planes/deal"
              variant="neutral"
            />
          </div>
            </>
          )}

          {/* ── Referidos ── */}
          <div style={{
            background: "#fff",
            border: `1px solid ${K.line}`,
            borderRadius: 14,
            padding: "22px 28px",
            marginBottom: 56,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 16,
          }}>
            <div>
              <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "1px", textTransform: "uppercase", color: K.muted, marginBottom: 5 }}>
                Affiliates & Ambassadors
              </p>
              <p style={{ fontFamily: K.serif, fontSize: "1.05rem", fontWeight: 900, color: K.ink, marginBottom: 4 }}>
                Refer and earn commission
              </p>
              <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.55 }}>
                Know businesses or agents that should be on Medellín Social? Refer them and earn automatic commission on every conversion.
              </p>
            </div>
            <a
              href="mailto:hola@medellin.social?subject=I want to be an affiliate"
              style={{
                background: K.faint, color: K.tealDeep,
                border: `1px solid ${K.line}`, borderRadius: 8,
                padding: "10px 20px", fontWeight: 700, fontSize: 13,
                textDecoration: "none", whiteSpace: "nowrap",
              }}
            >
              Contact us →
            </a>
          </div>

          {/* ── FAQ ── */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.3rem", fontWeight: 800, color: K.ink, marginBottom: 20, textAlign: "center" }}>
            Frequently asked questions
          </h2>
          <FaqAccordion />

        </div>
      </div>
    </div>
    </ComunidadLayout>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────

function AudienceLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 8 }}>
      <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 900, color: K.ink, margin: 0 }}>
        {children}
      </h2>
      <div style={{ flex: 1, height: 1, background: K.line }} />
    </div>
  );
}

function ProductCard({ name, description, highlights, regularPrice, specialPrice, setup, cta, href, variant, badge }: {
  name: string;
  description: string;
  highlights: string[];
  regularPrice: string | null;
  specialPrice: string;
  setup: React.ReactNode;
  cta: string;
  href: string;
  variant: "neutral" | "featured";
  badge?: string;
}) {
  const borderColor = variant === "featured" ? K.teal : K.line;
  const btnBg       = variant === "featured" ? K.teal : K.tealDeep;

  return (
    <div style={{
      background: "#fff",
      border: `2px solid ${borderColor}`,
      borderRadius: 16,
      overflow: "hidden",
      boxShadow: variant === "featured" ? `0 4px 24px ${K.teal}22` : "none",
      display: "flex",
      flexDirection: "column",
    }}>
      {badge && (
        <div style={{ background: K.teal, color: "#fff", textAlign: "center", padding: "5px 0", fontSize: 10, fontWeight: 800, letterSpacing: "0.7px", textTransform: "uppercase" }}>
          {badge}
        </div>
      )}
      <div style={{ padding: "22px 22px 24px", flex: 1, display: "flex", flexDirection: "column" }}>
        <h3 style={{ fontFamily: K.serif, fontSize: "1.15rem", fontWeight: 900, color: K.ink, marginBottom: 8 }}>{name}</h3>
        <p style={{ fontSize: 12.5, color: K.muted, lineHeight: 1.6, marginBottom: 16 }}>{description}</p>

        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 20px", display: "flex", flexDirection: "column", gap: 6 }}>
          {highlights.map(h => (
            <li key={h} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: K.ink }}>
              <span style={{ flexShrink: 0, width: 18, height: 18, borderRadius: "50%", background: "#E7F4EC", color: K.teal, fontSize: 10, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>✓</span>
              {h}
            </li>
          ))}
        </ul>

        <div style={{ marginTop: "auto" }}>
          {regularPrice && (
            <p style={{ fontSize: 11.5, color: K.muted, textDecoration: "line-through", marginBottom: 2 }}>
              {regularPrice} regular price
            </p>
          )}
          <div style={{ marginBottom: 2 }}>
            <span style={{ fontFamily: K.serif, fontSize: "1.9rem", fontWeight: 900, color: K.ink, letterSpacing: "-0.04em" }}>
              {specialPrice}
            </span>
            {regularPrice && <span style={{ fontSize: "0.9rem", color: K.muted }}>/mo</span>}
          </div>
          {regularPrice && (
            <p style={{ fontSize: 11, color: K.muted, marginBottom: 4 }}>special launch price</p>
          )}
          <span style={{ display: "inline-block", fontSize: 11, color: K.muted, background: K.faint, borderRadius: 6, padding: "4px 8px", marginBottom: 16 }}>
            {setup}
          </span>

          <a
            href={href}
            style={{
              display: "block", textAlign: "center",
              background: btnBg, color: "#fff",
              border: "none", borderRadius: 8, padding: "11px 0",
              fontWeight: 700, fontSize: 13, textDecoration: "none",
              fontFamily: "inherit",
            }}
          >
            {cta}
          </a>
        </div>
      </div>
    </div>
  );
}

function FaqAccordion() {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div style={{ maxWidth: 580, margin: "0 auto" }}>
      {FAQ.map((item, i) => (
        <div key={item.q} style={{ borderBottom: `1px solid ${K.line}` }}>
          <button
            onClick={() => setOpen(open === i ? null : i)}
            style={{
              width: "100%", textAlign: "left", background: "none", border: "none",
              padding: "18px 0", cursor: "pointer", display: "flex",
              justifyContent: "space-between", alignItems: "center", gap: 12,
              fontFamily: "inherit",
            }}
          >
            <span style={{ fontWeight: 700, fontSize: 14, color: K.ink }}>{item.q}</span>
            <span style={{
              flexShrink: 0, width: 20, height: 20, borderRadius: "50%",
              background: open === i ? K.teal : K.faint,
              color: open === i ? "#fff" : K.muted,
              fontSize: 14, display: "flex", alignItems: "center", justifyContent: "center",
              transition: "all 0.15s",
            }}>
              {open === i ? "−" : "+"}
            </span>
          </button>
          {open === i && (
            <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.7, margin: "0 0 16px" }}>
              {item.a}
            </p>
          )}
        </div>
      ))}
      <p style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: K.muted }}>
        More questions?{" "}
        <a href="mailto:hola@medellin.social" style={{ color: K.teal }}>hola@medellin.social</a>
      </p>
    </div>
  );
}
