import { SpotlightTour, type TourStep } from "./SpotlightTour";

// Recorrido guiado del Centro de agente. La página se mueve sola: cada paso cambia
// a su sección (`section`), entra a la sub-pestaña (`clickSelector` sobre `#subtab-*`)
// y la resalta, mientras el texto explica qué es y cómo se usa.
// Mantener alineado con SECTIONS y los SubNav de dashboard.tsx (orden e ids).
const STEPS: TourStep[] = [
  {
    title: { es: "Tu centro de agente", en: "Your agent hub" },
    body: {
      es: "Un recorrido rápido: te llevo por cada sección y te muestro qué hace y cómo se usa. La página se mueve sola, tú solo toca Siguiente.",
      en: "A quick walkthrough: I'll take you through each section and show what it does and how to use it. The page moves on its own; tap Next.",
    },
    icon: "📊",
  },

  // ── Bandeja y agenda ──────────────────────────────────────────────
  {
    title: { es: "Bandeja y agenda", en: "Inbox & calendar" },
    body: {
      es: "Tu día empieza acá. Está organizada por quién te busca, en tres pestañas: Leads por inmueble, Leads por visita e Interesados. El número rojo del menú es lo que espera tu respuesta.",
      en: "Your day starts here. Organized by who's looking for you, in three tabs: Leads by property, Leads by visit and Interested. The red number in the menu is what's awaiting your reply.",
    },
    section: "bandeja",
    selector: '[data-nav="bandeja"]',
  },
  {
    title: { es: "Leads por inmueble", en: "Leads by property" },
    body: {
      // Alineado con api/services/pool_abierto.py.
      es: "Dueños de tu zona que buscan agente inmobiliario. Abres uno, ves toda su ficha y, si te interesa, llamas y pides permiso: si te dice que sí, el inmueble queda solo a tu nombre. Si no te interesa, no afecta tu puntaje.",
      en: "Owners in your zone looking for a realtor. Open one, see its full listing and, if you're interested, call and ask for permission: if they say yes, the property is under your name only. If not, it doesn't affect your score.",
    },
    section: "bandeja",
    clickSelector: "#subtab-propietarios",
    selector: "#subtab-propietarios",
  },
  {
    title: { es: "Leads por visita", en: "Leads by visit" },
    body: {
      es: "Compradores que pidieron ver un inmueble, en 4 etapas: 1 Por confirmar → 2 Agendadas → 3 En seguimiento → Terminadas. Puedes verlas en lista o en calendario, y mandarlas a tu Google Calendar. También registras a mano una visita que agendaste por fuera.",
      en: "Buyers who asked to see a property, in 4 stages: 1 To confirm → 2 Scheduled → 3 Following up → Closed. See them as a list or a calendar, and send them to your Google Calendar. You can also log by hand a visit you set up elsewhere.",
    },
    section: "bandeja",
    clickSelector: "#subtab-visitas",
    selector: "#subtab-visitas",
  },
  {
    title: { es: "Interesados", en: "Interested" },
    body: {
      es: "Quienes guardaron tus inmuebles en favoritos: compradores tibios. Si dejaron teléfono, los llamas o les escribes por WhatsApp con un toque para ofrecerles una visita.",
      en: "People who saved your properties as favorites: warm buyers. If they left a phone number, call or WhatsApp them in one tap to offer a visit.",
    },
    section: "bandeja",
    clickSelector: "#subtab-interesados",
    selector: "#subtab-interesados",
  },
  {
    title: { es: "La campanita", en: "The bell" },
    body: {
      es: "Te avisa cuando llega un lead, te piden una visita o pasa algo con tus inmuebles o pagos. No tienes que estar revisando todo.",
      en: "It tells you when a lead arrives, someone requests a visit or something happens with your properties or payments. No need to keep checking everything.",
    },
    section: "bandeja",
    selector: '[data-tour="campanita"]',
  },

  // ── Mis listings ──────────────────────────────────────────────────
  {
    title: { es: "Mis listings", en: "My listings" },
    body: {
      es: "Tu portafolio de inmuebles. Arriba, cuatro números que también son filtros: tócalos para ver solo Publicados, En preparación, Aperturas (visitas al aviso) o Favoritos. Abajo buscas por título/barrio y ordenas (recientes, más vistos, precio).",
      en: "Your property portfolio. Up top, four numbers that are also filters: tap them to see only Published, In preparation, Views or Favorites. Below, search by title/neighborhood and sort (recent, most viewed, price).",
    },
    section: "listings",
    selector: '[data-nav="listings"]',
  },
  {
    title: { es: "Se agrupan por etapa", en: "Grouped by stage" },
    body: {
      es: "Tus inmuebles salen en tres bloques: «En preparación» (borradores y los rechazados por corregir), «Activos» (publicados en el mapa o pausados) y «Cerrados» (ya vendidos o arrendados). Así ves de un vistazo qué necesita trabajo y qué ya está vivo.",
      en: "Your properties show in three blocks: «In preparation» (drafts and rejected ones to fix), «Active» (published on the map or paused) and «Closed» (already sold or rented). You see at a glance what needs work and what's live.",
    },
    section: "listings",
    selector: '[data-tour="listings-grupos"]',
  },
  {
    title: { es: "Los botones de cada aviso", en: "Each listing's buttons" },
    body: {
      es: "En cada tarjeta: «Editar» abre la ficha completa (fotos, precio, características, documentos). «Pausar» lo oculta del mapa sin borrarlo y «Reactivar» lo vuelve a mostrar. «Marcar vendido» reporta el cierre, desbloquea los precios reales de venta y sube tu puntaje. «Eliminar» lo quita (recuperable con soporte).",
      en: "On each card: «Edit» opens the full listing (photos, price, features, documents). «Pause» hides it from the map without deleting it and «Reactivate» shows it again. «Mark as sold» reports the closing, unlocks real sale prices and raises your score. «Delete» removes it (recoverable via support).",
    },
    section: "listings",
    selector: '[data-tour="listing-acciones"]',
  },

  // ── Herramientas ──────────────────────────────────────────────────
  {
    title: { es: "Herramientas", en: "Tools" },
    body: {
      es: "Dos ayudas para asesorar a tu cliente: Comparador y Simulador. Te muestro cada una por dentro.",
      en: "Two aids to advise your client: Comparator and Simulator. Let me show you inside each.",
    },
    section: "herramientas",
    selector: '[data-nav="herramientas"]',
  },
  {
    title: { es: "Comparador", en: "Comparator" },
    body: {
      es: "Arriba eliges «Por barrio» o «Por listing». Por barrio: escoge la comuna y toca hasta 4 barrios; abajo salen las tablas que los comparan en rentabilidad, valorización, precio, seguridad, metro, estrato y si se permite Airbnb según el POT. El mejor valor de cada fila lleva ★. Por listing: compara tus propios inmuebles o cualquiera que marques desde el mapa.",
      en: "Up top pick «By neighborhood» or «By listing». By neighborhood: choose the comuna and tap up to 4 neighborhoods; below, tables compare them on returns, appreciation, price, safety, metro, stratum and whether Airbnb is allowed under the POT. The best value in each row gets a ★. By listing: compare your own properties or any you flag from the map.",
    },
    section: "herramientas",
    clickSelector: "#subtab-comparador",
    selector: "#subpanel-comparador",
  },
  {
    title: { es: "Simulador", en: "Simulator" },
    body: {
      es: "Llena los parámetros: Comuna y Barrio, el Presupuesto (botones de $200M a $1.000M) y la Modalidad (Airbnb, Renta media o Renta larga). Toca «Simular» y abajo aparecen el yield (ganancia anual), los años para recuperar la inversión, el flujo de caja mes a mes y la proyección del valor a 5 años, para mostrárselo al cliente.",
      en: "Fill the parameters: Comuna and Neighborhood, the Budget (buttons from $200M to $1,000M) and the Mode (Airbnb, Mid-term or Long-term rent). Tap «Simulate» and below you get the yield (annual return), years to recoup, month-by-month cash flow and the 5-year value projection, to show the client.",
    },
    section: "herramientas",
    clickSelector: "#subtab-simulador",
    selector: "#subpanel-simulador",
  },

  // ── Resultados + repaso ───────────────────────────────
  {
    title: { es: "Resultados", en: "Results" },
    body: {
      es: "Para revisar cada semana. Tu puntaje (de 0 a 100) y lo que lo mueve: cierres, qué tan rápido respondes y cuántos leads aceptas. Más abajo, si tu zona pagada te está rindiendo. Ojo: que un comprador te deje plantado NO te baja el puntaje.",
      en: "To review weekly. Your score (0 to 100) and what moves it: closings, how fast you respond and how many leads you accept. Below, whether your paid zone is paying off. Note: a buyer no-show does NOT lower your score.",
    },
    section: "inicio",
    selector: '[data-nav="inicio"]',
  },
  {
    title: { es: "¿Repasar después?", en: "Review later?" },
    body: {
      es: "Con este botón «Tutorial» vuelves a ver esta guía cuando quieras. Y en cada sección, «Cómo funciona» te la enseña paso a paso: ahí tú tocas cada cosa.",
      en: "This «Tutorial» button replays this guide whenever you want. And in each section, «How it works» teaches it step by step: there you tap each thing yourself.",
    },
    section: "bandeja",
    selector: '[data-tour="realtor-tour-replay"]',
  },
];

export function RealtorTourModal({ onSection }: { onSection?: (s: string) => void } = {}) {
  return <SpotlightTour steps={STEPS} storageKey="realtor_tour_seen" onSection={onSection} />;
}
