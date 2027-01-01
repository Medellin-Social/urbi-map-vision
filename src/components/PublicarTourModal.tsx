import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de /publicar (vender o arrendar). El tour LLEVA al formulario de una
// pantalla a la siguiente: cada paso trae `section` (la clave de la pantalla del
// formulario: basica, caracteristicas, ubicacion, legal, contacto) y la página cambia de
// vista sola (`onVista`). Así lo que se explica es justo lo que se ve, en el mismo orden
// del formulario, y no hay que adivinar en cuál pantalla va uno.
// - En los pasos con `tocar` la persona toca ella misma lo iluminado para seguir.
// - Los pasos «Paso N de M» iluminan el título de la pantalla (data-tour="publicar-paso-titulo").
// - Al final vuelve a la pantalla 1, para que la persona empiece a llenar desde el principio.
// El formulario se ADAPTA a quién publica, y el tour también:
//   • Dueño: 5 pantallas, ⓘ en cada campo, lo técnico plegado en «+ Más detalles»,
//     paso legal liviano, verificación del teléfono y «¿Necesitas un agente?».
//   • Agente: 4 pantallas, sin ⓘ, campos técnicos a la vista, legal opcional y plegado
//     dentro del último paso, contacto precargado y sin código por SMS.
// La página monta este componente solo cuando ya sabe si quien publica es agente.
// Nunca se pide tocar «Publicar».
const TITULO = '[data-tour="publicar-paso-titulo"]';

const STEPS_DUENO: TourStep[] = [
  {
    title: { es: "Publica tu inmueble en un dos por tres", en: "List your property in minutes" },
    body: {
      es: "Son 5 pantallas y arriba ves en cuál vas. Yo te acompaño en todas y cambio la pantalla por ti. Publicar es gratis. Donde veas 👆, toca tú lo iluminado para seguir.",
      en: "It's 5 screens and the bar on top shows where you are. I'll walk you through all of them, switching screens for you. Listing is free. Where you see 👆, tap the highlighted part to continue.",
    },
    selector: '[data-tour="publicar-stepper"]',
    section: "basica",
  },
  {
    title: { es: "Paso 1 de 5: Información básica", en: "Step 1 of 5: Basic info" },
    body: {
      es: "Aquí dices qué publicas y a qué precio: venta o arriendo, tipo de inmueble, título y precio.",
      en: "Here you say what you're listing and at what price: sale or rent, property type, title and price.",
    },
    selector: TITULO,
    section: "basica",
  },
  {
    title: { es: "Primero: ¿venta o arriendo?", en: "First: sale or rent?" },
    body: {
      es: "Es lo primero que filtran los interesados y cambia lo que te preguntamos después (por ejemplo, el precio mensual en arriendo).",
      en: "It's the first filter buyers use and it changes what we ask next (for example, a monthly price for rentals).",
    },
    selector: '[data-tour="publicar-operacion"]',
    section: "basica",
    tocar: { es: "Toca «Venta» o «Arriendo»", en: "Tap «Venta» (sale) or «Arriendo» (rent)" },
  },
  {
    title: { es: "¿Para qué piden esto?", en: "Why do we ask this?" },
    body: {
      es: "Cada campo trae una (i) que explica en una línea por qué importa. Con el precio y las características comparamos tu inmueble con los de tu zona.",
      en: "Each field has an (i) explaining in one line why it matters. With the price and features we compare your property with others in your area.",
    },
    selector: '[data-tour="publicar-info"]',
    section: "basica",
    tocar: { es: "Toca una (i)", en: "Tap an (i)" },
  },
  {
    title: { es: "Paso 2 de 5: Características", en: "Step 2 of 5: Features" },
    body: {
      es: "Habitaciones, baños, parqueaderos, área y estrato. Solo lo básico está a la vista; lo técnico va escondido para no abrumarte.",
      en: "Bedrooms, bathrooms, parking, area and socioeconomic level. Only the basics are in view; technical data is folded away so it isn't overwhelming.",
    },
    selector: TITULO,
    section: "caracteristicas",
  },
  {
    title: { es: "Lo técnico va plegado", en: "Technical details are folded away" },
    body: {
      es: "Datos como el área privada, el año o la orientación van dentro de «+ Más detalles (opcional)». Ábrelos solo si los tienes.",
      en: "Data such as private area, year or orientation sits inside «+ More details (optional)». Open it only if you have the info.",
    },
    selector: '[data-tour="publicar-mas-detalles"]',
    section: "caracteristicas",
    tocar: { es: "Toca «+ Más detalles»", en: "Tap «+ Más detalles»" },
  },
  {
    title: { es: "Paso 3 de 5: Ubicación y fotos", en: "Step 3 of 5: Location & photos" },
    body: {
      es: "Marcas dónde está el inmueble en el mapa y subes las fotos. Al menos una foto es obligatoria, y la primera es la portada. La matrícula, si la tienes, le da a tu aviso el sello «Verificada».",
      en: "You mark where the property is on the map and upload photos. At least one photo is required, and the first one is the cover. The property ID, if you have it, earns your listing the «Verified» seal.",
    },
    selector: TITULO,
    section: "ubicacion",
  },
  {
    title: { es: "Paso 4 de 5: Información legal", en: "Step 4 of 5: Legal info" },
    body: {
      es: "Son unas pocas preguntas de sí o no sobre papeles y deudas del inmueble. No se publican: solo nos ayudan a revisar tu aviso.",
      en: "A few yes/no questions about the property's paperwork and debts. They aren't published: they only help us review your listing.",
    },
    selector: TITULO,
    section: "legal",
  },
  {
    title: { es: "Paso 5 de 5: Contacto", en: "Step 5 of 5: Contact" },
    body: {
      es: "Pones tu nombre y tu WhatsApp, verificas el teléfono con un código y eliges: que te ayude un agente inmobiliario de tu zona, o hacerlo tú mismo.",
      en: "You enter your name and WhatsApp, verify your phone with a code and choose: have a local realtor help you, or do it yourself.",
    },
    selector: TITULO,
    section: "contacto",
  },
  {
    title: { es: "Avanza a tu ritmo", en: "Go at your own pace" },
    body: {
      es: "Te devolví al paso 1 para que empieces. Con estos botones vas y vuelves entre pasos. En el último revisas cómo queda tu aviso y tocas «Publicar».",
      en: "I took you back to step 1 so you can start. Use these buttons to move back and forth. On the last step you check how your listing looks and tap «Publish».",
    },
    selector: '[data-tour="publicar-nav"]',
    section: "basica",
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="publicar-tour-replay"]',
    section: "basica",
  },
];

const STEPS_AGENTE: TourStep[] = [
  {
    title: { es: "Publica en 4 pasos", en: "List in 4 steps" },
    body: {
      es: "Como agente inmobiliario tienes un formulario más corto y al grano: 4 pantallas, y arriba ves en cuál vas. Yo te acompaño en todas y cambio la pantalla por ti. Donde veas 👆, toca tú lo iluminado.",
      en: "As a realtor you get a shorter, to-the-point form: 4 screens, and the bar on top shows where you are. I'll walk you through all of them, switching screens for you. Where you see 👆, tap the highlighted part.",
    },
    selector: '[data-tour="publicar-stepper"]',
    section: "basica",
  },
  {
    title: { es: "Paso 1 de 4: Información básica", en: "Step 1 of 4: Basic info" },
    body: {
      es: "Venta o arriendo, tipo de inmueble, título y precio. Sin explicaciones en cada campo.",
      en: "Sale or rent, property type, title and price. No per-field explanations.",
    },
    selector: TITULO,
    section: "basica",
  },
  {
    title: { es: "Primero: ¿venta o arriendo?", en: "First: sale or rent?" },
    body: {
      es: "Define el precio que te pedimos (total o mensual) y los campos que aparecen después.",
      en: "It sets the price we ask for (total or monthly) and the fields that show up next.",
    },
    selector: '[data-tour="publicar-operacion"]',
    section: "basica",
    tocar: { es: "Toca «Venta» o «Arriendo»", en: "Tap «Venta» (sale) or «Arriendo» (rent)" },
  },
  {
    title: { es: "Paso 2 de 4: Características", en: "Step 2 of 4: Features" },
    body: {
      es: "Habitaciones, baños, parqueaderos, área y estrato. Los datos técnicos (área privada, año, orientación) están a la vista, sin plegar.",
      en: "Bedrooms, bathrooms, parking, area and socioeconomic level. Technical data (private area, year, orientation) is in plain sight, not folded away.",
    },
    selector: TITULO,
    section: "caracteristicas",
  },
  {
    title: { es: "Paso 3 de 4: Ubicación y fotos", en: "Step 3 of 4: Location & photos" },
    body: {
      es: "Marcas el pin en el mapa y subes las fotos (al menos una es obligatoria). Aquí van la matrícula y el CBML, que le dan a tu aviso el sello «Verificada».",
      en: "You drop the pin on the map and upload photos (at least one is required). The property ID and CBML go here and earn your listing the «Verified» seal.",
    },
    selector: TITULO,
    section: "ubicacion",
  },
  {
    title: { es: "Paso 4 de 4: Publicar", en: "Step 4 of 4: Publish" },
    body: {
      es: "Tu contacto viene precargado de tu perfil y no necesitas verificar el teléfono. Al final indicas la comisión y confirmas que tienes autorización del propietario.",
      en: "Your contact comes prefilled from your profile and no phone verification is needed. At the end you set the commission and confirm you have the owner's permission.",
    },
    selector: TITULO,
    section: "contacto",
  },
  {
    title: { es: "Legal, opcional y al final", en: "Legal: optional, at the end" },
    body: {
      es: "«+ Información legal (opcional)» guarda tus notas internas y lo que ya sepas del inmueble. No es obligatoria.",
      en: "«+ Legal info (optional)» keeps your internal notes and what you already know about the property. It isn't required.",
    },
    selector: '[data-tour="publicar-legal-opcional"]',
    section: "contacto",
    tocar: { es: "Toca «+ Información legal»", en: "Tap «+ Información legal»" },
  },
  {
    title: { es: "Avanza a tu ritmo", en: "Go at your own pace" },
    body: {
      es: "Te devolví al paso 1 para que empieces. Con estos botones vas y vuelves entre pasos. En el último revisas cómo queda el aviso y tocas «Publicar».",
      en: "I took you back to step 1 so you can start. Use these buttons to move back and forth. On the last step you check how the listing looks and tap «Publish».",
    },
    selector: '[data-tour="publicar-nav"]',
    section: "basica",
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="publicar-tour-replay"]',
    section: "basica",
  },
];

/** `onVista(clave)` cambia el formulario a esa pantalla (basica, caracteristicas,
 *  ubicacion, legal o contacto) cuando el tour entra a un paso. */
export function PublicarTourModal({ esAgente = false, onVista }: { esAgente?: boolean; onVista?: (clave: string) => void }) {
  return <SpotlightTour steps={esAgente ? STEPS_AGENTE : STEPS_DUENO} storageKey="publicar_tour_seen" onSection={onVista} />;
}
