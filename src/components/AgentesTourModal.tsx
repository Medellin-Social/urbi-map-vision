import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado del directorio público de agentes (/agentes) — INTERACTIVO: en los
// pasos con `tocar` el visitante toca él mismo lo iluminado para seguir.
// Pensado para el VISITANTE (comprador / vendedor / arrendatario): cómo filtrar y qué
// significa cada etiqueta de la tarjeta, para que sepa con quién habla y se anime a
// contactar. Los `tocar` son seguros: la intención (Comprar/Vender/Arrendar) y quitar
// el filtro con su chip solo cambian la búsqueda en la misma página. Las etiquetas de
// estado y «Ver perfil» navegan fuera → pasos de solo lectura.
// Selectores: data-tour en agentes.tsx y en AgentCard (components/agentes/agenteShared.tsx);
// el motor toma la primera tarjeta visible. Sin coincidencia → tooltip centrado.
const STEPS: TourStep[] = [
  {
    title: { es: "Encuentra un agente de confianza", en: "Find an agent you can trust" },
    body: {
      es: "Te muestro cómo buscar y qué significa cada etiqueta, para que sepas con quién hablas antes de escribirle. Contactar siempre es gratis. En los pasos con 👆 tocas tú la parte iluminada.",
      en: "I'll show you how to search and what each label means, so you know who you're talking to before reaching out. Contacting is always free. On steps with 👆 you tap the highlighted part.",
    },
    icon: "🤝",
  },
  {
    title: { es: "¿Qué necesitas?", en: "What do you need?" },
    body: {
      es: "Elige si vas a comprar, vender o arrendar y te mostramos los agentes que hacen eso. Al lado puedes buscar por nombre del agente, inmobiliaria o zona.",
      en: "Choose whether you're buying, selling or renting and we show the agents who do that. Next to it you can search by agent name, agency or area.",
    },
    selector: '[data-tour="agentes-intencion"]',
    tocar: { es: "Toca «Comprar», «Vender» o «Arrendar»", en: "Tap «Comprar», «Vender» or «Arrendar»" },
  },
  {
    title: { es: "Tus filtros, a la vista", en: "Your filters, in sight" },
    body: {
      es: "Cada filtro activo aparece como una etiqueta. Con la ✕ lo quitas, o con «Limpiar todo» vuelves a ver a todos.",
      en: "Each active filter shows up as a tag. The ✕ removes it, or «Limpiar todo» (clear all) shows everyone again.",
    },
    selector: '[data-tour="agentes-chips"]',
    tocar: { es: "Toca la etiqueta para quitar el filtro", en: "Tap the tag to remove the filter" },
  },
  {
    title: { es: "Afina la búsqueda", en: "Narrow it down" },
    body: {
      es: "Filtra por tipo de negocio (compra y venta, arrendamiento, inversión), idioma (útil si eres extranjero), especialidad (inversión, Airbnb, extranjeros…) y calificación mínima. También puedes ordenar por más vendidos o mejor calificados.",
      en: "Filter by business type (sales, rentals, investment), language (handy if you're a foreigner), specialty (investment, Airbnb, foreigners…) and minimum rating. You can also sort by top sellers or best rated.",
    },
    selector: '[data-tour="agentes-filtros"]',
  },
  {
    title: { es: "La tarjeta de cada agente", en: "Each agent's card" },
    body: {
      es: "Foto, agencia, idiomas, las zonas donde trabaja y sus números: inmuebles activos, vendidos en 12 meses, años de experiencia y rango de precios. «Exclusivo en…» marca su zona fuerte.",
      en: "Photo, agency, languages, the areas they work in and their numbers: active listings, sold in 12 months, years of experience and price range. «Exclusivo en…» marks their strong area.",
    },
    selector: '[data-tour="agente-card"]',
  },
  {
    title: { es: "Las etiquetas de estado", en: "The status labels" },
    body: {
      es: "Dicen cómo participa el agente: «Agente registrado» (se inscribió con sus datos), «Agente certificado» (aprobó un examen y revisamos su trayectoria), «Preferente de barrio» o «de comuna» (tiene cupo en esa zona y suele conocerla a fondo) y «De la casa» (equipo de Medellín Social). Tocar una abre la guía completa de estados.",
      en: "They say how the agent takes part: «Registered» (signed up with their details), «Certified» (passed an exam and we reviewed their track record), «Preferred» for a neighborhood or commune (holds a slot there and usually knows it well) and «House realtor» (Medellín Social team). Tapping one opens the full status guide.",
    },
    selector: '[data-testid="agente-tipos"]',
  },
  {
    title: { es: "Calificación y reseñas", en: "Rating and reviews" },
    body: {
      es: "Las estrellas y el número entre paréntesis son reseñas de personas reales que ya trabajaron con el agente. «Sin reseñas aún» significa que nadie lo ha calificado todavía, no que sea malo.",
      en: "The stars and the number in parentheses are reviews from real people who already worked with the agent. «No reviews yet» means nobody has rated them yet, not that they're bad.",
    },
    selector: '[data-tour="agente-rating"]',
  },
  {
    title: { es: "Contactar es gratis", en: "Contacting is free" },
    body: {
      es: "Escríbele por WhatsApp, llámalo o abre su perfil para ver sus inmuebles y reseñas. Sin compromiso y sin afán: compara dos o tres agentes antes de decidir.",
      en: "Message them on WhatsApp, call, or open their profile to see their listings and reviews. No commitment, no rush: compare two or three agents before deciding.",
    },
    selector: '[data-tour="agente-contacto"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="agentes-tour-replay"]',
  },
];

export function AgentesTourModal() {
  // 21-dic: ya no se abre sola en la primera visita (tapaba la página); la abre el botón "Tutorial".
  return <SpotlightTour steps={STEPS} storageKey="agentes_tour_seen" autoShow={false} />;
}
