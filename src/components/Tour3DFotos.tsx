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
type Tour3DEstado = { habilitado: boolean; fotos: string[]; rooms: Record<string, RoomMedia>; version?: string; plan_listo?: boolean; max_espacios?: number; clips_restantes?: number };

export function Tour3DFotos({ listingId, plan }: { listingId: string; plan: FloorPlan }) {
  const t = useT();
  const qc = useQueryClient();
  const url = `${API_BASE_URL}/realtor/listings/${listingId}/tour3d`;
  const q = useQuery({ queryKey: ["realtor", "tour3d", listingId], queryFn: () => apiFetch<Tour3DEstado>(url) });
  const espacios = useMemo(() => planSpots(plan), [plan]);
  const variosPisos = plan.levels.length > 1;
  const [sel, setSelEstado] = useState<Record<string, string>>({});
  const selRef = useRef<Record<string, string>>({});
  const setSel = (v: Record<string, string> | ((s: Record<string, string>) => Record<string, string>)) => {
    selRef.current = typeof v === "function" ? v(selRef.current) : v;
    setSelEstado(selRef.current);
  };
  const [abierto, setAbierto] = useState<string | null>(null);
  // `base` = fotos y versión del servidor sobre las que el realtor está editando. Solo avanzan
  // cuando la selección se toma del servidor, al guardar, o al resolver un choque a propósito: si
  // avanzaran con cada refresco, un guardado viejo pasaría con la versión nueva y pisaría a otra pestaña.
  const base = useRef<{ fotos: string; version?: string } | null>(null);
  const [resolviendo, setResolviendo] = useState(false);   // trayendo lo último tras un choque
  const [choque, setChoque] = useState(false);
  const delServidor = (d: Tour3DEstado): Record<string, string> => Object.fromEntries(Object.entries(d.rooms).flatMap(([k, m]) => (m.foto ? [[k, m.foto]] : [])));
  // misma selección = mismas parejas espacio→foto, sin importar el orden en que llegaron
  const canon = (o: Record<string, string>) => JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  useEffect(() => {
    if (!q.data) return;
    const servidor = delServidor(q.data);
    const limpio = !base.current || canon(selRef.current) === base.current.fotos;
    if (limpio) { base.current = { fotos: canon(servidor), version: q.data.version }; selRef.current = servidor; setSel(servidor); }
    else if (canon(servidor) !== base.current!.fotos) setChoque(true);   // hay borrador y el servidor cambió: no se toca
  }, [q.data]);
  const guardar = useMutation({
    mutationFn: (rooms: Record<string, string>) => apiFetch<{ version?: string }>(url, { method: "PUT", body: JSON.stringify({ rooms, version: base.current?.version }) }),
    onSuccess: (r, rooms) => {
      base.current = { fotos: canon(rooms), version: r?.version };
      setSel(rooms);
      setChoque(false);
      // el prefijo también refresca el panel "Vista 3D de tus inmuebles" (cuántos espacios llevan foto)
      void qc.invalidateQueries({ queryKey: ["realtor", "tour3d"] });
      void qc.invalidateQueries({ queryKey: ["listing-drawer"] });   // la ficha pública abierta en esta sesión
    },
    onError: (e) => {
      // 412 = otra pestaña guardó: se trae lo último y el borrador se conserva hasta que la persona decida
      if ((e as { status?: number }).status === 412) { setChoque(true); setResolviendo(true); void q.refetch().finally(() => setResolviendo(false)); }
    },
  });
  // resolver el choque: quedarse con lo guardado, o insistir con lo propio sobre la versión nueva
  const usarGuardado = () => { if (!q.data) return; base.current = { fotos: canon(delServidor(q.data)), version: q.data.version }; setSel(delServidor(q.data)); setChoque(false); guardar.reset(); };
  const insistir = (rooms: Record<string, string>) => { if (q.data) base.current = { fotos: base.current?.fotos ?? "[]", version: q.data.version }; guardar.mutate(rooms); };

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
  const planListo = q.data.plan_listo !== false;
  const tope = q.data.max_espacios ?? 16;
  const sinClips = q.data.clips_restantes === 0;
  if (!fotos.length && !Object.keys(rooms).length) {
    return <p className="text-[13px] text-[#6B6B6B]">{t("Sube fotos del inmueble y guarda; después eliges aquí cuál corresponde a cada espacio.", "Upload photos of the property and save; then pick here which one matches each space.")}</p>;
  }
  // solo se guardan espacios que siguen existiendo en el plano
  // Lo que este editor no reconoce (su plano puede estar desactualizado frente a otra pestaña) se
  // manda de vuelta tal cual: quien decide si sigue siendo un espacio es el servidor, con el plano guardado.
  const conocidas = new Set(espacios.map((e) => e.key));
  const ajenos = Object.fromEntries(Object.entries(delServidor(q.data)).filter(([k]) => !conocidas.has(k)));
  const propios: Record<string, string> = Object.fromEntries(espacios.flatMap((e) => (sel[e.key] ? [[e.key, sel[e.key]]] : [])));
  const vigentes: Record<string, string> = { ...ajenos, ...propios };
  // un clip fallido se reintenta guardando de nuevo, aunque la foto sea la misma (si quedan videos)
  const hayFallido = !sinClips && Object.keys(propios).some((k) => rooms[k]?.estado === "error" && rooms[k]?.foto === propios[k]);
  const cambio = hayFallido || canon(vigentes) !== canon(delServidor(q.data));
  const estado = (k: string) => {
    const m = rooms[k];
    if (!m?.foto || m.foto !== sel[k]) return null;
    if (m.video) return t("Video listo", "Video ready");
    if (sinClips) return t("Con foto. Esta vista ya usó todos sus videos.", "Photo set. This view has used all its videos.");
    return m.estado === "error" ? t("El video falló: guarda para reintentar", "Video failed: save to retry") : t("Video en preparación", "Video in progress");
  };
  const usados = Object.keys(propios).length;
  // agregar = espacio sin foto todavía; cambiar o quitar siempre se puede
  const bloqueado = (k: string) => !sel[k] && (!planListo || usados >= tope);

  return (
    <div className="space-y-3">
      <p className="text-[13px] leading-snug text-[#3A3D3A]">
        {t("Elige la foto de cada espacio. En la vista 3D, quien toque ese espacio la verá, y preparamos un video corto a partir de ella.",
           "Pick the photo for each space. In the 3D view, whoever taps that space will see it, and we prepare a short video from it.")}
      </p>
      {!planListo && (
        <p className="rounded-lg bg-[#FFF4E5] px-3 py-2.5 text-[13px] leading-snug text-[#7A4B00]">
          {t("El plano de este inmueble está oculto, así que la vista 3D no se muestra. Puedes quitar fotos; para agregar o cambiar, vuelve a mostrar el plano.",
             "This listing's floor plan is hidden, so the 3D view is not shown. You can remove photos; to add or change them, show the plan again.")}
        </p>
      )}
      <p className="text-xs text-[#6B6B6B]">{t(`${usados} de ${tope} espacios con foto`, `${usados} of ${tope} spaces with a photo`)}</p>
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
                      disabled={bloqueado(e.key)} title={bloqueado(e.key) && planListo ? t(`Máximo ${tope} espacios con foto`, `Up to ${tope} spaces with a photo`) : undefined}
                      className="min-h-[40px] rounded-lg border border-[#DADADA] px-3 text-xs font-semibold text-[#1F1F1F] disabled:opacity-40">
                {sel[e.key] ? t("Cambiar", "Change") : t("Elegir foto", "Pick photo")}
              </button>
            </div>
            {abierto === e.key && (
              <div className="mt-2.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {planListo && fotos.map((f) => (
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
      {choque && (
        <div role="alert" className="space-y-2 rounded-lg border border-[#F0C36D] bg-[#FFF8E6] px-3 py-2.5 text-[13px] leading-snug text-[#5C3B00]">
          <p>{t("Estas fotos se cambiaron en otra pestaña o dispositivo mientras editabas. Tus cambios siguen aquí sin guardar.",
                "These photos were changed in another tab or device while you were editing. Your changes are still here, unsaved.")}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={resolviendo || q.isFetching} onClick={usarGuardado} className="min-h-[40px] rounded-lg border border-[#DADADA] bg-white px-3 text-xs font-semibold text-[#1F1F1F] disabled:opacity-50">
              {t("Ver lo que se guardó", "Show what was saved")}
            </button>
            <button type="button" disabled={guardar.isPending || resolviendo || q.isFetching} onClick={() => insistir(vigentes)} className="min-h-[40px] rounded-lg bg-[#0F8A4F] px-3 text-xs font-semibold text-white disabled:opacity-50">
              {t("Guardar mis cambios encima", "Save my changes over it")}
            </button>
          </div>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button type="button" disabled={!cambio || guardar.isPending || choque} onClick={() => guardar.mutate(vigentes)}
                className="inline-flex min-h-[44px] items-center rounded-lg bg-[#0F8A4F] px-4 text-sm font-semibold text-white disabled:opacity-50">
          {guardar.isPending ? t("Guardando…", "Saving…") : t("Guardar fotos de la vista 3D", "Save 3D view photos")}
        </button>
        {guardar.isError && !choque && <span className="text-xs text-[#B42318]">{guardar.error instanceof Error && (guardar.error as { status?: number }).status && (guardar.error as { status?: number }).status! < 500 ? guardar.error.message : t("No se pudo guardar. Intenta de nuevo.", "Couldn't save. Try again.")}</span>}
        {guardar.isSuccess && !cambio && <span className="text-xs text-[#0F8A4F]">{t("Guardado", "Saved")}</span>}
      </div>
    </div>
  );
}
