import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de la landing /real-estate. Para cualquier visitante: qué ofrece la
// página (mapa unificado, 3 caminos, programa de agentes inmobiliarios, datos reales)
// y cómo usarla. Bilingüe es/en vía LocStr. Los selectores apuntan a anclas data-tour
// de real-estate.tsx; al ser secciones, el spotlight ilumina el bloque completo
// mientras la página baja sola.
// Sin pasos `tocar`: en esta página TODO lo tocable navega fuera (/map, /publicar,
// /agentes, /agentes/registro, fichas), y eso cerraría el tour. Solo lectura.
const STEPS: TourStep[] = [
  {
    title: { es: "Bienvenido a Real Estate", en: "Welcome to Real Estate" },
    body: {
      es: "En un minuto te muestro cómo usar esta página para encontrar un inmueble, un agente inmobiliario o publicar el tuyo. La página baja sola; toca «Siguiente».",
      en: "In a minute I'll show you how to use this page to find a property, a realtor, or list your own. The page scrolls on its own; tap «Next».",
    },
    icon: "🏙️",
  },
  {
    title: { es: "El mapa, tu punto de partida", en: "The map, your starting point" },
    body: {
      es: "Reunimos todos los inmuebles en venta o arriendo. Explora por barrio y, al mirar una zona, te recomendamos el agente preferente que la conoce. El botón rojo abre el mapa completo; el otro te lleva a publicar el tuyo.",
      en: "We bring together every property for sale or rent. Explore by neighborhood and, as you look at an area, we recommend the preferred agent who knows it. The red button opens the full map; the other one takes you to list yours.",
    },
    selector: '[data-tour="re-hero"]',
  },
  {
    title: { es: "¿Vas a vender o arrendar?", en: "Selling or renting?" },
    body: {
      es: "Publica tu inmueble en minutos, gratis, y lo ve todo el que busca en tu zona. Al publicar eliges si quieres que te ayude un agente inmobiliario de tu zona (pagas comisión solo si se cierra) o si lo haces tú mismo.",
      en: "List your property in minutes, for free, and everyone searching your area sees it. When listing you choose whether a local realtor helps you (commission only if it closes) or you do it yourself.",
    },
    selector: '[data-tour="re-camino-01"]',
  },
  {
    title: { es: "Encuentra un agente", en: "Find an agent" },
    body: {
      es: "Busca agentes inmobiliarios por zona y estado (registrado, certificado o preferente). Compara perfiles, experiencia y reseñas, y contacta gratis al que mejor encaje.",
      en: "Search realtors by area and status (registered, certified or preferred). Compare profiles, experience and reviews, and contact the best fit for free.",
    },
    selector: '[data-tour="re-camino-02"]',
  },
  {
    title: { es: "¿Eres agente inmobiliario?", en: "Are you a realtor?" },
    body: {
      es: "Regístrate gratis: tu perfil sale junto a tus inmuebles y recibes tus leads directo. Si quieres destacar, certifícate (examen + revisión de trayectoria). El enlace de abajo muestra todos los pasos.",
      en: "Sign up for free: your profile shows next to your listings and you get your leads directly. To stand out, get certified (exam + track-record review). The link below shows every step.",
    },
    selector: '[data-tour="re-camino-03"]',
  },
  {
    title: { es: "Para profesionales inmobiliarios", en: "For real estate professionals" },
    body: {
      es: "Registrarte es gratis y publicas inmuebles en venta y arriendo. Certifícate para mostrar que eres un profesional de verdad. Para salir primero en tu zona hay cupos de preferente: 2 por barrio y 4 por comuna.",
      en: "Signing up is free and you can list properties for sale and rent. Get certified to show you are an actual professional. To show up first in your area there are preferred slots: 2 per neighborhood and 4 per commune.",
    },
    selector: '[data-tour="re-realtors"]',
  },
  {
    title: { es: "Propiedades destacadas", en: "Featured properties" },
    body: {
      es: "Una muestra de inmuebles con foto y precio. Toca uno para ver su ficha, o «Ver todas» para ir al mapa con todos los inmuebles.",
      en: "A sample of listings with photo and price. Tap one to see its details, or «See all» to go to the map with every listing.",
    },
    selector: '[data-tour="re-destacados"]',
  },
  {
    title: { es: "Datos reales, no de vitrina", en: "Real data, not a shop window" },
    body: {
      es: "Centralizamos datos de más de 54.000 propiedades en 10 municipios del Valle de Aburrá: precios reales, análisis por barrio y agentes de confianza, en un solo lugar.",
      en: "We centralize data from 54,000+ properties across 10 municipalities of the Aburrá Valley: real prices, neighborhood analysis and trusted agents, all in one place.",
    },
    selector: '[data-tour="re-historia"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» repites la guía cuando quieras.",
      en: "This «Tutorial» button replays the guide whenever you want.",
    },
    selector: '[data-tour="real-estate-tour-replay"]',
  },
];

export function RealEstateTourModal() {
  // 21-dic: ya no se abre sola en la primera visita (tapaba la página); la abre el botón "Tutorial".
  return <SpotlightTour steps={STEPS} storageKey="real_estate_tour_seen" autoShow={false} />;
}
