import { createFileRoute, notFound } from "@tanstack/react-router";
import { PaginaPersona } from "@/components/planes/PaginaPersona";
import { paraQuien, PERSONAS_PARA, type PersonaPara } from "@/lib/paraQuien";
import { seo } from "@/lib/seo";

const es = (x: string): x is PersonaPara => (PERSONAS_PARA as readonly string[]).includes(x);

export const Route = createFileRoute("/para_/$persona")({
  loader: ({ params }) => { if (!es(params.persona)) throw notFound(); },
  head: ({ params }) => {
    if (!es(params.persona)) return {};
    const p = paraQuien((x) => x)[params.persona];
    return seo({ title: `${p.titulo} · Medellín Social`, description: p.lede, path: `/para/${params.persona}` });
  },
  component: Pagina,
});

function Pagina() {
  const { persona } = Route.useParams();
  return es(persona) ? <PaginaPersona key={persona} persona={persona} /> : null;
}
