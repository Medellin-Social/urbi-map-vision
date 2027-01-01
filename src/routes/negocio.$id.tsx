// La página pública de un negocio: a donde llegan sus ofertas, sus reels, su QR y quien lo busca.
import { createFileRoute } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { BotonCompartir, BotonGuardar, BotonSeguir, Contacto, Cupon, FotoExterna, Lugar, Reels } from "@/components/descubre/Piezas";
import { usePaginaNegocio } from "@/hooks/useDescubre";
import { categoriaNegocioLabel } from "@/lib/categorias_comunidad";
import { abiertoAhora, type Horario } from "@/lib/descubre";
import { AutoTranslate, Name, useLang, useT } from "@/lib/i18n";
import { useImpression } from "@/lib/impressions";
import { seo } from "@/lib/seo";
import { titleCase } from "@/lib/zonas";

export const Route = createFileRoute("/negocio/$id")({
  head: ({ params }) => seo({ title: "Negocio local en Medellín · Medellín Social", description: "Ofertas, horario, videos y cómo llegar.", path: `/negocio/${params.id}` }),
  component: Pagina,
});

function Pagina() {
  const { id } = Route.useParams();
  return <ComunidadLayout initialSlug="todos"><Negocio key={id} id={Number(id)} /></ComunidadLayout>;
}

function Negocio({ id }: { id: number }) {
  const t = useT();
  const { lang } = useLang();
  const q = usePaginaNegocio(id);
  const ref = useImpression({ entity_type: "negocio", entity_id: String(id), categoria: q.data?.categoria });
  if (!q.data) return (
    <div className="ds" data-i18n-skip><div className="ds-ancho ds-portada" style={{ minHeight: 360 }}>
      {q.isError ? <><h1>{t("Este negocio no está publicado", "This business isn't listed")}</h1><p><a className="ds-nombre" href="/descubre">{t("Ver otros lugares", "See other places")}</a></p></> : <p role="status">{t("Cargando…", "Loading…")}</p>}
    </div></div>
  );
  const n = q.data;
  const abierto = abiertoAhora(n.horario);
  return (
    <div className="ds" data-i18n-skip data-testid="pagina-negocio">
      <header ref={ref} className="ds-ancho ds-ficha">
        <div className="ds-ficha-foto"><FotoExterna key={n.foto_url} url={n.foto_url} ancho={900} vacio={<span aria-hidden>{n.nombre.slice(0, 1).toUpperCase()}</span>} /></div>
        <div className="ds-ficha-texto">
          <p className="ds-tenue">{[n.categoria && categoriaNegocioLabel(n.categoria, lang), n.barrio && titleCase(n.barrio), n.precio_rango].filter(Boolean).join(" · ")}</p>
          <h1><Name>{n.nombre}</Name></h1>
          {abierto !== null && <p className="ds-estado" data-abierto={abierto}>{abierto ? t("Abierto ahora", "Open now") : t("Cerrado ahora", "Closed now")}</p>}
          {n.descripcion && <p><AutoTranslate text={n.descripcion} /></p>}
          {n.direccion && <p className="ds-tenue"><Name>{n.direccion}</Name></p>}
          <Contacto n={n} origen="pagina" />
          <div className="ds-acciones">
            <BotonSeguir tipo="negocio" id={n.id} nombre="" />
            <BotonCompartir titulo={n.nombre} ruta={`/negocio/${n.id}`} />
            <BotonGuardar tipo="negocio" id={n.id} nombre={n.nombre} />
          </div>
        </div>
      </header>
      {n.lista_ofertas.length > 0 && (
        <section className="ds-ancho ds-seccion" aria-labelledby="ng-of">
          <div className="ds-cabeza"><h2 id="ng-of">{t("Ofertas de hoy", "Today's deals")}</h2><a href="/perfil?como=miembro&tab=plan">{t("Mis cupones", "My coupons")}</a></div>
          <div className="ds-ofertas">{n.lista_ofertas.map((o) => <Cupon key={o.id} o={o} enPagina />)}</div>
        </section>
      )}
      <Reels negocio={n.id} titulo={t("Así se vive", "What it's like")} />
      {!!n.horario?.periods?.length && <Horas h={n.horario} />}
      {n.cerca.length > 0 && (
        <section className="ds-ancho ds-seccion" aria-labelledby="ng-ce">
          <div className="ds-cabeza"><h2 id="ng-ce">{t("Más en este barrio", "More in this neighborhood")}</h2><a href="/descubre">{t("Descubre Medellín", "Discover Medellín")}</a></div>
          <div className="ds-lugares">{n.cerca.map((c) => <Lugar key={c.id} n={c} />)}</div>
        </section>
      )}
      <section className="ds-ancho ds-seccion"><p className="ds-tenue">{t("¿Es tu negocio?", "Is this your business?")} <a className="ds-nombre" href="/perfil?como=negocio&tab=ofertas">{t("Publica una oferta", "Publish a deal")}</a></p></section>
    </div>
  );
}

function Horas({ h }: { h: NonNullable<Horario> }) {
  const t = useT();
  const { lang } = useLang();
  const loc = lang === "en" ? "en-US" : "es-CO";
  const hora = (x: { hour: number; minute?: number }) => new Date(2000, 0, 1, x.hour, x.minute ?? 0).toLocaleTimeString(loc, { hour: "numeric", minute: "2-digit" });
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ng-ho">
      <div className="ds-cabeza"><h2 id="ng-ho">{t("Horario", "Hours")}</h2></div>
      <dl className="ds-horas">
        {[1, 2, 3, 4, 5, 6, 0].map((d) => {
          // Un solo turno sin cierre es «abierto siempre», no solo ese día.
          const p = h.periods!.filter((x) => x.open.day === d || (h.periods!.length === 1 && !x.close));
          return (
            <div key={d}><dt>{new Date(2000, 0, 2 + d).toLocaleDateString(loc, { weekday: "long" })}</dt>
              <dd>{p.length ? p.map((x) => (x.close ? `${t("de", "from")} ${hora(x.open)} ${t("a", "to")} ${hora(x.close)}` : t("24 horas", "24 hours"))).join(", ") : t("Cerrado", "Closed")}</dd></div>
          );
        })}
      </dl>
    </section>
  );
}
