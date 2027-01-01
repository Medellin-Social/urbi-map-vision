import { SpotlightTour, type TourStep } from "./SpotlightTour";

// «Cómo funciona» de la BANDEJA — INTERACTIVO: en los pasos con `tocar` el realtor
// toca él mismo lo iluminado para seguir (aprende haciendo, no leyendo).
//   • autoShow=false → no aparece solo (eso lo hace el tour general la 1ª vez)
//   • replayEvent="replay-bandeja" → lo abre el botón «Cómo funciona» de la sección
// Selectores `data-tour` / `#subtab-*`: existen en celular y escritorio. Si un objetivo
// no está (p. ej. aún no hay visitas), el paso vuelve a tener «Siguiente».
// Copia alineada con api/services/pool_abierto.py y la sección de visitas de dashboard.tsx.
const STEPS: TourStep[] = [
  {
    title: { es: "Cómo funciona tu Bandeja", en: "How your Inbox works" },
    body: {
      es: "Aquí respondes a quien te busca. En los pasos con 👆 tocas tú la parte iluminada para seguir. ¡Vamos pues!",
      en: "This is where you reply to whoever is looking for you. On steps with 👆 you tap the highlighted part to continue. Let's go!",
    },
    icon: "👋",
  },
  {
    title: { es: "Lo urgente, primero", en: "Urgent things first" },
    body: {
      es: "Arriba ves lo que no puede esperar: visitas sin respuesta y propietarios nuevos. El que responde primero se queda con el cliente.",
      en: "Up top you see what can't wait: unanswered visits and new owners. Whoever answers first keeps the client.",
    },
    selector: '[data-tour="bandeja-resumen"]',
  },
  {
    title: { es: "Leads por inmueble", en: "Leads by property" },
    body: {
      es: "Dueños de tu zona que buscan agente inmobiliario para vender o arrendar.",
      en: "Owners in your zone looking for a realtor to sell or rent.",
    },
    selector: "#subtab-propietarios",
    tocar: { es: "Toca «Leads por inmueble»", en: "Tap «Leads by property»" },
  },
  {
    title: { es: "Pool, Míos y Descartados", en: "Pool, Mine and Discarded" },
    body: {
      es: "En el Pool están los que aún no tienen agente. Al abrir uno ves TODA su ficha: fotos, características, descripción y lo que declaró el dueño. Al final decides: «Contactar al propietario» o «No me interesa» (no te baja el puntaje). Si el dueño te da permiso, pasa a «Míos» y ahí pides sus documentos para el sello «Verificada».",
      en: "The Pool has the ones without a realtor yet. Open one to see its FULL listing: photos, features, description and what the owner declared. At the end you decide: «Contact the owner» or «Not interested» (doesn't lower your score). If the owner gives you permission, it moves to «Mine», where you request documents for the «Verified» seal.",
    },
    selector: '[data-tour="bandeja-filtros"]',
  },
  {
    title: { es: "Leads por visita", en: "Leads by visit" },
    body: {
      es: "Compradores que pidieron ver uno de tus inmuebles.",
      en: "Buyers who asked to see one of your properties.",
    },
    selector: "#subtab-visitas",
    tocar: { es: "Toca «Leads por visita»", en: "Tap «Leads by visit»" },
  },
  {
    title: { es: "Ve tus visitas como calendario", en: "See your visits as a calendar" },
    body: {
      es: "Cambia el formato a calendario: en computador ves la semana con cada visita en su hora; en el celular, un día a la vez. Tocar una visita la abre completa para responderla.",
      en: "Switch to calendar: on a computer you see the week with each visit at its time; on a phone, one day at a time. Tap a visit to open it in full and reply.",
    },
    selector: '[data-tour="visitas-calendario"]',
    tocar: { es: "Toca «Calendario»", en: "Tap «Calendar»" },
  },
  {
    title: { es: "Tus visitas en Google Calendar", en: "Your visits in Google Calendar" },
    body: {
      es: "Con este botón agregas tus visitas a tu Google Calendar una sola vez y desde ahí aparecen solas. En cada visita confirmada también tienes «Agregar a Google Calendar».",
      en: "With this button you add your visits to your Google Calendar once and from then on they show up by themselves. Each confirmed visit also has «Add to Google Calendar».",
    },
    selector: '[data-tour="visitas-google"]',
  },
  {
    title: { es: "Vuelve a la lista", en: "Back to the list" },
    body: {
      es: "La lista ordena a cada comprador por etapa, para saber qué hacer con cada uno.",
      en: "The list sorts each buyer by stage, so you know what to do with each one.",
    },
    selector: '[data-tour="visitas-lista"]',
    tocar: { es: "Toca «Lista»", en: "Tap «List»" },
  },
  {
    title: { es: "Las 4 etapas", en: "The 4 stages" },
    body: {
      es: "1 Por confirmar: confírmala rápido (las destacadas, en menos de 4 h). 2 Agendadas: después de la visita marca cómo terminó. 3 En seguimiento: ya visitó y sigue interesado, llévalo a oferta. ✓ Terminadas: las que no siguieron. En el celular cada etapa se abre o se cierra con un toque.",
      en: "1 To confirm: confirm fast (featured ones in under 4 h). 2 Scheduled: after the visit, mark how it went. 3 Following up: visited and still interested, move them to an offer. ✓ Closed: the ones that didn't continue. On a phone each stage opens or closes with a tap.",
    },
    selector: '[data-tour="visitas-etapas"]',
  },
  {
    title: { es: "Interesados", en: "Interested" },
    body: {
      es: "Personas que guardaron tus inmuebles en favoritos: compradores tibios.",
      en: "People who saved your properties as favorites: warm buyers.",
    },
    selector: "#subtab-interesados",
    tocar: { es: "Toca «Interesados»", en: "Tap «Interested»" },
  },
  {
    title: { es: "Escríbeles antes de que se enfríen", en: "Reach out before they cool off" },
    body: {
      es: "Están agrupados por inmueble. Si dejaron teléfono, lo llamas con un toque o les escribes por WhatsApp con un mensaje listo para ofrecerles una visita.",
      en: "Grouped by property. If they left a phone number, call in one tap or message them on WhatsApp with a ready-made message offering a visit.",
    },
    selector: '[data-tour="interesados-lista"]',
  },
  {
    title: { es: "La campanita te avisa", en: "The bell keeps you posted" },
    body: {
      es: "Cuando llega un lead, te piden una visita o pasa algo con tus inmuebles, te avisa aquí. No tienes que andar revisando todo.",
      en: "When a lead arrives, someone requests a visit or something happens with your properties, you get notified here. No need to keep checking everything.",
    },
    selector: '[data-tour="campanita"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Cómo funciona» vuelves a ver esta guía cuando quieras.",
      en: "This «How it works» button replays this guide whenever you want.",
    },
    selector: '[data-tour="bandeja-tour-replay"]',
  },
];

export function RealtorBandejaTourModal() {
  return <SpotlightTour steps={STEPS} storageKey="realtor_bandeja_tour_seen" replayEvent="replay-bandeja" autoShow={false} />;
}
