import { apiFetch, authHeaders, authCredentials } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import type { ApiBarrio } from "@/lib/adapters";
import type { AccesoInmueble, FichaInmuebleData } from "@/components/FichaInmueble";

// ── Enums — aligned with backend models (realtors.py / listing.py) ─────────────

export type EstadoListing  = "borrador" | "en_revision" | "publicado" | "rechazado" | "pausado" | "cerrado";
export type TipoInmueble   = "apartamento" | "casa" | "local" | "oficina" | "lote" | "finca";
export type Operacion      = "venta" | "arriendo";
export type EstadoAgent    = "pendiente" | "activo" | "rechazado" | "inactivo";
export type EstadoIntake   = "asignado" | "en_verificacion" | "aceptado";
export type ZonaNivel      = "barrio" | "comuna" | "municipio";

// ── Domain types ───────────────────────────────────────────────────────────────

export type ZonaPatrocinada = {
  codigo: string;
  nombre: string;
  nivel: ZonaNivel;
  tier: string | null;
};

export type PerfilAgente = {
  id: string;
  nombre: string;
  avatar?: string;
  bio?: string | null;
  slug?: string | null;
  titulo?: string | null;
  anios_experiencia?: number | null;
  idiomas?: string[];
  especialidades?: string[];
  estado: EstadoAgent;
  zonas_patrocinadas: ZonaPatrocinada[];
};

export type PerfilAgenteEdit = {
  bio: string; titulo: string; anios_experiencia: number | null; idiomas: string[]; especialidades: string[];
};

export type DueDiligence = {
  documentos_completos: boolean;
  faltantes: string[];
};

// Mínimos del listing borrador que el dashboard necesita para evaluar completitud
export type ListingDraft = {
  id: string;
  tipo_inmueble: TipoInmueble | null;
  operacion: Operacion | null;
  precio: number | null;
  municipio: string | null;
  barrio: string | null;
  geom_set: boolean;
  area_m2: number | null;
  titulo: string | null;
  habitaciones: number | null;
  banos: number | null;
  fotos_portada: number; // count of ListingMedia with es_portada=true
  estado?: EstadoListing | null; // estado del listing: ya publicado ⇒ no re-publicar
};

export type ItemAsignado = {
  id: string; // intake.id
  estado: EstadoIntake;
  tipo_inmueble: TipoInmueble;
  operacion: Operacion;
  precio_esperado: number;
  barrio: string;
  municipio: string;
  owner_nombre: string;
  /** Teléfono del propietario — se revela al tomar/aceptar (para contactarlo antes de publicar). */
  owner_telefono?: string | null;
  comision_pct: number | null;   // % que el owner ofrece al realtor que cierre
  declarado: {
    area_m2: number | null;
    habitaciones: number | null;
    banos: number | null;
    tiene_escritura: boolean | null;
    al_dia_predial: boolean | null;
    al_dia_administracion: boolean | null;
    tiene_hipoteca: boolean | null;
  };
  due_diligence: DueDiligence;
  listing?: ListingDraft | null; // borrador asociado (existe tras aceptar)
  created_at: string;
};

export type ItemPool = {
  id: string;
  tipo_inmueble: TipoInmueble;
  operacion: Operacion;
  precio_esperado: number;
  barrio: string;
  municipio: string;
  comision_pct: number | null;   // % ofrecido al realtor que cierre
  created_at: string;
};

// Pool abierto (api/services/pool_abierto.py): el propietario pidió realtor y les aparece
// a todos los de la zona; se lo queda UNO. El contacto del dueño viene null hasta tocar
// "Contactar"; dirección exacta y acceso, hasta que el inmueble es suyo.
export type ItemAbierto = FichaInmuebleData & {
  id: string; // intake.id
  listing_id: string;
  listing_estado: EstadoListing;
  verificado: boolean;
  map_id: number;
  tipo_inmueble: TipoInmueble;
  operacion: Operacion;
  precio: number | null;
  barrio: string;
  municipio: string;
  comision_pct: number | null;
  mi_estado: "contactando" | "descartado" | "mio" | "tomado" | null; // tomado = lo lleva otro
  n_otros: number; // otros realtors que también lo están contactando
  documentos_completos: boolean;
  created_at: string;
};
export type PermisoAbierto = { permiso_propietario: boolean; datos_correctos: boolean };

export type MiListing = {
  id: string;
  titulo: string;
  tipo_inmueble: TipoInmueble;
  operacion: Operacion;
  precio: number;
  barrio: string;
  estado: EstadoListing;
  /** Por qué se cerró: 'vendida' (→ Cerrados/perfil) | 'bajada' (→ Dados de baja) | null. */
  motivo_cierre?: "vendida" | "bajada" | null;
  updated_at: string;
  // id numérico del mapa (md5 del id) → link /map?listing=<map_id>. Solo publicados
  // están en el mapa; opcional porque los mocks no lo traen.
  map_id?: number | null;
  // Destacado vigente (pagado o crédito gratis): etiqueta de la tarjeta.
  destacado?: boolean;
  destacado_nivel?: "barrio" | "comuna" | "seccion" | null;
  destacado_hasta?: string | null;  // YYYY-MM-DD
  vistas_total: number;    // aperturas de detalle (event_type='listing_view')
  vistas_30d: number;
  favoritos: number;       // veces guardado como favorito (raw.favoritos_listings)
  // es_propio: creado por el agente vs asignado de un lead (owner). Solo badge.
  es_propio: boolean;
  // intake de origen (si vino de un lead): abre la verificación de documentos (DD)
  // desde el editor en "Mis listings". null para listings propios (/publicar).
  intake_id?: string | null;
  cover_url: string | null;
  // Ficha completa — pre-llena el editor (editar todo, no solo unas cosas).
  descripcion: string | null;
  area_m2: number | null;
  habitaciones: number | null;
  banos: number | null;
  parqueaderos: number | null;
  estrato: number | null;
  antiguedad_anios: number | null;
  direccion_aprox: string | null;
  nombre_edificio: string | null;
  administracion: number | null;
  amenidades: string[];
  area_lote_m2: number | null;
  amoblado: boolean | null;
  mascotas: boolean | null;
  permite_airbnb: boolean | null;
  tour_url: string | null;
  video_url: string | null;
  // Llaves del registro — prellenan el modal de cierre (reportar venta).
  matricula_inmobiliaria: string | null;
  cedula_catastral: string | null;
  // Ficha rica (año, área privada, estado, piso, orientación, vista, niveles, closets…).
  caracteristicas: Record<string, unknown>;
  lat: number | null;
  lon: number | null;
};

// Inteligencia de barrio del realtor = mismo shape que el panel público de
// barrios (GET /barrios/:id) — sin gates FREE/PAGO, el agente ve todo.
export type InteligenciaBarrio = ApiBarrio;

export type RoiZona = {
  zona_codigo: string;
  zona_nombre: string;
  nivel: ZonaNivel;
  tier: string | null;
  precio_mensual: number;
  intakes_mes: number;
  tomados_mes: number;
  publicados_total: number;
  cerrados_total: number;
  costo_por_intake: number | null;
  vistas_30d: number;
};

export type Desempeno = {
  asignados_90d: number;
  aceptados_90d: number;
  tasa_aceptacion: number | null;       // 0–1
  mediana_horas_aceptar: number | null;
  vistas_30d: number;
  vistas_total: number;
  visitas_realizadas_90d: number;
  visitas_no_show_90d: number;
  show_rate: number | null;             // 0–1
  ofertas_90d: number;
  interesados_90d: number;
  // Diente del SLA (Zillow paso 3): grado de servicio por velocidad de respuesta.
  calificacion_servicio: {
    grado: string;                      // 'A' | 'B' | 'C' | 'D' | '—'
    nota: string;
    mediana_horas_respuesta: number | null;
    ranking: { posicion: number; total: number } | null;
  };
  // Standing (incentivo): puntaje compuesto + ranking. Degrada honesto: null si
  // no hay actividad suficiente (no inventa un puesto sobre ceros).
  standing: {
    puntaje: number | null;             // 0–100
    cierres_reportados_12m: number;
    ranking: { posicion: number; total: number } | null;
    nota: string;
  };
  zonas: RoiZona[];
};

// Comparables de cierre (reciprocidad: solo quien reporta cierres los ve).
export type Comparable = {
  precio: number | null;
  precio_m2: number | null;
  moneda: string;
  fecha: string;
  area_m2: number | null;
  barrio: string | null;
  tipo_inmueble: string;
  operacion: string;
  verificado: boolean;
};

export type ComparablesResponse = {
  acceso: boolean;
  cierres_reportados: number;
  cierres_necesarios?: number;
  motivo?: string;
  verificados?: number;        // comparables cruzados con registro (SNR)
  autoreportados?: number;     // autoreportados sin verificar
  comparables: Comparable[];
};

export type CerrarListingInput = {
  precio_cierre: number;
  matricula_inmobiliaria: string;       // obligatoria en el backend
  fecha_cierre?: string;                // ISO date; default hoy
  cedula_catastral?: string;
};

// Límites del cierre — espejo de CerrarListingRequest en api/routers/realtor.py.
// El backend rechaza (422) lo que no cumpla; validamos antes para avisar en línea.
export const CIERRE_LIMITES = {
  precioMax: 1e13,
  matriculaMax: 30,
  catastralMax: 40,
  llavePattern: /^[0-9A-Za-z\s-]+$/,   // letras, números, espacios y guiones
} as const;

type CierreCampos = {
  precio_cierre: number;
  matricula_inmobiliaria?: string | null;
  cedula_catastral?: string | null;
  fecha_cierre?: string | null;        // YYYY-MM-DD
};

/** Valida el reporte de cierre contra las reglas del backend. Devuelve
 *  { campo: mensaje } vacío si todo OK. `hoy` (YYYY-MM-DD) se inyecta para testear. */
export function validarCierre(v: CierreCampos, hoy: string): Record<string, string> {
  const e: Record<string, string> = {};
  const { precioMax, matriculaMax, catastralMax, llavePattern } = CIERRE_LIMITES;

  if (!(v.precio_cierre > 0)) e.precio = "Ingresa un precio de cierre válido.";
  else if (!Number.isFinite(v.precio_cierre) || v.precio_cierre > precioMax) e.precio = "El precio es demasiado alto.";

  const mat = (v.matricula_inmobiliaria ?? "").trim();
  if (!mat) e.matricula = "La matrícula es obligatoria.";
  else if (mat.length > matriculaMax) e.matricula = `Máximo ${matriculaMax} caracteres.`;
  else if (!llavePattern.test(mat)) e.matricula = "Solo letras, números, espacios y guiones.";

  const cat = (v.cedula_catastral ?? "").trim();
  if (cat) {
    if (cat.length > catastralMax) e.catastral = `Máximo ${catastralMax} caracteres.`;
    else if (!llavePattern.test(cat)) e.catastral = "Solo letras, números, espacios y guiones.";
  }

  const f = (v.fecha_cierre ?? "").trim();
  if (f && f > hoy) e.fecha = "La fecha no puede ser futura.";

  return e;
}

// Límites del PATCH de ficha — espejo de ListingPatchRequest en realtor.py (hardening
// upstream). maxLength en los inputs cubre los de texto; aquí validamos los numéricos
// (gt=0 / topes) que el input no puede expresar, para no mandar un 422 silencioso.
export const FICHA_LIMITES = {
  tituloMax: 200, descripcionMax: 5000, direccionMax: 200, edificioMax: 200, urlMax: 500,
  precioMax: 1e13, areaMax: 1e6, adminMax: 1e10, antiguedadMax: 300,
} as const;

/** Valida el patch de ficha que se va a enviar (solo las llaves presentes).
 *  Devuelve { campo: mensaje } vacío si todo OK. Las chips ya acotan hab/baños/
 *  parq/estrato; aquí el foco son área (gt=0) y los topes numéricos. */
export function validarFicha(c: Partial<ListingPatch>): Record<string, string> {
  const e: Record<string, string> = {};
  const L = FICHA_LIMITES;
  const n = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

  if (n(c.precio) && (c.precio <= 0 || c.precio > L.precioMax)) e.precio = "Precio fuera de rango.";
  if (n(c.area_m2) && (c.area_m2 <= 0 || c.area_m2 > L.areaMax)) e.area_m2 = "El área debe ser mayor a 0 (déjala vacía si no aplica).";
  if (n(c.area_lote_m2) && (c.area_lote_m2 <= 0 || c.area_lote_m2 > L.areaMax)) e.area_lote_m2 = "El área de lote debe ser mayor a 0 (déjala vacía si no aplica).";
  if (n(c.administracion) && (c.administracion < 0 || c.administracion > L.adminMax)) e.administracion = "Administración fuera de rango.";
  if (n(c.antiguedad_anios) && (c.antiguedad_anios < 0 || c.antiguedad_anios > L.antiguedadMax)) e.antiguedad_anios = "Antigüedad fuera de rango (de 0 a 300).";
  if (n(c.habitaciones) && (c.habitaciones < 0 || c.habitaciones > 100)) e.habitaciones = "Habitaciones fuera de rango.";
  if (n(c.banos) && (c.banos < 0 || c.banos > 100)) e.banos = "Baños fuera de rango.";
  if (n(c.parqueaderos) && (c.parqueaderos < 0 || c.parqueaderos > 100)) e.parqueaderos = "Parqueaderos fuera de rango.";
  if (n(c.estrato) && (c.estrato < 0 || c.estrato > 6)) e.estrato = "Estrato inválido.";

  return e;
}

export type EstadoVisita = "pendiente" | "confirmada" | "realizada" | "cancelada" | "no_asistio";
export type ResultadoVisita = "interesado" | "oferta" | "descartado";

// Visita que el realtor registra a mano (la agendó por fuera del mapa).
export type CrearVisitaManualInput = {
  listing_id: string;
  nombre: string;
  telefono?: string;
  fecha_visita?: string;              // ISO 8601
  estado: "confirmada" | "realizada";
  resultado?: ResultadoVisita;
  nota?: string;
};

// Calificación del lead (Zillow paso 2) — todos opcionales.
export type IntencionLead   = "vivir" | "invertir";
export type PresupuestoLead = "<200M" | "200-500M" | "500-1000M" | ">1000M";
export type PlazoLead       = "ya" | "1-3m" | "3-6m" | "explorando";
export type CreditoLead     = "contado" | "aprobado" | "en_tramite" | "no";

export type VisitaSolicitud = {
  id: string;
  listing_url: string;
  listing_titulo: string;
  nombre: string;
  telefono: string | null;
  email: string | null;
  fecha_visita: string | null;
  mensaje: string | null;
  estado: EstadoVisita;
  resultado: ResultadoVisita | null;
  nota_realtor: string | null;   // nota libre del realtor sobre la visita (#4)
  origen: "mapa" | "manual";     // 'manual' = la registró el realtor a mano (#2)
  // Ficha del inmueble — para saber cuál es y a dónde ir.
  barrio: string | null;
  direccion: string | null;
  precio: number | null;
  tipo_inmueble: string | null;
  operacion: string | null;
  area_m2: number | null;
  habitaciones: number | null;
  banos: number | null;
  cover_url: string | null;
  acceso?: AccesoInmueble | null; // llaves/contacto; solo si la visita es tuya
  created_at: string;
  es_pro: boolean;
  horas_pendiente: number | null; // horas sin responder; null si ya se atendió
  intencion: IntencionLead | null;
  presupuesto: PresupuestoLead | null;
  plazo: PlazoLead | null;
  credito: CreditoLead | null;
  calificado: boolean;
};

// Franja de disponibilidad semanal del agente (dia_semana 0=lunes..6=domingo).
export type Franja = { dia_semana: number; hora_inicio: string; hora_fin: string };

export type ListingPatch = {
  titulo?: string;
  descripcion?: string;
  precio?: number;
  area_m2?: number;
  habitaciones?: number;
  banos?: number;
  direccion_aprox?: string;
  // Ficha completa: ubicación (pin) + resto de campos
  lat?: number;
  lon?: number;
  tipo_inmueble?: string;
  estrato?: number;
  parqueaderos?: number;
  antiguedad_anios?: number;
  nombre_edificio?: string;
  administracion?: number;
  amenidades?: string[];
  area_lote_m2?: number;
  amoblado?: boolean;
  mascotas?: boolean;
  permite_airbnb?: boolean;
  tour_url?: string;
  video_url?: string;
  // Ficha rica JSONB: solo las llaves cambiadas viajan; el backend las mergea.
  caracteristicas?: Record<string, unknown>;
};

export type DDItemEstado = "pendiente" | "verificado" | "rechazado";

export type DDItem = {
  id: string;
  clave: string;
  /** Lo que dijo el propietario. En el certificado de tradición: { tiene_escritura, tiene_hipoteca }. */
  declarado: boolean | string | Record<string, boolean> | null;
  estado: DDItemEstado;
  /** Documento (api/schemas/documentos_dd.py). null en casillas viejas. */
  texto?: string | null;
  ayuda?: string | null;
  /** Solo los obligatorios cuentan para el sello «Verificada». */
  obligatorio?: boolean;
  nota: string | null;
  // Gap A: evidencia en la DB (link y/o archivo bytea).
  evidencia?: string | null;
  evidencia_nombre?: string | null;
  tiene_archivo?: boolean;
};

export type DDChecklist = {
  intake_id: string;
  items: DDItem[];
  completo: boolean;
};

// Cross-check de plausibilidad catastral (comuna+tipo). Señal, no identidad.
export type Plausibilidad = {
  estado: "consistente" | "revisar" | "sin_datos";
  motivo?: string;
  comuna?: string;
  avaluo_m2_catastro?: number | null;
  ratio_precio_catastro?: number | null;
  problemas?: string[];
};

export type Interesado = {
  nombre: string | null;
  email: string;
  listing_titulo: string;
  created_at: string;
  /** Si lo dejó en su cuenta, como propietario o al pedir una visita. */
  telefono?: string | null;
  /** id del listing para /map?listing=<map_id> (abre el drawer + resalta el pin). */
  map_id?: number | null;
};

export type Agenda = {
  visitas: VisitaSolicitud[];
  interesados: Interesado[];
};

// ── Business logic ─────────────────────────────────────────────────────────────

/** Evalúa si un listing borrador tiene los datos mínimos para enviar a revisión. */
export function datosMinimosCompletos(l: ListingDraft): { ok: boolean; faltan: string[] } {
  const faltan: string[] = [];
  if (!l.tipo_inmueble)              faltan.push("tipo de inmueble");
  if (!l.operacion)                  faltan.push("operación");
  if (!l.precio)                     faltan.push("precio");
  if (!l.geom_set)                   faltan.push("ubicación exacta");
  if (!l.barrio && !l.municipio)     faltan.push("barrio / municipio");
  if (!l.area_m2)                    faltan.push("área (m²)");
  if (!l.titulo)                     faltan.push("título del aviso");
  if (l.fotos_portada < 1)           faltan.push("foto de portada");
  if (l.tipo_inmueble === "apartamento" || l.tipo_inmueble === "casa") {
    if (!l.habitaciones)             faltan.push("habitaciones");
    if (!l.banos)                    faltan.push("baños");
  }
  return { ok: faltan.length === 0, faltan };
}

// ── API interface ──────────────────────────────────────────────────────────────

// Vista del realtor: comparación/simulación. guardado=false → historial (auto),
// guardado=true → guardada con nombre. Guarda inputs (no snapshot).
export type VistaGuardada = {
  id: string;
  tipo: "comparador" | "simulador";
  nombre: string | null;
  guardado: boolean;
  payload: Record<string, unknown>;
  created_at: string;
};
export type VistaGuardadaInput = { tipo: "comparador" | "simulador"; nombre?: string | null; guardado?: boolean; payload: Record<string, unknown> };
export type VistaGuardadaPatch = { nombre?: string | null; guardado?: boolean };

export type FotoListing = { id: string; url: string; es_portada: boolean };

export interface RealtorDashboardApi {
  /** GET /api/v1/realtor/me */
  getPerfil(): Promise<PerfilAgente>;
  /** PATCH /api/v1/realtor/me — edita el perfil público */
  editarPerfil(datos: PerfilAgenteEdit): Promise<void>;
  /** POST /api/v1/realtor/me/foto (multipart) — foto de perfil */
  subirFotoPerfil(file: File): Promise<void>;
  /** GET /api/v1/realtor/asignados */
  getAsignados(): Promise<ItemAsignado[]>;
  /** GET /api/v1/realtor/pool */
  getPool(): Promise<ItemPool[]>;
  /** GET /api/v1/realtor/abiertos — pool abierto de mi zona */
  getAbiertos(): Promise<ItemAbierto[]>;
  responderAbierto(id: string, interesa: boolean): Promise<void>;
  quedarmeAbierto(id: string, puntos: PermisoAbierto): Promise<{ estado: EstadoListing }>;
  soltarAbierto(id: string): Promise<void>;
  /** POST /api/v1/realtor/pool/:id/tomar */
  tomarDelPool(id: string): Promise<void>;
  /** POST /api/v1/intake/:id/aceptar — crea listing borrador + checklist DD */
  aceptarAsignado(intakeId: string): Promise<void>;
  /** GET /api/v1/realtor/listings */
  getMisListings(): Promise<MiListing[]>;
  /** POST /api/v1/realtor/asignados/:id/publicar  (borrador → en_revision) */
  publicarAsignado(intakeId: string): Promise<void>;
  /** GET /api/v1/realtor/desempeno */
  getDesempeno(): Promise<Desempeno>;
  /** GET /api/v1/realtor/agenda */
  getAgenda(): Promise<Agenda>;
  /** Token del enlace de suscripción .ics (Google Calendar). nuevo=true lo cambia. */
  getCalendarioToken(nuevo?: boolean): Promise<{ token: string }>;
  /** PATCH /api/v1/realtor/visitas/:id */
  actualizarVisita(id: string, estado: Exclude<EstadoVisita, "pendiente">, opts?: { resultado?: ResultadoVisita; fecha_visita?: string; nota?: string }): Promise<void>;
  crearVisitaManual(input: CrearVisitaManualInput): Promise<void>;
  /** GET /api/v1/realtor/inteligencia/:codigo */
  getInteligenciaBarrio(zonaCodigo: string, nivel?: ZonaNivel): Promise<InteligenciaBarrio>;
  /** GET/PUT /api/v1/realtor/disponibilidad */
  getDisponibilidad(): Promise<Franja[]>;
  putDisponibilidad(franjas: Franja[]): Promise<void>;
  /** GET /api/v1/intake/:id/due-diligence */
  getDueDiligence(intakeId: string): Promise<DDChecklist>;
  /** GET /api/v1/realtor/asignados/:id/ficha — ficha completa para decidir. */
  getFichaLead(intakeId: string): Promise<FichaInmuebleData & { ubicacion_aproximada: boolean }>;
  /** GET /api/v1/intake/:id/plausibilidad (cross-check catastral) */
  getPlausibilidad(intakeId: string): Promise<Plausibilidad>;
  /** POST /api/v1/due-diligence/:itemId/verificar */
  verificarDDItem(itemId: string, estado: "verificado" | "rechazado", nota?: string, evidencia?: string): Promise<void>;
  /** POST /api/v1/due-diligence/:itemId/evidencia (archivo → bytea en DB) */
  subirEvidenciaDD(itemId: string, archivo: File): Promise<void>;
  /** PATCH /api/v1/realtor/listings/:id */
  actualizarListing(listingId: string, campos: ListingPatch): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/fotos (multipart) */
  subirFotosListing(listingId: string, files: File[]): Promise<void>;
  fotosListing(listingId: string): Promise<FotoListing[]>;
  borrarFotoListing(listingId: string, fotoId: string): Promise<void>;
  portadaListing(listingId: string, fotoId: string): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/plano (multipart) — foto del plano, fuera de la galería */
  subirPlanoListing(listingId: string, file: File): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/cerrar — marca vendido + graba el cierre (incentivo) */
  cerrarListing(listingId: string, input: CerrarListingInput): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/bajar — la bajó sin venderla (motivo_cierre='bajada') */
  bajarListing(listingId: string): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/reabrir — reabre un cerrado → vuelve a 'publicado' */
  reabrirListing(listingId: string): Promise<void>;
  /** POST /api/v1/realtor/listings/:id/estado — pausar (publicado→pausado) o reactivar (pausado→publicado) */
  cambiarEstadoListing(listingId: string, estado: "pausado" | "publicado"): Promise<void>;
  /** DELETE /api/v1/realtor/listings/:id — soft-delete (deleted_at) */
  eliminarListing(listingId: string): Promise<void>;
  /** GET /api/v1/realtor/comparables — comparables de cierre (gated por reciprocidad) */
  getComparables(params?: { barrioId?: number; tipoInmueble?: string; operacion?: string; meses?: number }): Promise<ComparablesResponse>;
  /** GET /api/v1/realtor/vistas?tipo= — comparaciones/simulaciones guardadas */
  listarVistas(tipo: "comparador" | "simulador"): Promise<VistaGuardada[]>;
  /** POST /api/v1/realtor/vistas — registra historial o guarda con nombre */
  guardarVista(input: VistaGuardadaInput): Promise<{ id: string }>;
  /** PATCH /api/v1/realtor/vistas/:id — promueve a guardado / renombra */
  actualizarVista(id: string, patch: VistaGuardadaPatch): Promise<void>;
  /** DELETE /api/v1/realtor/vistas/:id */
  eliminarVista(id: string): Promise<void>;
}

// ── Mock ───────────────────────────────────────────────────────────────────────

const _d = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const _BARRIO_STATS: Record<string, { nombre: string; precioM2: number; arriendo: number; adr: number; seg: number }> = {
  "el-poblado": { nombre: "El Poblado", precioM2: 8_500_000, arriendo: 2_600_000, adr: 320_000, seg: 78 },
  "laureles":   { nombre: "Laureles",   precioM2: 6_800_000, arriendo: 1_900_000, adr: 240_000, seg: 71 },
};

function _mockBarrio(zonaCodigo: string): ApiBarrio {
  const s = _BARRIO_STATS[zonaCodigo] ?? { nombre: zonaCodigo, precioM2: 5_500_000, arriendo: 1_500_000, adr: 180_000, seg: 55 };
  return {
    barrio_id: 0, nombre: s.nombre, comuna: null, municipio: "Medellín", estrato: 4,
    geometry: null, color_hex: "#0F8A4F", excluir_inversion: false,
    scores: { corto: s.seg, cat_corto: null, mediano: s.seg - 5, cat_mediano: null, largo: s.seg - 10, cat_largo: null, perfil_recomendado: null, score_activo: s.seg },
    mercado: {
      precio_m2_cop: s.precioM2, precio_m2_usd: Math.round(s.precioM2 / 4100), precio_venta_promedio: null,
      arriendo_p50_cop: s.arriendo, yield_bruto_pct: 6.2, anos_recupero: 16, estado_precio: null,
      pbn_precio_justo: null, poi_precio_oferta: null,
      yield_renta_media_pct: 7.5, precio_renta_media_p50: Math.round(s.arriendo * 1.6), premium_vs_largo_pct: 60,
      n_listings_renta_media: 40, precio_accesible: null, presupuesto_max: null,
    },
    airbnb: {
      ocupacion_pct: 62, ocupacion_p25_pct: null, ocupacion_p75_pct: null, adr_usd: Math.round(s.adr / 4100),
      adr_cop: s.adr, yield_airbnb_pct: 9.1, yield_airbnb_real_pct: null, n_listings: 120,
      n_entire_home: null, n_private_room: null, n_superhosts: null,
      ingresos_anuales_p50_usd: null, ingresos_anuales_p50_cop: null, rating_promedio: null, reviews_promedio: null,
      diff_ocupacion_pct: null, diff_adr_cop: null,
    },
    seguridad: { score: s.seg, categoria: s.seg >= 70 ? "Segura" : "Moderada", zona_turistica: null, tendencia: "estable", nota: null },
    conectividad: { dist_metro_km: 1.2, dist_parque_km: 0.5, dist_mall_km: 1.0, n_cafes_500m: 8, n_coworking_1km: 3, n_gimnasios_1km: 5, n_yoga_1km: 2, indice_nomada: null, n_colegios_1km: 4, dist_colegio_km: 0.6, walk_score: 68, transit_score: 55 },
    verde: { indice_verde_pct: null, categoria: null, score_verde: null },
    liquidez: { score: s.seg, categoria: s.seg >= 70 ? "Alta" : "Media", tiempo_estimado_venta: s.seg >= 70 ? "2-4 meses" : "4-8 meses", nota_metodologia: null },
    oportunidad: { detectada: false, tipo: null, descripcion: null },
    valorizacion: { var_anual_pct: 5.4, proyeccion_3anos_pct: 17, proyeccion_5anos_pct: 30, tendencia: "alza" },
  };
}

// Mutable so tomarDelPool can remove rows optimistically
let _pool: ItemPool[] = [
  { id: "pool-1", tipo_inmueble: "apartamento", operacion: "venta",    precio_esperado: 280_000_000, barrio: "Sabaneta Centro",  municipio: "Sabaneta",  comision_pct: 3,   created_at: "2026-07-08T10:00:00Z" },
  { id: "pool-2", tipo_inmueble: "casa",        operacion: "arriendo", precio_esperado:   3_800_000, barrio: "Belén Rincón",     municipio: "Medellín",  comision_pct: 50,  created_at: "2026-07-07T14:30:00Z" },
  { id: "pool-3", tipo_inmueble: "local",       operacion: "arriendo", precio_esperado:   4_200_000, barrio: "El Centro",        municipio: "Medellín",  comision_pct: null, created_at: "2026-07-06T09:15:00Z" },
  { id: "pool-4", tipo_inmueble: "apartamento", operacion: "venta",    precio_esperado: 195_000_000, barrio: "Itagüí Centro",    municipio: "Itagüí",    comision_pct: 3.5, created_at: "2026-07-05T16:00:00Z" },
];

// ponytail: mock stateful solo para el journey de lifecycle (editar/pausar/
// reactivar/eliminar/cerrar). Mutable a nivel módulo; se resetea al recargar.
const _mockFicha = {
  descripcion: null, area_m2: null, habitaciones: null, banos: null, parqueaderos: null,
  estrato: null, antiguedad_anios: null, direccion_aprox: null, nombre_edificio: null,
  administracion: null, amenidades: [] as string[], lat: null, lon: null,
  area_lote_m2: null, amoblado: null, mascotas: null, permite_airbnb: null,
  tour_url: null, video_url: null, caracteristicas: {} as Record<string, unknown>,
  matricula_inmobiliaria: null, cedula_catastral: null,
  es_propio: true, cover_url: null,
};
let _mockListings: MiListing[] = [
  { id: "l-1", titulo: "Apartamento moderno en El Poblado",   tipo_inmueble: "apartamento", operacion: "venta",    precio: 620_000_000, barrio: "El Poblado",  estado: "publicado",   updated_at: "2026-07-01T08:00:00Z", vistas_total: 1240, vistas_30d: 312, favoritos: 48, ...{ ..._mockFicha, descripcion: "Apartamento remodelado con balcón y vista a la ciudad.", area_m2: 95, habitaciones: 3, banos: 2, parqueaderos: 1, estrato: 6, antiguedad_anios: 8, direccion_aprox: "Cra. 34 # 7 Sur", nombre_edificio: "Torre Alción", administracion: 650_000, amenidades: ["Piscina", "Gimnasio", "Portería 24h", "Balcón/terraza"] } },
  { id: "l-2", titulo: "Casa esquinera Laureles, 4 hab",      tipo_inmueble: "casa",        operacion: "venta",    precio: 890_000_000, barrio: "Laureles",    estado: "en_revision", updated_at: "2026-07-04T10:00:00Z", vistas_total: 0,    vistas_30d: 0,   favoritos: 0, ...{ ..._mockFicha, es_propio: false, area_m2: 180, habitaciones: 4, banos: 3, parqueaderos: 2, estrato: 5 } },
  { id: "l-3", titulo: "Apartamento arriendo El Estadio",       tipo_inmueble: "apartamento", operacion: "arriendo", precio:   2_800_000, barrio: "El Estadio",  estado: "borrador",    updated_at: "2026-07-08T09:00:00Z", vistas_total: 0,    vistas_30d: 0,   favoritos: 0, ..._mockFicha },
  { id: "l-4", titulo: "Local comercial Belén",                 tipo_inmueble: "local",       operacion: "arriendo", precio:   3_500_000, barrio: "Belén",       estado: "rechazado",   updated_at: "2026-06-28T14:00:00Z", vistas_total: 85,   vistas_30d: 4,   favoritos: 3, ...{ ..._mockFicha, es_propio: false, area_m2: 120 } },
  { id: "l-5", titulo: "Oficina zona financiera El Poblado",    tipo_inmueble: "oficina",     operacion: "venta",    precio: 320_000_000, barrio: "El Poblado",  estado: "cerrado",     updated_at: "2026-06-15T11:00:00Z", vistas_total: 2100, vistas_30d: 12,  favoritos: 71, ..._mockFicha },
];
const _touch = (id: string, patch: Partial<MiListing>) => {
  _mockListings = _mockListings.map((l) => (l.id === id ? { ...l, ...patch, updated_at: new Date().toISOString() } : l));
};

const mockApi: RealtorDashboardApi = {
  async getPerfil() {
    await _d(500);
    return {
      id: "agent-demo-1",
      nombre: "Valentina Restrepo",
      estado: "activo",
      zonas_patrocinadas: [
        { codigo: "el-poblado", nombre: "El Poblado", nivel: "barrio", tier: "barrio" },
        { codigo: "laureles",   nombre: "Laureles",   nivel: "barrio", tier: "barrio" },
      ],
    };
  },

  async getAsignados() {
    await _d(600);
    return [
      // ── Caso 0: recién asignado → "Aceptar" (el lead nuevo de Zillow) ────────
      {
        id: "intake-0",
        estado: "asignado",
        tipo_inmueble: "apartamento",
        operacion: "venta",
        precio_esperado: 450_000_000,
        barrio: "El Poblado",
        municipio: "Medellín",
        owner_nombre: "Lucía Fernández",
        comision_pct: 3,
        declarado: { area_m2: 95, habitaciones: 3, banos: 2, tiene_escritura: true, al_dia_predial: true, al_dia_administracion: true, tiene_hipoteca: null },
        due_diligence: { documentos_completos: false, faltantes: [] },
        listing: null,
        created_at: "2026-07-11T16:00:00Z",
      },
      // ── Caso 1: due diligence OK + listing completo → "Publicar" ────────────
      {
        id: "intake-1",
        estado: "aceptado",
        tipo_inmueble: "apartamento",
        operacion: "venta",
        precio_esperado: 620_000_000,
        barrio: "El Poblado",
        municipio: "Medellín",
        owner_nombre: "Carlos Mejía",
        comision_pct: 3.5,
        declarado: { area_m2: 78, habitaciones: 3, banos: 2, tiene_escritura: true, al_dia_predial: true, al_dia_administracion: true, tiene_hipoteca: false },
        due_diligence: { documentos_completos: true, faltantes: [] },
        listing: {
          id: "listing-draft-1",
          tipo_inmueble: "apartamento",
          operacion: "venta",
          precio: 620_000_000,
          municipio: "Medellín",
          barrio: "El Poblado",
          geom_set: true,
          area_m2: 78,
          titulo: "Apartamento moderno en El Poblado con vista a la ciudad",
          habitaciones: 3,
          banos: 2,
          fotos_portada: 2,
        },
        created_at: "2026-07-05T09:00:00Z",
      },
      // ── Caso 2: due diligence OK + listing sin foto portada → "Completar ficha" ──
      {
        id: "intake-2",
        estado: "aceptado",
        tipo_inmueble: "casa",
        operacion: "venta",
        precio_esperado: 890_000_000,
        barrio: "Laureles",
        municipio: "Medellín",
        owner_nombre: "Marcela Torres",
        comision_pct: null,
        declarado: { area_m2: 140, habitaciones: 4, banos: 3, tiene_escritura: true, al_dia_predial: true, al_dia_administracion: null, tiene_hipoteca: false },
        due_diligence: { documentos_completos: true, faltantes: [] },
        listing: {
          id: "listing-draft-2",
          tipo_inmueble: "casa",
          operacion: "venta",
          precio: 890_000_000,
          municipio: "Medellín",
          barrio: "Laureles",
          geom_set: true,
          area_m2: 140,
          titulo: "Casa esquinera en Laureles, 4 hab",
          habitaciones: 4,
          banos: 3,
          fotos_portada: 0,   // ← sin foto de portada
        },
        created_at: "2026-07-06T11:00:00Z",
      },
      // ── Caso 3: documentos incompletos → "Revisar" ───────────────────────────
      {
        id: "intake-3",
        estado: "en_verificacion",
        tipo_inmueble: "apartamento",
        operacion: "arriendo",
        precio_esperado: 3_200_000,
        barrio: "Envigado Centro",
        municipio: "Envigado",
        owner_nombre: "Juan Esteban Ríos",
        comision_pct: 4,
        declarado: { area_m2: 62, habitaciones: 2, banos: 2, tiene_escritura: false, al_dia_predial: true, al_dia_administracion: false, tiene_hipoteca: null },
        due_diligence: { documentos_completos: false, faltantes: ["escritura", "paz y salvo administración"] },
        created_at: "2026-07-07T15:00:00Z",
      },
    ];
  },

  async getPool() {
    await _d(600);
    return [..._pool];
  },

  async getAbiertos() { await _d(200); return []; },
  async responderAbierto() { await _d(200); },
  async quedarmeAbierto() { await _d(200); return { estado: "publicado" }; },
  async soltarAbierto() { await _d(200); },

  async tomarDelPool(id) {
    await _d(400);
    _pool = _pool.filter((p) => p.id !== id);
  },

  async aceptarAsignado(_intakeId) {
    await _d(500);
    // ponytail: mock no-op; real impl POST /intake/:id/aceptar
  },

  async getMisListings() {
    await _d(600);
    return _mockListings.map((l) => ({ ...l }));
  },

  async publicarAsignado(_intakeId) {
    await _d(500);
    // ponytail: mock no-op; real impl POSTs intake → listing borrador → en_revision
  },

  async getDesempeno() {
    await _d(500);
    return {
      asignados_90d: 12,
      aceptados_90d: 10,
      tasa_aceptacion: 0.833,
      mediana_horas_aceptar: 3.5,
      visitas_realizadas_90d: 6,
      visitas_no_show_90d: 2,
      show_rate: 0.75,
      ofertas_90d: 2,
      interesados_90d: 3,
      calificacion_servicio: {
        grado: "B", nota: "Respondes bien",
        mediana_horas_respuesta: 6.2, ranking: null,  // el ranking vive en `standing` (backend real lo deja null acá)
      },
      standing: {
        puntaje: 72, cierres_reportados_12m: 2,
        ranking: { posicion: 3, total: 8 },
        nota: "Reportar cierres y responder rápido sube tu puntaje.",
      },
      vistas_30d: 328,
      vistas_total: 3425,
      zonas: [
        {
          zona_codigo: "el-poblado", zona_nombre: "El Poblado", nivel: "barrio", tier: "barrio",
          precio_mensual: 200_000, intakes_mes: 9, tomados_mes: 7,
          publicados_total: 5, cerrados_total: 2, costo_por_intake: 22_222, vistas_30d: 290,
        },
        {
          zona_codigo: "laureles", zona_nombre: "Laureles", nivel: "barrio", tier: "barrio",
          precio_mensual: 200_000, intakes_mes: 4, tomados_mes: 3,
          publicados_total: 2, cerrados_total: 0, costo_por_intake: 50_000, vistas_30d: 38,
        },
      ],
    };
  },

  async getCalendarioToken() { await _d(150); return { token: "demo-token-calendario-0000000" }; },
  async getAgenda() {
    await _d(500);
    // Fechas relativas a HOY → el calendario muestra "Hoy"/"Mañana" y los SLA viven.
    const H = 3600_000;
    const iso = (hours: number) => new Date(Date.now() + hours * H).toISOString();
    // Ficha del inmueble por listing_url (para saber a cuál ir).
    const _ficha: Record<string, Partial<VisitaSolicitud>> = {
      "l-1": { barrio: "El Poblado", direccion: "Cra. 34 # 7 Sur", precio: 620_000_000, tipo_inmueble: "apartamento", operacion: "venta", area_m2: 95, habitaciones: 3, banos: 2, cover_url: null },
      "l-5": { barrio: "El Poblado", direccion: "Cl. 10 # 43-20, of. 704", precio: 320_000_000, tipo_inmueble: "oficina", operacion: "venta", area_m2: 60, habitaciones: null, banos: 1, cover_url: null },
    };
    const _fichaDefault: Partial<VisitaSolicitud> = { barrio: null, direccion: null, precio: null, tipo_inmueble: null, operacion: null, area_m2: null, habitaciones: null, banos: null, cover_url: null };
    const _rawVisitas = [
        // ── Por confirmar (inbox): una vencida (Pro) y una dentro de SLA ──
        { id: "v-1", listing_url: "l-1", listing_titulo: "Apartamento moderno en El Poblado", nombre: "Andrés Gómez",   telefono: "3001234567", email: "andres@example.com", fecha_visita: iso(26), mensaje: "¿Puedo este viernes a las 10am?", estado: "pendiente",  resultado: null, nota_realtor: null, origen: "mapa", created_at: iso(-9),  es_pro: true,  horas_pendiente: 9, intencion: "invertir", presupuesto: "500-1000M", plazo: "ya", credito: "aprobado", calificado: true },
        { id: "v-2", listing_url: "l-1", listing_titulo: "Apartamento moderno en El Poblado", nombre: "Sara Vélez",     telefono: null,         email: "sara@example.com",   fecha_visita: iso(52), mensaje: null,                            estado: "pendiente",  resultado: null, nota_realtor: null, origen: "mapa", created_at: iso(-3),  es_pro: false, horas_pendiente: 3, intencion: null, presupuesto: null, plazo: null, credito: null, calificado: false },
        // ── Confirmadas (calendario por día): hoy y mañana ──
        { id: "v-3", listing_url: "l-1", listing_titulo: "Apartamento moderno en El Poblado", nombre: "Juan Ríos",      telefono: "3012223344", email: "juan@example.com",   fecha_visita: iso(5),  mensaje: null,                            estado: "confirmada", resultado: null, nota_realtor: null, origen: "mapa", created_at: iso(-30), es_pro: false, horas_pendiente: null, intencion: "vivir", presupuesto: "200-500M", plazo: "1-3m", credito: "en_tramite", calificado: true },
        { id: "v-4", listing_url: "l-5", listing_titulo: "Oficina zona financiera El Poblado", nombre: "Marcela Díaz",   telefono: "3009998877", email: null,                 fecha_visita: iso(28), mensaje: "Confirmo para mañana.",           estado: "confirmada", resultado: null, nota_realtor: null, origen: "mapa", created_at: iso(-40), es_pro: false, horas_pendiente: null, intencion: null, presupuesto: null, plazo: null, credito: null, calificado: false },
        // ── Historial: resultados variados + una manual + no asistió + cancelada ──
        { id: "v-5", listing_url: "l-1", listing_titulo: "Apartamento moderno en El Poblado", nombre: "Camilo Ruiz",    telefono: "3017654321", email: null,                 fecha_visita: iso(-48), mensaje: null,                           estado: "realizada", resultado: "oferta",     nota_realtor: "Ofrece $590M, pide dejar la cocina integral.",       origen: "mapa",   created_at: iso(-72), es_pro: false, horas_pendiente: null, intencion: "invertir", presupuesto: "500-1000M", plazo: "ya", credito: "aprobado", calificado: true },
        { id: "v-6", listing_url: "l-5", listing_titulo: "Oficina zona financiera El Poblado", nombre: "Ana Torres",     telefono: null,         email: "ana@example.com",    fecha_visita: iso(-72), mensaje: null,                           estado: "realizada", resultado: "interesado", nota_realtor: "Le gustó; compara con otra en Envigado, decide esta semana.", origen: "mapa", created_at: iso(-96), es_pro: false, horas_pendiente: null, intencion: "vivir", presupuesto: "200-500M", plazo: "3-6m", credito: "no", calificado: true },
        { id: "v-7", listing_url: "l-1", listing_titulo: "Apartamento moderno en El Poblado", nombre: "Valeria Gómez",   telefono: "3005551212", email: null,                 fecha_visita: iso(-24), mensaje: null,                           estado: "realizada", resultado: "oferta",     nota_realtor: "Contacto mío; hará oferta formal el lunes.",          origen: "manual", created_at: iso(-26), es_pro: false, horas_pendiente: null, intencion: "invertir", presupuesto: ">1000M", plazo: "ya", credito: "contado", calificado: true },
        { id: "v-8", listing_url: "l-5", listing_titulo: "Oficina zona financiera El Poblado", nombre: "Diego Salazar",  telefono: null,         email: null,                 fecha_visita: iso(-96), mensaje: null,                           estado: "no_asistio", resultado: null,        nota_realtor: null,                                                 origen: "mapa",   created_at: iso(-120), es_pro: false, horas_pendiente: null, intencion: null, presupuesto: null, plazo: null, credito: null, calificado: false },
      ];
    return {
      visitas: _rawVisitas.map((v) => ({ ...(_ficha[v.listing_url] ?? _fichaDefault), ...v } as VisitaSolicitud)),
      interesados: [
        { nombre: "Laura Martínez", email: "laura@example.com",  listing_titulo: "Apartamento moderno en El Poblado", created_at: "2026-07-14T18:00:00Z" },
        { nombre: null,             email: "pedro@example.com",  listing_titulo: "Casa esquinera Laureles, 4 hab",   created_at: "2026-07-13T10:00:00Z" },
      ],
    } satisfies Agenda;
  },

  async actualizarVisita(_id, _estado, _opts) {
    await _d(300);
  },

  async crearVisitaManual(_input) {
    await _d(400);
  },

  async getFichaLead() {
    await _d(300);
    return {
      fotos: [], titulo: null, descripcion: "Apartamento iluminado con vista, cerca al metro.", direccion: null,
      nombre_edificio: null, area_m2: 85, area_lote_m2: null, habitaciones: 3, banos: 2, parqueaderos: 1,
      estrato: 4, antiguedad_anios: 10, administracion: 350000, amoblado: false, mascotas: true, permite_airbnb: null,
      amenidades: ["Balcón/terraza", "Portería 24h"], caracteristicas: {}, declaraciones: {}, matricula_inmobiliaria: null,
      cedula_catastral: null, tour_url: null, video_url: null, nombre_contacto: null, telefono: null,
      email_contacto: null, horario_contacto: null, lat: null, lon: null, acceso: null, ubicacion_aproximada: true,
    };
  },
  async getDueDiligence(intakeId) {
    await _d(400);
    return {
      intake_id: intakeId,
      items: [
        { id: "dd-1", clave: "tiene_escritura",        declarado: true,  estado: "verificado", nota: null },
        { id: "dd-2", clave: "al_dia_predial",         declarado: true,  estado: "pendiente",  nota: null },
        { id: "dd-3", clave: "al_dia_administracion",  declarado: false, estado: "pendiente",  nota: null },
        { id: "dd-4", clave: "tiene_hipoteca",         declarado: null,  estado: "pendiente",  nota: null },
      ],
      completo: false,
    } satisfies DDChecklist;
  },

  async getPlausibilidad(_intakeId) {
    await _d(400);
    return {
      estado: "consistente", comuna: "El Poblado",
      avaluo_m2_catastro: 3800000, ratio_precio_catastro: 2.4, problemas: [],
    } satisfies Plausibilidad;
  },

  async verificarDDItem(_itemId, _estado, _nota, _evidencia) {
    await _d(300);
  },
  async subirEvidenciaDD(_itemId, _archivo) {
    await _d(300);
  },

  async actualizarListing(listingId, campos) {
    await _d(300);
    const patch: Partial<MiListing> = {};
    if (campos.titulo != null) patch.titulo = campos.titulo;
    if (campos.precio != null) patch.precio = campos.precio;
    _touch(listingId, patch);
  },

  async editarPerfil(_datos) {
    await _d(300);
  },

  async subirFotoPerfil(_file) {
    await _d(500);
  },

  async fotosListing() { return []; },
  async borrarFotoListing() {},
  async portadaListing() {},
  async subirFotosListing(_listingId, _files) {
    await _d(500);
  },
  async subirPlanoListing(_listingId, _file) {
    await _d(500);
  },

  async getInteligenciaBarrio(zonaCodigo) {
    await _d(500);
    return _mockBarrio(zonaCodigo);
  },

  async getDisponibilidad() {
    await _d(300);
    return [
      { dia_semana: 1, hora_inicio: "09:00", hora_fin: "18:00" },
      { dia_semana: 3, hora_inicio: "09:00", hora_fin: "18:00" },
    ];
  },
  async putDisponibilidad(_franjas) {
    await _d(300);
  },
  async cerrarListing(listingId, _input) {
    await _d(400);
    _touch(listingId, { estado: "cerrado" });
  },
  async bajarListing(listingId) {
    await _d(300);
    _touch(listingId, { estado: "cerrado" });
  },
  async reabrirListing(listingId) {
    await _d(300);
    _touch(listingId, { estado: "publicado" });
  },
  async cambiarEstadoListing(listingId, estado) {
    await _d(300);
    _touch(listingId, { estado });
  },
  async eliminarListing(listingId) {
    await _d(300);
    _mockListings = _mockListings.filter((l) => l.id !== listingId);
  },
  async getComparables(_params) {
    await _d(300);
    return {
      acceso: true,
      cierres_reportados: 2,
      verificados: 1,
      autoreportados: 1,
      comparables: [
        { precio: 445_000_000, precio_m2: 6_900_000, moneda: "COP", fecha: "2026-09-12", area_m2: 64, barrio: "El Poblado", tipo_inmueble: "apartamento", operacion: "venta", verificado: true },
        { precio: 520_000_000, precio_m2: 7_300_000, moneda: "COP", fecha: "2026-10-01", area_m2: 71, barrio: "El Poblado", tipo_inmueble: "apartamento", operacion: "venta", verificado: false },
      ],
    } satisfies ComparablesResponse;
  },
  async listarVistas() { await _d(150); return []; },
  async guardarVista() { await _d(200); return { id: "mock-vista" }; },
  async actualizarVista() { await _d(150); },
  async eliminarVista() { await _d(150); },
};

// ── HTTP — api/routers/realtor.py ──────────────────────────────────────────────

const httpApi: RealtorDashboardApi = {
  getPerfil:            ()     => apiFetch<PerfilAgente>       (`${API_BASE_URL}/realtor/me`),
  getAsignados:         ()     => apiFetch<ItemAsignado[]>     (`${API_BASE_URL}/realtor/asignados`),
  getPool:              ()     => apiFetch<ItemPool[]>         (`${API_BASE_URL}/realtor/pool`),
  getAbiertos:          ()     => apiFetch<ItemAbierto[]>      (`${API_BASE_URL}/realtor/abiertos`),
  responderAbierto:     (id, interesa) => apiFetch<void>       (`${API_BASE_URL}/realtor/abiertos/${id}/responder`, { method: "POST", body: JSON.stringify({ interesa }) }),
  quedarmeAbierto:      (id, puntos) => apiFetch<{ estado: EstadoListing }>(`${API_BASE_URL}/realtor/abiertos/${id}/quedarme`, { method: "POST", body: JSON.stringify(puntos) }),
  soltarAbierto:        (id)   => apiFetch<void>               (`${API_BASE_URL}/realtor/abiertos/${id}/soltar`,    { method: "POST" }),
  tomarDelPool:         (id)   => apiFetch<void>               (`${API_BASE_URL}/realtor/pool/${id}/tomar`,         { method: "POST" }),
  aceptarAsignado:      (id)   => apiFetch<void>               (`${API_BASE_URL}/intake/${id}/aceptar`,             { method: "POST" }),
  getMisListings:       ()     => apiFetch<MiListing[]>        (`${API_BASE_URL}/realtor/listings`),
  publicarAsignado:     (id)   => apiFetch<void>               (`${API_BASE_URL}/realtor/asignados/${id}/publicar`, { method: "POST" }),
  getDesempeno:         ()     => apiFetch<Desempeno>          (`${API_BASE_URL}/realtor/desempeno`),
  getAgenda:            ()     => apiFetch<Agenda>             (`${API_BASE_URL}/realtor/agenda`),
  getCalendarioToken:   (nuevo) => apiFetch<{ token: string }>(`${API_BASE_URL}/realtor/calendario/enlace${nuevo ? "/nuevo" : ""}`, nuevo ? { method: "POST" } : undefined),
  actualizarVisita:     (id, estado, opts) => apiFetch<void>(`${API_BASE_URL}/realtor/visitas/${id}`, { method: "PATCH", body: JSON.stringify({ estado, ...opts }) }),
  crearVisitaManual:    (input) => apiFetch<void>(`${API_BASE_URL}/realtor/visitas`, { method: "POST", body: JSON.stringify(input) }),
  getInteligenciaBarrio:(code, nivel) => apiFetch<InteligenciaBarrio> (`${API_BASE_URL}/realtor/inteligencia/${code}${nivel ? `?nivel=${nivel}` : ""}`),
  getDisponibilidad:    ()     => apiFetch<Franja[]>          (`${API_BASE_URL}/realtor/disponibilidad`),
  putDisponibilidad:    (fr)   => apiFetch<void>              (`${API_BASE_URL}/realtor/disponibilidad`, { method: "PUT", body: JSON.stringify(fr) }),
  getDueDiligence:      (id)   => apiFetch<DDChecklist>        (`${API_BASE_URL}/intake/${id}/due-diligence`),
  getFichaLead:         (id)   => apiFetch<FichaInmuebleData & { ubicacion_aproximada: boolean }>(`${API_BASE_URL}/realtor/asignados/${id}/ficha`),
  getPlausibilidad:     (id)   => apiFetch<Plausibilidad>     (`${API_BASE_URL}/intake/${id}/plausibilidad`),
  verificarDDItem:      (id, estado, nota, evidencia) => apiFetch<void>   (`${API_BASE_URL}/due-diligence/${id}/verificar`, { method: "POST", body: JSON.stringify({ estado, nota, evidencia }) }),
  async subirEvidenciaDD(id, archivo) {
    const fd = new FormData();
    fd.append("archivo", archivo);
    await apiFetch<void>(`${API_BASE_URL}/due-diligence/${id}/evidencia`, { method: "POST", body: fd });
  },
  actualizarListing:    (id, campos) => apiFetch<void>         (`${API_BASE_URL}/realtor/listings/${id}`, { method: "PATCH", body: JSON.stringify(campos) }),
  cerrarListing:        (id, input)  => apiFetch<void>         (`${API_BASE_URL}/realtor/listings/${id}/cerrar`, { method: "POST", body: JSON.stringify(input) }),
  bajarListing:         (id)         => apiFetch<void>         (`${API_BASE_URL}/realtor/listings/${id}/bajar`, { method: "POST", body: JSON.stringify({}) }),
  reabrirListing:       (id)         => apiFetch<void>         (`${API_BASE_URL}/realtor/listings/${id}/reabrir`, { method: "POST", body: JSON.stringify({}) }),
  cambiarEstadoListing: (id, estado)  => apiFetch<void>         (`${API_BASE_URL}/realtor/listings/${id}/estado`, { method: "POST", body: JSON.stringify({ estado }) }),
  eliminarListing:      (id)   => apiFetch<void>               (`${API_BASE_URL}/realtor/listings/${id}`, { method: "DELETE" }),
  getComparables:       (p) => {
    const qs = new URLSearchParams();
    if (p?.barrioId != null) qs.set("barrio_id", String(p.barrioId));
    if (p?.tipoInmueble)     qs.set("tipo_inmueble", p.tipoInmueble);
    if (p?.operacion)        qs.set("operacion", p.operacion);
    if (p?.meses != null)    qs.set("meses", String(p.meses));
    const q = qs.toString();
    return apiFetch<ComparablesResponse>(`${API_BASE_URL}/realtor/comparables${q ? `?${q}` : ""}`);
  },
  editarPerfil:         (datos) => apiFetch<void>               (`${API_BASE_URL}/realtor/me`, { method: "PATCH", body: JSON.stringify(datos) }),
  async subirFotoPerfil(file) {
    // multipart — no puede pasar por apiFetch (fuerza Content-Type JSON)
    const fd = new FormData();
    fd.append("foto", file);
    const res = await fetch(`${API_BASE_URL}/realtor/me/foto`, {
      method: "POST",
      headers: authHeaders(),
      credentials: authCredentials,
      body: fd,
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error((b as { detail?: string }).detail ?? `Error ${res.status}`);
    }
  },
  async subirPlanoListing(id, file) {
    // multipart — no puede pasar por apiFetch (fuerza Content-Type JSON)
    const fd = new FormData();
    fd.append("plano", file);
    const res = await fetch(`${API_BASE_URL}/realtor/listings/${id}/plano`, {
      method: "POST",
      headers: authHeaders(),
      credentials: authCredentials,
      body: fd,
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error((b as { detail?: string }).detail ?? `Error ${res.status}`);
    }
  },
  fotosListing:      (id)       => apiFetch<FotoListing[]>(`${API_BASE_URL}/realtor/listings/${id}/fotos`),
  borrarFotoListing: (id, foto) => apiFetch<void>(`${API_BASE_URL}/realtor/listings/${id}/fotos/${foto}`, { method: "DELETE" }),
  portadaListing:    (id, foto) => apiFetch<void>(`${API_BASE_URL}/realtor/listings/${id}/fotos/${foto}/portada`, { method: "POST" }),
  async subirFotosListing(id, files) {
    // multipart — no puede pasar por apiFetch (fuerza Content-Type JSON)
    const fd = new FormData();
    for (const f of files) fd.append("fotos", f);
    const res = await fetch(`${API_BASE_URL}/realtor/listings/${id}/fotos`, {
      method: "POST",
      headers: authHeaders(),
      credentials: authCredentials,
      body: fd,
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      throw new Error((b as { detail?: string }).detail ?? `Error ${res.status}`);
    }
  },
  listarVistas:   (tipo)      => apiFetch<VistaGuardada[]>(`${API_BASE_URL}/realtor/vistas?tipo=${tipo}`),
  guardarVista:   (input)     => apiFetch<{ id: string }>(`${API_BASE_URL}/realtor/vistas`, { method: "POST", body: JSON.stringify(input) }),
  actualizarVista:(id, patch) => apiFetch<void>(`${API_BASE_URL}/realtor/vistas/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  eliminarVista:  (id)        => apiFetch<void>(`${API_BASE_URL}/realtor/vistas/${id}`, { method: "DELETE" }),
};

// Backend real por defecto. Mock solo si VITE_REALTOR_USE_MOCK="true" explícito.
export const realtorApi: RealtorDashboardApi =
  import.meta.env.VITE_REALTOR_USE_MOCK === "true" ? mockApi : httpApi;
