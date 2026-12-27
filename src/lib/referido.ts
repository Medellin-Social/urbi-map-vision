/**
 * Enlace corto de afiliados y embajadores: medellinsocial.com/<codigo>
 *
 * El enlace corto lleva a la persona a una página útil (la de su barrio si es embajador, /planes si es
 * afiliado), guarda el código en una cookie de 90 días y anota de dónde llegó (UTM). Cuando esa persona
 * se registra o inicia sesión, el código y los UTM se mandan juntos a POST /afiliados/atribuir y quedan
 * guardados con la atribución, para poder medir cada canal.
 *
 * El viejo `?ref=CODIGO` sigue funcionando: la misma captura lo lee.
 */
const COOKIE_CODIGO = "ms_ref";
const COOKIE_META = "ms_ref_meta";
const DIAS = 90;

export const CODIGO_RE = /^[A-Za-z0-9_-]{1,60}$/;
export const UTM_CLAVES = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"] as const;
export type MetaReferido = Record<string, string>;

function escribirCookie(nombre: string, valor: string) {
  document.cookie = `${nombre}=${encodeURIComponent(valor)}; path=/; max-age=${DIAS * 24 * 3600}; SameSite=Lax`;
}

function leerCookie(nombre: string): string | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${nombre}=([^;]*)`));
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

function borrarCookie(nombre: string) {
  document.cookie = `${nombre}=; path=/; max-age=0`;
}

/** Los utm_* de una query string, con valores cortos (el servidor los vuelve a limpiar). */
export function utmDe(search: string): MetaReferido {
  const sp = new URLSearchParams(search);
  const out: MetaReferido = {};
  for (const k of UTM_CLAVES) {
    const v = sp.get(k);
    if (v) out[k] = v.slice(0, 100);
  }
  return out;
}

/** Guarda el código (y de dónde llegó) hasta que haya sesión para atribuirlo. */
export function guardarReferido(codigo: string, meta: MetaReferido = {}) {
  if (!CODIGO_RE.test(codigo)) return;
  escribirCookie(COOKIE_CODIGO, codigo);
  const limpia = Object.fromEntries(Object.entries(meta).filter(([, v]) => v).map(([k, v]) => [k, v.slice(0, 100)]));
  if (Object.keys(limpia).length) escribirCookie(COOKIE_META, JSON.stringify(limpia));
  else borrarCookie(COOKIE_META);
}

export function leerReferido(): { codigo: string; meta: MetaReferido } | null {
  const codigo = leerCookie(COOKIE_CODIGO);
  if (!codigo || !CODIGO_RE.test(codigo)) return null;
  let meta: MetaReferido = {};
  try {
    const raw = leerCookie(COOKIE_META);
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") meta = parsed as MetaReferido;
  } catch {
    /* cookie dañada: se atribuye sin meta */
  }
  return { codigo, meta };
}

export function limpiarReferido() {
  borrarCookie(COOKIE_CODIGO);
  borrarCookie(COOKIE_META);
}

/** El enlace que se comparte: medellinsocial.com/<codigo>. `canal` (opcional) agrega ?utm_source=<canal>. */
export function enlaceReferido(codigo: string, canal?: string): string {
  const origen = typeof window !== "undefined" ? window.location.origin : "https://medellinsocial.com";
  const base = `${origen}/${codigo.toLowerCase()}`;
  return canal ? `${base}?utm_source=${encodeURIComponent(canal)}` : base;
}

/** Dónde se muestra el enlace en los textos (sin https://): medellinsocial.com/<codigo>. */
export function enlaceCorto(codigo: string): string {
  const origen = typeof window !== "undefined" ? window.location.host : "medellinsocial.com";
  return `${origen}/${codigo.toLowerCase()}`;
}

/**
 * Destino del enlace corto. Embajador con barrio conocido → la página de su barrio; afiliado → /planes;
 * cualquier otro caso → inicio. Lleva `ref` (para la captura de siempre) y los UTM: los que traiga el
 * enlace de quien comparte y, si faltan, unos por defecto (fuente = tipo de referidor, medio = referral,
 * campaña = el código).
 */
export function destinoReferido(
  r: { tipo: "afiliado" | "embajador"; codigo: string },
  slugBarrio: string | undefined,
  entrantes: MetaReferido,
): string {
  const ruta = r.tipo === "embajador" && slugBarrio ? `/barrio/${slugBarrio}` : r.tipo === "afiliado" ? "/planes" : "/";
  const q = new URLSearchParams();
  q.set("ref", r.codigo);
  q.set("via", "enlace_corto");
  q.set("utm_source", entrantes.utm_source || r.tipo);
  q.set("utm_medium", entrantes.utm_medium || "referral");
  q.set("utm_campaign", entrantes.utm_campaign || r.codigo);
  if (entrantes.utm_content) q.set("utm_content", entrantes.utm_content);
  if (entrantes.utm_term) q.set("utm_term", entrantes.utm_term);
  return `${ruta}?${q.toString()}`;
}
