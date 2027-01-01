import { llamarA } from "@/lib/whatsapp";
// Piezas que comparten Descubre, la página de un negocio y la de un barrio.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import "./descubre.css";
import { useGuardar, useReels, useSeguir } from "@/hooks/useDescubre";
import { categoriaNegocioLabel } from "@/lib/categorias_comunidad";
import { distancia, enlaceWhatsapp, urlReel, type NegocioD, type OfertaD, type Punto, type Reel, type Seguido, type TipoGuardado } from "@/lib/descubre";
import { fotoMiniatura } from "@/lib/fotos";
import { AutoTranslate, Name, useLang, useT } from "@/lib/i18n";
import { Bell, Check, Heart, Share2 } from "@/lib/icons";
import { useImpression } from "@/lib/impressions";
import { track } from "@/lib/tracking";
import { safeHref } from "@/lib/utils";
import { titleCase } from "@/lib/zonas";

// Una foto externa que ya no existe deja solo el fondo (o nada), no el ícono de imagen rota.
export function FotoExterna({ url, ancho, vacio = null }: { url: string | null; ancho: number; vacio?: ReactNode }) {
  const [rota, setRota] = useState(false);
  const src = fotoMiniatura(url, ancho);
  if (!src || rota) return vacio;
  // El error puede llegar antes que React: al montar se revisa si ya falló.
  return <img ref={(el) => { if (el?.complete && el.currentSrc && !el.naturalWidth) setRota(true); }} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setRota(true)} />;
}

export function BotonGuardar({ tipo, id, nombre, clase = "ds-icono" }: { tipo: TipoGuardado; id: number; nombre: string; clase?: string }) {
  const t = useT();
  const g = useGuardar();
  const on = g.guardado(tipo, id);
  return (
    <button type="button" className={clase} aria-pressed={on} disabled={g.pendiente} onClick={() => g.alternar(tipo, id)}
      aria-label={on ? t(`Quitar ${nombre} de Mi plan`, `Remove ${nombre} from My plan`) : t(`Guardar ${nombre} en Mi plan`, `Save ${nombre} to My plan`)}>
      {on ? <Check size={20} aria-hidden /> : <Heart size={20} aria-hidden />}
    </button>
  );
}

export function BotonSeguir({ tipo, id, nombre }: { tipo: Seguido["tipo"]; id: number; nombre: string }) {
  const t = useT();
  const s = useSeguir();
  const on = s.sigue(tipo, id);
  return (
    <button type="button" className="ds-accion" aria-pressed={on} disabled={s.pendiente} onClick={() => s.alternar(tipo, id)}>
      {on ? <Check size={18} aria-hidden /> : <Bell size={18} aria-hidden />}
      {on ? t("Siguiendo", "Following") : <>{t("Seguir", "Follow")} <Name>{nombre}</Name></>}
    </button>
  );
}

export function useCompartir() {
  const t = useT();
  return async (titulo: string, url: string) => {
    if (typeof navigator.share === "function") { await navigator.share({ title: titulo, url }).catch(() => {}); return; }
    try { await navigator.clipboard.writeText(url); toast.success(t("Enlace copiado.", "Link copied.")); }
    catch { toast.error(t("No se pudo copiar.", "Couldn't copy.")); }
  };
}

export function BotonCompartir({ titulo, ruta }: { titulo: string; ruta: string }) {
  const t = useT();
  const compartir = useCompartir();
  return <button type="button" className="ds-accion" onClick={() => void compartir(titulo, `${window.location.origin}${ruta}`)}><Share2 size={18} aria-hidden />{t("Compartir", "Share")}</button>;
}

export function useDia() {
  const { lang } = useLang();
  return (d: string, o: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
    new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === "en" ? "en-US" : "es-CO", o);
}

export function Cupon({ o, yo = null, enPagina = false }: { o: OfertaD; yo?: Punto | null; enPagina?: boolean }) {
  const t = useT();
  const { lang } = useLang();
  const dia = useDia();
  const ref = useImpression({ entity_type: "oferta", entity_id: String(o.id), categoria: o.categoria });
  const lejos = distancia(yo, o, lang);
  return (
    <article ref={ref} className="ds-cupon">
      <div className="ds-cupon-texto">
        {o.patrocinado && <span className="ds-patro">{t("Patrocinado", "Sponsored")}</span>}
        <h3><AutoTranslate text={o.tipo} /></h3>
        <p><AutoTranslate text={o.descripcion} /></p>
        {!enPagina && (
          <p><a className="ds-nombre" href={`/negocio/${o.tienda_id}`}><Name>{o.negocio}</Name></a>
            {o.barrio && <span className="ds-tenue"> · <Name>{titleCase(o.barrio)}</Name></span>}{lejos && <span className="ds-tenue"> · {t(`a ${lejos}`, `${lejos} away`)}</span>}</p>
        )}
        {o.condiciones && <p className="ds-tenue"><AutoTranslate text={o.condiciones} /></p>}
        <p className="ds-tenue">
          {[o.fecha_fin && t(`Hasta el ${dia(o.fecha_fin, { day: "numeric", month: "long" })}`, `Until ${dia(o.fecha_fin, { day: "numeric", month: "long" })}`),
            t("Guárdala y muestra tu cupón en el local", "Save it and show your coupon at the place")].filter(Boolean).join(". ")}
        </p>
      </div>
      <BotonGuardar tipo="oferta" id={o.id} nombre={o.tipo} clase="ds-talon" />
    </article>
  );
}

export const enlaceMapa = (n: Pick<NegocioD, "nombre" | "direccion" | "barrio" | "lat" | "lon">) =>
  n.direccion || (n.lat && n.lon) ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([n.nombre, n.direccion ?? n.barrio, "Medellín"].filter(Boolean).join(", "))}` : null;

export function Contacto({ n, origen }: { n: NegocioD; origen: string }) {
  const t = useT();
  const clic = (a: "wa" | "tel" | "maps" | "web") => () => track(`negocio_${a}_click`, { entity_type: "negocio", entity_id: String(n.id), metadata: { categoria: n.categoria, origen } });
  const wa = enlaceWhatsapp(n);
  const web = safeHref(n.website);
  const mapa = enlaceMapa(n);
  return (
    <div className="ds-contacto">
      {wa ? <a href={wa} target="_blank" rel="noopener noreferrer" onClick={clic("wa")}>WhatsApp</a>
        : n.telefono && <a href={llamarA(n.telefono) ?? undefined} onClick={clic("tel")}>{t("Llamar", "Call")}</a>}
      {mapa && <a href={mapa} target="_blank" rel="noopener noreferrer" onClick={clic("maps")}>{t("Cómo llegar", "Directions")}</a>}
      {web && <a href={web} target="_blank" rel="noopener noreferrer" onClick={clic("web")}>{t("Sitio web", "Website")}</a>}
    </div>
  );
}

export function Lugar({ n, yo = null }: { n: NegocioD; yo?: Punto | null }) {
  const t = useT();
  const { lang } = useLang();
  const ref = useImpression({ entity_type: "negocio", entity_id: String(n.id), categoria: n.categoria });
  const lejos = distancia(yo, n, lang);
  return (
    <article ref={ref} className="ds-lugar">
      <a className="ds-lugar-foto" href={`/negocio/${n.id}`} tabIndex={-1} aria-hidden="true"><FotoExterna key={n.foto_url} url={n.foto_url} ancho={400} /></a>
      <div className="ds-lugar-texto">
        <div className="ds-lugar-cab"><h3><a className="ds-nombre" href={`/negocio/${n.id}`}><Name>{n.nombre}</Name></a></h3><BotonGuardar tipo="negocio" id={n.id} nombre={n.nombre} /></div>
        {n.patrocinado && <span className="ds-patro">{t("Patrocinado", "Sponsored")}</span>}
        <p className="ds-tenue">{[lejos && t(`A ${lejos}`, `${lejos} away`), n.categoria && categoriaNegocioLabel(n.categoria, lang), n.barrio && titleCase(n.barrio), n.precio_rango].filter(Boolean).join(" · ")}</p>
        {n.ofertas > 0 && <p><a className="ds-marca" href={`/negocio/${n.id}`}>{n.ofertas === 1 ? t("1 oferta hoy", "1 deal today") : t(`${n.ofertas} ofertas hoy`, `${n.ofertas} deals today`)}</a></p>}
        {n.descripcion && <p className="ds-desc"><AutoTranslate text={n.descripcion} /></p>}
        <Contacto n={n} origen="descubre" />
      </div>
    </article>
  );
}

/* ── Reels: se mueven solos y en silencio, y solo cuando están a la vista ── */
export function Reels({ barrio, negocio, titulo }: { barrio?: number | null; negocio?: number | null; titulo: string }) {
  const t = useT();
  const { data = [] } = useReels({ barrio, negocio });
  if (!data.length) return null;
  return (
    <section className="ds-ancho ds-seccion" aria-label={titulo} data-i18n-skip data-testid="reels">
      <div className="ds-cabeza"><h2>{titulo}</h2><a href="/embajador">{t("¿Quieres salir aquí?", "Want to be featured here?")}</a></div>
      <ul className="ds-reels">{data.map((r) => <li key={r.id}><TarjetaReel r={r} /></li>)}</ul>
    </section>
  );
}

export function TarjetaReel({ r }: { r: Reel }) {
  const t = useT();
  const caja = useRef<HTMLDivElement>(null);
  const [ver, setVer] = useState(false);
  const [quieto, setQuieto] = useState(true);
  useEffect(() => {
    // Con «reducir movimiento» no arranca solo: la persona decide.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !caja.current) return;
    setQuieto(false);
    const o = new IntersectionObserver(([e]) => setVer(e.intersectionRatio >= 0.5), { threshold: [0, 0.5] });
    o.observe(caja.current);
    return () => o.disconnect();
  }, []);
  return (
    <article className="ds-reel">
      <div ref={caja} className="ds-reel-video">
        {ver ? <iframe src={urlReel(r)} title={r.titulo} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerPolicy="strict-origin-when-cross-origin" />
          : quieto && <button type="button" className="ds-accion" onClick={() => setVer(true)}>{t("Ver video", "Play video")}</button>}
      </div>
      <strong><AutoTranslate text={r.titulo} /></strong>
      <p className="ds-tenue">
        {r.embajador && <>{t("Por", "By")} <Name>{r.embajador}</Name></>}{r.embajador && (r.negocio || r.barrio) && " · "}
        {r.negocio && r.tienda_id ? <a className="ds-nombre" href={`/negocio/${r.tienda_id}`}><Name>{r.negocio}</Name></a> : r.barrio && <Name>{titleCase(r.barrio)}</Name>}
      </p>
    </article>
  );
}
