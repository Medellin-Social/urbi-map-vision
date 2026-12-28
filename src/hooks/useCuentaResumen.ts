import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import type { ResumenData } from "@/components/perfil/ResumenCuenta";

/** Una sola lectura de GET /cuenta/resumen para el selector de perfil y todas las pantallas de cuenta. */
export function useCuentaResumen(email: string | undefined) {
  return useQuery<ResumenData>({
    queryKey: ["cuenta-resumen", email],
    queryFn: () => apiFetch<ResumenData>(API_ENDPOINTS.cuentaResumen),
    // Sin caché fresca: registrar un negocio, publicar o hacerse agente cambia qué pantalla toca.
    staleTime: 0,
    enabled: !!email,
  });
}
