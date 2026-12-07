import { seo } from "@/lib/seo";
import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth";
import { PlanCta } from "@/components/PlanCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K as TOKENS } from "@/design/tokens";

const K = TOKENS;

const BASE = [
  "Built-in CRM",
  "Calendar Automation",
  "2-Way Text & Email",
  "Social Messaging Integration",
  "Google Business Messaging & Call Tracking",
  "Reputation Management",
  "Web Chat Tool",
];

const MARKETING = [
  "Managed, customized website",
  "AI Social Media Content & Scheduler",
  "AI Voice, Chat & Text Agents",
  "Email Marketing Tool",
  "Text Marketing Tool",
  "SMS & Email Templates",
  "Customizable Forms & Surveys",
  "Websites · Landing Pages · Funnels",
  "Customizable Automations & Workflows",
];

const PLATFORM = [
  "Payment Processing (recurring + discounts)",
  "Memberships",
  "Course Sales Page & Tools",
  "Communities",
  "Blogs",
  "Affiliate Manager",
  "Opportunity Mgmt & Forecasting",
  "Special Offers & Hot Spot Promotions",
  "Featured Event Promotions (Neighborhood / Commune / City)",
  "Featured Realtor (Neighborhood / Commune / City)",
];

const PROMO_SCOPES = [
  { cat: "Special Offers",   unit: "/mo",     levels: [["Neighborhood", "$49"], ["Commune", "$199"], ["City", "$499"]] },
  { cat: "Featured Events",  unit: "/event", levels: [["Neighborhood", "$79"], ["Commune", "$249"], ["City", "$599"]] },
  { cat: "Featured Realtor", unit: "/mo",     levels: [["Neighborhood", "$199"], ["Commune", "$999"], ["City", "$2,499"]] },
];

const FAQ = [
  {
    q: "What does 'Unlimited' mean in the special price?",
    a: "The special launch price is $199/mo (regular price $299/mo). The setup fee is $49 (regular price $99). Limited availability.",
  },
  {
    q: "What are Hot Spot Promotions?",
    a: "Featured placement of your agency, properties or events at neighborhood, commune or city level on the Medellín Social map. Exclusive slot per level.",
  },
  {
    q: "What does the Affiliate Manager do?",
    a: "Manage ambassadors and affiliates who refer clients to your agency. Each referral is tracked with automatic commission in GHL.",
  },
  {
    q: "Can I have multiple Hot Spots?",
    a: "Yes. You can sponsor several levels (neighborhood + commune, for example) and each is managed separately in the dashboard.",
  },
];

export const Route = createFileRoute("/planes_/hot-spot")({
  head: () => seo({ title: "Hot Spot · Medellín Social", description: "Feature your business on the map and in your neighborhood community.", path: "/planes/hot-spot" }),
  component: HotSpotPage,
});

function HotSpotPage() {
  const user = typeof window !== "undefined" ? auth.get() : null;
  const email: Record<string, string> = user?.email ? { email: user.email } : {};

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
      {/* Hero */}
      <div style={{
        background: `linear-gradient(135deg, ${K.tealDeep} 0%, #063d2e 50%, ${K.tealDeep} 100%)`,
        padding: "56px 20px 48px", textAlign: "center",
      }}>
        <p style={{ color: "rgba(255,255,255,0.65)", fontSize: 11, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", marginBottom: 12 }}>
          For Local Businesses
        </p>
        <h1 style={{ fontFamily: K.serif, fontSize: "clamp(2rem, 5vw, 3rem)", fontWeight: 900, color: "#fff", marginBottom: 12, lineHeight: 1.1 }}>
          Hot Spot
        </h1>
        <p style={{ color: "rgba(255,255,255,0.78)", fontSize: 15, maxWidth: 480, margin: "0 auto 32px", lineHeight: 1.65 }}>
          Complete platform for agencies. Affiliates, communities, memberships, forecasting and exclusive map placement.
        </p>
        <div style={{ display: "inline-block", background: "rgba(255,255,255,0.12)", borderRadius: 14, padding: "20px 36px" }}>
          <p style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", textDecoration: "line-through", marginBottom: 2 }}>$299/mo regular price</p>
          <div style={{ display: "flex", alignItems: "baseline", gap: 4 }}>
            <p style={{ fontFamily: K.serif, fontSize: "2.4rem", fontWeight: 900, color: "#fff", lineHeight: 1, letterSpacing: "-0.04em", margin: 0 }}>
              $199
            </p>
            <span style={{ fontSize: 14, color: "rgba(255,255,255,0.7)" }}>/mo</span>
          </div>
          <p style={{ fontSize: 12, color: "rgba(255,255,255,0.6)", marginTop: 4 }}>
            special price, limited availability · setup <s>$99</s> $49
          </p>
        </div>
      </div>

      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 680, margin: "0 auto", padding: "48px 20px 72px" }}>

          <PlanCta plan="hot_spot" planLabel="Hot Spot" label="Contact us about Hot Spot →" params={email} />

          {/* Platform features — highlighted */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 800, color: K.ink, marginBottom: 14 }}>
            Hot Spot exclusives
          </h2>
          <div style={{ background: "#fff", border: `2px solid ${K.tealDeep}`, borderRadius: 12, padding: "6px 0", marginBottom: 28 }}>
            {PLATFORM.map((f, i) => (
              <div key={f} style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 20px", borderBottom: i < PLATFORM.length - 1 ? `1px solid ${K.line}` : "none" }}>
                <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: "50%", background: "#E7F4EC", color: K.teal, fontSize: 11, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>✓</span>
                <span style={{ fontSize: 14, color: K.ink, fontWeight: 500 }}>{f}</span>
              </div>
            ))}
          </div>

          {/* Marketing features */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 800, color: K.ink, marginBottom: 14 }}>
            Marketing & Automation — included
          </h2>
          <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "6px 0", marginBottom: 28 }}>
            {MARKETING.map((f, i) => (
              <div key={f} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 20px", borderBottom: i < MARKETING.length - 1 ? `1px solid ${K.line}` : "none" }}>
                <span style={{ flexShrink: 0, width: 20, height: 20, borderRadius: "50%", background: K.faint, color: K.muted, fontSize: 10, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>✓</span>
                <span style={{ fontSize: 13.5, color: K.muted }}>{f}</span>
              </div>
            ))}
          </div>

          {/* Base features */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 800, color: K.ink, marginBottom: 14 }}>
            Communication & CRM — included
          </h2>
          <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "6px 0", marginBottom: 40 }}>
            {BASE.map((f, i) => (
              <div key={f} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 20px", borderBottom: i < BASE.length - 1 ? `1px solid ${K.line}` : "none" }}>
                <span style={{ flexShrink: 0, width: 20, height: 20, borderRadius: "50%", background: K.faint, color: K.muted, fontSize: 10, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>✓</span>
                <span style={{ fontSize: 13.5, color: K.muted }}>{f}</span>
              </div>
            ))}
          </div>

          {/* Promo scopes */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 800, color: K.ink, marginBottom: 14 }}>
            Promotion reach
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(160px, 1fr))", gap: 10, marginBottom: 48 }}>
            {PROMO_SCOPES.map(({ cat, unit, levels }) => (
              <div key={cat} style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 10, padding: "14px" }}>
                <p style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.8px", textTransform: "uppercase", color: K.teal, marginBottom: 6 }}>{cat}</p>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  {levels.map(([l, p]) => (
                    <span key={l} style={{ fontSize: 12.5, color: K.muted, display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <span>{l}</span>
                      <span style={{ fontWeight: 700, color: K.ink, whiteSpace: "nowrap" }}>{p}<span style={{ fontWeight: 400, color: K.muted, fontSize: 10 }}>{unit}</span></span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* FAQ */}
          <h2 style={{ fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 800, color: K.ink, marginBottom: 18 }}>
            Frequently asked questions
          </h2>
          <FaqAccordion items={FAQ} K={K} />

        </div>
      </div>
    </div>
    </ComunidadLayout>
  );
}

type KType = Record<string, string>;
function FaqAccordion({ items, K }: { items: { q: string; a: string }[]; K: KType }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div>
      {items.map((item, i) => (
        <div key={item.q} style={{ borderBottom: `1px solid ${K.line}` }}>
          <button
            onClick={() => setOpen(open === i ? null : i)}
            style={{
              width: "100%", textAlign: "left", background: "none", border: "none",
              padding: "16px 0", cursor: "pointer", display: "flex",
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
            <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.7, margin: "0 0 14px" }}>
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
