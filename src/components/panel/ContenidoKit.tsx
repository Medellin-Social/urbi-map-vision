// Embajador y afiliado: con qué vender (mensajes listos y enlaces) y, para el embajador, escribir sobre su barrio.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ComunaBarrioSelect } from "@/components/ComunaBarrioSelect";
import { HabeasCheckbox } from "@/components/ConsentFields";
import { useSesion } from "@/components/perfil/PersonaSwitcher";
import "@/components/perfil/resumen-cuenta.css";
import { API_BASE_URL } from "@/config/api";
import { K } from "@/design/tokens";
import { apiFetch } from "@/lib/apiClient";
import { useT } from "@/lib/i18n";
import { MENSAJES, PAGINAS } from "@/lib/materialesPrograma";
import { Card, SectionHead, titleCase } from "./PanelKit";

const PAD = { padding: "18px 20px", display: "grid", gap: 10 } as const;

export function Materiales({ link }: { link: string }) {
  const t = useT();
  const copiar = (texto: string) => navigator.clipboard.writeText(texto).then(() => toast.success(t("Copiado.", "Copied.")), () => toast.error(t("No se pudo copiar.", "Couldn't copy.")));
  return (
    <div style={{ display: "grid", gap: 32 }} data-testid="materiales" data-i18n-skip>
      <section>
        <SectionHead title={t("Mensajes listos para enviar", "Messages ready to send")} />
        <div style={{ display: "grid", gap: 14, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))" }}>
          {MENSAJES.map((m) => {
            const texto = `${t(m.texto.es, m.texto.en)} ${link}`;
            return (
              <Card key={m.id}>
                <div style={PAD}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: K.ink }}>{t(m.para.es, m.para.en)}</h3>
                  <p style={{ margin: 0, fontSize: 15, lineHeight: 1.55, color: K.ink, overflowWrap: "anywhere" }}>{texto}</p>
                  <div className="pf-acciones">
                    <button type="button" className="pf-link" onClick={() => void copiar(texto)}>{t("Copiar", "Copy")}</button>
                    <a className="pf-link" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noopener noreferrer">{t("Enviar por WhatsApp", "Send on WhatsApp")}</a>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </section>
      <section>
        <SectionHead title={t("Precios y páginas para mostrar", "Prices and pages to show")} />
        <ul className="pf-atajos" style={{ listStyle: "none", padding: 0 }}>
          {PAGINAS.map((p) => <li key={p.href}><a href={p.href} target="_blank" rel="noopener"><strong>{t(p.titulo.es, p.titulo.en)}</strong><span>{t(p.texto.es, p.texto.en)}</span></a></li>)}
        </ul>
      </section>
    </div>
  );
}

type Articulo = { id: number; titulo: string; estado: string; created_at: string };

export function PublicarArticulo({ barrioId, barrio }: { barrioId: number | null; barrio: string | null }) {
  const t = useT();
  const user = useSesion();
  const qc = useQueryClient();
  const clave = ["cuenta", "articulos"];
  const { data = [] } = useQuery<Articulo[]>({ queryKey: clave, queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/articulos`) });
  const [titulo, setTitulo] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [zona, setZona] = useState<number | null>(barrioId);
  const [habeas, setHabeas] = useState(false);
  const m = useMutation({
    mutationFn: () => apiFetch<void>(`${API_BASE_URL}/comunidad/posts`, {
      method: "POST", body: JSON.stringify({ habeas_data: habeas, autor_nombre: user?.name || user?.email, autor_email: user?.email, titulo, cuerpo, barrio_id: zona }),
    }),
    onSuccess: () => { setTitulo(""); setCuerpo(""); void qc.invalidateQueries({ queryKey: clave }); toast.success(t("Enviado. El equipo lo revisa antes de publicarlo.", "Sent. The team reviews it before publishing.")); },
  });
  const estado = (e: string) => e === "aprobado" || e === "publicado" ? t("Publicado", "Published") : e === "rechazado" ? t("No se publicó", "Not published") : t("En revisión por el equipo", "Under review by the team");
  return (
    <div style={{ display: "grid", gap: 32 }} data-testid="publicar-articulo" data-i18n-skip>
      <section>
        <SectionHead title={barrio ? t(`Escribe sobre ${titleCase(barrio)}`, `Write about ${titleCase(barrio)}`) : t("Escribe sobre tu barrio", "Write about your neighborhood")} />
        <Card>
          <form className="pf-form" style={{ margin: 0, padding: 20 }} onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
            <label className="pf-todo">{t("Título", "Title")}<input required minLength={3} maxLength={200} value={titulo} onChange={(e) => setTitulo(e.target.value)} /></label>
            <label className="pf-todo">{t("Texto", "Text")}<textarea required minLength={10} maxLength={5000} rows={8} value={cuerpo} onChange={(e) => setCuerpo(e.target.value)} /></label>
            {!barrioId && <ComunaBarrioSelect required value={zona} onChange={setZona} labelStyle={{ fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }} inputStyle={{}} />}
            <div className="pf-todo"><HabeasCheckbox checked={habeas} onChange={setHabeas} /></div>
            {m.isError && <p role="alert" className="pf-error pf-todo">{(m.error as Error).message}</p>}
            <div className="pf-todo"><button className="rc-btn" disabled={m.isPending || !habeas || !user}>{t("Enviar a revisión", "Send for review")}</button></div>
          </form>
        </Card>
      </section>
      {data.length > 0 && (
        <section>
          <SectionHead title={t("Lo que has enviado", "What you've sent")} />
          <Card>
            {data.map((a) => (
              <div key={a.id} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, padding: "14px 20px", borderBottom: `1px solid ${K.line}`, fontSize: 15 }}>
                <strong style={{ fontWeight: 600 }}>{a.titulo}</strong><span style={{ color: K.muted }}>{estado(a.estado)}</span>
              </div>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
