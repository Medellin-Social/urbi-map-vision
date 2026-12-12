import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";

// Campanita: avisos in-app del usuario logueado — api/routers/notificaciones.py
export interface Notificacion {
  id: string;
  tipo: string;
  titulo: string;
  cuerpo: string | null;
  url: string | null;
  created_at: string;
  leida: boolean;
}

export interface NotificacionesResp {
  items: Notificacion[];
  no_leidas: number;
}

const KEY = ["notificaciones"] as const;

export function useNotificaciones(enabled: boolean) {
  return useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch<NotificacionesResp>(`${API_BASE_URL}/notificaciones`),
    enabled,
    // Sondeo cada minuto (solo con la pestaña visible: default de react-query).
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: 1,
  });
}

/** ids → esas; undefined → todas. Optimista: la campanita baja al instante. */
export function useMarcarLeidas() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) =>
      apiFetch<{ marcadas: number }>(`${API_BASE_URL}/notificaciones/leidas`, {
        method: "POST",
        body: JSON.stringify(ids ? { ids } : { todas: true }),
        // Tocar un aviso navega con recarga completa: keepalive deja terminar el POST.
        keepalive: true,
      }),
    onMutate: async (ids?: string[]) => {
      await qc.cancelQueries({ queryKey: KEY });
      const prev = qc.getQueryData<NotificacionesResp>(KEY);
      if (prev) {
        const marcar = (n: Notificacion) => !n.leida && (!ids || ids.includes(n.id));
        const bajan = prev.items.filter(marcar).length;
        qc.setQueryData<NotificacionesResp>(KEY, {
          items: prev.items.map((n) => (marcar(n) ? { ...n, leida: true } : n)),
          no_leidas: ids ? Math.max(0, prev.no_leidas - bajan) : 0,
        });
      }
      return { prev };
    },
    onError: (_e, _ids, ctx) => {
      if (ctx?.prev) qc.setQueryData(KEY, ctx.prev);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

/** "ahora", "hace 5 min", "hace 2 h", "ayer", "hace 3 días", o la fecha. */
export function haceCuanto(iso: string, ahora: Date = new Date()): string {
  const d = new Date(iso);
  const min = Math.floor((ahora.getTime() - d.getTime()) / 60_000);
  if (Number.isNaN(min)) return "";
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  const dias = Math.floor(h / 24);
  if (dias === 1) return "ayer";
  if (dias < 7) return `hace ${dias} días`;
  return d.toLocaleDateString("es-CO", { day: "numeric", month: "short" });
}
