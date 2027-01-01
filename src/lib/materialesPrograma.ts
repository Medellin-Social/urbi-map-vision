// Textos que embajadores y afiliados comparten con su enlace. Se editan aquí; no prometen cifras ni resultados.
type Bi = { es: string; en: string };

export const MENSAJES: { id: string; para: Bi; texto: Bi }[] = [
  { id: "negocio", para: { es: "Para un negocio", en: "For a business" }, texto: {
    es: "Hola, ¿qué más? En Medellín Social puedes registrar tu negocio gratis y publicar ofertas para vecinos y visitantes. Regístrate aquí:",
    en: "Hi. On Medellín Social you can list your business for free and publish deals for neighbors and visitors. Sign up here:" } },
  { id: "agente", para: { es: "Para un agente inmobiliario", en: "For a real estate agent" }, texto: {
    es: "Hola, ¿cómo va todo? Medellín Social muestra inmuebles por barrio y tiene un perfil para agentes. Crea el tuyo aquí:",
    en: "Hi. Medellín Social shows homes by neighborhood and has a profile for agents. Create yours here:" } },
  { id: "propietario", para: { es: "Para quien vende o arrienda", en: "For someone selling or renting out" }, texto: {
    es: "Hola, ¿qué más? Si vas a vender o arrendar, puedes publicar tu inmueble en Medellín Social desde aquí:",
    en: "Hi. Selling or renting out your home? You can list it on Medellín Social here:" } },
  { id: "vecino", para: { es: "Para un vecino o visitante", en: "For a neighbor or visitor" }, texto: {
    es: "Hola, ¿qué más? En Medellín Social encuentras eventos, lugares y ofertas por barrio. Crea tu cuenta gratis:",
    en: "Hi. On Medellín Social you'll find events, places and deals by neighborhood. Create your free account:" } },
];

export const PAGINAS: { href: string; titulo: Bi; texto: Bi }[] = [
  { href: "/negocios/unirse#planes", titulo: { es: "Planes para negocios", en: "Business plans" }, texto: { es: "Precios vigentes y qué incluye cada uno.", en: "Current prices and what each one includes." } },
  { href: "/planes", titulo: { es: "Planes para agentes", en: "Agent plans" }, texto: { es: "Precios vigentes por zona.", en: "Current prices by area." } },
  { href: "/descubre", titulo: { es: "Descubre", en: "Discover" }, texto: { es: "Dónde ven las ofertas vecinos y visitantes.", en: "Where neighbors and visitors see deals." } },
];
