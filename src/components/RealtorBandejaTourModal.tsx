import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Tutorial propio de la sección BANDEJA del dashboard (como RealtorToolsTourModal):
//   • autoShow=false → no aparece solo (eso lo hace el tour general la 1ª vez)
//   • replayEvent="replay-bandeja" → lo abre el botón «Cómo funciona» de la sección
// Sin onSection: el botón vive dentro de Bandeja, ya estamos ahí.
// Selectores con `data-nav` / `data-tour`: existen en celular y escritorio (el motor
// ilumina el que esté visible).
const STEPS: TourStep[] = [
  {
    title: { es: "Bandeja y agenda", en: "Inbox & calendar" },
    body: {
      es: "Aquí respondes a quien te busca. El número rojo es lo que espera tu respuesta: el que responde primero se queda con el cliente.",
      en: "This is where you reply to whoever is looking for you. The red number is what's awaiting your reply: whoever answers first keeps the client.",
    },
    selector: '[data-nav="bandeja"]',
  },
  {
    title: { es: "Lo urgente, primero", en: "Urgent things first" },
    body: {
      es: "Arriba ves lo que no puede esperar: visitas sin respuesta y propietarios nuevos. Tócalo y te lleva directo a resolverlo.",
      en: "Up top you see what can't wait: unanswered visits and new owners. Tap it and it takes you straight there.",
    },
    selector: '[data-tour="bandeja-resumen"]',
  },
  // Propietarios + Pool: copia alineada con api/services/pool_abierto.py
  // (les aparece a todos los de la zona → contactan → el dueño da permiso a UNO).
  {
    title: { es: "Leads por inmueble", en: "Leads by property" },
    body: {
      es: "Dueños de tu zona que pidieron un agente inmobiliario. Les aparecen a todos los agentes inmobiliarios de ese barrio y de su comuna, con fotos, precio y comisión.",
      en: "Owners in your zone who asked for a realtor. Every realtor in that neighborhood and its comuna sees them, with photos, price and commission.",
    },
    clickSelector: "#subtab-propietarios",
    selector: "#subtab-propietarios",
  },
  {
    title: { es: "¿Qué es el Pool?", en: "What's the Pool?" },
    body: {
      es: "Son los inmuebles que todavía no tienen un agente inmobiliario. Toca «Contactar al propietario», llámalo y pídele permiso. Si te dice que sí, márcalo como tuyo: queda solo a tu nombre y sale en el mapa contigo. Si no te interesa, no afecta tu puntaje.",
      en: "Properties that don't have a realtor yet. Tap «Contact the owner», call and ask for permission. If they say yes, mark it as yours: it's under your name only and appears on the map with you. If you're not interested, it doesn't affect your score.",
    },
    clickSelector: "#subtab-propietarios",
    selector: '[data-tour="bandeja-filtros"]',
  },
  {
    title: { es: "Leads por visita", en: "Leads by visit" },
    body: {
      es: "Compradores que pidieron ver un inmueble. Confírmalas rápido (las destacadas, en menos de 4 horas). Después de la visita marca cómo terminó: hará oferta, interesado o no le interesó.",
      en: "Buyers who asked to see a property. Confirm them fast (featured ones in under 4 hours). After the visit, mark how it went: will make an offer, interested or not interested.",
    },
    clickSelector: "#subtab-visitas",
    selector: "#subtab-visitas",
  },
  {
    title: { es: "Interesados", en: "Interested" },
    body: {
      es: "Personas que guardaron tus inmuebles. Son compradores tibios: escríbeles con un toque para ofrecerles una visita antes de que se enfríen.",
      en: "People who saved your properties. They're warm buyers: message them in one tap to offer a visit before they cool off.",
    },
    clickSelector: "#subtab-interesados",
    selector: "#subtab-interesados",
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón vuelves a ver esta guía de la Bandeja cuando quieras.",
      en: "This button replays this Inbox guide whenever you want.",
    },
    clickSelector: "#subtab-propietarios",
    selector: '[data-tour="bandeja-tour-replay"]',
  },
];

export function RealtorBandejaTourModal() {
  return <SpotlightTour steps={STEPS} storageKey="realtor_bandeja_tour_seen" replayEvent="replay-bandeja" autoShow={false} />;
}
