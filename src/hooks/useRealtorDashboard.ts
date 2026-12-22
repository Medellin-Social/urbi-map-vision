import { prepararFoto } from "@/lib/fotos";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { realtorApi, type ItemPool, type PermisoAbierto, type ZonaNivel, type VistaGuardadaInput, type VistaGuardadaPatch } from "@/lib/realtorApi";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";

export type EmbudoZona = {
  zona_codigo: string; zona_nombre: string; nivel: string;
  vistas_mapa: number; aperturas_detalle: number; favoritos: number; visitas: number;
};
export type Embudo = {
  vistas_mapa: number; aperturas_detalle: number; favoritos: number; visitas: number;
  zonas: EmbudoZona[];
};

/** Embudo de demanda (30d) de las zonas patrocinadas: vistas→detalle→favoritos→visitas. */
export function useEmbudo() {
  return useQuery({
    queryKey: ["realtor", "embudo"],
    queryFn: () => apiFetch<Embudo>(`${API_BASE_URL}/realtor/embudo`),
    staleTime: 5 * 60 * 1000,
  });
}

export type ResultadosMes = {
  mes: string; leads: number; tomados: number; visitas_pedidas: number; visitas_realizadas: number;
  ofertas: number; vistas: number; cierres: number; resp_horas: number | null;
};
type YoVsProm = { yo: number | null; promedio: number | null };
export type ResultadosListing = {
  id: string; titulo: string; precio: number | null; operacion: string | null; barrio: string | null;
  cover_url: string | null; dias_publicado: number; vistas_30d: number; favoritos: number; visitas_30d: number;
};
export type Resultados = {
  por_mes: ResultadosMes[];
  vs_promedio: {
    n_realtors: number;
    aceptacion_pct: YoVsProm; respuesta_horas: YoVsProm; asistencia_pct: YoVsProm; cierres_12m: YoVsProm;
  };
  puntaje: {
    tiene: boolean;
    partes: Record<"cierres" | "velocidad" | "aceptacion", { puntos: number; max: number }> | null;
  };
  listings: ResultadosListing[];
};

/** Resultados periódicos: 6 meses, tú vs promedio, partes del puntaje, tracción por inmueble. */
export function useResultados() {
  return useQuery({
    queryKey: ["realtor", "resultados"],
    queryFn: () => apiFetch<Resultados>(`${API_BASE_URL}/realtor/resultados`),
    staleTime: 5 * 60 * 1000,
  });
}

export function useRealtorPerfil(enabled = true) {
  return useQuery({
    queryKey: ["realtor", "perfil"],
    queryFn: () => realtorApi.getPerfil(),
    staleTime: 5 * 60 * 1000,
    enabled,
  });
}

export function useRealtorAsignados() {
  return useQuery({
    queryKey: ["realtor", "asignados"],
    queryFn: () => realtorApi.getAsignados(),
    staleTime: 60 * 1000,
  });
}

export function useRealtorPool() {
  return useQuery({
    queryKey: ["realtor", "pool"],
    queryFn: () => realtorApi.getPool(),
    staleTime: 30 * 1000,
  });
}

/** Propietarios de mi zona que buscan realtor (y los que ya son míos por esta vía). */
export function useAbiertos() {
  return useQuery({
    queryKey: ["realtor", "abiertos"],
    queryFn: () => realtorApi.getAbiertos(),
    staleTime: 30 * 1000,
  });
}

/** Propietarios que esperan mi decisión: asignados nuevos + pool abierto sin responder. */
export function usePropietariosPorDecidir(): number {
  const { data: asignados } = useRealtorAsignados();
  const { data: abiertos } = useAbiertos();
  return (asignados?.filter((a) => a.estado === "asignado").length ?? 0)
    + (abiertos?.filter((a) => a.mi_estado === null).length ?? 0);
}

function useAccionAbierto<V, R>(mutationFn: (v: V) => Promise<R>, aviso: (r: R, v: V) => string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (r, v) => { toast.success(aviso(r, v)); },
    onError: (e: unknown) => { toast.error(e instanceof Error ? e.message : "No se pudo guardar. Intenta de nuevo."); },
    // También si falla: lo más común es que otro realtor se lo acabe de quedar.
    onSettled: () => Promise.all(["abiertos", "asignados", "listings"].map((k) => qc.invalidateQueries({ queryKey: ["realtor", k] }))),
  });
}

export const useResponderAbierto = () => useAccionAbierto(
  ({ id, interesa }: { id: string; interesa: boolean }) => realtorApi.responderAbierto(id, interesa),
  (_, { interesa }) => (interesa ? "Ya ves el teléfono del propietario." : "Listo, quedó en Descartados por si cambias de opinión."));

export const useQuedarmeAbierto = () => useAccionAbierto(
  ({ id, puntos }: { id: string; puntos: PermisoAbierto }) => realtorApi.quedarmeAbierto(id, puntos),
  (r) => (r.estado === "borrador" ? "Es tuyo. Completa la ficha para publicarlo." : "Es tuyo. También lo ves en Mis listings."));

export const useSoltarAbierto = () => useAccionAbierto(
  (id: string) => realtorApi.soltarAbierto(id), () => "Listo, ya no está a tu nombre.");

export function useTomarDelPool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => realtorApi.tomarDelPool(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: ["realtor", "pool"] });
      const prev = qc.getQueryData<ItemPool[]>(["realtor", "pool"]);
      qc.setQueryData<ItemPool[]>(["realtor", "pool"], (old) => old?.filter((p) => p.id !== id) ?? []);
      return { prev };
    },
    onError: (_, __, ctx) => {
      if (ctx?.prev) qc.setQueryData(["realtor", "pool"], ctx.prev);
      toast.error("No se pudo tomar el inmueble");
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["realtor", "pool"] }),
  });
}

export function useMisListings() {
  return useQuery({
    queryKey: ["realtor", "listings"],
    queryFn: () => realtorApi.getMisListings(),
    staleTime: 60 * 1000,
  });
}

export function usePublicarAsignado() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (intakeId: string) => realtorApi.publicarAsignado(intakeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "asignados"] });
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      toast.success("Listing publicado — ya está en el mapa y en Mis listings");
    },
    onError: () => toast.error("No se pudo publicar el listing"),
  });
}

export function useAceptarAsignado() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (intakeId: string) => realtorApi.aceptarAsignado(intakeId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "asignados"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
    },
    onError: () => toast.error("No se pudo aceptar el inmueble"),
  });
}

export function useDesempeno() {
  return useQuery({
    queryKey: ["realtor", "desempeno"],
    queryFn: () => realtorApi.getDesempeno(),
    staleTime: 5 * 60 * 1000,
  });
}

export function useAgenda() {
  return useQuery({
    queryKey: ["realtor", "agenda"],
    queryFn: () => realtorApi.getAgenda(),
    staleTime: 60 * 1000,
  });
}

export function useActualizarVisita() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, estado, resultado, fecha_visita, nota }: {
      id: string;
      estado: "confirmada" | "realizada" | "cancelada" | "no_asistio";
      resultado?: "interesado" | "oferta" | "descartado";
      fecha_visita?: string;
      nota?: string;
    }) => realtorApi.actualizarVisita(id, estado, { resultado, fecha_visita, nota }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "agenda"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
    },
    onError: () => toast.error("No se pudo actualizar la visita"),
  });
}

export function useCrearVisitaManual() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: import("@/lib/realtorApi").CrearVisitaManualInput) => realtorApi.crearVisitaManual(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "agenda"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
      toast.success("Visita registrada");
    },
    onError: () => toast.error("No se pudo registrar la visita"),
  });
}

/** Ficha completa de un lead asignado / del pool (descripción, fotos, características…). */
export function useFichaLead(intakeId: string | null) {
  return useQuery({
    queryKey: ["realtor", "ficha-lead", intakeId],
    queryFn: () => realtorApi.getFichaLead(intakeId!),
    enabled: intakeId !== null,
    staleTime: 60 * 1000,
  });
}

export function useDueDiligence(intakeId: string | null) {
  return useQuery({
    queryKey: ["realtor", "dd", intakeId],
    queryFn: () => realtorApi.getDueDiligence(intakeId!),
    enabled: intakeId !== null,
    staleTime: 30 * 1000,
  });
}

/** Cross-check de plausibilidad catastral del listing del intake (señal, no identidad). */
export function usePlausibilidad(intakeId: string | null) {
  return useQuery({
    queryKey: ["realtor", "plausibilidad", intakeId],
    queryFn: () => realtorApi.getPlausibilidad(intakeId!),
    enabled: intakeId !== null,
    staleTime: 5 * 60 * 1000,
  });
}

export function useVerificarDDItem(intakeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, estado, nota, evidencia }: { itemId: string; estado: "verificado" | "rechazado"; nota?: string; evidencia?: string }) =>
      realtorApi.verificarDDItem(itemId, estado, nota, evidencia),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "dd", intakeId] });
      qc.invalidateQueries({ queryKey: ["realtor", "asignados"] });
      qc.invalidateQueries({ queryKey: ["realtor", "abiertos"] });
    },
    onError: () => toast.error("No se pudo guardar la verificación"),
  });
}

/** Gap A: sube el archivo de evidencia (bytea en la DB) de un item del checklist. */
export function useSubirEvidenciaDD(intakeId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, archivo }: { itemId: string; archivo: File }) =>
      realtorApi.subirEvidenciaDD(itemId, archivo),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "dd", intakeId] });
      toast.success("Evidencia adjuntada");
    },
    onError: () => toast.error("No se pudo subir la evidencia"),
  });
}

function refrescarFotos(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ["listings", "fotos", "asignados", "abiertos", "tour3d"]) qc.invalidateQueries({ queryKey: ["realtor", k] });
  qc.invalidateQueries({ queryKey: ["listing-drawer"] });
}

export function useFotosListing(listingId: string) {
  return useQuery({ queryKey: ["realtor", "fotos", listingId], queryFn: () => realtorApi.fotosListing(listingId) });
}

export function useCambiarFoto(listingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fotoId, accion }: { fotoId: string; accion: "borrar" | "portada" }) =>
      accion === "borrar" ? realtorApi.borrarFotoListing(listingId, fotoId) : realtorApi.portadaListing(listingId, fotoId),
    onError: (e) => toast.error(e instanceof Error && e.message ? e.message : "No se pudo cambiar la foto"),
    onSettled: () => refrescarFotos(qc),
  });
}

/** Sube fotos apenas se eligen (sin pasar por "Guardar cambios"). */
export function useSubirFotosListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ listingId, fotos }: { listingId: string; fotos: File[] }) => {
      // De a una: no llena la memoria del celular ni pasa el límite de peso por envío.
      // Una que falle no frena las demás, y el aviso dice cuál repetir.
      const fallas: string[] = [];
      let motivo = "";
      for (const f of fotos) {
        try {
          await realtorApi.subirFotosListing(listingId, [await prepararFoto(f)]);
        } catch (e) {
          fallas.push(f.name);
          motivo ||= e instanceof Error ? e.message : "";
        }
      }
      return { ok: fotos.length - fallas.length, fallas, motivo };
    },
    onSuccess: ({ ok, fallas, motivo }) => {
      if (ok) toast.success(ok === 1 ? "Foto publicada." : `${ok} fotos publicadas.`);
      if (fallas.length) toast.error(`No se subió: ${fallas.join(", ")}`, { description: motivo || undefined, duration: 12000 });
    },
    // También si falló a mitad de camino: las que sí subieron deben verse.
    onSettled: () => refrescarFotos(qc),
  });
}

export function useEditarListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ listingId, campos, planoFoto }: {
      listingId: string;
      campos: import("@/lib/realtorApi").ListingPatch;
      planoFoto?: File | null;
    }) => {
      // Primero la foto: si falla, no queda "Mostrar" activo sobre el plano anterior.
      if (planoFoto) await realtorApi.subirPlanoListing(listingId, planoFoto);
      if (Object.keys(campos).length > 0) await realtorApi.actualizarListing(listingId, campos);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "asignados"] });
      qc.invalidateQueries({ queryKey: ["realtor", "abiertos"] });
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      qc.invalidateQueries({ queryKey: ["listing-drawer"] }); // pop-up y detalle del mapa
      qc.invalidateQueries({ queryKey: ["realtor", "tour3d"] }); // un plano recién guardado habilita la vista 3D
    },
    onError: (e) => toast.error(e instanceof Error && e.message ? e.message : "No se pudo guardar la ficha"),
  });
}

export function useBajarListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (listingId: string) => realtorApi.bajarListing(listingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
      toast.success("Listo, la propiedad quedó dada de baja.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo dar de baja"),
  });
}

export function useReabrirListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (listingId: string) => realtorApi.reabrirListing(listingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
      toast.success("Listo, la propiedad quedó publicada de nuevo.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo reabrir"),
  });
}

export function useCerrarListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ listingId, input }: { listingId: string; input: import("@/lib/realtorApi").CerrarListingInput }) =>
      realtorApi.cerrarListing(listingId, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "abiertos"] });
      // Reportar el cierre: cambia listings, sube standing y DESBLOQUEA comparables.
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      qc.invalidateQueries({ queryKey: ["realtor", "desempeno"] });
      qc.invalidateQueries({ queryKey: ["realtor", "comparables"] });
      toast.success("Cierre reportado. Desbloqueaste los comparables de cierre.");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo reportar el cierre"),
  });
}

/** Pausar / reactivar un listing propio (publicado↔pausado). */
export function useCambiarEstadoListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ listingId, estado }: { listingId: string; estado: "pausado" | "publicado" }) =>
      realtorApi.cambiarEstadoListing(listingId, estado),
    onSuccess: (_, { estado }) => {
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      toast.success(estado === "pausado" ? "Listing pausado" : "Listing reactivado");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo cambiar el estado"),
  });
}

/** Eliminar (soft-delete) un listing propio. */
export function useEliminarListing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (listingId: string) => realtorApi.eliminarListing(listingId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "listings"] });
      toast.success("Listing eliminado");
    },
    onError: (e: unknown) => toast.error(e instanceof Error ? e.message : "No se pudo eliminar el listing"),
  });
}

export function useComparables(params?: { barrioId?: number; tipoInmueble?: string; operacion?: string; meses?: number }) {
  return useQuery({
    queryKey: ["realtor", "comparables", params ?? null],
    queryFn: () => realtorApi.getComparables(params),
    staleTime: 60 * 1000,
  });
}

export function useInteligenciaBarrio(zonaCodigo: string | null, nivel?: ZonaNivel) {
  return useQuery({
    queryKey: ["realtor", "inteligencia", zonaCodigo, nivel],
    queryFn: () => realtorApi.getInteligenciaBarrio(zonaCodigo!, nivel),
    enabled: zonaCodigo !== null,
    staleTime: 5 * 60 * 1000,
  });
}

// ── Vistas del realtor: historial + guardados (comparaciones + simulaciones) ────
export function useVistasGuardadas(tipo: "comparador" | "simulador") {
  return useQuery({
    queryKey: ["realtor", "vistas", tipo],
    queryFn: () => realtorApi.listarVistas(tipo),
    staleTime: 60_000,
  });
}

/** Registra una corrida en el historial (guardado=false). Silencioso (auto-log). */
export function useCrearVista() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: VistaGuardadaInput) => realtorApi.guardarVista(input),
    onSuccess: (_r, input) => qc.invalidateQueries({ queryKey: ["realtor", "vistas", input.tipo] }),
  });
}

/** Promueve una vista del historial a guardada (nombre) o la renombra. */
export function useActualizarVista(tipo: "comparador" | "simulador") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: VistaGuardadaPatch }) => realtorApi.actualizarVista(id, patch),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "vistas", tipo] });
      toast.success("Guardado");
    },
    onError: (e) => toast.error(e instanceof Error && /\b50\b/.test(e.message) ? e.message : "No se pudo guardar"),
  });
}

export function useEliminarVista(tipo: "comparador" | "simulador") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => realtorApi.eliminarVista(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["realtor", "vistas", tipo] }),
    onError: () => toast.error("No se pudo eliminar"),
  });
}
