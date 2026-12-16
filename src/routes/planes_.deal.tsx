import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth";
import { PlanCta } from "@/components/PlanCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES } from "@/config/ghl";
import { Callout, Faq, FeatureList, PlanHero, PlanLayout, PlanStyles, PricePanel } from "@/components/planes/PlanKit";

const FEATURES = [
  "Your deal published on the Medellín Social map",
  "Visible to active buyers and investors in the area",
  "Manage the deal from your business dashboard",
  "Two-way GHL integration (automatic creation and updates)",
  "Categories: discount, special service, professional partnership",
  "Reach: neighborhood, commune or city",
  "View and interaction stats for the deal",
];

const FAQ = [
  {
    q: "What is a Deal on Medellín Social?",
    a: "A partnership or special benefit your business offers to the community of buyers, investors and MLS realtors. It can be a discount, a preferential service or a commercial alliance.",
  },
  {
    q: "Who can publish a Deal?",
    a: "Any business or store registered on Medellín Social. An active business profile is required before publishing.",
  },
  {
    q: "How long does an active Deal last?",
    a: "You set the period when you create the deal. You can update or close it at any time from your dashboard.",
  },
  {
    q: "How does the deal reach users?",
    a: "It appears on the map and in the community panel of the neighborhood or zone you select. Users searching for properties in that zone see it directly.",
  },
];

export const Route = createFileRoute("/planes_/deal")({
  head: () => seo({ title: "Deal · Medellín Social", description: "Promote an offer from your business to neighbors and visitors in your Medellín neighborhood.", path: "/planes/deal" }),
  component: DealPage,
});

function DealPage() {
  const user = typeof window !== "undefined" ? auth.get() : null;
  const email: Record<string, string> = user?.email ? { email: user.email } : {};

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          tone="blue"
          eyebrow="For businesses and stores"
          title="Deal"
          lede="Publish a special benefit for the community of buyers and investors searching for properties in your area."
        />
        <PlanLayout
          aside={
            <PricePanel
              caption="Per active deal"
              special={PLAN_PRICES.deal?.special ?? "$149"}
              rows={[{ label: "Setup fee", value: "None" }, { label: "Commitment", value: "None" }]}
            >
              <PlanCta plan="deal" planLabel="Deal" label="Publish my Deal" params={email} tone="blue" />
            </PricePanel>
          }
        >
          <FeatureList kicker="What's included" title="Everything included" items={FEATURES} columns={1} />
          <Callout
            title="Are you an agent or agency?"
            body="Realtor plans include marketing tools and a full CRM."
            href="/planes"
            cta="View agent plans"
          />
          <Faq items={FAQ} />
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}
