import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado del home (/) — sobre el motor compartido SpotlightTour, INTERACTIVO:
// en los pasos con `tocar` la persona toca ella misma lo iluminado para seguir.
//   • storageKey "home_tour_seen" (el mismo de siempre: quien ya lo vio no lo vuelve a ver)
//   • replayEvent por defecto "replay-tour" → lo dispara el botón «Tutorial» del navbar
//     (ComunidadNavbar, data-tour="tour-replay-home" en "/").
// Casi todo lo tocable del home navega fuera (barrios, eventos, negocios, /map), así que
// el único `tocar` es el botón rojo del hero, que es un ancla #explorar en la misma
// página (solo baja hasta «Explora tu barrio»). El menú ☰ del celular no se pide tocar:
// abre un desplegable que taparía los pasos siguientes.
type HomeStep = TourStep & { mobileOnly?: boolean; desktopOnly?: boolean };

const ALL_STEPS: HomeStep[] = [
  {
    title: { es: "Bienvenido a Medellín Social", en: "Welcome to Medellín Social" },
    body: {
      es: "Te muestro en un dos por tres cómo moverte por el sitio: el menú, el mapa de barrios y lo que pasa en tu zona. En los pasos con 👆 tocas tú la parte iluminada.",
      en: "A quick look at how to get around in no time: the menu, the barrio map and what's happening in your area. On steps with 👆 you tap the highlighted part.",
    },
    icon: "🏠",
  },
  {
    title: { es: "Menú de navegación", en: "Navigation menu" },
    body: {
      es: "Desde aquí vas a Eventos, Negocios, Real Estate y Blog.",
      en: "From here you reach Events, Businesses, Real Estate and Blog.",
    },
    selector: '[data-tour="nav-links"]',
    desktopOnly: true,
  },
  {
    title: { es: "Menú de navegación", en: "Navigation menu" },
    body: {
      es: "En el ☰ encuentras Eventos, Negocios, Real Estate y Blog.",
      en: "Under ☰ you'll find Events, Businesses, Real Estate and Blog.",
    },
    selector: '[data-tour="nav-hamburger"]',
    mobileOnly: true,
  },
  {
    title: { es: "Empieza por tu barrio", en: "Start with your barrio" },
    body: {
      es: "Este botón te baja al mapa de barrios del Valle de Aburrá.",
      en: "This button takes you down to the barrio map of the Aburrá Valley.",
    },
    selector: '[data-tour="home-cta-explorar"]',
    tocar: { es: "Toca el botón rojo", en: "Tap the red button" },
  },
  {
    title: { es: "Explora tu barrio", en: "Explore your barrio" },
    body: {
      es: "Toca una comuna en el mapa (o en la lista) y entras a su página: embajador, eventos, inmuebles y negocios de esa zona.",
      en: "Tap a comuna on the map (or the list) to open its page: ambassador, events, listings and businesses in that area.",
    },
    selector: '[data-tour="home-explorar"]',
  },
  {
    title: { es: "Lo último del barrio", en: "Latest from the barrio" },
    body: { es: "Las noticias más recientes de tu zona. «Todas las noticias» te lleva al blog.", en: "The latest news from your area. «All news» takes you to the blog." },
    selector: '[data-tour="home-noticias"]',
  },
  {
    title: { es: "Qué hacer esta semana", en: "What to do this week" },
    body: { es: "Los planes de esta semana. «Ver calendario» te muestra todos los eventos.", en: "This week's plans. «Full Calendar» shows every event." },
    selector: '[data-tour="home-eventos-semana"]',
  },
  {
    title: { es: "Ofertas y negocios de confianza", en: "Deals and trusted businesses" },
    body: {
      es: "Hotspots & Deals: promos que solo consigues con negocios de la zona. Y justo debajo, el Directorio 5 Estrellas: los negocios mejor calificados por categoría.",
      en: "Hotspots & Deals: offers you only get with local businesses. Right below, the 5-Star Directory: the best-rated businesses by category.",
    },
    selector: '[data-tour="home-deals"]',
  },
  {
    title: { es: "¿Buscas inmueble o inversión?", en: "Looking for a home or an investment?" },
    body: {
      es: "Desde aquí entras al mapa completo de inmuebles, con precios reales y filtros. Ese mapa tiene su propio tutorial.",
      en: "From here you open the full property map, with real prices and filters. That map has its own tutorial.",
    },
    selector: '[data-tour="home-realestate"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="tour-replay-home"]',
  },
];

export function HomeTourModal({ isMobile }: { isMobile: boolean }) {
  const steps: TourStep[] = ALL_STEPS.filter((s) => (!s.mobileOnly || isMobile) && (!s.desktopOnly || !isMobile));
  // 21-dic: ya no se abre sola en la primera visita (tapaba la página); la abre el botón "Tutorial".
  return <SpotlightTour steps={steps} storageKey="home_tour_seen" autoShow={false} />;
}
