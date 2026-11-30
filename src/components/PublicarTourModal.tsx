import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de /publicar (vender o arrendar). Pensado para el DUEÑO o el
// agente que publica: explica el flujo de 5 pasos sin meterse campo por campo —
// el formulario está "paso-gated" (solo el paso actual está montado), así que el
// tour se queda a nivel panorámico: resalta la barra de pasos, el formulario del
// paso actual y los botones de navegación. Anclas data-tour en publicar.tsx.
const STEPS: TourStep[] = [
  {
    title: { es: "Publicá tu inmueble en minutos", en: "List your property in minutes" },
    body: {
      es: "Te muestro en un minuto cómo funciona esta página para vender o arrendar. Publicar es gratis y lo verá todo el que busque en tu zona.",
      en: "In a minute I'll show you how this page works to sell or rent. Listing is free and everyone searching your area will see it.",
    },
    icon: "🏷️",
  },
  {
    title: { es: "Son 5 pasos", en: "It's 5 steps" },
    body: {
      es: "Completás un paso y tocás «Siguiente»: Información básica, Características, Ubicación y fotos, Información legal y Contacto. La barra de arriba te dice en cuál vas.",
      en: "Fill a step and tap «Next»: Basic info, Features, Location & photos, Legal info and Contact. The bar up top tells you where you are.",
    },
    selector: '[data-tour="publicar-stepper"]',
  },
  {
    title: { es: "Llená con calma", en: "Fill it in at your pace" },
    body: {
      es: "Cada campo trae una (i) que explica por qué importa. El título lo armamos solos si lo dejás vacío, y en precio y características te comparamos con tu zona. En «Ubicación y fotos» subí al menos una foto: los avisos con foto reciben muchas más visitas.",
      en: "Each field has an (i) explaining why it matters. We build the title for you if you leave it empty, and on price and features we compare you with your area. In «Location & photos» add at least one photo: listings with a photo get far more views.",
    },
    selector: '[data-tour="publicar-form"]',
  },
  {
    title: { es: "Avanzá y publicá", en: "Move forward and publish" },
    body: {
      es: "Con estos botones vas y volvés entre pasos. Al final tocás «Publicar» y tu inmueble queda en el mapa. ¿Preferís que te acompañe un profesional? Podés elegir un agente que te ayude desde «Encontrá un agente».",
      en: "Use these buttons to move back and forth between steps. At the end tap «Publish» and your property goes on the map. Prefer a pro to guide you? You can pick an agent to help from «Find an agent».",
    },
    selector: '[data-tour="publicar-nav"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» volvés a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="publicar-tour-replay"]',
  },
];

export function PublicarTourModal() {
  return <SpotlightTour steps={STEPS} storageKey="publicar_tour_seen" />;
}
