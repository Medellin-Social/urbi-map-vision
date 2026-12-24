import { useRouterState } from "@tanstack/react-router";
import { rutaInterna } from "@/lib/rutaInterna";

// Páginas donde "volver aquí" no tiene sentido: son las del propio acceso.
const PAGINAS_DE_ACCESO = /^\/(login|register|verify-email|forgot-password|reset-password)(\/|\?|$)/;

/**
 * Ruta a la que debe volver el usuario después de ingresar o registrarse: la página
 * donde está ahora (con su ?query), o `undefined` si está en una página de acceso.
 */
export function rutaDeRetorno(pathname: string, searchStr = ""): string | undefined {
  const ruta = rutaInterna(`${pathname}${searchStr}`);
  if (!ruta || PAGINAS_DE_ACCESO.test(ruta)) return undefined;
  return ruta;
}

/**
 * `search` para los enlaces a /login y /register de la barra: así, quien está en una
 * página de pago (o en cualquier otra) y la plataforma le pide ingresar, vuelve a esa
 * misma página al terminar. Úsalo como `<Link to="/login" search={useAuthSearch() as never}>`.
 */
export function useAuthSearch(): { redirect?: string } {
  const { pathname, searchStr } = useRouterState({ select: (s) => s.location });
  const redirect = rutaDeRetorno(pathname, searchStr);
  return redirect ? { redirect } : {};
}
