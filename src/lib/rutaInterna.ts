/**
 * Devuelve `v` solo si es una ruta de ESTE sitio; si no, null. Para `?redirect=` y `?volver=`.
 * Rechaza "//otro.com", "/\otro.com" y los que esconden eso con tabs o saltos de línea
 * ("/\t/otro.com": el navegador quita esos caracteres antes de navegar).
 */
export function rutaInterna(v: string | null | undefined): string | null {
  if (!v || v.length > 500 || !v.startsWith("/")) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0020\u007f\\]/.test(v) || v.startsWith("//")) return null;
  try {
    const base = "https://interno.invalid";
    if (new URL(v, base).origin !== base) return null;
  } catch {
    return null;
  }
  return v;
}

// El enlace de acceso por correo se abre en otra pestaña: el destino pedido (?redirect=) se
// guarda aquí al enviarlo y se recupera al verificar (mismo navegador, hasta 30 minutos).
const DESTINO_KEY = "ms_destino_login";

export function guardarDestinoLogin(ruta: string | null | undefined): void {
  try {
    const ok = rutaInterna(ruta);
    if (ok) localStorage.setItem(DESTINO_KEY, JSON.stringify({ ruta: ok, t: Date.now() }));
    else localStorage.removeItem(DESTINO_KEY);
  } catch { /* sin almacenamiento */ }
}

export function tomarDestinoLogin(): string | null {
  try {
    const crudo = localStorage.getItem(DESTINO_KEY);
    localStorage.removeItem(DESTINO_KEY);
    if (!crudo) return null;
    const d = JSON.parse(crudo) as { ruta?: string; t?: number };
    if (!d.t || Date.now() - d.t > 30 * 60_000) return null;
    return rutaInterna(d.ruta);
  } catch {
    return null;
  }
}
