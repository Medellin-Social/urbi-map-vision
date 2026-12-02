import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado de /agentes/registro. Pensado para el REALTOR que se inscribe:
// explica que registrarse es gratis, qué va en su perfil público y que queda
// activo al instante. El formulario está "paso-gated" (0/1/2; solo el paso actual
// está montado), así que el tour se queda panorámico: resalta la barra de pasos,
// la tarjeta del paso actual y el botón de avanzar. Anclas en agentes_.registro.tsx.
const STEPS: TourStep[] = [
  {
    title: { es: "Registrarte es gratis", en: "Registering is free" },
    body: {
      es: "Te muestro en un minuto cómo inscribirte como agente. Al terminar quedas activo de inmediato y puedes vincular tus anuncios, sin límite ni costo.",
      en: "In a minute I'll show you how to register as an agent. When you finish you go live right away and can link your listings — no limit, no cost.",
    },
    icon: "🧑‍💼",
  },
  {
    title: { es: "Son 3 pasos", en: "It's 3 steps" },
    body: {
      es: "Tu perfil, Agencia y Confirmar. La barra te marca en cuál vas; completás uno y tocás «Continuar».",
      en: "Your profile, Agency and Confirm. The bar marks where you are; fill one and tap «Continue».",
    },
    selector: '[data-tour="registro-pasos"]',
  },
  {
    title: { es: "Tu perfil público", en: "Your public profile" },
    body: {
      es: "Aquí va lo que verá el cliente: tu correo y contraseña (la cuenta se crea aquí mismo), nombre, WhatsApp, las zonas donde trabajas, idiomas y especialidades. Entre más completo, más confianza transmitís y más leads recibís.",
      en: "Here's what the client will see: your email and password (your account is created right here), name, WhatsApp, the areas you work, languages and specialties. The more complete it is, the more trust you convey and the more leads you get.",
    },
    selector: '[data-tour="registro-form"]',
  },
  {
    title: { es: "Creá tu perfil", en: "Create your profile" },
    body: {
      es: "Con este botón avanzás entre pasos; en el último, «Crear mi perfil de agente» te deja activo al instante. La certificación es opcional — es el único cobro del programa y sirve para destacar tu trayectoria.",
      en: "This button moves you between steps; on the last one, «Create my agent profile» sets you live instantly. Certification is optional — it's the program's only fee and helps highlight your track record.",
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
  return <SpotlightTour steps={STEPS} storageKey="registro_tour_seen" />;
}
