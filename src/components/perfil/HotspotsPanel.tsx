// El dueño pide su lugar en «Lo mejor del barrio»: una categoría de la lista por cupo pagado.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { API_BASE_URL } from "@/config/api";
import { apiFetch } from "@/lib/apiClient";
import { CATEGORIAS_HOTSPOT, categoriasHotspot, type CategoriaHotspot } from "@/lib/hotspots";
import { useT } from "@/lib/i18n";
import { Star } from "@/lib/icons";
import { Cargando } from "./MiembroPaneles";
import { Fila } from "./ResumenCuenta";

type Estado = "en_revision" | "publicado" | "pausado" | "terminado" | "rechazado" | "retirado";
type Mio = { id: number; categoria: CategoriaHotspot; descripcion: string; motivo_rechazo: string | null; estado: Estado };

export function HotspotsDe({ id, activo }: { id: number; activo: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const url = `${API_BASE_URL}/business/mi-negocio/${id}/hotspots`;
  const clave = ["negocio-hotspots", id];
  const CAT = categoriasHotspot(t);
  const q = useQuery<{ cupos: number; libres: number; hotspots: Mio[] }>({ queryKey: clave, queryFn: () => apiFetch(url) });
  const [cat, setCat] = useState<CategoriaHotspot>("happy_hour");
  const [texto, setTexto] = useState("");
  const listo = () => void qc.invalidateQueries({ queryKey: clave });
  const pedir = useMutation({
    mutationFn: () => apiFetch<void>(url, { method: "POST", body: JSON.stringify({ categoria: cat, descripcion: texto.trim() }) }),
    onSuccess: () => { setTexto(""); listo(); toast.success(t("¡Listo! Solicitud enviada. La publicamos cuando el equipo la revise.", "Done! Request sent. It goes live once the team reviews it.")); },
  });
  const retirar = useMutation({
    mutationFn: (h: number) => apiFetch<void>(`${url}/${h}/retirar`, { method: "POST" }),
    onSuccess: () => { listo(); toast.success(t("Hot Spot retirado. El cupo quedó libre.", "Hot Spot withdrawn. The slot is free again.")); },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!q.data) return <Cargando error={q.isError} reintentar={() => void q.refetch()} />;
  const { cupos, libres, hotspots } = q.data;
  const E: Record<Estado, [string, "activo" | "proceso" | "espera"]> = {
    en_revision: [t("En revisión por el equipo", "Under review by the team"), "proceso"], publicado: [t("Publicado", "Live"), "activo"],
    pausado: [t("Pausado: tu negocio no está visible", "Paused: your business isn't visible"), "proceso"], terminado: [t("Terminado: el plan venció", "Ended: the plan expired"), "espera"],
    rechazado: [t("No se publicó", "Not published"), "espera"], retirado: [t("Retirado", "Withdrawn"), "espera"],
  };
  return (
    <section id="hotspot" data-testid="hotspots-panel">
      <h2 className="rc-h2">{t("Tu Hot Spot en «Lo mejor del barrio»", "Your Hot Spot in “Best of the neighborhood”")}</h2>
      {!activo ? <p className="rc-nota">{t("Podrás pedirlo cuando el equipo apruebe tu negocio.", "You can request it once the team approves your business.")}</p>
        : libres > 0 ? (
          <form className="pf-form" onSubmit={(e) => { e.preventDefault(); pedir.mutate(); }}>
            <label>{t("Categoría", "Category")}
              <select value={cat} onChange={(e) => setCat(e.target.value as CategoriaHotspot)}>{CATEGORIAS_HOTSPOT.map((c) => <option key={c} value={c}>{CAT[c].nombre}</option>)}</select>
            </label>
            <label className="pf-todo">{t("Qué encuentra la gente en tu local", "What people find at your place")}
              <input required minLength={5} maxLength={160} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={CAT[cat].ejemplo} />
              <small>{t("Pon días y horas si aplica. El equipo confirma que de verdad lo ofreces.", "Add days and times if they apply. The team confirms you really offer it.")}</small>
            </label>
            {pedir.isError && <p role="alert" className="pf-error pf-todo">{(pedir.error as Error).message}</p>}
            <div className="pf-todo"><button className="rc-btn" disabled={pedir.isPending}>{t("Pedir mi Hot Spot", "Request my Hot Spot")}</button></div>
          </form>
        ) : !cupos && (
          <>
            <p className="rc-nota">{t("Aparece cuando alguien busca happy hour, música en vivo, un almuerzo económico o un café para trabajar.", "Show up when someone looks for happy hour, live music, a low-cost lunch or a café to work from.")}</p>
            <span className="rc-fila-accion"><a className="pf-link" href="/planes/hot-spot">{t("Ver cómo funciona y cuánto cuesta", "See how it works and what it costs")}</a></span>
          </>
        )}
      {hotspots.length > 0 && (
        <ul className="rc-lista">
          {hotspots.map((h) => (
            <Fila key={h.id} Icono={Star} titulo={CAT[h.categoria]?.nombre ?? h.categoria} estado={E[h.estado][0]} tono={E[h.estado][1]}
              accion={["en_revision", "publicado", "pausado", "terminado"].includes(h.estado) && (
                <button type="button" className="pf-link pf-link-rojo" disabled={retirar.isPending}
                  onClick={() => window.confirm(t("¿Retirar este Hot Spot? No se puede deshacer.", "Withdraw this Hot Spot? This can't be undone.")) && retirar.mutate(h.id)}>{t("Retirar", "Withdraw")}</button>
              )}>
              <p>{h.descripcion}</p>
              {h.motivo_rechazo && <p>{t("Motivo", "Reason")}: {h.motivo_rechazo}</p>}
            </Fila>
          ))}
        </ul>
      )}
    </section>
  );
}
