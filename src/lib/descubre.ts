import { whatsappNegocio } from "@/lib/whatsapp";
// Descubre: la cara para consumidores y visitantes. Lógica pura y tipos; sin React.
// GRUPOS debe coincidir con GRUPOS_DESCUBRE en api/utils/negocios.py ("hogar" solo sale para quien vive aquí).
export type Modo = "visita" | "residente";
export type GrupoId = "comer" | "cafes_bares" | "bienestar" | "salud" | "practico" | "hogar";

export const GRUPOS: { id: GrupoId; es: string; en: string; categorias: string[] }[] = [
  { id: "comer", es: "Comer", en: "Eat", categorias: ["brunch", "almuerzo", "cena", "comida_rapida", "panaderia", "asiatica"] },
  { id: "cafes_bares", es: "Cafés y bares", en: "Cafés and bars", categorias: ["cafes", "bares"] },
  { id: "bienestar", es: "Bienestar", en: "Wellness", categorias: ["masajes_spa", "peluquerias", "estetica", "gimnasios", "yoga"] },
  { id: "salud", es: "Salud", en: "Health", categorias: ["medicos", "dentistas", "dermatologia", "fisioterapia"] },
  { id: "practico", es: "Práctico", en: "Practical", categorias: ["bancos", "mascotas", "parqueaderos", "segunda_mano"] },
  { id: "hogar", es: "Servicios del hogar", en: "Home services", categorias: ["plomeria", "electricistas", "cerrajeria", "mudanzas", "remodelaciones", "jardineria", "otro"] },
];
const DE_CONSUMO = new Set(GRUPOS.filter((g) => g.id !== "hogar").flatMap((g) => g.categorias));
/** ¿Este negocio se anuncia en Descubre? Si no, va en el directorio para propietarios. */
export const esDeConsumo = (categoria?: string | null) => !!categoria && DE_CONSUMO.has(categoria);

export type NegocioD = {
  id: number; nombre: string; descripcion: string | null; categoria: string | null; barrio: string | null; direccion: string | null;
  foto_url: string | null; telefono: string | null; whatsapp: string | null; instagram: string | null; website: string | null;
  precio_rango: string | null; lat: number | null; lon: number | null; ubicacion_aprox: boolean; ofertas: number; patrocinado: boolean;
};
export type OfertaD = {
  id: number; tienda_id: number; negocio: string; tipo: string; descripcion: string; condiciones: string | null; categoria: string | null;
  barrio: string | null; foto_url: string | null; fecha_fin: string | null; tiene_codigo: boolean; patrocinado: boolean;
  lat: number | null; lon: number | null; ubicacion_aprox: boolean;
};
export type Horario = { periods?: { open: { day: number; hour: number; minute?: number }; close?: { day: number; hour: number; minute?: number } }[] } | null;
export type PaginaNegocio = NegocioD & { barrio_id: number | null; horario: Horario; lista_ofertas: OfertaD[]; cerca: NegocioD[] };
export type Reel = {
  id: number; plataforma: "tiktok" | "youtube" | "instagram"; video_id: string; titulo: string; barrio_id: number | null; barrio: string | null;
  tienda_id: number | null; negocio: string | null; embajador: string | null;
};
export type Seguido = { tipo: "barrio" | "negocio"; id: number; nombre: string };
export type Punto = { lat: number; lon: number };
export type EventoD = {
  id: number; titulo: string; foto_url: string | null; url_externo: string | null; fecha_inicio: string; fecha_fin?: string | null;
  gratuito: boolean; precio?: number; barrio_nombre: string | null;
};
export type TipoGuardado = "negocio" | "evento" | "oferta";
export type Guardado = { id: number; fecha_plan: string | null; usado_at: string | null } & (
  | { tipo: "negocio"; datos: NegocioD }
  | { tipo: "evento"; datos: { id: number; titulo: string; foto_url: string | null; fecha_inicio: string; url_externo: string | null; gratuito: boolean; barrio: string | null } }
  | { tipo: "oferta"; datos: OfertaD & { vigente: boolean; codigo: string | null; cupon: string | null; validado_at: string | null } }
);
export type Preferencias = { modo: Modo; viaje_desde: string | null; viaje_hasta: string | null };

/** Hoy en Medellín (AAAA-MM-DD), sin importar la zona del dispositivo: un turista puede venir de lejos. */
export const hoyBogota = (ahora = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(ahora);

export function sumarDias(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Días que se consultan: las fechas del viaje si siguen vigentes; si no, los próximos 14 días. */
export function rango(modo: Modo, desde: string | null, hasta: string | null, hoy: string): { desde: string; hasta: string } {
  if (modo !== "visita" || !desde || (hasta ?? desde) < hoy) return { desde: hoy, hasta: sumarDias(hoy, 14) };
  const ini = desde < hoy ? hoy : desde;
  const fin = hasta && hasta >= ini ? hasta : sumarDias(ini, 7);
  return { desde: ini, hasta: fin };
}

/** Agrupa por día (AAAA-MM-DD), en orden, dejando fuera lo que cae después del rango. */
export function porDia<T extends { fecha_inicio: string }>(eventos: T[], hasta: string): [string, T[]][] {
  const m = new Map<string, T[]>();
  for (const e of [...eventos].sort((a, b) => a.fecha_inicio.localeCompare(b.fecha_inicio))) {
    const d = e.fecha_inicio.slice(0, 10);
    if (d <= hasta) m.set(d, [...(m.get(d) ?? []), e]);
  }
  return [...m.entries()];
}

/** Chat de WhatsApp con el negocio, con el saludo ya escrito. */
export const enlaceWhatsapp = (n: Pick<NegocioD, "whatsapp"> & { telefono?: string | null }) =>
  whatsappNegocio(n, "Hola, los vi en Medellín Social y quiero más información.");

/** Metros en línea recta entre dos puntos. */
export function metros(a: Punto, b: Punto): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(h));
}

/** «350 m» o «2,1 km». null si no hay punto o si el punto es solo el centro del barrio: no se inventa una distancia. */
export function distancia(yo: Punto | null, n: { lat: number | null; lon: number | null; ubicacion_aprox: boolean }, lang: string): string | null {
  if (!yo || n.lat == null || n.lon == null || n.ubicacion_aprox) return null;
  const m = metros(yo, { lat: n.lat, lon: n.lon });
  return m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toLocaleString(lang === "en" ? "en-US" : "es-CO", { maximumFractionDigits: 1 })} km`;
}

/** ¿Abierto ahora, en hora de Medellín? null si el negocio no publicó horario. */
export function abiertoAhora(h: Horario, ahora = new Date()): boolean | null {
  if (!h?.periods?.length) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Bogota", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(ahora).map((x) => [x.type, x.value]));
  const SEMANA = 7 * 1440;
  const min = (d: { day: number; hour: number; minute?: number }) => d.day * 1440 + d.hour * 60 + (d.minute ?? 0);
  const yo = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday) * 1440 + Number(p.hour) * 60 + Number(p.minute);
  return h.periods.some((x) => {
    if (!x.close) return true; // 24 horas
    const ini = min(x.open);
    let fin = min(x.close);
    if (fin <= ini) fin += SEMANA; // cruza el sábado a la medianoche
    return (yo >= ini && yo < fin) || (yo + SEMANA >= ini && yo + SEMANA < fin);
  });
}

/** Archivo de calendario con lo que tiene día. Todo el día si no hay hora. */
export function calendario(items: { id: string; titulo: string; dia: string; hora?: string | null; lugar?: string | null; url?: string | null }[]): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/([,;])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const junto = (d: string) => d.replace(/-/g, "");
  const sello = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const eventos = items.flatMap((i) => [
    "BEGIN:VEVENT", `UID:${i.id}@medellinsocial.com`, `DTSTAMP:${sello}`,
    ...(i.hora ? [`DTSTART;TZID=America/Bogota:${junto(i.dia)}T${i.hora.replace(":", "")}00`, "DURATION:PT2H"]
      : [`DTSTART;VALUE=DATE:${junto(i.dia)}`, `DTEND;VALUE=DATE:${junto(sumarDias(i.dia, 1))}`]),
    `SUMMARY:${esc(i.titulo)}`, ...(i.lugar ? [`LOCATION:${esc(i.lugar)}`] : []), ...(i.url ? [`URL:${i.url}`] : []), "END:VEVENT",
  ]);
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Medellin Social//Mi plan//ES",
    "BEGIN:VTIMEZONE", "TZID:America/Bogota", "BEGIN:STANDARD", "DTSTART:19700101T000000", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0500", "TZNAME:-05", "END:STANDARD", "END:VTIMEZONE",
    ...eventos, "END:VCALENDAR", ""].join("\r\n");
}

/** Reproductor en silencio y en bucle. Instagram no permite reproducción automática: muestra su portada. */
export function urlReel(r: Pick<Reel, "plataforma" | "video_id">): string {
  const id = encodeURIComponent(r.video_id);
  if (r.plataforma === "tiktok") return `https://www.tiktok.com/player/v1/${id}?autoplay=1&muted=1&loop=1&music_info=0&description=0&rel=0`;
  if (r.plataforma === "youtube") return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&mute=1&loop=1&playlist=${id}&playsinline=1&rel=0`;
  return `https://www.instagram.com/reel/${id}/embed/`;
}
