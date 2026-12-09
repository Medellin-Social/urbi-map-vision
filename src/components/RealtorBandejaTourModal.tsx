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
  // Propietarios + Pool: copia alineada con api/services/asignador_service.py
  // (asignación directa → 24 h para aceptar → Pool zona-lock → el primero que toma).
  {
    title: { es: "Propietarios", en: "Owners" },
    body: {
      // Regla de reparto: api/services/reparto_zona.py (2:1 a favor de la comuna).
      es: "Dueños de tu zona que quieren publicar contigo. Cada uno se asigna a UN solo agente, por turnos: primero la comuna. De cada 3 propietarios de un barrio, 2 van al realtor de comuna y 1 al del barrio (si un nivel no tiene a nadie, el otro recibe todos). Si te tocó a ti, tienes 24 horas para aceptarlo. Luego: Aceptar → completar la ficha → Publicar.",
      en: "Owners in your zone who want to list with you. Each one is assigned to ONE agent, taking turns: comuna first. Out of every 3 owners in a neighborhood, 2 go to the comuna agent and 1 to the neighborhood agent (if a level has nobody, the other gets them all). If it's yours, you have 24 hours to accept it. Then: Accept → fill the listing → Publish.",
    },
    clickSelector: "#subtab-propietarios",
    selector: "#subtab-propietarios",
  },
  {
    title: { es: "¿Qué es el Pool?", en: "What's the Pool?" },
    body: {
      es: "Si el agente asignado no acepta en 24 horas (o en el barrio no había a quién asignárselo), el inmueble pasa al Pool. Solo lo ven los agentes que patrocinan ese barrio o su comuna, y ahí sí: el primero que toca «Tomar» se lo queda. Al tomarlo tienes otras 24 horas para aceptarlo; si no, vuelve al Pool.",
      en: "If the assigned agent doesn't accept within 24 hours (or the neighborhood had nobody to assign it to), the property goes to the Pool. Only agents sponsoring that neighborhood or its comuna see it, and there yes: the first to tap «Take» keeps it. Once taken you have another 24 hours to accept it; otherwise it goes back to the Pool.",
    },
    clickSelector: "#subtab-propietarios",
    selector: '[data-tour="bandeja-filtros"]',
  },
  {
    title: { es: "Visitas", en: "Visits" },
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
