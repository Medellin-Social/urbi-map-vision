import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { API_ENDPOINTS } from "@/config/api";
import { BARRIOS } from "@/components/comunidad/BarrioContext";
import { destinoReferido, utmDe, CODIGO_RE } from "@/lib/referido";

/**
 * Enlace corto de afiliados y embajadores: medellinsocial.com/<codigo>
 *
 * Las páginas del sitio (/planes, /barrio/..., /login...) tienen prioridad sobre esta ruta, y los códigos
 * reservados no se pueden registrar (api/services/referido_comun.py), así que aquí solo llega un código.
 *  - Código válido  → redirige (en el servidor, sin parpadeo) a la página que le toca, con `ref` y UTM.
 *  - Código que no existe → 404 normal del sitio.
 *  - La API no responde (o todavía no tiene este endpoint) → se manda al inicio con `ref`: el código igual
 *    queda guardado y se valida al atribuir.
 */
type Resolucion = { tipo: "afiliado" | "embajador"; codigo: string; nombre: string | null; barrio_id: number | null };

// Mensaje exacto con el que la API dice «este código no existe» (api/routers/afiliados.py → resolver).
// Un 404 con otro texto es otra cosa (p. ej. una API vieja sin el endpoint): no se tapa con un 404 falso.
const CODIGO_NO_EXISTE = "Código no encontrado";

export const Route = createFileRoute("/$codigo")({
  beforeLoad: async ({ params, location }) => {
    const codigo = params.codigo;
    if (!CODIGO_RE.test(codigo)) throw notFound();
    let r: Resolucion | null = null;
    let noExiste = false;
    try {
      const res = await fetch(API_ENDPOINTS.afiliadosResolver(codigo));
      if (res.ok) {
        r = (await res.json()) as Resolucion;
      } else if (res.status === 404) {
        const cuerpo = (await res.json().catch(() => null)) as { detail?: string } | null;
        noExiste = cuerpo?.detail === CODIGO_NO_EXISTE;
      }
    } catch {
      r = null; // red caída o API en error: sigue el plan B
    }
    if (noExiste) throw notFound();
    if (!r) throw redirect({ href: `/?ref=${encodeURIComponent(codigo)}&via=enlace_corto` });
    const slug = r.barrio_id == null ? undefined : BARRIOS.find((b) => b.barrio_id === r!.barrio_id)?.slug;
    throw redirect({ href: destinoReferido(r, slug, utmDe(location.searchStr ?? "")) });
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex, nofollow" }] }),
  component: () => null,
});
