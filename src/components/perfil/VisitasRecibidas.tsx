// Propietario: quién pidió visitar sus inmuebles, cuándo y quién la atiende. Solo lectura: aceptar o
// rechazar queda pendiente de decidir quién maneja la visita (dueño o agente).
import { useQuery } from "@tanstack/react-query";
import { API_BASE_URL } from "@/config/api";
import { apiFetch } from "@/lib/apiClient";
import { Name, useLang, useT } from "@/lib/i18n";
import { Clock } from "@/lib/icons";
import { tipoInmuebleLabel } from "@/lib/tipoInmueble";
import { titleCase } from "@/lib/zonas";
import { Cargando, useEstadoVisita, useFechaHora, type VisitaFila } from "./MiembroPaneles";
import { Fila } from "./ResumenCuenta";
import "./resumen-cuenta.css";

export function VisitasRecibidas() {
  const t = useT();
  const { lang } = useLang();
  const cuando = useFechaHora();
  const estado = useEstadoVisita();
  const q = useQuery<VisitaFila[]>({ queryKey: ["cuenta", "visitas-recibidas"], queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/visitas-recibidas`) });
  if (!q.data) return <Cargando error={q.isError} reintentar={() => void q.refetch()} />;
  return (
    <div className="rc" data-testid="visitas-recibidas" data-i18n-skip>
      <section>
        <h2 className="rc-h2">{t("Visitas a tus inmuebles", "Viewings of your properties")}</h2>
        {q.data.length ? (
          <ul className="rc-lista">
            {q.data.map((v) => {
              const e = estado(v.estado);
              return (
                <Fila key={v.id} Icono={Clock} tono={e.tono} estado={e.texto} titulo={<>{tipoInmuebleLabel(v.tipo_inmueble, lang)}{v.barrio && <> · <Name>{titleCase(v.barrio)}</Name></>}</>}>
                  <p>{v.fecha_visita ? cuando(v.fecha_visita) : t("Fecha por acordar", "Date to be agreed")}</p>
                  <p>{v.agente ? <>{t("La atiende", "Handled by")} <Name>{v.agente}</Name></> : t("La atiende el equipo de Medellín Social", "Handled by the Medellín Social team")}</p>
                </Fila>
              );
            })}
          </ul>
        ) : <p className="rc-nota">{t("Todavía nadie ha pedido una visita. Cuando pase, aquí verás la fecha y quién la atiende.", "Nobody has requested a viewing yet. When they do, you'll see the date and who handles it here.")}</p>}
      </section>
    </div>
  );
}
