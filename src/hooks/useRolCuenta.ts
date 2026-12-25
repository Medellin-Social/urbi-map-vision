// Quién mira (visitante, cuenta normal o agente) para mostrar solo los botones que le corresponden.
// Comparte caché con la escalera y el aviso de venta (misma clave): no hace una consulta más.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { leerCuenta, leerEstado, UPSELL_QUERY_KEY, type UpsellInfo } from "@/components/agentes/RealtorUpsell";
import { rolDeCuenta, type RolCuenta } from "@/lib/rolCuenta";

export function useRolCuenta(): RolCuenta {
  // La sesión vive en localStorage: se lee después de montar para no romper la hidratación.
  // Hasta entonces se pinta la versión de visitante (la misma que trae el HTML).
  const [cuenta, setCuenta] = useState<string | null>(null);
  useEffect(() => {
    const leer = () => setCuenta(leerCuenta());
    leer();
    window.addEventListener("medellin-social:user", leer);
    window.addEventListener("storage", leer);
    return () => {
      window.removeEventListener("medellin-social:user", leer);
      window.removeEventListener("storage", leer);
    };
  }, []);
  const logueado = !!cuenta;
  const { data: info } = useQuery<UpsellInfo>({
    queryKey: [...UPSELL_QUERY_KEY, cuenta ?? ""], queryFn: leerEstado, enabled: logueado, staleTime: 5 * 60_000, retry: false,
  });
  return rolDeCuenta(logueado, info);
}
