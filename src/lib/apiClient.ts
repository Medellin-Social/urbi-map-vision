import { auth } from "@/lib/auth";

const TOKEN_KEY = "medellin-social.token";
const SESSION_MARKER_KEY = "medellin-social.session";

/** VITE_AUTH_COOKIE_MODE=1 (with AUTH_COOKIE_MODE=1 on the API, served from the same
 *  site): the JWT lives only in an HttpOnly cookie that scripts cannot read; the
 *  browser keeps just a "logged in" marker. Default: Bearer token in localStorage. */
export const COOKIE_MODE = import.meta.env.VITE_AUTH_COOKIE_MODE === "1";
const COOKIE_SESSION = "cookie-session";

/** Logged-in check / Bearer value. In cookie mode returns a marker, never the JWT. */
export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  if (COOKIE_MODE) return localStorage.getItem(SESSION_MARKER_KEY) ? COOKIE_SESSION : null;
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(t: string): void {
  if (typeof window === "undefined") return;
  if (COOKIE_MODE) {
    localStorage.setItem(SESSION_MARKER_KEY, "1");
    localStorage.removeItem(TOKEN_KEY); // never keep a readable copy
    return;
  }
  localStorage.setItem(TOKEN_KEY, t);
}

export function clearToken(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(SESSION_MARKER_KEY);
}

/** Auth for a hand-written fetch(): spread into headers and pass `credentials`. */
export function authHeaders(): Record<string, string> {
  if (COOKIE_MODE) return { "X-Requested-With": "fetch" };
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}
export const authCredentials: RequestCredentials | undefined = COOKIE_MODE ? "include" : undefined;

// Sesión vencida (401 con token). Antes: solo borraba el token y hacía
// `location.href = "/login"` en CADA request que fallara. Con el usuario aún en
// localStorage, la página (incluso /login) disparaba varias llamadas autenticadas
// a la vez (/auth/me, campanita, perfil realtor…) → varias recargas seguidas de
// /login ("carga 3 veces", se borra lo que escribes). Ahora: limpia token Y
// usuario, redirige UNA sola vez, y nunca si ya estás en /login.
let _expiring = false;
function expireSession(): void {
  clearToken();
  auth.clear();
  if (_expiring) return;
  const path = window.location.pathname;
  if (path === "/login" || path.startsWith("/login/")) return;
  _expiring = true;
  window.location.href = `/login?redirect=${encodeURIComponent(path + window.location.search)}`;
}

type FetchOptions = RequestInit & { skipAuth?: boolean };

/** Texto legible del cuerpo de un error de la API. FastAPI manda `detail` como string
 *  (HTTPException) o como lista de {loc,msg} (validación 422); antes la lista terminaba
 *  en pantalla como "[object Object]" (Ken 15-dic, al publicar un evento). */
export function mensajeDeError(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const { detail, message } = err as { detail?: unknown; message?: unknown };
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    const partes = detail
      .map((d) => {
        if (typeof d === "string") return d;
        if (!d || typeof d !== "object") return "";
        const { loc, msg } = d as { loc?: unknown; msg?: unknown };
        const txt = typeof msg === "string" ? msg.replace(/^Value error,\s*/i, "") : "";
        const campo = Array.isArray(loc) ? loc.filter((x) => x !== "body").join(".") : "";
        return txt ? (campo ? `${campo}: ${txt}` : txt) : "";
      })
      .filter(Boolean);
    if (partes.length) return partes.join(" · ");
  } else if (detail && typeof detail === "object") {
    const inner = (detail as { message?: unknown; msg?: unknown }).message ?? (detail as { msg?: unknown }).msg;
    if (typeof inner === "string" && inner) return inner;
  }
  return typeof message === "string" && message ? message : null;
}

export async function apiFetch<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { skipAuth, ...init } = options;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string> | undefined),
  };
  // FormData debe fijar su propio Content-Type con boundary multipart. Forzar
  // application/json rompe el parseo del archivo en el backend (UploadFile → 422).
  if (init.body instanceof FormData) delete headers["Content-Type"];

  const token = getToken();
  if (!skipAuth) Object.assign(headers, authHeaders());

  // skipAuth = llamada pública → request totalmente anónimo (ni header ni
  // credentials). En cookie-mode `authCredentials='include'`; mandarlo a un
  // endpoint público cross-origin que no responde `access-control-allow-credentials`
  // (p.ej. /barrios?fields=map servido desencadena un fallo CORS) tumba el fetch
  // → los polígonos no cargaban estando logueado. 'omit' evita el preflight credentialed.
  const creds = init.credentials ?? (skipAuth ? "omit" : authCredentials);
  const res = await fetch(url, { ...init, headers, credentials: creds });

  if (res.status === 401) {
    // Only act when a session actually expired (a token was sent). The MLS is
    // public — anonymous users on public pages must not be redirected.
    if (typeof window !== "undefined" && token) expireSession();
    throw new Error("Sesión expirada. Por favor inicia sesión nuevamente.");
  }

  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const err = await res.json();
      msg = mensajeDeError(err) ?? msg;
    } catch {
      // ignore parse error
    }
    throw Object.assign(new Error(msg), { status: res.status });
  }

  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}
