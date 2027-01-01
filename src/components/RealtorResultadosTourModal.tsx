import { SpotlightTour, type TourStep } from "./SpotlightTour";

// «Cómo funciona» de RESULTADOS (sección "inicio" del dashboard). Para revisar cada
// semana: qué mejorar, tu puntaje y de dónde sale, mes a mes, tú vs el promedio, tus
// inmuebles y si tu zona pagada rinde. Copia alineada con ResumenTab.tsx y
// -ResultadosCharts.tsx (pesos del puntaje: SCORE_DRIVERS). autoShow=false.
const STEPS: TourStep[] = [
  {
    title: { es: "Cómo funciona Resultados", en: "How Results works" },
    body: {
      es: "Esta página no es para el día a día: es para revisarla una vez por semana y saber si te está yendo bien, por qué, y si tu zona pagada vale lo que cuesta.",
      en: "This page isn't for daily use: check it weekly to know how you're doing, why, and whether your paid zone is worth it.",
    },
    icon: "📊",
  },
  {
    title: { es: "Qué va bien y qué mejorar", en: "What's going well and what to improve" },
    body: {
      es: "Lo más importante de tus números en una línea cada uno, con un botón que te lleva a donde se arregla (responder visitas, tomar clientes, reportar un cierre…). Empieza siempre por aquí.",
      en: "The most important takeaways, one line each, with a button to where you fix it (reply to visits, take clients, report a closing…). Always start here.",
    },
    selector: '[data-tour="res-que-hacer"]',
  },
  {
    title: { es: "Cómo te está yendo", en: "How you're doing" },
    body: {
      es: "«Standing»: tu puntaje de 0 a 100 y tu puesto entre los agentes. «Aceptación»: de los clientes que te llegan, cuántos tomas. «Respuesta»: horas hasta aceptar a un cliente. «Asistencia»: cuántos llegan a la visita. «Oferta / interés», «Vistas» de tus inmuebles y «Perdidas»: clientes que no tomaste más plantones.",
      en: "«Standing»: your score from 0 to 100 and rank. «Acceptance», «Response» time, «Attendance», «Offer / interest», «Views» and «Lost» (clients not taken plus no-shows).",
    },
    selector: '[data-tour="res-indicadores"]',
  },
  {
    title: { es: "¿De dónde sale el puntaje?", en: "Where does the score come from?" },
    body: {
      es: "Tres partes que tú controlas: cierres reportados (35%), qué tan rápido respondes (35%; menos de 4 h da el máximo) y cuántos clientes aceptas (30%). Que un comprador no llegue NO te baja el puntaje.",
      en: "Three parts you control: reported closings (35%), response speed (35%; under 4 h is max) and how many clients you accept (30%). A buyer no-show does NOT lower your score.",
    },
    selector: '[data-tour="res-como-se-calcula"]',
    tocar: { es: "Toca «¿Cómo se calcula?»", en: "Tap «How is it calculated?»" },
  },
  {
    title: { es: "Tu mes a mes", en: "Month by month" },
    body: {
      es: "Los últimos 6 meses: clientes que te llegaron y cuántos tomaste, visitas pedidas, hechas y ofertas, qué tan rápido respondes (la meta es 4 h) y cuántas personas vieron tus inmuebles. Así ves si vas mejorando.",
      en: "Last 6 months: clients received and taken, visits requested, done and offers, response time (goal: 4 h) and people who viewed your properties.",
    },
    selector: '[data-tour="res-mes"]',
  },
  {
    title: { es: "Tú frente a los demás", en: "You vs the rest" },
    body: {
      es: "A la izquierda, tus números al lado del promedio de los agentes, con un consejo en cada uno. A la derecha, cuántos puntos te da cada parte del puntaje y a dónde ir para subirla.",
      en: "Left: your numbers next to the agents' average, with a tip each. Right: how many points each part of the score gives you and where to raise it.",
    },
    selector: '[data-tour="res-comparas"]',
  },
  {
    title: { es: "Tus inmuebles", en: "Your properties" },
    body: {
      es: "Cuáles atraen y cuáles no: vistas en 30 días, favoritos y visitas pedidas de cada uno. Si uno no tiene vistas, revisa precio y fotos.",
      en: "Which attract and which don't: 30-day views, favorites and visit requests. If one has no views, check its price and photos.",
    },
    selector: '[data-tour="res-inmuebles"]',
  },
  {
    title: { es: "¿Rinde tu zona pagada?", en: "Is your paid zone paying off?" },
    body: {
      es: "Por cada barrio o comuna que pagas: cuánto te cuesta cada cliente conseguido, visitas a tus inmuebles, inmuebles nuevos del mes y el embudo Llegaron → Tomados → Publicados → Cerrados. Es lo que miras antes de renovar.",
      en: "For each zone you pay: cost per client, views, new properties this month and the funnel Arrived → Taken → Published → Closed. Check it before renewing.",
    },
    selector: '[data-tour="res-zona"]',
  },
  {
    title: { es: "Interés real en tus zonas", en: "Real interest in your zones" },
    body: {
      es: "Cuánta gente vio el pin en el mapa, abrió el detalle, lo guardó y pidió visita en los últimos 30 días. El % es cuántos pasan de un paso al siguiente.",
      en: "How many saw the pin, opened the detail, saved it and requested a visit in the last 30 days. The % is how many move to the next step.",
    },
    selector: '[data-tour="res-interes"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: { es: "Con «Cómo funciona» vuelves a ver esta guía cuando quieras.", en: "«How it works» replays this guide anytime." },
    selector: '[data-tour="resultados-tour-replay"]',
  },
];

export function RealtorResultadosTourModal() {
  return <SpotlightTour steps={STEPS} storageKey="realtor_resultados_tour_seen" replayEvent="replay-resultados" autoShow={false} />;
}
