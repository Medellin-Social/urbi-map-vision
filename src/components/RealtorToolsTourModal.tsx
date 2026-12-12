import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Tutorial dedicado a las HERRAMIENTAS del dashboard (Comparador + Simulador).
// Convive con RealtorTourModal en /realtor/dashboard, por eso:
//   • autoShow=false  → no aparece solo en la primera visita (lo hace el tour general)
//   • replayEvent="replay-tools" → solo lo dispara su propio botón dentro de Herramientas
// La copia de los pasos Comparador/Simulador es la misma que en RealtorTourModal
// (mantener en sincronía si se edita una). Sin onSection: el botón vive dentro de
// la pestaña Herramientas, así que ya estamos en la sección al lanzarlo.
const STEPS: TourStep[] = [
  {
    title: { es: "Herramientas", en: "Tools" },
    body: {
      es: "Dos ayudas para asesorar a tu cliente: Comparador y Simulador. Te muestro cada una por dentro.",
      en: "Two aids to advise your client: Comparator and Simulator. Let me show you inside each.",
    },
    selector: '[data-nav="herramientas"]',
  },
  {
    title: { es: "Comparador", en: "Comparator" },
    body: {
      es: "Pone lado a lado barrios o inmuebles para que tu cliente decida.",
      en: "Puts neighborhoods or properties side by side so your client can decide.",
    },
    selector: "#subtab-comparador",
    tocar: { es: "Toca «Comparador»", en: "Tap «Comparator»" },
  },
  {
    title: { es: "Así se compara", en: "How to compare" },
    body: {
      es: "Arriba eliges «Por barrio» o «Por listing». Por barrio: escoge la comuna y toca hasta 4 barrios; abajo salen las tablas que los comparan en rentabilidad, valorización, precio, seguridad, metro, estrato y si se permite Airbnb según el POT — el mejor valor de cada fila lleva ★. Por listing: compara tus propios inmuebles o cualquiera que marques desde el mapa.",
      en: "Up top pick «By neighborhood» or «By listing». By neighborhood: choose the comuna and tap up to 4 neighborhoods; below, tables compare them on returns, appreciation, price, safety, metro, stratum and whether Airbnb is allowed under the POT — the best value in each row gets a ★. By listing: compare your own properties or any you flag from the map.",
    },
    selector: "#subpanel-comparador",
  },
  {
    title: { es: "Simulador", en: "Simulator" },
    body: {
      es: "Calcula cuánto le renta un inmueble a tu cliente.",
      en: "Works out how much a property would earn your client.",
    },
    selector: "#subtab-simulador",
    tocar: { es: "Toca «Simulador»", en: "Tap «Simulator»" },
  },
  {
    title: { es: "Así se simula", en: "How to simulate" },
    body: {
      es: "Llena los parámetros: Comuna y Barrio, el Presupuesto (botones de $200M a $1.000M) y la Modalidad (Airbnb, Renta media o Renta larga). Toca «Simular» y abajo aparecen el yield (ganancia anual), los años para recuperar la inversión, el flujo de caja mes a mes y la proyección del valor a 5 años — para mostrárselo al cliente.",
      en: "Fill the parameters: Comuna and Neighborhood, the Budget (buttons from $200M to $1,000M) and the Mode (Airbnb, Mid-term or Long-term rent). Tap «Simulate» and below you get the yield (annual return), years to recoup, month-by-month cash flow and the 5-year value projection — to show the client.",
    },
    selector: "#subpanel-simulador",
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Cómo funciona» vuelves a ver esta guía de herramientas cuando quieras.",
      en: "This «How it works» button replays this tools guide whenever you want.",
    },
    selector: '[data-tour="tools-tour-replay"]',
  },
];

export function RealtorToolsTourModal() {
  return (
    <SpotlightTour
      steps={STEPS}
      storageKey="realtor_tools_tour_seen"
      replayEvent="replay-tools"
      autoShow={false}
    />
  );
}
