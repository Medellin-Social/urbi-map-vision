// Vista 3D por inmueble — panel del realtor (beneficio del patrocinio de comuna).
// 3 vistas incluidas por agencia: el realtor elige a qué inmuebles van, una por una.
// Cada vista adicional es un pago aparte. Reglas: api/services/tour3d_service.py.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Box, Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useT } from "@/lib/i18n";
import { C } from "@/routes/realtor/_kit";

type Tour3DListing = {
  id: string; titulo: string; plan_listo: boolean;
  tour3d: "incluido" | "extra" | null; activa: boolean;
  /** Qué se le puede ofrecer a este aviso según el cupo de SU agencia. */
  oferta: "incluida" | "extra" | null; otra_agencia?: boolean;
  con_foto: number; con_video: number;
};
export type Tour3DEstado = {
  habilitado: boolean; incluidas: number; usadas: number; disponibles: number;
  precio_extra_usd: number; modo_pago: "ghl_stripe" | "simulado" | "no_disponible";
  listings: Tour3DListing[];
};

const KEY = ["realtor", "tour3d"];

export function Tour3DPanel() {
  const t = useT();
  const qc = useQueryClient();
  const { data } = useQuery<Tour3DEstado>({ queryKey: KEY, queryFn: () => apiFetch<Tour3DEstado>(API_ENDPOINTS.tour3dEstado) });
  const [confirmando, setConfirmando] = useState<string | null>(null);

  const post = (url: string, listing_id: string) => apiFetch(url, { method: "POST", body: JSON.stringify({ listing_id }) });
  const refrescar = () => { void qc.invalidateQueries({ queryKey: KEY }); void qc.invalidateQueries({ queryKey: ["listing-drawer"] }); };
  const fallo = (e: unknown) => toast.error(e instanceof Error ? e.message : t("No se pudo completar", "Could not complete"));

  const activar = useMutation({
    mutationFn: (id: string) => post(API_ENDPOINTS.tour3dActivar, id),
    onSuccess: () => { setConfirmando(null); refrescar(); toast.success(t("Vista 3D activada. Ahora elige la foto de cada espacio en Editar.", "3D view on. Now pick each room's photo in Edit.")); },
    onError: fallo,
  });
  const comprar = useMutation({
    mutationFn: async (id: string) => {
      const r = await apiFetch<{ modo: string; checkout_url?: string }>(API_ENDPOINTS.tour3dCheckout, { method: "POST", body: JSON.stringify({ listing_id: id }) });
      if (r.checkout_url) { window.location.href = r.checkout_url; return "redirigido" as const; }
      await post(API_ENDPOINTS.tour3dConfirmarSimulado, id);
      return "activada" as const;
    },
    onSuccess: (r) => { if (r === "redirigido") return; refrescar(); toast.success(t("Vista 3D adicional activada.", "Extra 3D view on.")); },
    onError: fallo,
  });
  const quitar = useMutation({
    mutationFn: (id: string) => post(API_ENDPOINTS.tour3dQuitar, id),
    onSuccess: () => { refrescar(); toast.success(t("Vista 3D oculta en el aviso.", "3D view hidden on the listing.")); },
    onError: fallo,
  });

  // Solo agencias con patrocinio de comuna (por ahora no se ofrece al resto).
  if (!data?.habilitado || data.listings.length === 0) return null;
  const busy = activar.isPending || comprar.isPending || quitar.isPending;
  const btn = "inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 text-[13px] font-semibold transition disabled:opacity-50";

  return (
    <section className="mb-6 rounded-2xl border p-4 sm:p-5" style={{ borderColor: C.line, background: C.card }} data-testid="tour3d-panel">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-semibold" style={{ color: C.ink }}>
            <Box className="h-4 w-4" style={{ color: C.brand }} aria-hidden />
            {t("Vista 3D de tus inmuebles", "3D view of your listings")}
          </h2>
          <p className="mt-1 text-[13px] leading-snug" style={{ color: C.sub }}>
            {t(
              `Tu patrocinio de comuna incluye ${data.incluidas} vistas 3D. Elige tus mejores inmuebles, uno por uno. Cada vista adicional cuesta US$${data.precio_extra_usd}.`,
              `Your comuna sponsorship includes ${data.incluidas} 3D views. Pick your best listings, one at a time. Each extra view is US$${data.precio_extra_usd}.`,
            )}
          </p>
        </div>
        <span className="rounded-full px-3 py-1 text-[13px] font-semibold tabular-nums" style={{ background: C.soft, color: C.ink }} data-testid="tour3d-cupo">
          {t(`${data.disponibles} de ${data.incluidas} disponibles`, `${data.disponibles} of ${data.incluidas} left`)}
        </span>
      </div>

      <ul className="mt-4 divide-y" style={{ borderColor: C.line }}>
        {data.listings.map((l) => (
          <li key={l.id} className="py-3" style={{ borderColor: C.line }}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" style={{ color: C.ink }}>{l.titulo}</p>
                {l.tour3d && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs" style={{ color: l.activa ? C.brand : C.muted }}>
                    {l.activa && <Check className="h-3.5 w-3.5" aria-hidden />}
                    {l.activa ? t("Vista 3D activa", "3D view on") : t("Vista 3D oculta", "3D view hidden")}
                    {" · "}{l.tour3d === "extra" ? t("adicional", "extra") : t("incluida", "included")}
                  </p>
                )}
                {l.tour3d && l.activa && (
                  <p className="mt-0.5 text-xs" style={{ color: C.muted }}>
                    {l.con_foto === 0
                      ? t("Falta elegir la foto de cada espacio: Editar → Vista 3D.", "Pick each room's photo: Edit → 3D view.")
                      : t(`${l.con_foto} espacios con foto · ${l.con_video} con video`, `${l.con_foto} rooms with a photo · ${l.con_video} with video`)}
                  </p>
                )}
                {l.otra_agencia && (
                  <p className="mt-0.5 text-xs" style={{ color: C.muted }}>{t("Su vista 3D es de otra agencia. Escríbenos para revisarla.", "Its 3D view belongs to another agency. Message us to review it.")}</p>
                )}
                {!l.tour3d && !l.otra_agencia && !l.plan_listo && (
                  <p className="mt-0.5 text-xs" style={{ color: C.muted }}>{t("Primero dibuja, confirma y muestra el plano en Editar.", "Draw, confirm and show the floor plan in Edit first.")}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {l.tour3d && l.activa && (
                  <button type="button" className={btn} style={{ color: C.sub }} disabled={busy} onClick={() => quitar.mutate(l.id)}>{t("Ocultar", "Hide")}</button>
                )}
                {l.tour3d && !l.activa && (
                  <button type="button" className={btn} style={{ border: `1px solid ${C.line}`, color: C.ink }} disabled={busy} onClick={() => activar.mutate(l.id)}>{t("Volver a mostrar", "Show again")}</button>
                )}
                {l.oferta === "incluida" && (confirmando === l.id ? (
                  <>
                    <button type="button" className={`${btn} text-white`} style={{ background: C.brand }} disabled={busy} onClick={() => activar.mutate(l.id)}>
                      {activar.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t("Confirmar: usa 1 vista incluida", "Confirm: uses 1 included view")}
                    </button>
                    <button type="button" className={btn} style={{ color: C.sub }} onClick={() => setConfirmando(null)}>{t("Cancelar", "Cancel")}</button>
                  </>
                ) : (
                  <button type="button" className={btn} style={{ border: `1px solid ${C.brand}`, color: C.brand }} disabled={busy} onClick={() => setConfirmando(l.id)}>{t("Usar una vista incluida", "Use an included view")}</button>
                ))}
                {l.oferta === "extra" && (data.modo_pago === "no_disponible" ? (
                  <span className="text-xs" style={{ color: C.muted }}>{t(`Vista adicional US$${data.precio_extra_usd}: escríbenos para activarla.`, `Extra view US$${data.precio_extra_usd}: message us to turn it on.`)}</span>
                ) : (
                  <button type="button" className={`${btn} text-white`} style={{ background: C.ink }} disabled={busy} onClick={() => comprar.mutate(l.id)}>
                    {comprar.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t(`Agregar vista 3D · US$${data.precio_extra_usd}`, `Add 3D view · US$${data.precio_extra_usd}`)}
                  </button>
                ))}
              </div>
            </div>
            {confirmando === l.id && (
              <p className="mt-2 text-xs" style={{ color: C.muted }}>{t("No se puede pasar después a otro inmueble.", "It cannot be moved to another listing later.")}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
