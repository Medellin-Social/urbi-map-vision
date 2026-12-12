import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Tutorial propio de la sección MIS LISTINGS (mismo patrón que RealtorToolsTourModal):
// autoShow=false, lo abre el botón «Cómo funciona» de la sección (replay-listings).
// Si el realtor aún no tiene listings, los pasos sin objetivo salen centrados.
const STEPS: TourStep[] = [
  {
    title: { es: "Mis listings", en: "My listings" },
    body: {
      es: "Tu portafolio: lo que está en el mapa, lo que estás preparando y lo que ya cerraste. Te muestro cómo moverte aquí.",
      en: "Your portfolio: what's on the map, what you're preparing and what you've closed. Let me show you around.",
    },
    selector: '[data-nav="listings"]',
  },
  {
    title: { es: "Crear un inmueble", en: "Create a listing" },
    body: {
      es: "Publica un inmueble nuevo con fotos, precio y características. También nacen aquí los que aceptas de un propietario en la Bandeja.",
      en: "Publish a new property with photos, price and features. Listings you accept from an owner in the Inbox also land here.",
    },
    selector: '[data-tour="listings-crear"]',
  },
  {
    title: { es: "Tus números (también filtran)", en: "Your numbers (they filter too)" },
    body: {
      es: "«Publicados» y «En preparación» filtran la lista. «Aperturas» es cuántas veces abrieron tus avisos en 30 días y «Favoritos», cuántas veces los guardaron.",
      en: "«Published» and «In preparation» filter the list. «Views» is how many times your listings were opened in 30 days and «Favorites», how many times they were saved.",
    },
    selector: '[data-tour="listings-kpis"]',
    tocar: { es: "Toca uno de los números para probar", en: "Tap one of the numbers to try it" },
  },
  {
    title: { es: "Busca y ordena", en: "Search and sort" },
    body: {
      es: "Filtra por etapa (activos, en preparación, cerrados), busca por título o barrio y ordena por recientes, más vistos o precio.",
      en: "Filter by stage (active, in preparation, closed), search by title or neighborhood and sort by recent, most viewed or price.",
    },
    selector: '[data-tour="listings-filtros"]',
  },
  {
    title: { es: "Agrupados por etapa", en: "Grouped by stage" },
    body: {
      es: "«En preparación» son borradores y rechazados por corregir; «Activos», los publicados o pausados; «Cerrados», los vendidos o arrendados. Así ves de un vistazo qué necesita trabajo.",
      en: "«In preparation» are drafts and rejected ones to fix; «Active», published or paused; «Closed», sold or rented. You see at a glance what needs work.",
    },
    // El encabezado del 1er grupo (la lista entera medía miles de px y el resaltado
    // se salía de la pantalla).
    selector: '[data-tour="listings-grupo-titulo"]',
  },
  {
    title: { es: "Los botones de cada aviso", en: "Each listing's buttons" },
    body: {
      es: "«Editar» abre la ficha completa. «Pausar» lo oculta del mapa sin borrarlo y «Reactivar» lo vuelve a mostrar. «Marcar vendido» reporta el cierre y sube tu puntaje. «Eliminar» lo quita.",
      en: "«Edit» opens the full listing. «Pause» hides it from the map without deleting it and «Reactivate» shows it again. «Mark as sold» reports the closing and raises your score. «Delete» removes it.",
    },
    selector: '[data-tour="listing-acciones"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón vuelves a ver esta guía de Mis listings cuando quieras.",
      en: "This button replays this My listings guide whenever you want.",
    },
    selector: '[data-tour="listings-tour-replay"]',
  },
];

export function RealtorListingsTourModal() {
  return <SpotlightTour steps={STEPS} storageKey="realtor_listings_tour_seen" replayEvent="replay-listings" autoShow={false} />;
}
