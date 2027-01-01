// «¿Cómo quieres participar?»: la puerta a las páginas de cada persona.
import { createFileRoute } from "@tanstack/react-router";
import { ArrowRight } from "lucide-react";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { PlanHero, PlanStyles } from "@/components/planes/PlanKit";
import "@/components/planes/persona.css";
import { useT } from "@/lib/i18n";
import { paraQuien, PERSONAS_PARA } from "@/lib/paraQuien";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/para")({
  head: () => seo({ title: "¿Qué puedes hacer en Medellín Social?", description: "Visitantes, vivienda, negocios, propietarios, agentes, embajadores y afiliados: qué puede hacer cada uno en Medellín Social.", path: "/para" }),
  component: Hub,
});

function Hub() {
  const t = useT();
  const todas = paraQuien(t);
  return (
    <ComunidadLayout>
      <div data-i18n-skip data-testid="para-hub">
        <PlanStyles />
        <PlanHero foto="/hero/metrocable.jpg" tone="ink" eyebrow="Medellín Social" title={t("¿Qué quieres hacer en Medellín?", "What do you want to do in Medellín?")}
          lede={t("Elige lo que más se parece a ti. Te mostramos qué puedes hacer, cuánto cuesta y cómo empezar.", "Pick what fits you best. We'll show you what you can do, what it costs and how to start.")} />
        <ul className="pp-hub">
          {PERSONAS_PARA.map((x, i) => (
            <li key={x}><a href={`/para/${x}`}>
              <img src={todas[x].foto} alt="" loading={i < 3 ? "eager" : "lazy"} />
              <strong>{todas[x].eyebrow}<ArrowRight size={17} aria-hidden /></strong>
              <span>{todas[x].resumen}</span>
            </a></li>
          ))}
        </ul>
      </div>
    </ComunidadLayout>
  );
}
