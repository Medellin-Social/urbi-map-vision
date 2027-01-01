// Contenido de /para/<persona>: qué es cada persona en Medellín Social, qué puede hacer y qué le vendemos.
// Precios: PLAN_PRICES y PRECIOS_USD. Los de zona y destacado dependen del barrio: se dicen con «desde».
import { PLAN_PRICES } from "@/config/ghl";
import { PRECIOS_USD, usd } from "@/lib/agentProgram";
import type { VideoPlanId } from "@/lib/videos-planes";

export type T = (es: string, en: string) => string;
export const PERSONAS_PARA = ["visitantes", "vivienda", "negocios", "propietarios", "agentes", "embajadores", "afiliados"] as const;
export type PersonaPara = (typeof PERSONAS_PARA)[number];

export type Producto = { nombre: string; precio: string; unidad?: string; texto: string; href: string; cta: string; compra?: "deal" | "business_pro" };
export type Pagina = {
  video: VideoPlanId; tono: "green" | "blue" | "ink"; foto: string;
  eyebrow: string; titulo: string; lede: string; resumen: string;
  quien: { titulo: string; parrafos: string[] };
  puede: { titulo: string; texto: string; href?: string }[];
  pasos: string[];
  productos: { titulo: string; nota: string; lista: Producto[] };
  panel: { precio: string; unidad: string; caption: string; filas: [string, string][] };
  cta: { texto: string; href: string };
  preguntas: { q: string; a: string }[];
};

const negocio = (t: T): Producto[] => [
  { nombre: "Deal", precio: `${PLAN_PRICES.deal?.special} USD`, unidad: t("/mes", "/mo"), href: "/planes/deal", cta: t("Ver Deal", "See Deal"), compra: "deal",
    texto: t("Una oferta especial para que llegue gente en tus horas más flojas. Sale en Descubre y en tu barrio, con cupón y QR.", "A special offer to bring people in during your slower periods. It shows in Discover and in your neighborhood, with a coupon and QR.") },
  { nombre: "Hot Spot", precio: `${PLAN_PRICES.hot_spot?.special} USD`, unidad: t(`/mes + ${PLAN_PRICES.hot_spot?.setup} de inicio`, `/mo + ${PLAN_PRICES.hot_spot?.setup} setup`), href: "/planes/hot-spot", cta: t("Ver Hot Spot", "See Hot Spot"),
    texto: t("Un lugar en «Lo mejor del barrio»: happy hour, música en vivo, comida económica o un café para trabajar. Lo contratas por WhatsApp.", "A place in “Best of the neighborhood”: happy hour, live music, low-cost meals or a café to work from. You sign up on WhatsApp.") },
  { nombre: "Featured Business", precio: `${PLAN_PRICES.business_pro?.special} USD`, unidad: t("/mes", "/mo"), href: "/negocios/unirse", cta: t("Ver Featured Business", "See Featured Business"), compra: "business_pro",
    texto: t("Tu negocio destacado en su zona del directorio, con la marca de patrocinado.", "Your business featured in its area of the directory, marked as sponsored.") },
];

export function paraQuien(t: T): Record<PersonaPara, Pagina> {
  const gratis = t("Gratis", "Free");
  const venden = negocio(t).map((p) => ({ ...p, compra: undefined }));
  return {
    visitantes: {
      video: "turista", tono: "ink", foto: "/hero/metrocable.jpg",
      eyebrow: t("Para visitantes y vecinos", "For visitors and locals"),
      titulo: t("Encuentra qué hacer hoy en Medellín", "Find what to do in Medellín today"),
      lede: t("Eventos, lugares y ofertas de cada barrio, en español e inglés. Miras sin cuenta y guardas gratis.", "Events, places and deals in every neighborhood, in English and Spanish. Browse without an account and save for free."),
      resumen: t("Eventos, lugares y ofertas para tu viaje o tu barrio.", "Events, places and deals for your trip or your neighborhood."),
      quien: { titulo: t("Para quien quiere gozarse la ciudad", "For anyone who wants to enjoy the city"), parrafos: [
        t("Llegas a una ciudad nueva, o llevas años en ella, y la pregunta es la misma: ¿qué hay para hacer cerca de mí?", "You arrive in a new city, or you've lived here for years, and the question is the same: what is there to do near me?"),
        t("Descubre junta en un solo lugar los eventos, los negocios y las ofertas de cada barrio. Escoges si estás de visita o vives aquí, y ves lo que te sirve.", "Discover brings neighborhood events, businesses and deals together in one place. Choose whether you're visiting or live here, and see what's useful to you."),
      ] },
      puede: [
        { titulo: t("Ver eventos según tus fechas", "See events for your dates"), texto: t("Pon cuándo llegas y cuándo te vas.", "Enter when you arrive and when you leave."), href: "/descubre" },
        { titulo: t("Encontrar lo que tienes al lado", "Find what's right next to you"), texto: t("Comparte tu ubicación solo si quieres.", "Share your location only if you want to."), href: "/descubre" },
        { titulo: t("Usar ofertas con cupón", "Use deals with a coupon"), texto: t("Guardas la oferta y muestras el código en el local.", "Save the deal and show the code at the place."), href: "/descubre" },
        { titulo: t("Armar tu plan por día", "Build your day-by-day plan"), texto: t("Lo compartes y lo pasas a tu calendario.", "Share it and add it to your calendar."), href: "/perfil?como=miembro&tab=plan" },
        { titulo: t("Seguir barrios y negocios", "Follow neighborhoods and businesses"), texto: t("Te avisamos cuando publican algo nuevo.", "We tell you when they post something new."), href: "/descubre" },
        { titulo: t("Proponer un evento", "Submit an event"), texto: t("El equipo lo revisa antes de publicarlo.", "The team reviews it before it goes live."), href: "/eventos/crear" },
      ],
      pasos: [t("Entra a Descubre y elige: de visita o vivo aquí.", "Open Discover and choose: visiting or I live here."), t("Guarda lo que te guste. Ahí mismo creas tu cuenta gratis.", "Save what you like. You create your free account right there."), t("Abre «Mi plan» y sal a la calle.", "Open “My plan” and head out.")],
      productos: { titulo: t("Para ti todo es gratis", "Everything here is free for you"), nota: t("Los negocios pagan para mostrarte sus ofertas, y siempre ves la marca «Patrocinado». ¿Tienes un negocio? Mira lo que hay para ti:", "Businesses pay to show you their deals, and you always see the “Sponsored” label. Do you own a business? This is for you:"), lista: venden },
      panel: { precio: gratis, unidad: t("para siempre", "forever"), caption: t("Tu cuenta", "Your account"), filas: [[t("Mirar", "Browsing"), t("Sin cuenta", "No account")], [t("Guardar y usar ofertas", "Saving and using deals"), t("Cuenta gratis", "Free account")]] },
      cta: { texto: t("Abrir Descubre", "Open Discover"), href: "/descubre" },
      preguntas: [
        { q: t("¿Necesito una cuenta?", "Do I need an account?"), a: t("Para mirar, no: entra de una. Para guardar un plan o usar un cupón, sí, y es gratis.", "Not to browse, just jump in. To save a plan or use a coupon, yes, and it's free.") },
        { q: t("¿Cómo uso una oferta?", "How do I use a deal?"), a: t("Guárdala, muestra el código o el QR en el local y el negocio lo valida.", "Save it, show the code or QR at the place, and the business checks it.") },
        { q: t("¿Guardan mi ubicación?", "Do you store my location?"), a: t("No. Solo la usamos en ese momento para ordenar lo que tienes cerca.", "No. We only use it in that moment to sort what's near you.") },
      ],
    },
    vivienda: {
      video: "vivienda", tono: "green", foto: "/hero/atardecer-valle.jpg",
      eyebrow: t("Para quien busca vivienda", "For home seekers"),
      titulo: t("Busca casa conociendo el barrio", "Look for a home knowing the neighborhood"),
      lede: t("Compra o arrienda con precios por barrio, alertas y agentes que te responden por WhatsApp.", "Buy or rent with neighborhood prices, alerts and agents who answer on WhatsApp."),
      resumen: t("Busca, compara barrios y habla con un agente.", "Search, compare neighborhoods and talk to an agent."),
      quien: { titulo: t("Para comprar o arrendar, vivas aquí o vengas de afuera", "To buy or rent, whether you live here or are moving in"), parrafos: [
        t("Elegir vivienda en Medellín es elegir barrio. Dos apartamentos parecidos pueden costar muy distinto a pocas cuadras.", "Choosing a home in Medellín means choosing a neighborhood. Two similar apartments can cost very different amounts a few blocks apart."),
        t("Aquí ves los inmuebles en el mapa junto con lo que pasa alrededor, y comparas con números antes de llamar.", "Here you see listings on the map along with what happens around them, and compare with numbers before you call."),
      ] },
      puede: [
        { titulo: t("Buscar en el mapa", "Search on the map"), texto: t("Filtra por barrio, precio y tipo.", "Filter by neighborhood, price and type."), href: "/map" },
        { titulo: t("Comparar dos barrios", "Compare two neighborhoods"), texto: t("Lado a lado, con precio por metro cuadrado.", "Side by side, with rent and price by area."), href: "#comparar" },
        { titulo: t("Crear alertas de precio", "Set price alerts"), texto: t("Las manejas desde tu perfil.", "Manage them from your profile."), href: "/perfil?como=miembro&tab=vivienda" },
        { titulo: t("Escribirle al agente", "Message the agent"), texto: t("Tu pregunta sale escrita en español, aunque uses la página en inglés.", "Your question is written in Spanish, even if you use the site in English."), href: "/map" },
        { titulo: t("Pedir un agente de la zona", "Ask for a local agent"), texto: t("Elige por zona y reseñas, y escríbele.", "Choose by area and reviews, and message them."), href: "/agentes" },
      ],
      pasos: [t("Échale un ojo al mapa y guarda tus favoritos.", "Have a look at the map and save your favorites."), t("Compara el precio con el del barrio.", "Compare the price with the neighborhood."), t("Pide la visita o escríbele al agente.", "Request a visit or message the agent.")],
      productos: { titulo: t("Buscar vivienda no te cuesta nada", "Looking for a home costs you nothing"), nota: t("Nuestros planes son para agentes y negocios. ¿También quieres vender? Publicar tu inmueble es gratis.", "Our plans are for agents and businesses. Selling too? Listing your property is free."), lista: [
        { nombre: t("Publicar un inmueble", "List a property"), precio: gratis, texto: t("Lo revisa el equipo y sale en el mapa.", "The team reviews it and it appears on the map."), href: "/publicar", cta: t("Publicar", "List it") }] },
      panel: { precio: gratis, unidad: t("para quien busca", "for home seekers"), caption: t("Tu búsqueda", "Your search"), filas: [[t("Mapa y comparador", "Map and comparison"), t("Incluidos", "Included")], [t("Alertas y favoritos", "Alerts and favorites"), t("Cuenta gratis", "Free account")]] },
      cta: { texto: t("Buscar vivienda", "Search homes"), href: "/map" },
      preguntas: [
        { q: t("¿Los precios son de venta real?", "Are these actual sale prices?"), a: t("Ojo, son precios publicados. Sirven para comparar, pero el precio final se negocia.", "Heads up, they're asking prices. They help you compare, but the final price is negotiated.") },
        { q: t("¿Cómo sé que un agente es profesional?", "How do I know an agent is a professional?"), a: t("Busca la insignia «Agente certificado»: pasó un examen y nuestro equipo revisó su trayectoria.", "Look for the “Certified agent” badge: they passed an exam and our team reviewed their track record.") },
        { q: t("¿Puedo usarlo en inglés?", "Can I use it in English?"), a: t("Sí. Cambia el idioma arriba. Tus mensajes al agente salen en español.", "Yes. Switch the language at the top. Your messages to the agent go out in Spanish.") },
      ],
    },
    negocios: {
      video: "negocio", tono: "blue", foto: "/hero/cafe-plantas.jpg",
      eyebrow: t("Para dueños de negocios", "For business owners"),
      titulo: t("Haz que el barrio llegue a tu negocio", "Bring the neighborhood to your business"),
      lede: t("Muestra tu negocio a vecinos y visitantes que ya andan buscando a dónde ir.", "Show your business to locals and visitors who are already looking for where to go."),
      resumen: t("Ficha gratis, ofertas con cupón y resultados.", "Free listing, coupon deals and results."),
      quien: { titulo: t("Para negocios que viven de la gente que entra", "For businesses that live from the people who walk in"), parrafos: [
        t("¿Hay días u horas en que quisieras ver el negocio más lleno? Medellín Social te pone frente a quienes buscan plan en tu zona.", "Are there days or times when you'd like your business to be busier? Medellín Social puts you in front of those looking for plans in your area."),
        t("Empiezas con una ficha gratis. Si quieres más movimiento, le sumas una oferta o un lugar destacado, y en tu perfil ves cómo te fue.", "Start with a free listing. If you want more traffic, add a deal or a featured spot, and see the results in your profile."),
      ] },
      puede: [
        { titulo: t("Tener tu ficha gratis", "Get a free listing"), texto: t("Foto, dirección, WhatsApp y redes.", "Photo, address, WhatsApp and social links."), href: "/negocios/crear" },
        { titulo: t("Editarla cuando quieras", "Edit it any time"), texto: t("Teléfono y dirección cambian al instante.", "Phone and address change right away."), href: "/perfil?como=negocio&tab=ficha" },
        { titulo: t("Publicar ofertas", "Publish deals"), texto: t("Tú pones fechas, condiciones y código. Requiere un Deal.", "You set dates, conditions and code. Requires a Deal."), href: "/perfil?como=negocio&tab=ofertas" },
        { titulo: t("Validar cupones con el celular", "Check coupons on your phone"), texto: t("Escaneas el QR del cliente en el local.", "Scan the customer's QR at your place."), href: "/perfil?como=negocio&tab=ofertas" },
        { titulo: t("Ver resultados", "See results"), texto: t("Cuántos vieron, guardaron y usaron tu oferta.", "How many people saw, saved and used your deal."), href: "/perfil?como=negocio" },
        { titulo: t("Mostrar tus videos", "Show your videos"), texto: t("Pega un video de TikTok, YouTube o Instagram.", "Paste a TikTok, YouTube or Instagram video."), href: "/perfil?como=negocio&tab=ofertas" },
      ],
      pasos: [t("Registra tu negocio gratis. El equipo lo revisa.", "Register your business for free. The team reviews it."), t("Elige cómo quieres atraer gente: Deal, Hot Spot o Featured Business.", "Choose how to bring people in: Deal, Hot Spot or Featured Business."), t("Recibe clientes y mira los resultados en tu perfil.", "Welcome customers and check the results in your profile.")],
      productos: { titulo: t("Elige cómo quieres atraer más gente", "Choose how to bring in more people"), nota: t("La ficha es gratis. Estos planes son mensuales.", "The listing is free. These plans are monthly."), lista: negocio(t) },
      panel: { precio: gratis, unidad: t("tu ficha", "your listing"), caption: t("Para empezar", "To get started"), filas: [["Deal", `${PLAN_PRICES.deal?.special}${t("/mes", "/mo")}`], ["Hot Spot", `${PLAN_PRICES.hot_spot?.special}${t("/mes", "/mo")} + ${PLAN_PRICES.hot_spot?.setup}`], ["Featured Business", `${PLAN_PRICES.business_pro?.special}${t("/mes", "/mo")}`]] },
      cta: { texto: t("Registrar mi negocio", "Register my business"), href: "/negocios/crear" },
      preguntas: [
        { q: t("¿Cuál plan me conviene?", "Which plan is right for me?"), a: t("Deal si quieres llenar las horas flojas con una oferta. Hot Spot si te buscan por algo concreto, como música en vivo. Featured Business si quieres que te vean primero en tu zona.", "Deal if you want to fill slower periods with an offer. Hot Spot if people look for something specific you have, like live music. Featured Business if you want to be seen first in your area.") },
        { q: t("¿Quién revisa lo que publico?", "Who reviews what I publish?"), a: t("Nuestro equipo revisa la ficha, las ofertas y los Hot Spots antes de mostrarlos.", "Our team reviews the listing, the deals and the Hot Spots before showing them.") },
        { q: t("¿Los clientes me escriben a mí?", "Do customers message me directly?"), a: t("Sí, directo a ti. El botón abre tu WhatsApp o tu teléfono.", "Yes, straight to you. The button opens your WhatsApp or your phone.") },
      ],
    },
    propietarios: {
      video: "propietario", tono: "green", foto: "/hero/casas-ladera.jpg",
      eyebrow: t("Para propietarios", "For property owners"),
      titulo: t("Vende o arrienda sabiendo cuánto pedir", "Sell or rent knowing what to ask"),
      lede: t("Publica gratis, compara tu precio con el del barrio y elige si quieres un agente.", "List for free, compare your price with the neighborhood and choose whether you want an agent."),
      resumen: t("Publica gratis y compara tu precio.", "List for free and compare your price."),
      quien: { titulo: t("Para quien tiene un inmueble y quiere moverlo", "For anyone with a property to sell or rent"), parrafos: [
        t("La primera duda siempre es el precio. Si pides mucho, nadie llama; si pides poco, pierdes dinero.", "The first question is always the price. Ask too much and nobody calls; ask too little and you lose money."),
        t("Te mostramos cuánto están pidiendo en tu barrio por inmuebles parecidos al tuyo. Lo puedes hacer por tu cuenta o con un agente de la zona.", "We show you what similar properties in your neighborhood are asking. You can do it on your own or with a local agent."),
      ] },
      puede: [
        { titulo: t("Estimar tu precio", "Estimate your price"), texto: t("Con precios publicados en tu barrio.", "Based on asking prices in your neighborhood."), href: "/vender" },
        { titulo: t("Publicar gratis", "List for free"), texto: t("Fotos, precio y descripción. El equipo lo revisa.", "Photos, price and description. The team reviews it."), href: "/publicar" },
        { titulo: t("Comparar tu precio con la zona", "Compare your price with the area"), texto: t("Sabes si estás por encima o por debajo.", "Know if you're above or below."), href: "/perfil?como=propietario&tab=inmuebles" },
        { titulo: t("Ver las visitas pedidas", "See requested visits"), texto: t("Quién atiende cada una y para cuándo es.", "Who handles each one and when it is."), href: "/perfil?como=propietario&tab=visitas" },
        { titulo: t("Pedir un agente", "Ask for an agent"), texto: t("Un agente de tu zona te pide permiso antes de representarte.", "A local agent asks your permission before representing you."), href: "/agentes" },
      ],
      pasos: [t("Mira cuánto se pide en tu barrio.", "See what your neighborhood is asking."), t("Publica tu inmueble gratis.", "List your property for free."), t("Sigue las visitas desde tu perfil, solo o con un agente.", "Follow the visits from your profile, alone or with an agent.")],
      productos: { titulo: t("Publicar es gratis. La ayuda es opcional", "Listing is free. Help is optional"), nota: t("No te cobramos por vender sin agente.", "We don't charge you for selling without an agent."), lista: [
        { nombre: t("Publicar tu inmueble", "List your property"), precio: gratis, texto: t("Sale en el mapa cuando el equipo lo aprueba.", "It appears on the map once the team approves it."), href: "/publicar", cta: t("Publicar gratis", "List for free") },
        { nombre: t("Conectarte con un agente", "Connect with an agent"), precio: gratis, texto: t("Conectarte no cuesta. Si vendes con un agente, la comisión habitual es 3% al cerrar: 2% para el agente y 1% para la plataforma.", "Connecting is free. If you sell with an agent, the usual commission is 3% at closing: 2% for the agent and 1% for the platform."), href: "/agentes", cta: t("Pedir un agente", "Ask for an agent") }] },
      panel: { precio: gratis, unidad: t("publicar tu inmueble", "to list your property"), caption: t("Para propietarios", "For owners"), filas: [[t("Estimación de precio", "Price estimate"), t("Incluida", "Included")], [t("Conectarte con un agente", "Connecting with an agent"), gratis]] },
      cta: { texto: t("Publicar mi inmueble", "List my property"), href: "/publicar" },
      preguntas: [
        { q: t("¿Cobran comisión si vendo solo?", "Do you charge a commission if I sell on my own?"), a: t("No. La comisión solo aplica si vendes con un agente, y se paga al cerrar.", "No. A commission only applies if you sell with an agent, and it's paid at closing.") },
        { q: t("¿De dónde sale el precio estimado?", "Where does the estimate come from?"), a: t("De precios publicados en tu barrio. Ojo: no es un avalúo ni un precio de venta final.", "From asking prices in your neighborhood. Keep in mind it isn't an appraisal or a final sale price.") },
        { q: t("¿Puedo destacar mi inmueble?", "Can I feature my property?"), a: t("Por ahora solo los agentes pueden destacar inmuebles. Pide uno y pregúntale.", "For now only agents can feature properties. Ask for one and check with them.") },
      ],
    },
    agentes: {
      video: "agente", tono: "green", foto: "/hero/centro-coltejer.jpg",
      eyebrow: t("Para agentes inmobiliarios", "For real estate agents"),
      titulo: t("¿Qué te hace diferente de los demás agentes?", "What makes you stand out from other agents?"),
      lede: t("Cualquiera puede decir que es agente. Aquí lo demuestras, y tu zona te ve primero.", "Anyone can say they're an agent. Here you prove it, and your zone sees you first."),
      resumen: t("Certifícate y sé visible en tu zona.", "Get certified and be visible in your zone."),
      quien: { titulo: t("Para profesionales que quieren que se note", "For professionals who want it to show"), parrafos: [
        t("Quien compra o vende no tiene cómo saber si la persona al otro lado es un profesional. Esa duda te cuesta clientes.", "Buyers and sellers can't tell whether the person on the other side is a professional. That doubt costs you clients."),
        t("Con la certificación de Medellín Social respondes esa pregunta: apruebas un examen y nuestro equipo revisa tu trayectoria. Pagar no basta para tener la insignia.", "Medellín Social certification answers that question: you pass an exam and our team reviews your track record. Payment alone doesn't earn the badge."),
      ] },
      puede: [
        { titulo: t("Tener tu perfil en el directorio", "Get a directory profile"), texto: t("Registrarte es gratis.", "Registration is free."), href: "/agentes/registro" },
        { titulo: t("Vincular tus inmuebles", "Link your listings"), texto: t("Verificamos que los representas.", "We verify that you represent them."), href: "/agentes/programa" },
        { titulo: t("Recibir contactos", "Receive contacts"), texto: t("En una bandeja, con WhatsApp a un toque.", "In one inbox, with WhatsApp one tap away."), href: "/realtor/dashboard" },
        { titulo: t("Enviar reportes al propietario", "Send reports to the owner"), texto: t("Le muestras cómo va su inmueble.", "Show how their property is doing."), href: "/realtor/dashboard" },
        { titulo: t("Mostrar números a tu cliente", "Show your client the numbers"), texto: t("Comparador de barrios y simulador de inversión.", "Neighborhood comparison and investment simulator."), href: "/simulador" },
      ],
      pasos: [t("Regístrate gratis y vincula tus inmuebles.", "Register for free and link your listings."), t("Certifícate para mostrar que eres un profesional.", "Get certified to show you're a professional."), t("Elige tu zona si quieres ser Agente Preferente.", "Choose your zone if you want to be a Preferred Realtor.")],
      productos: { titulo: t("Lo que te ayuda a destacar", "What helps you stand out"), nota: t("Cada uno se compra por separado. Preferente no exige certificación.", "Each one is bought separately. Preferred doesn't require certification."), lista: [
        { nombre: t("Certificación", "Certification"), precio: usd(PRECIOS_USD.cert_cuota), unidad: t(` una vez + ${usd(PRECIOS_USD.cert_mensual)}/mes`, ` once + ${usd(PRECIOS_USD.cert_mensual)}/mo`), texto: t("Examen y revisión de trayectoria. La insignia sale cuando todo está aprobado.", "Exam and track-record review. You get the badge once everything is approved."), href: "/agentes/certificacion", cta: t("Certificarme", "Get certified") },
        { nombre: t("Agente Preferente", "Preferred Realtor"), precio: t("Según tu zona", "Depends on your zone"), unidad: t(" · mensual + activación", " · monthly + activation"), texto: t("Sales arriba en tu barrio o comuna. Máximo 2 por barrio y 4 por comuna.", "Appear at the top of your neighborhood or commune. At most 2 per neighborhood and 4 per commune."), href: "/planes/featured-realtor", cta: t("Ver precio de mi zona", "See my zone's price") },
        { nombre: t("Inmueble destacado", "Featured listing"), precio: t(`Desde ${usd(PRECIOS_USD.destacado_desde)}`, `From ${usd(PRECIOS_USD.destacado_desde)}`), unidad: t("/mes", "/mo"), texto: t("Un inmueble tuyo sale primero en el barrio, la comuna o la sección.", "One of your listings shows first in the neighborhood, commune or section."), href: "/realtor/dashboard", cta: t("Destacar un inmueble", "Feature a listing") }] },
      panel: { precio: gratis, unidad: t("registrarte", "to register"), caption: t("Para empezar", "To get started"), filas: [[t("Certificación", "Certification"), `${usd(PRECIOS_USD.cert_cuota)} + ${usd(PRECIOS_USD.cert_mensual)}${t("/mes", "/mo")}`], [t("Agente Preferente", "Preferred Realtor"), t("Según la zona", "By zone")], [t("Inmueble destacado", "Featured listing"), t(`Desde ${usd(PRECIOS_USD.destacado_desde)}`, `From ${usd(PRECIOS_USD.destacado_desde)}`)]] },
      cta: { texto: t("Registrarme como agente", "Register as an agent"), href: "/agentes/registro" },
      preguntas: [
        { q: t("¿Certificado y Preferente son lo mismo?", "Are Certified and Preferred the same?"), a: t("No. Certificado dice que revisamos tu trabajo. Preferente es un lugar pagado en tu zona. Puedes tener uno, el otro o los dos.", "No. Certified means we reviewed your work. Preferred is a paid spot in your zone. You can have either or both.") },
        { q: t("Si pago la certificación, ¿ya tengo la insignia?", "If I pay for certification, do I get the badge?"), a: t("No. Debes aprobar el examen y la revisión.", "No. You must pass the exam and the review.") },
        { q: t("¿Qué pasa si mi zona está llena?", "What if my zone is full?"), a: t("No se cobra. Escríbenos por WhatsApp y te avisamos apenas se abra un cupo.", "Nothing is charged. Message us on WhatsApp and we'll tell you as soon as a spot opens.") },
      ],
    },
    embajadores: {
      video: "embajador", tono: "ink", foto: "/hero/calle-medellin.jpg",
      eyebrow: t("Para líderes de barrio", "For neighborhood leaders"),
      titulo: t("Sé la persona que conecta tu barrio", "Be the person who connects your neighborhood"),
      lede: t("Cuenta lo que pasa, presenta negocios locales y gana comisión por los que se unan contigo.", "Share what's happening, introduce local businesses and earn commission on the ones who join through you."),
      resumen: t("Representa tu barrio y gana comisión.", "Represent your neighborhood and earn commission."),
      quien: { titulo: t("¿Qué es un Embajador de Barrio?", "What is a Neighborhood Ambassador?"), parrafos: [
        t("Es la cara de Medellín Social en su barrio. Conoce a los dueños de los negocios, sabe qué se viene el fin de semana y le encanta contárselo a los vecinos.", "They're the face of Medellín Social in their neighborhood. They know the business owners, know what's coming this weekend and love telling the neighbors about it."),
        t("Hay un solo embajador por barrio. No es un empleo con sueldo: ganas comisión por los negocios que se unen.", "There's only one ambassador per neighborhood. It isn't a salaried job: you earn commission on the businesses that join."),
      ] },
      puede: [
        { titulo: t("Publicar historias del barrio", "Publish neighborhood stories"), texto: t("El equipo las revisa y salen con tu trabajo.", "The team reviews them and publishes your work."), href: "/embajador#que-haras" },
        { titulo: t("Mostrar tus videos", "Show your videos"), texto: t("Pega un reel y sale en la página del barrio.", "Paste a reel and it shows on the neighborhood page."), href: "/embajador#herramientas" },
        { titulo: t("Saber a qué negocio visitar", "Know which business to visit"), texto: t("Una lista de tu barrio, con seguimiento.", "A list for your neighborhood, with follow-up."), href: "/embajador#herramientas" },
        { titulo: t("Invitar con tu enlace y QR", "Invite with your link and QR"), texto: t("Cada negocio que entra queda a tu nombre.", "Every business that joins is credited to you."), href: "/embajador#herramientas" },
        { titulo: t("Ver tus comisiones", "See your commissions"), texto: t("Todo en tu panel.", "All in your dashboard."), href: "/embajador#que-obtienes" },
      ],
      pasos: [t("Envía tu solicitud. No cuesta nada.", "Send your application. It costs nothing."), t("Te respondemos en máximo 2 días hábiles.", "We answer within 2 business days."), t("Recibe tu panel y arranca con los negocios que ya conoces.", "Get your dashboard and start with the businesses you already know.")],
      productos: { titulo: t("Lo que puedes ofrecer en tu barrio", "What you can offer in your neighborhood"), nota: t("Unirte no cuesta. Estos son los planes que presentas a los negocios. Comisión por tus clientes directos: 50% del primer mes y 10% mensual por 24 meses; luego 7,5%.", "Joining is free. These are the plans you introduce to businesses. Commission on your direct clients: 50% of the first month and 10% monthly for 24 months, then 7.5%."), lista: venden },
      panel: { precio: gratis, unidad: t("unirte", "to join"), caption: t("Embajador de Barrio", "Neighborhood Ambassador"), filas: [[t("Primer mes, cliente directo", "First month, direct client"), "50%"], [t("Cada mes, por 24 meses", "Each month, for 24 months"), "10%"], [t("Otros negocios del barrio", "Other neighborhood businesses"), "5%"]] },
      cta: { texto: t("Enviar mi solicitud", "Send my application"), href: "/embajador#aplicar" },
      preguntas: [
        { q: t("¿Tengo que pagar algo?", "Do I have to pay anything?"), a: t("No.", "No.") },
        { q: t("¿Hay sueldo?", "Is there a salary?"), a: t("No. Es 100% por comisión, así que depende de los negocios que se unan y sigan pagando.", "No. It's 100% commission, so it depends on the businesses that join and keep paying.") },
        { q: t("¿Y si mi barrio ya tiene embajador?", "What if my neighborhood already has an ambassador?"), a: t("Puedes ser afiliado: vendes en cualquier barrio.", "You can be an affiliate: you sell in any neighborhood.") },
      ],
    },
    afiliados: {
      video: "afiliado", tono: "ink", foto: "/hero/festival-aire-libre.jpg",
      eyebrow: t("Para quien sabe recomendar", "For people who like to recommend"),
      titulo: t("Recomienda negocios y gana comisión", "Recommend businesses and earn commission"),
      lede: t("Comparte tu enlace. Cuando un negocio se une y paga, ganas ese mes y los siguientes.", "Share your link. When a business joins and pays, you earn that month and the ones after."),
      resumen: t("Comparte tu enlace y gana comisión.", "Share your link and earn commission."),
      quien: { titulo: t("¿Qué es un afiliado?", "What is an affiliate?"), parrafos: [
        t("Es alguien que le cuenta de Medellín Social a negocios que conoce: clientes, amigos o seguidores. Trabaja en cualquier barrio y a su ritmo.", "Someone who tells businesses they know about Medellín Social: clients, friends or followers. They work in any neighborhood, at their own pace."),
        t("A diferencia del embajador, no representa un barrio ni publica historias. Solo recomienda, y no hay cuota mínima.", "Unlike an ambassador, they don't represent a neighborhood or publish stories. They just recommend, and there's no minimum quota."),
      ] },
      puede: [
        { titulo: t("Tener tu enlace y tu QR", "Get your link and QR"), texto: t("Quien se une por ahí queda a tu nombre.", "Anyone who joins through it is credited to you."), href: "/afiliado#kit" },
        { titulo: t("Separar tus canales", "Separate your channels"), texto: t("Un enlace para Instagram y otro para WhatsApp: sabes cuál funciona.", "One link for Instagram and another for WhatsApp: see which one works."), href: "/afiliado#kit" },
        { titulo: t("Usar mensajes listos", "Use ready-made messages"), texto: t("Los copias y los mandas.", "Copy them and send them."), href: "/afiliado#kit" },
        { titulo: t("Ver tus comisiones", "See your commissions"), texto: t("Clientes y pagos en tu panel.", "Clients and payments in your dashboard."), href: "/afiliado#compensacion" },
      ],
      pasos: [t("Envía tu solicitud. No cuesta nada.", "Send your application. It costs nothing."), t("Te respondemos en máximo 2 días hábiles.", "We answer within 2 business days."), t("Comparte tu enlace con negocios que conozcas.", "Share your link with businesses you know.")],
      productos: { titulo: t("Lo que recomiendas", "What you recommend"), nota: t("Ganas el 50% del primer pago y el 10% cada mes mientras el negocio siga pagando.", "You earn 50% of the first payment and 10% each month while the business keeps paying."), lista: venden },
      panel: { precio: gratis, unidad: t("unirte", "to join"), caption: t("Programa de Afiliados", "Affiliate Program"), filas: [[t("Primer pago", "First payment"), "50%"], [t("Cada mes que siga pagando", "Each month they keep paying"), "10%"], [t("Cuota mínima", "Minimum quota"), t("Ninguna", "None")]] },
      cta: { texto: t("Enviar mi solicitud", "Send my application"), href: "/afiliado#aplicar" },
      preguntas: [
        { q: t("¿Cuánto voy a ganar?", "How much will I earn?"), a: t("Depende de cuántos negocios se unan por tu enlace y cuánto tiempo sigan. No prometemos una cifra.", "It depends on how many businesses join through your link and how long they stay. We don't promise a figure.") },
        { q: t("¿Afiliado o embajador?", "Affiliate or ambassador?"), a: t("Afiliado si quieres recomendar en cualquier parte. Embajador si quieres representar tu barrio y contar lo que pasa.", "Affiliate if you want to recommend anywhere. Ambassador if you want to represent your neighborhood and share what's happening.") },
      ],
    },
  };
}
