// Editor del realtor: a cada espacio del plano se le asigna una foto del aviso. Con eso la vista
// 3D pública abre ese espacio con su foto y, cuando el sistema lo genera, con su video corto.
// Solo los inmuebles con vista 3D asignada (3 incluidas + adicionales pagadas): si no, se explica dónde activarla.
import { useEffect, useMemo, useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import type { FloorPlan } from "@/lib/floorplan";
import { planSpots } from "@/lib/floorplan3d";
import { useT } from "@/lib/i18n";

type RoomMedia = { foto?: string; video?: string; estado?: string };
type Tour3DEstado = { habilitado: boolean; fotos: string[]; rooms: Record<string, RoomMedia>; version?: string };

export function Tour3DFotos({ listingId, plan }: { listingId: string; plan: FloorPlan }) {
  const t = useT();
  const qc = useQueryClient();
  const url = `${API_BASE_URL}/realtor/listings/${listingId}/tour3d`;
  const q = useQuery({ queryKey: ["realtor", "tour3d", listingId], queryFn: () => apiFetch<Tour3DEstado>(url) });
  const espacios = useMemo(() => planSpots(plan), [plan]);
  const variosPisos = plan.levels.length > 1;
  const [sel, setSel] = useState<Record<string, string>>({});
  const [abierto, setAbierto] = useState<string | null>(null);
  // Lo último que llegó del servidor. Un refresco en segundo plano solo reemplaza la selección si
  // el realtor no tiene cambios sin guardar (antes los borraba).
  const base = useRef("{}");
  useEffect(() => {
    if (!q.data) return;
    const servidor = Object.fromEntries(Object.entries(q.data.rooms).flatMap(([k, m]) => (m.foto ? [[k, m.foto]] : [])));
    setSel((actual) => (JSON.stringify(actual) === base.current || base.current === "{}" && !Object.keys(actual).length ? servidor : actual));
    base.current = JSON.stringify(servidor);
  }, [q.data]);
  const guardar = useMutation({
    // version: si otra pestaña guardó entre tanto, el servidor responde 409 en vez de pisar su cambio
    mutationFn: (rooms: Record<string, string>) => apiFetch(url, { method: "PUT", body: JSON.stringify({ rooms, version: q.data?.version }) }),
    // el prefijo también refresca el panel "Vista 3D de tus inmuebles" (cuántos espacios llevan foto)
    onSuccess: (_r, rooms) => {
      base.current = JSON.stringify(rooms);
      void qc.invalidateQueries({ queryKey: ["realtor", "tour3d"] });
      void qc.invalidateQueries({ queryKey: ["listing-drawer"] });   // la ficha pública abierta en esta sesión
    },
  });

  if (q.isLoading) return <p className="text-xs text-[#6B6B6B]">{t("Cargando la vista 3D…", "Loading the 3D view…")}</p>;
  if (q.isError || !q.data) return <p className="text-xs text-[#B42318]">{t("No pudimos cargar la vista 3D. Recarga la página.", "We couldn't load the 3D view. Reload the page.")}</p>;
  if (!q.data.habilitado) {
    return (
      <p className="rounded-lg bg-[#F5F5F5] px-3 py-2.5 text-[13px] leading-snug text-[#3A3D3A]">
        {t("Este inmueble no tiene vista 3D activa. Las agencias que patrocinan una comuna la activan en Mis listings, en «Vista 3D de tus inmuebles».",
           "This listing has no active 3D view. Agencies that sponsor a comuna turn it on in My listings, under “3D view of your listings”.")}
      </p>
    );
  }
  const { fotos, rooms } = q.data;
  if (!fotos.length) {
    return <p className="text-[13px] text-[#6B6B6B]">{t("Sube fotos del inmueble y guarda; después eliges aquí cuál corresponde a cada espacio.", "Upload photos of the property and save; then pick here which one matches each space.")}</p>;
  }
  // solo se guardan espacios que siguen existiendo en el plano
  const vigentes = Object.fromEntries(espacios.flatMap((e) => (sel[e.key] ? [[e.key, sel[e.key]]] : [])));
  // un clip fallido se reintenta guardando de nuevo, aunque la foto sea la misma
  const hayFallido = Object.keys(vigentes).some((k) => rooms[k]?.estado === "error" && rooms[k]?.foto === vigentes[k]);
  const cambio = hayFallido || JSON.stringify(vigentes) !== JSON.stringify(Object.fromEntries(Object.entries(rooms).flatMap(([k, m]) => (m.foto ? [[k, m.foto]] : []))));
  const estado = (k: string) => {
    const m = rooms[k];
    if (!m?.foto || m.foto !== sel[k]) return null;
    return m.video ? t("Video listo", "Video ready") : m.estado === "error" ? t("El video falló: guarda para reintentar", "Video failed: save to retry") : t("Video en preparación", "Video in progress");
  };

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-snug text-[#3A3D3A]">
        {t("Elige la foto de cada espacio. En la vista 3D, quien toque ese espacio la verá, y preparamos un video corto a partir de ella.",
           "Pick the photo for each space. In the 3D view, whoever taps that space will see it, and we prepare a short video from it.")}
      </p>
      <ul className="space-y-2">
        {espacios.map((e) => (
          <li key={e.key} className="rounded-lg border border-[#E6E6E6] p-2.5">
            <div className="flex items-center gap-3">
              {sel[e.key]
                ? <img src={sel[e.key]} alt="" className="h-12 w-16 flex-none rounded-md object-cover" />
                : <div className="h-12 w-16 flex-none rounded-md bg-[#F0F0F0]" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-[#1F1F1F]">{e.name}{variosPisos ? ` · ${e.level}` : ""}</p>
                <p className="text-xs text-[#6B6B6B]">{estado(e.key) ?? (sel[e.key] ? t("Sin guardar", "Not saved") : t("Sin foto", "No photo"))}</p>
              </div>
              <button type="button" onClick={() => setAbierto(abierto === e.key ? null : e.key)} aria-expanded={abierto === e.key}
                      className="min-h-[40px] rounded-lg border border-[#DADADA] px-3 text-xs font-semibold text-[#1F1F1F]">
                {sel[e.key] ? t("Cambiar", "Change") : t("Elegir foto", "Pick photo")}
              </button>
            </div>
            {abierto === e.key && (
              <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {fotos.map((f) => (
                  <button key={f} type="button" aria-pressed={sel[e.key] === f} aria-label={t("Usar esta foto", "Use this photo")}
                          onClick={() => { setSel((s) => ({ ...s, [e.key]: f })); setAbierto(null); }}
                          className={`overflow-hidden rounded-md border-2 ${sel[e.key] === f ? "border-[#0F8A4F]" : "border-transparent"}`}>
                    <img src={f} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                  </button>
                ))}
                {sel[e.key] && (
                  <button type="button" onClick={() => { setSel((s) => { const n = { ...s }; delete n[e.key]; return n; }); setAbierto(null); }}
                          className="aspect-[4/3] rounded-md border border-dashed border-[#DADADA] text-[11px] font-medium text-[#6B6B6B]">
                    {t("Quitar", "Remove")}
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        <button type="button" disabled={!cambio || guardar.isPending} onClick={() => guardar.mutate(vigentes)}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0F8A4F] px-4 text-sm font-semibold text-white disabled:opacity-50">
          {guardar.isPending ? t("Guardando…", "Saving…") : t("Guardar fotos de la vista 3D", "Save 3D view photos")}
        </button>
        {guardar.isError && <span className="text-xs text-[#B42318]">{t("No se pudo guardar. Si tienes esta vista abierta en otra pestaña, recarga la página y vuelve a intentar.", "Couldn't save. If this view is open in another tab, reload the page and try again.")}</span>}
        {guardar.isSuccess && !cambio && <span className="text-xs text-[#0F8A4F]">{t("Guardado", "Saved")}</span>}
      </div>
    </div>
  );
}
