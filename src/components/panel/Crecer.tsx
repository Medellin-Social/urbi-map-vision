// Para quien trae gente: proponer videos y llevar la lista de negocios por invitar.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ComunaBarrioSelect } from "@/components/ComunaBarrioSelect";
import { TarjetaReel } from "@/components/descubre/Piezas";
import "@/components/perfil/resumen-cuenta.css";
import { API_BASE_URL } from "@/config/api";
import { K } from "@/design/tokens";
import { apiFetch } from "@/lib/apiClient";
import { categoriaNegocioLabel } from "@/lib/categorias_comunidad";
import { llamarA, whatsappNegocio } from "@/lib/whatsapp";
import { type Reel } from "@/lib/descubre";
import { Name, useLang, useT } from "@/lib/i18n";
import { Card, EmptyGuide, SectionHead, titleCase } from "./PanelKit";

type MiReel = Pick<Reel, "id" | "plataforma" | "video_id" | "titulo" | "tienda_id" | "negocio" | "barrio"> & { estado: string; motivo: string | null };

/** Pega el enlace de un video público y queda en revisión. Con `negocio`, el video es de ese local. */
export function MisVideos({ barrioId = null, negocio = null, elegirBarrio = false }: { barrioId?: number | null; negocio?: number | null; elegirBarrio?: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  const clave = ["cuenta", "reels", negocio];
  const { data } = useQuery<MiReel[]>({ queryKey: clave, queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/reels${negocio ? `?tienda_id=${negocio}` : ""}`) });
  const mios = data ?? [];
  const [url, setUrl] = useState("");
  const [titulo, setTitulo] = useState("");
  const [zona, setZona] = useState<number | null>(barrioId);
  const refrescar = () => void qc.invalidateQueries({ queryKey: clave });
  const m = useMutation({
    mutationFn: () => apiFetch<void>(`${API_BASE_URL}/cuenta/reels`, { method: "POST", body: JSON.stringify({ url: url.trim(), titulo, barrio_id: zona, tienda_id: negocio }) }),
    onSuccess: () => { setUrl(""); setTitulo(""); refrescar(); toast.success(t("Enviado. El equipo lo revisa antes de publicarlo.", "Sent. The team reviews it before publishing.")); },
  });
  const quitar = useMutation({ mutationFn: (id: number) => apiFetch<void>(`${API_BASE_URL}/cuenta/reels/${id}`, { method: "DELETE" }), onSuccess: refrescar, onError: (e) => toast.error((e as Error).message) });
  const estado = (r: MiReel) => r.estado === "publicado" ? t("Publicado", "Published") : r.estado === "rechazado" ? `${t("No se publicó", "Not published")}${r.motivo ? `: ${r.motivo}` : ""}` : t("En revisión por el equipo", "Under review by the team");
  return (
    <div data-testid="mis-videos" data-i18n-skip>
      <p className="rc-nota">{t("Pega el enlace de un video público de TikTok, YouTube o Instagram. TikTok y YouTube se mueven solos, en silencio.", "Paste the link to a public TikTok, YouTube or Instagram video. TikTok and YouTube play on their own, muted.")}</p>
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <label className="pf-todo">{t("Enlace del video", "Video link")}<input type="url" required maxLength={500} value={url} onChange={(e) => { setUrl(e.target.value); m.reset(); }} placeholder="https://www.tiktok.com/@…" /></label>
        <label className="pf-todo">{t("Qué se ve", "What it shows")}<input required minLength={3} maxLength={120} value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder={t("El mejor café de la esquina", "The best coffee on the corner")} /></label>
        {elegirBarrio && !barrioId && <ComunaBarrioSelect value={zona} onChange={setZona} labelStyle={{ fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }} inputStyle={{}} />}
        {m.isError && <p role="alert" className="pf-error pf-todo">{(m.error as Error).message}</p>}
        <div className="pf-todo"><button className="rc-btn" disabled={m.isPending}>{m.isPending ? t("Reconociendo el video…", "Recognizing the video…") : t("Enviar video", "Send video")}</button></div>
      </form>
      {mios.length > 0 && (
        <ul className="ds-reels" style={{ listStyle: "none", margin: "22px 0 0", padding: 0 }}>
          {mios.map((r) => (
            <li key={r.id}>
              <TarjetaReel r={{ ...r, barrio_id: null, embajador: null } as Reel} />
              <p style={{ margin: "4px 0", fontSize: 14, color: r.estado === "rechazado" ? K.rojo : K.muted }}>{estado(r)}</p>
              <button type="button" className="pf-link pf-link-rojo" disabled={quitar.isPending} onClick={() => { if (window.confirm(t("¿Quitar este video?", "Remove this video?"))) quitar.mutate(r.id); }}>{t("Quitar", "Remove")}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Estado = "contactado" | "interesado" | "no_quiere";
type Prospecto = { id: number; nombre: string; categoria: string | null; direccion: string | null; telefono: string | null; whatsapp: string | null; estado: Estado | null; nota: string | null; updated_at: string | null };

export function Prospectos({ link, barrio }: { link: string; barrio: string | null }) {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const clave = ["embajador", "prospectos"];
  const q = useQuery<Prospecto[]>({ queryKey: clave, queryFn: () => apiFetch(`${API_BASE_URL}/embajadores/panel/prospectos`) });
  const [filtro, setFiltro] = useState<"nuevo" | Estado>("nuevo");
  const [ver, setVer] = useState(12);
  const m = useMutation({
    mutationFn: (p: { id: number; estado: Estado | null; nota: string | null }) => apiFetch<void>(`${API_BASE_URL}/embajadores/panel/prospectos/${p.id}`, { method: "PUT", body: JSON.stringify({ estado: p.estado, nota: p.nota }) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: clave }), onError: (e) => toast.error((e as Error).message),
  });
  const zona = barrio ? titleCase(barrio) : t("el barrio", "the neighborhood");
  const mensaje = (p: Prospecto) => t(
    `Hola, ¿qué más? Soy embajador de ${zona} en Medellín Social. Quiero que ${p.nombre} aparezca para vecinos y visitantes. Registrarlo es gratis: ${link}?utm_source=whatsapp`,
    `Hi, I'm the ${zona} ambassador at Medellín Social. I'd like ${p.nombre} to show up for neighbors and visitors. Listing it is free: ${link}?utm_source=whatsapp`);
  const FILTROS: [typeof filtro, string][] = [["nuevo", t("Por contactar", "To contact")], ["contactado", t("Contactados", "Contacted")], ["interesado", t("Interesados", "Interested")], ["no_quiere", t("No quieren", "Not interested")]];
  if (!q.data) return <p role="status" className="rc-nota">{q.isError ? (q.error as Error).message : t("Cargando…", "Loading…")}</p>;
  const de = (f: typeof filtro) => q.data!.filter((p) => (p.estado ?? "nuevo") === f);
  const lista = de(filtro);
  return (
    <section data-testid="prospectos" data-i18n-skip>
      <SectionHead title={t("Negocios por invitar", "Businesses to invite")} />
      {!q.data.length ? (
        <EmptyGuide titulo={t("Aún no tenemos negocios sin dueño en tu barrio", "We don't have unclaimed businesses in your area yet")} pasos={[t("Camina tu barrio y comparte tu enlace con cada local.", "Walk your area and share your link with each shop."), t("Cuando se registren, aparecen en Mis referidos.", "When they sign up, they show up in My referrals.")]} />
      ) : (
        <>
          <p className="rc-nota">{t("Están en el mapa y todavía no tienen dueño registrado. Escríbeles y marca qué respondieron.", "They're on the map without a registered owner. Message them and note what they said.")}</p>
          <div className="pf-chips" role="group" aria-label={t("Estado", "Status")}>
            {FILTROS.map(([f, txt]) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => { setFiltro(f); setVer(12); }}>{txt} {de(f).length}</button>)}
          </div>
          <Card>
            {lista.slice(0, ver).map((p) => {
              const wa = whatsappNegocio(p, mensaje(p));
              return (
                <div key={p.id} className="pf-prospecto">
                  <div><strong><Name>{p.nombre}</Name></strong><span>{[p.categoria && categoriaNegocioLabel(p.categoria, lang), p.direccion].filter(Boolean).join(" · ")}</span></div>
                  <div className="pf-acciones">
                    {wa ? <a className="pf-link" href={wa} target="_blank" rel="noopener noreferrer" onClick={() => { if (!p.estado) m.mutate({ id: p.id, estado: "contactado", nota: p.nota }); }}>{t("Invitar por WhatsApp", "Invite on WhatsApp")}</a>
                      : p.telefono && <a className="pf-link" href={llamarA(p.telefono) ?? undefined}>{t("Llamar", "Call")} {p.telefono}</a>}
                    <label className="pf-estado"><span className="sr-only">{t(`Estado de ${p.nombre}`, `Status of ${p.nombre}`)}</span>
                      <select value={p.estado ?? "nuevo"} disabled={m.isPending} onChange={(e) => m.mutate({ id: p.id, estado: e.target.value === "nuevo" ? null : (e.target.value as Estado), nota: p.nota })}>
                        {FILTROS.map(([f, txt]) => <option key={f} value={f}>{txt}</option>)}
                      </select>
                    </label>
                  </div>
                </div>
              );
            })}
            {!lista.length && <p style={{ margin: 0, padding: 20, color: K.muted, fontSize: 15 }}>{t("Nadie en esta lista por ahora.", "Nobody on this list right now.")}</p>}
          </Card>
          {lista.length > ver && <button type="button" className="rc-btn rc-btn-2" style={{ marginTop: 14 }} onClick={() => setVer(ver + 24)}>{t("Ver más", "Show more")}</button>}
        </>
      )}
    </section>
  );
}
