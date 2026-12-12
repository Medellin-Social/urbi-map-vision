import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de /publicar (vender o arrendar) — INTERACTIVO: en los pasos con
// `tocar` la persona toca ella misma lo iluminado para seguir.
// El formulario se ADAPTA a quién publica (ver STEPS_DUENO / STEPS_AGENTE y
// MasDetalles en publicar.tsx), y el tour también:
//   • Dueño: 5 pasos, ⓘ en cada campo, lo técnico plegado en «+ Más detalles»,
//     paso legal liviano, verificación del teléfono y «¿Necesitas un agente?».
//   • Agente: 4 pasos, sin ⓘ, campos técnicos a la vista, legal opcional y plegado
//     dentro del último paso, contacto precargado y sin código por SMS.
// Ambas listas tienen el MISMO largo: `esAgente` llega async (después de que el tour
// pudo abrirse), así que si cambia a mitad del recorrido el índice sigue cuadrando.
// El formulario es paso-gated (solo el paso actual está montado): si un objetivo de
// `tocar` no está en pantalla (p. ej. «+ Más detalles» estando en el paso 1), el
// motor devuelve «Siguiente» solo. Nunca se pide tocar «Publicar».
const STEPS_DUENO: TourStep[] = [
  {
    title: { es: "Publica tu inmueble en minutos", en: "List your property in minutes" },
    body: {
      es: "Te muestro rápido cómo funciona esta página para vender o arrendar. Publicar es gratis. En los pasos con 👆 tocas tú la parte iluminada para seguir.",
      en: "A quick look at how this page works to sell or rent. Listing is free. On steps with 👆 you tap the highlighted part to continue.",
    },
    icon: "🏷️",
  },
  {
    title: { es: "Son 5 pasos", en: "It's 5 steps" },
    body: {
      es: "Información básica, Características, Ubicación y fotos, Información legal y Contacto. La barra te dice en cuál vas.",
      en: "Basic info, Features, Location & photos, Legal info and Contact. The bar tells you where you are.",
    },
    selector: '[data-tour="publicar-stepper"]',
  },
  {
    title: { es: "Primero: ¿venta o arriendo?", en: "First: sale or rent?" },
    body: {
      es: "Es lo primero que filtran los interesados, y cambia lo que te preguntamos después (por ejemplo, el precio mensual en arriendo).",
      en: "It's the first filter buyers use, and it changes what we ask next (for example, a monthly price for rentals).",
    },
    selector: '[data-tour="publicar-operacion"]',
    tocar: { es: "Toca «Venta» o «Arriendo»", en: "Tap «Venta» (sale) or «Arriendo» (rent)" },
  },
  {
    title: { es: "¿Para qué piden esto?", en: "Why do we ask this?" },
    body: {
      es: "Cada campo trae una (i) que explica en una línea por qué importa. Con el precio y las características comparamos tu inmueble con los de tu zona.",
      en: "Each field has an (i) explaining in one line why it matters. With the price and features we compare your property with others in your area.",
    },
    selector: '[data-tour="publicar-info"]',
    tocar: { es: "Toca una (i)", en: "Tap an (i)" },
  },
  {
    title: { es: "Lo técnico va plegado", en: "Technical details are folded away" },
    body: {
      es: "En Características y en Ubicación y fotos, los datos técnicos (área privada, año, orientación, matrícula…) van dentro de «+ Más detalles (opcional)». Ábrelos solo si los tienes: la matrícula, por ejemplo, le da a tu aviso el sello «Verificada».",
      en: "In Features and in Location & photos, technical data (private area, year, orientation, property ID…) sits inside «+ More details (optional)». Open them only if you have the info: the property ID, for example, earns your listing the «Verified» seal.",
    },
    selector: '[data-tour="publicar-mas-detalles"]',
    tocar: { es: "Toca «+ Más detalles»", en: "Tap «+ Más detalles»" },
  },
  {
    title: { es: "Fotos, legal y contacto", en: "Photos, legal and contact" },
    body: {
      es: "Sube al menos una foto (es obligatoria). La parte legal son unas pocas preguntas de sí o no que no se publican. En Contacto verificas tu teléfono con un código y eliges si quieres que te ayude un agente inmobiliario de tu zona o lo haces tú mismo.",
      en: "Add at least one photo (required). The legal part is a few yes/no questions that aren't published. In Contact you verify your phone with a code and choose whether a local realtor helps you or you do it yourself.",
    },
    selector: '[data-tour="publicar-form"]',
  },
  {
    title: { es: "Avanza a tu ritmo", en: "Go at your own pace" },
    body: {
      es: "Con estos botones vas y vuelves entre pasos. En el último revisas cómo queda tu aviso y tocas «Publicar».",
      en: "Use these buttons to move back and forth. On the last step you check how your listing looks and tap «Publish».",
    },
    selector: '[data-tour="publicar-nav"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="publicar-tour-replay"]',
  },
];

const STEPS_AGENTE: TourStep[] = [
  {
    title: { es: "Publica en 4 pasos", en: "List in 4 steps" },
    body: {
      es: "Como agente inmobiliario tienes un formulario más corto y al grano. En los pasos con 👆 tocas tú la parte iluminada para seguir.",
      en: "As a realtor you get a shorter, to-the-point form. On steps with 👆 you tap the highlighted part to continue.",
    },
    icon: "🏷️",
  },
  {
    title: { es: "Son 4 pasos", en: "It's 4 steps" },
    body: {
      es: "Información básica, Características, Ubicación y fotos, y Publicar. No hay paso legal aparte. La barra te dice en cuál vas.",
      en: "Basic info, Features, Location & photos, and Publish. There's no separate legal step. The bar tells you where you are.",
    },
    selector: '[data-tour="publicar-stepper"]',
  },
  {
    title: { es: "Primero: ¿venta o arriendo?", en: "First: sale or rent?" },
    body: {
      es: "Define el precio que te pedimos (total o mensual) y los campos que aparecen después.",
      en: "It sets the price we ask for (total or monthly) and the fields that show up next.",
    },
    selector: '[data-tour="publicar-operacion"]',
    tocar: { es: "Toca «Venta» o «Arriendo»", en: "Tap «Venta» (sale) or «Arriendo» (rent)" },
  },
  {
    title: { es: "Todo a la vista", en: "Everything in plain sight" },
    body: {
      es: "Sin explicaciones en cada campo y sin plegados: ves directo los datos técnicos, incluida la matrícula y el CBML, que le dan a tu aviso el sello «Verificada».",
      en: "No per-field explanations and nothing folded: you see the technical fields directly, including the property ID and CBML that earn your listing the «Verified» seal.",
    },
    selector: '[data-tour="publicar-form"]',
  },
  {
    title: { es: "Legal, opcional y al final", en: "Legal: optional, at the end" },
    body: {
      es: "En el último paso, «+ Información legal (opcional)» guarda tus notas internas y lo que ya sepas del inmueble. Tu contacto viene precargado de tu perfil y no necesitas verificar el teléfono.",
      en: "On the last step, «+ Legal info (optional)» keeps your internal notes and what you already know about the property. Your contact comes prefilled from your profile and no phone verification is needed.",
    },
    selector: '[data-tour="publicar-legal-opcional"]',
    tocar: { es: "Toca «+ Información legal»", en: "Tap «+ Información legal»" },
  },
  {
    title: { es: "Fotos y comisión", en: "Photos and commission" },
    body: {
      es: "Sube al menos una foto (es obligatoria). Al final indicas la comisión y confirmas que tienes autorización del propietario para publicar.",
      en: "Add at least one photo (required). At the end you set the commission and confirm you have the owner's permission to list.",
    },
    selector: '[data-tour="publicar-form"]',
  },
  {
    title: { es: "Avanza a tu ritmo", en: "Go at your own pace" },
    body: {
      es: "Con estos botones vas y vuelves entre pasos. En el último revisas cómo queda el aviso y tocas «Publicar».",
      en: "Use these buttons to move back and forth. On the last step you check how the listing looks and tap «Publish».",
    },
    selector: '[data-tour="publicar-nav"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="publicar-tour-replay"]',
  },
];

export function PublicarTourModal({ esAgente = false }: { esAgente?: boolean }) {
  return <SpotlightTour steps={esAgente ? STEPS_AGENTE : STEPS_DUENO} storageKey="publicar_tour_seen" />;
}
