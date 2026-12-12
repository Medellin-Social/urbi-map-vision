import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { auth } from "@/lib/auth";
import { PLAN_PRICES } from "@/config/ghl";
import { PlanCta } from "@/components/PlanCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { Callout, Faq, FeatureList, PlanHero, PlanLayout, PlanStyles, PricePanel } from "@/components/planes/PlanKit";

const P = PLAN_PRICES.listing_member!;

const FEATURES = [
  "Built-in CRM",
  "Calendar Automation",
  "2-Way Text & Email",
  "Social Messaging Integration",
  "Google Business Messaging & Call Tracking",
  "Reputation Management",
  "Web Chat Tool",
];

const FAQ = [
  {
    q: "What does the $150 setup fee include?",
    a: "Initial dedicated phone setup, WhatsApp integration and CRM connection. One-time payment — it does not repeat.",
  },
  {
    q: "Can I upgrade to Featured Realtor later?",
    a: "Yes, at any time. Only the setup difference ($49) is charged when you upgrade.",
  },
  {
    q: "How long does the $149 special price last?",
    a: "It is a limited-time launch price. If you subscribe now, you keep that price while your plan stays active.",
  },
];

export const Route = createFileRoute("/planes_/listing-member")({
  head: () => seo({ title: "Listing Member · Medellín Social", description: "List your properties with priority visibility on the Medellín Social map.", path: "/planes/listing-member" }),
  component: ListingMemberPage,
});

function ListingMemberPage() {
  const user = typeof window !== "undefined" ? auth.get() : null;
  const email: Record<string, string> = user?.email ? { email: user.email } : {};

  return (
    <ComunidadLayout>
      {/* English source copy: keep the ES→EN dictionary pass out (it mangles words like "local") */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
          eyebrow="For Real Estate Agents"
          title="Listing Member"
          lede="CRM and core communications for agents just getting started on Medellín Social."
        />
        <PlanLayout
          aside={
            <PricePanel
              caption="Special launch price"
              special={P.special}
              regular={P.regular}
              rows={[{ label: "One-time setup", value: P.setup }, { label: "Billing", value: "Monthly" }]}
            >
              <PlanCta plan="listing_member" planLabel="Listing Member" label="Get started" params={email} />
            </PricePanel>
          }
        >
          <FeatureList kicker="What's included" title="Everything you need to start" items={FEATURES} />
          <Callout
            title="Need more reach?"
            body="Featured Realtor adds a managed website, AI agents and marketing tools. Upgrade any time."
            href="/planes/featured-realtor"
            cta="View Featured Realtor"
          />
          <Faq items={FAQ} />
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}
