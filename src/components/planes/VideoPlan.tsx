// Video vertical (9:16) de una página de persona o de plan. Hasta que lo tocan solo se carga la portada.
import { useRef, useState } from "react";
import { useLang, useT } from "@/lib/i18n";
import { VIDEOS_PLANES, type VideoPlanId } from "@/lib/videos-planes";
import "./video-plan.css";

export function VideoPlan({ video }: { video: VideoPlanId }) {
  const { lang } = useLang();
  const l = lang === "en" ? "en" : "es";
  // key: al cambiar de idioma vuelve a la portada del idioma nuevo.
  return <Reproductor key={`${video}_${l}`} video={video} l={l} />;
}

// Fuera del componente: React solo la llama al montar el video, no en cada cambio.
const enfocar = (e: HTMLVideoElement | null) => e?.focus();

function Reproductor({ video, l }: { video: VideoPlanId; l: "es" | "en" }) {
  const t = useT();
  const [estado, setEstado] = useState<"portada" | "video" | "fallo">("portada");
  const pasos = useRef<HTMLDetailsElement>(null);
  const v = VIDEOS_PLANES[video];
  const base = `/planes-video/${video}_${l}`;
  return (
    <section className="vp" data-i18n-skip data-testid={`video-plan-${video}`} aria-label={v.titulo[l]}>
      <div className="vp-marco">
        {estado === "video" ? (
          <video src={`${base}.mp4`} poster={`${base}.jpg`} controls autoPlay playsInline ref={enfocar}
            onError={() => { setEstado("fallo"); if (pasos.current) pasos.current.open = true; }} />
        ) : estado === "fallo" ? (
          <p role="alert">{t("No pudimos cargar el video. Aquí abajo están los pasos.", "We couldn't load the video. The steps are below.")}</p>
        ) : (
          <button type="button" onClick={() => setEstado("video")}>
            <img src={`${base}.jpg`} alt="" width={720} height={1280} />
            <span className="vp-play" aria-hidden="true" />
            <span className="vp-txt">{t(`Ver cómo funciona · ${v.seg[l]} s`, `See how it works · ${v.seg[l]} s`)}</span>
          </button>
        )}
      </div>
      <details ref={pasos}>
        <summary>{t("Leer el video", "Read the video")}</summary>
        <ol>{v.pasos[l].map((p) => <li key={p}>{p}</li>)}</ol>
      </details>
    </section>
  );
}
