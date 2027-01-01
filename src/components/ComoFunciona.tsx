// «Míralo en 17 segundos»: el recorrido en video de cada pantalla, en el idioma de la persona.
// Se abre solo cuando lo tocan, así la página no descarga ningún video de entrada.
import { useRef, useState } from "react";
import { useLang, useT } from "@/lib/i18n";
import { VIDEOS_AYUDA, type VideoAyuda } from "@/lib/videos-ayuda";
import "./como-funciona.css";

export function ComoFunciona({ video }: { video: VideoAyuda }) {
  const t = useT();
  const { lang } = useLang();
  const dlg = useRef<HTMLDialogElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [fallo, setFallo] = useState(false);
  const l = lang === "en" ? "en" : "es";
  const v = VIDEOS_AYUDA[video];
  const base = `/ayuda/${video}_${l}`;
  const cerrar = () => dlg.current?.close();
  return (
    <div className="cf" data-i18n-skip>
      <button type="button" className="cf-abrir" aria-haspopup="dialog" data-testid={`como-funciona-${video}`}
        onClick={() => { setFallo(false); setAbierto(true); dlg.current?.showModal(); }}>
        <span className="cf-foto" aria-hidden="true"><img src={`${base}.jpg`} alt="" width={54} height={96} loading="lazy" /><i /></span>
        <span><strong>{v.titulo[l]}</strong><small>{t(`Míralo en ${v.seg[l]} segundos`, `Watch it in ${v.seg[l]} seconds`)}</small></span>
      </button>
      <dialog ref={dlg} className="cf-dlg" aria-label={v.titulo[l]} onClose={() => setAbierto(false)} onClick={(e) => { if (e.target === dlg.current) cerrar(); }}>
        {abierto && (
          <div className="cf-caja">
            <button type="button" className="cf-cerrar" onClick={cerrar} aria-label={t("Cerrar video", "Close video")}>×</button>
            {fallo
              ? <p role="alert" className="cf-fallo">{t("No pudimos cargar el video. Aquí están los pasos.", "We couldn't load the video. Here are the steps.")}</p>
              : <video key={base} src={`${base}.mp4`} poster={`${base}.jpg`} controls autoPlay playsInline preload="metadata" onError={() => setFallo(true)} />}
            <details open={fallo || undefined}>
              <summary>{t("Leer los pasos", "Read the steps")}</summary>
              <ol>{v.pasos[l].map((p) => <li key={p}>{p}</li>)}</ol>
            </details>
          </div>
        )}
      </dialog>
    </div>
  );
}
