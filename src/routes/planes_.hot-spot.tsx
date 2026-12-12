import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth";
import { PlanCta } from "@/components/PlanCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { Faq, FeatureList, PlanHero, PlanLayout, PlanStyles, PricePanel, SectionTitle } from "@/components/planes/PlanKit";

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

const LEVELS = ["Neighborhood", "Commune", "City"] as const;
const PROMO_SCOPES: { cat: string; unit: string; prices: [string, string, string] }[] = [
  { cat: "Special Offers", unit: "/mo", prices: ["$49", "$199", "$499"] },
  { cat: "Featured Events", unit: "/event", prices: ["$79", "$249", "$599"] },
  { cat: "Featured Realtor", unit: "/mo", prices: ["$199", "$999", "$2,499"] },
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
  const th: React.CSSProperties = { padding: "10px 12px", textAlign: "right", fontSize: 11, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", color: K.muted };
  const td: React.CSSProperties = { padding: "13px 12px", textAlign: "right", fontSize: 14, fontWeight: 600, color: K.ink, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" };

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          tone="blue"
          eyebrow="For Local Businesses"
          title="Hot Spot"
          lede="Complete platform for agencies: affiliates, communities, memberships, forecasting and exclusive map placement."
        />
        <PlanLayout
          aside={
            <PricePanel
              caption="Special price · limited availability"
              special="$199"
              regular="$299"
              rows={[{ label: "One-time setup", value: <><s style={{ color: K.tertiary, fontWeight: 400 }}>$99</s> $49</> }, { label: "Billing", value: "Monthly" }]}
            >
              <PlanCta plan="hot_spot" planLabel="Hot Spot" label="Contact us about Hot Spot" params={email} tone="blue" />
            </PricePanel>
          }
        >
          <FeatureList kicker="Only in Hot Spot" title="Hot Spot exclusives" items={PLATFORM} />
          <FeatureList kicker="Included" title="Marketing & Automation" items={MARKETING} muted />
          <FeatureList kicker="Included" title="Communication & CRM" items={BASE} muted />

          <section style={{ marginBottom: 48 }}>
            <SectionTitle kicker="Add-ons">Promotion reach</SectionTitle>
            <div style={{ overflowX: "auto", borderTop: `1px solid ${K.line}` }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 420 }}>
                <thead>
                  <tr style={{ borderBottom: `1px solid ${K.line}` }}>
                    <th scope="col" style={{ ...th, textAlign: "left", paddingLeft: 0 }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Promotion</span></th>
                    {LEVELS.map((l) => <th key={l} scope="col" style={th}>{l}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {PROMO_SCOPES.map(({ cat, unit, prices }) => (
                    <tr key={cat} style={{ borderBottom: `1px solid ${K.line}` }}>
                      <th scope="row" style={{ padding: "13px 12px 13px 0", textAlign: "left", fontSize: 14, fontWeight: 500, color: K.ink }}>{cat}</th>
                      {prices.map((p, i) => (
                        <td key={LEVELS[i]} style={td}>{p}<span style={{ fontWeight: 400, color: K.muted, fontSize: 11 }}>{unit}</span></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <Faq items={FAQ} />
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}
