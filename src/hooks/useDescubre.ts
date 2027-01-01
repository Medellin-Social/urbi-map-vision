import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { API_BASE_URL } from "@/config/api";
import { apiFetch } from "@/lib/apiClient";
import { URL_HOTSPOTS, type HotspotD } from "@/lib/hotspots";
import { useT } from "@/lib/i18n";
import { useSesion } from "@/components/perfil/PersonaSwitcher";
import { sumarDias, type EventoD, type GrupoId, type Guardado, type Modo, type NegocioD, type OfertaD, type PaginaNegocio, type Preferencias, type Punto, type Reel, type Seguido, type TipoGuardado } from "@/lib/descubre";

const CUENTA = `${API_BASE_URL}/cuenta`;
export type NegociosResp = { total: number; grupos: Partial<Record<GrupoId, number>>; negocios: NegocioD[] };

export function useNegociosDescubre(modo: Modo, grupo: GrupoId | null, q: string, limit: number, yo: Punto | null = null) {
  const p = new URLSearchParams({ modo, limit: String(limit) });
  if (grupo) p.set("grupo", grupo);
  if (q) p.set("q", q);
  // ~100 m de precisión: basta para ordenar y no manda el punto exacto de la persona.
  if (yo) { p.set("lat", yo.lat.toFixed(3)); p.set("lon", yo.lon.toFixed(3)); }
  return useQuery<NegociosResp>({
    queryKey: ["descubre", "negocios", p.toString()], queryFn: () => apiFetch(`${API_BASE_URL}/descubre/negocios?${p}`),
    placeholderData: (previo) => previo,
  });
}
export const useOfertasDescubre = (yo: Punto | null = null) => {
  const cerca = yo ? `?lat=${yo.lat.toFixed(3)}&lon=${yo.lon.toFixed(3)}` : "";
  return useQuery<OfertaD[]>({ queryKey: ["descubre", "ofertas", cerca], queryFn: () => apiFetch(`${API_BASE_URL}/descubre/ofertas${cerca}`) });
};

export const useHotspots = () => useQuery<HotspotD[]>({ queryKey: ["descubre", "hotspots"], queryFn: () => apiFetch(URL_HOTSPOTS) });

// fecha_hasta se compara con la hora de inicio: se pide un día más y porDia() recorta.
export const useEventosDescubre = (desde: string, hasta: string) =>
  useQuery<EventoD[]>({
    queryKey: ["descubre", "eventos", desde, hasta],
    queryFn: async () => (await apiFetch<{ eventos: EventoD[] }>(
      `${API_BASE_URL}/comunidad/todos/eventos?fecha_desde=${desde}&fecha_hasta=${sumarDias(hasta, 1)}&limit=200`)).eventos,
  });

export function useGuardados() {
  const user = useSesion();
  return useQuery<Guardado[]>({ queryKey: ["guardados", user?.email], queryFn: () => apiFetch(`${CUENTA}/guardados`), enabled: !!user });
}

export function usePreferencias() {
  const user = useSesion();
  const qc = useQueryClient();
  const t = useT();
  const clave = ["consumidor-prefs", user?.email];
  const q = useQuery<Preferencias | null>({ queryKey: clave, queryFn: () => apiFetch(`${CUENTA}/preferencias`), enabled: !!user });
  const guardar = useMutation({
    mutationFn: (p: Preferencias) => apiFetch<Preferencias>(`${CUENTA}/preferencias`, { method: "PUT", body: JSON.stringify(p) }),
    onSuccess: (p) => qc.setQueryData(clave, p),
    onError: (e) => toast.error((e as Error).message || t("No pudimos guardar tus preferencias.", "We couldn't save your preferences.")),
  });
  return { ...q, guardar };
}

const volver = () => window.location.pathname + window.location.search;

/** Guardar, quitar y poner fecha. Sin sesión lleva a entrar y vuelve a la misma página. */
export function useGuardar() {
  const user = useSesion();
  const qc = useQueryClient();
  const t = useT();
  const { data = [] } = useGuardados();
  const m = useMutation({
    mutationFn: ({ tipo, id, quitar, fecha }: { tipo: TipoGuardado; id: number; quitar?: boolean; fecha?: string | null }) =>
      apiFetch<void>(`${CUENTA}/guardados/${tipo}/${id}`, quitar ? { method: "DELETE" } : { method: "PUT", body: JSON.stringify({ fecha_plan: fecha ?? null }) }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["guardados"] });
      if (!v.quitar && v.fecha === undefined) toast.success(v.tipo === "oferta"
        ? t("Oferta guardada. Está en Mi plan.", "Deal saved. It's in My plan.") : t("Guardado en Mi plan.", "Saved to My plan."));
    },
    onError: (e) => toast.error((e as Error).message || t("No pudimos guardarlo. Intenta de nuevo.", "We couldn't save it. Try again.")),
  });
  return {
    guardado: (tipo: TipoGuardado, id: number) => data.some((g) => g.tipo === tipo && g.id === id),
    pendiente: m.isPending,
    poner: (id: number, tipo: TipoGuardado, fecha: string | null) => m.mutate({ tipo, id, fecha }),
    quitar: (tipo: TipoGuardado, id: number) => m.mutate({ tipo, id, quitar: true }),
    alternar: (tipo: TipoGuardado, id: number) => {
      if (!user) { window.location.assign(`/login?redirect=${encodeURIComponent(volver())}`); return; }
      m.mutate({ tipo, id, quitar: data.some((g) => g.tipo === tipo && g.id === id) });
    },
  };
}

export const usePaginaNegocio = (id: number) =>
  useQuery<PaginaNegocio>({ queryKey: ["descubre", "negocio", id], queryFn: () => apiFetch(`${API_BASE_URL}/descubre/negocios/${id}`), retry: false });

export function useReels(f: { barrio?: number | null; negocio?: number | null; limit?: number } = {}, activo = true) {
  const p = new URLSearchParams({ limit: String(f.limit ?? 12) });
  if (f.barrio) p.set("barrio_id", String(f.barrio));
  if (f.negocio) p.set("tienda_id", String(f.negocio));
  return useQuery<Reel[]>({ queryKey: ["descubre", "reels", p.toString()], queryFn: () => apiFetch(`${API_BASE_URL}/descubre/reels?${p}`), enabled: activo });
}

/** Seguir un barrio o un negocio: sus novedades aprobadas llegan a la campanita. */
export function useSeguir() {
  const user = useSesion();
  const qc = useQueryClient();
  const t = useT();
  const q = useQuery<Seguido[]>({ queryKey: ["seguidos", user?.email], queryFn: () => apiFetch(`${CUENTA}/seguidos`), enabled: !!user });
  const m = useMutation({
    mutationFn: ({ tipo, id, quitar }: { tipo: Seguido["tipo"]; id: number; quitar: boolean }) =>
      apiFetch<void>(`${CUENTA}/seguidos/${tipo}/${id}`, { method: quitar ? "DELETE" : "PUT" }),
    onSuccess: (_d, v) => {
      void qc.invalidateQueries({ queryKey: ["seguidos"] });
      if (!v.quitar) toast.success(t("Listo. Te avisamos en la campanita cuando haya novedades.", "Done. We'll let you know in the bell when there's news."));
    },
    onError: (e) => toast.error((e as Error).message || t("No pudimos guardarlo. Intenta de nuevo.", "We couldn't save it. Try again.")),
  });
  const lista = q.data ?? [];
  const sigue = (tipo: Seguido["tipo"], id: number) => lista.some((s) => s.tipo === tipo && s.id === id);
  return {
    lista, sigue, pendiente: m.isPending,
    alternar: (tipo: Seguido["tipo"], id: number) => {
      if (!user) { window.location.assign(`/login?redirect=${encodeURIComponent(volver())}`); return; }
      m.mutate({ tipo, id, quitar: sigue(tipo, id) });
    },
  };
}
