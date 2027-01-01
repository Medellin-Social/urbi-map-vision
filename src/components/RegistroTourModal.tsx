import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de /agentes/registro — INTERACTIVO: en los pasos con `tocar` el
// agente inmobiliario toca él mismo lo iluminado para seguir (aprende haciendo).
// El formulario está "paso-gated" (Perfil / Agencia / Confirmar; solo el paso actual
// está montado): los `tocar` apuntan a los chips de idiomas y especialidades del paso
// Perfil (data-tour en agentes_.registro.tsx). Si el tour se repite en otro paso y no
// están, el motor devuelve «Siguiente» solo. Nunca se pide tocar «Enviar mi solicitud».
const STEPS: TourStep[] = [
  {
    title: { es: "Registrarte es gratis", en: "Registering is free" },
    body: {
      es: "Te muestro rápido cómo inscribirte como agente inmobiliario. Al terminar, nuestro equipo revisa tus datos y te avisa por correo cuando tu cuenta esté aprobada; después vinculas tus anuncios, sin límite ni costo. En los pasos con 👆 tocas tú la parte iluminada.",
      en: "A quick look at how to sign up as a realtor. When you finish, our team reviews your details and emails you once your account is approved; then you link your listings with no limit and no cost. On steps with 👆 you tap the highlighted part.",
    },
    icon: "🧑‍💼",
  },
  {
    title: { es: "Son 3 pasos", en: "It's 3 steps" },
    body: {
      es: "Perfil, Agencia y Confirmar. La barra te marca en cuál vas.",
      en: "Profile, Agency and Confirm. The bar marks where you are.",
    },
    selector: '[data-tour="registro-pasos"]',
  },
  {
    title: { es: "Tu cuenta y tu perfil", en: "Your account and profile" },
    body: {
      es: "No necesitas registrarte antes: tu cuenta (correo y contraseña) se crea aquí mismo. Solo nombre y WhatsApp son obligatorios; foto, experiencia, zonas y una breve presentación le dan confianza al cliente y te traen más leads.",
      en: "No need to sign up first: your account (email and password) is created right here. Only name and WhatsApp are required; photo, experience, areas and a short bio build client trust and bring you more leads.",
    },
    selector: '[data-tour="registro-form"]',
  },
  {
    title: { es: "¿Qué idiomas hablas?", en: "Which languages do you speak?" },
    body: {
      es: "En el directorio los clientes filtran por idioma; los extranjeros buscan agentes que hablen inglés o portugués. Puedes marcar varios.",
      en: "In the directory clients filter by language; foreigners look for agents who speak English or Portuguese. You can pick several.",
    },
    selector: '[data-tour="registro-idiomas"]',
    tocar: { es: "Toca un idioma que hables", en: "Tap a language you speak" },
  },
  {
    title: { es: "Tus especialidades", en: "Your specialties" },
    body: {
      es: "Compra, venta, arriendo, inversión, compradores extranjeros, Airbnb… Son los mismos filtros del directorio: marca en lo que eres fuerte para que te encuentren.",
      en: "Buying, selling, renting, investment, foreign buyers, Airbnb… They're the same filters as the directory: pick what you're strong at so clients find you.",
    },
    selector: '[data-tour="registro-especialidades"]',
    tocar: { es: "Toca una especialidad", en: "Tap a specialty" },
  },
  {
    title: { es: "Agencia y confirmar", en: "Agency and confirm" },
    body: {
      es: "Con «Continuar» avanzas. En Agencia dices si eres independiente o de una agencia (el equipo la verifica). En Confirmar revisas tus datos, puedes poner un código de referido y con «Enviar mi solicitud de agente» el equipo la revisa y te avisa por correo. La certificación es opcional: es el único cobro del programa.",
      en: "«Continue» moves you forward. In Agency you say whether you're independent or with an agency (our team verifies it). In Confirm you review your details, can add a referral code, and «Send my agent application» sends it to our team, who review it and email you. Certification is optional: it's the program's only fee.",
    },
    selector: '[data-testid="registro-siguiente"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras.",
      en: "This «Tutorial» button replays this guide whenever you want.",
    },
    selector: '[data-tour="registro-tour-replay"]',
  },
];

export function RegistroTourModal() {
  // 21-dic: ya no se abre sola en la primera visita (tapaba la página); la abre el botón "Tutorial".
  return <SpotlightTour steps={STEPS} storageKey="registro_tour_seen" autoShow={false} />;
}
