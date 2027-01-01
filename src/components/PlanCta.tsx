import { useT } from "@/lib/i18n";
import { ArrowRight } from "lucide-react";
import { getGhlUrl, ghlRedirect, salesWhatsapp, type GhlPlan } from "@/config/ghl";
import { K } from "@/design/tokens";
import { buttonStyle } from "@/components/planes/PlanKit";

/** Checkout button; renders a disabled "Coming soon" + contact link when no valid GHL URL. */
export function PlanCta({ plan, label, planLabel, params, tone = "green" }: {
  plan: GhlPlan; label: string; planLabel: string; params?: Record<string, string | number>; tone?: "green" | "blue";
}) {
  const t = useT();
  if (!getGhlUrl(plan)) {
    return (
      <div data-testid={`plan-coming-soon-${plan}`}>
        {/* No checkout page yet: a person on WhatsApp instead of a dead button. */}
        <a href={salesWhatsapp(t(`Hola, quiero el plan ${planLabel} de Medellín Social.`, `Hi, I want the ${planLabel} plan on Medellín Social.`))} target="_blank" rel="noopener noreferrer"
          className="pk-btn" style={{ ...buttonStyle("primary", tone), textDecoration: "none" }}>
          {t(`Pedir ${planLabel} por WhatsApp`, `Get ${planLabel} on WhatsApp`)}
        </a>
      </div>
    );
  }
  return (
    <button type="button" data-testid={`plan-cta-${plan}`} className="pk-btn" onClick={() => ghlRedirect(plan, params)}
      style={buttonStyle("primary", tone)}>
      {label} <ArrowRight size={16} aria-hidden />
    </button>
  );
}
