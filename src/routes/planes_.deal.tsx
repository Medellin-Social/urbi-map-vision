import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { BuyLink } from "@/components/ventas/ProductCta";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PLAN_PRICES } from "@/config/ghl";
import { buttonStyle, Callout, Faq, FeatureList, PlanHero, PlanLayout, PlanStyles, PricePanel, SectionTitle } from "@/components/planes/PlanKit";
import { useT } from "@/lib/i18n";
import "@/components/planes/persona.css";
import { VideoPlan } from "@/components/planes/VideoPlan";

type T = (es: string, en: string) => string;

// Solo lo que la app hace hoy: las ofertas salen en inicio, en el barrio y en Descubre (no en el mapa).
const incluye = (t: T) => [
  t("Tu oferta publicada en la página de tu negocio y, si hay muchas, por turnos diarios en Descubre y en tu barrio", "Your deal published on your business page and, when there are many, in daily turns in Discover and your neighborhood"),
  t("La ven vecinos y visitantes que buscan qué hacer", "Seen by locals and visitors looking for things to do"),
  t("Cupón con código y QR para cada cliente", "A coupon with a code and QR for each customer"),
  t("Validas el cupón desde el celular, en tu local", "You check the coupon on your phone, at your place"),
  t("Ves cuántas veces la vieron, la guardaron y la usaron", "See how many times it was viewed, saved and used"),
  t("La creas y la retiras desde tu perfil de negocio", "Create it and withdraw it from your business profile"),
];

const preguntas = (t: T) => [
  {
    q: t("¿Qué es un Deal?", "What is a Deal?"),
    a: t("Una oferta de tu negocio para vecinos y visitantes: un descuento, un 2x1 o un servicio especial.", "An offer from your business for locals and visitors: a discount, a 2-for-1 or a special service."),
  },
  {
    q: t("¿Quién puede publicar uno?", "Who can publish one?"),
    a: t("Cualquier negocio registrado en Medellín Social. Primero necesitas tu perfil de negocio aprobado.", "Any business registered on Medellín Social. You need an approved business profile first."),
  },
  {
    q: t("¿Cuánto dura la oferta?", "How long does the deal last?"),
    a: t("Tú pones las fechas al crearla, si quieres. Puedes retirarla cuando quieras desde tu perfil.", "You set the dates when you create it, if you want. You can withdraw it at any time from your profile."),
  },
  {
    q: t("¿Cómo llega a la gente?", "How do people find it?"),
    a: t("Nuestro equipo la revisa y sale en la página de tu negocio. En Descubre y en la página de tu barrio, si hay muchas, se turna cada día con las demás. Quien sigue tu negocio recibe un aviso.", "Our team reviews it and it appears on your business page. In Discover and on your neighborhood page, when there are many deals, they take daily turns. People who follow your business get a notification."),
  },
];

export const Route = createFileRoute("/planes_/deal")({
  head: () => seo({ title: "Deal · Medellín Social", description: "Promote an offer from your business to neighbors and visitors in your Medellín neighborhood.", path: "/planes/deal" }),
  component: DealPage,
});

function DealPage() {
  const t = useT();

  return (
    <ComunidadLayout>
      {/* Los dos idiomas van con t(): el diccionario automático queda fuera. */}
      <div data-i18n-skip>
        <PlanStyles />
        <PlanHero
        foto="/hero/rooftop-coctel.jpg"
          tone="blue"
          eyebrow={t("Deal · Para negocios y tiendas", "Deal · For businesses and stores")}
          title={t("Trae más gente en tus horas más lentas", "Bring more people in during your slower periods")}
          lede={t("Crea una oferta especial y la mostramos a quienes buscan a dónde ir. Así llegan a tu local.", "Create a special offer and we show it to people looking for where to go, so they come to your location.")}
        />
        <PlanLayout
          aside={
            <PricePanel
              caption={t("Por oferta activa", "Per active deal")}
              unit={t("USD al mes", "USD/mo")}
              special={PLAN_PRICES.deal?.special ?? "$149"}
              rows={[{ label: t("Costo de inicio", "Setup fee"), value: t("Ninguno", "None") }, { label: t("Permanencia", "Commitment"), value: t("Ninguna", "None") }]}
            >
              {/* BuyLink pregunta para cuál negocio es cuando hay varios: el pago nunca se adivina. */}
              <BuyLink plan="deal" origen="planes-deal" testId="plan-cta-deal" style={{ ...buttonStyle("primary", "blue"), textDecoration: "none" }}>{t("Publicar mi oferta", "Publish my deal")}</BuyLink>
            </PricePanel>
          }
        >
          <section className="pp-intro">
            <VideoPlan video="deal" />
            <div>
              <SectionTitle>{t("¿Hay momentos de la semana más lentos?", "Are some parts of your week slower?")}</SectionTitle>
              <p className="pp-texto">{t("Un martes por la tarde, la hora después del almuerzo, un domingo. Tienes el local abierto y el equipo listo: ahí es cuando más te sirve que entre gente.", "A Tuesday afternoon, the hour after lunch, a Sunday. Your doors are open and your team is ready: that's when you could use the extra business.")}</p>
              <p className="pp-texto">{t("Con un Deal creas una oferta para esos momentos. Sale en la sección de ofertas de Medellín Social, donde vecinos y visitantes miran qué hay cerca.", "With a Deal, you create an offer for those moments. It appears in Medellín Social's deals section, where locals and visitors check what's nearby.")}</p>
              <h3 className="pp-h3">{t("Cómo funciona", "How it works")}</h3>
              <ol className="pp-pasos">
                <li>{t("Escribes la oferta, las fechas y las condiciones.", "Write the offer, dates and conditions.")}</li>
                <li>{t("El equipo la revisa y la publica.", "The team reviews it and publishes it.")}</li>
                <li>{t("La gente la guarda y va a tu local.", "People save it and come to your location.")}</li>
              </ol>
            </div>
          </section>
          <FeatureList kicker={t("Qué incluye", "What's included")} title={t("Todo esto viene incluido", "Everything included")} items={incluye(t)} columns={1} />
          <Callout
            title={t("¿Eres agente o inmobiliaria?", "Are you an agent or agency?")}
            body={t("Hay planes hechos para aparecer en tu zona.", "There are plans made to get you seen in your zone.")}
            href="/planes"
            cta={t("Ver planes para agentes", "View agent plans")}
          />
          <Faq title={t("Preguntas frecuentes", "Frequently asked questions")} items={preguntas(t)} />
        </PlanLayout>
      </div>
    </ComunidadLayout>
  );
}
