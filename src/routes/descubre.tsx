// Descubre: para quien consume, no para quien vende. Visitantes y residentes ven qué hacer, dónde ir
// y las ofertas de los negocios. Pública; la cuenta solo se pide al guardar.
import { ComoFunciona } from "@/components/ComoFunciona";
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { BotonGuardar, Cupon, FotoExterna, Lugar, Reels, useDia } from "@/components/descubre/Piezas";
import { useSesion } from "@/components/perfil/PersonaSwitcher";
import { useEventosDescubre, useHotspots, useNegociosDescubre, useOfertasDescubre, usePreferencias } from "@/hooks/useDescubre";
import { distancia, GRUPOS, hoyBogota, metros, porDia, rango, type EventoD, type GrupoId, type Modo, type OfertaD, type Punto } from "@/lib/descubre";
import { CATEGORIAS_HOTSPOT, categoriasHotspot } from "@/lib/hotspots";
import { AutoTranslate, Name, useLang, useT } from "@/lib/i18n";
import { MapPin } from "@/lib/icons";
import { titleCase } from "@/lib/zonas";
import { useImpression } from "@/lib/impressions";
import { seo } from "@/lib/seo";
import { track } from "@/lib/tracking";
import { safeHref } from "@/lib/utils";

export const Route = createFileRoute("/descubre")({
  head: () => seo({
    title: "Descubre Medellín: qué hacer, dónde comer y ofertas · Medellín Social",
    description: "Eventos, lugares y ofertas de negocios locales en Medellín, para quien está de visita y para quien vive aquí.",
    path: "/descubre",
  }),
  component: () => <ComunidadLayout initialSlug="todos"><Descubre /></ComunidadLayout>,
});

const CLAVE = "ms_descubre";
type Local = { modo: Modo; desde: string | null; hasta: string | null };

function Descubre() {
  const t = useT();
  const user = useSesion();
  const prefs = usePreferencias();
  const [st, setSt] = useState<Local>({ modo: "visita", desde: null, hasta: null });
  // Primero lo de la cuenta; sin cuenta, lo último que eligió en este dispositivo.
  useEffect(() => {
    if (prefs.data) { setSt({ modo: prefs.data.modo, desde: prefs.data.viaje_desde, hasta: prefs.data.viaje_hasta }); return; }
    try {
      const g = JSON.parse(localStorage.getItem(CLAVE) ?? "null") as Local | null;
      if (g?.modo === "visita" || g?.modo === "residente") setSt({ modo: g.modo, desde: g.desde ?? null, hasta: g.hasta ?? null });
    } catch { /* sin almacenamiento */ }
  }, [prefs.data]);
  const cambiar = (n: Local) => {
    if (n.desde && n.hasta && n.hasta < n.desde) n = { ...n, hasta: null };
    setSt(n);
    // Con sesión se guarda en la cuenta, no en el dispositivo: puede ser compartido.
    try { if (user) localStorage.removeItem(CLAVE); else localStorage.setItem(CLAVE, JSON.stringify(n)); } catch { /* sin almacenamiento */ }
    if (user) prefs.guardar.mutate({ modo: n.modo, viaje_desde: n.modo === "visita" ? n.desde : null, viaje_hasta: n.modo === "visita" ? n.hasta : null });
  };
  const hoy = hoyBogota();
  const dias = rango(st.modo, st.desde, st.hasta, hoy);
  const visita = st.modo === "visita";
  const cerca = useCerca();

  return (
    <div className="ds" data-i18n-skip data-testid="descubre">
      <header className="ds-ancho ds-portada">
        <h1>{t("¿Cómo vives Medellín?", "How are you living Medellín?")}</h1>
        <p>{t("Escoge una y te mostramos qué hacer, dónde ir y las ofertas de los negocios del barrio.", "Pick one and we'll show you what to do, where to go and deals from neighborhood businesses.")}</p>
        <div className="ds-modos">
          <button type="button" className="ds-modo" aria-pressed={visita} style={{ backgroundImage: "url('/hero/metrocable.jpg')" }} onClick={() => cambiar({ ...st, modo: "visita" })}>
            <strong>{t("Estoy de visita", "I'm visiting")}</strong>
            <span>{t("Qué hacer en tus fechas y lugares para conocer.", "What's on during your dates and places to try.")}</span>
          </button>
          <button type="button" className="ds-modo" aria-pressed={!visita} style={{ backgroundImage: "url('/hero/atardecer-valle.jpg')" }} onClick={() => cambiar({ ...st, modo: "residente" })}>
            <strong>{t("Vivo aquí", "I live here")}</strong>
            <span>{t("Planes cerca, ofertas y servicios para la casa.", "Plans nearby, deals and home services.")}</span>
          </button>
        </div>
        <div style={{ marginTop: 20 }}><ComoFunciona video="turista" /></div>
        <p className="ds-credito">{t("Fotos", "Photos")}: Pexels · César Gaviria / Pexels</p>
        {visita && (
          <div className="ds-fechas">
            <label>{t("Llego el", "Arriving")}<input type="date" min={hoy} value={st.desde ?? ""} onChange={(e) => cambiar({ ...st, desde: e.target.value || null })} /></label>
            <label>{t("Me voy el", "Leaving")}<input type="date" min={st.desde ?? hoy} value={st.hasta ?? ""} onChange={(e) => cambiar({ ...st, hasta: e.target.value || null })} /></label>
          </div>
        )}
      </header>
      <CercaDeMi c={cerca} />
      <Ofertas yo={cerca.yo} />
      <LoMejor />
      <Reels titulo={t("Medellín en video", "Medellín on video")} />
      <Agenda desde={dias.desde} hasta={dias.hasta} hoy={hoy} viaje={visita && !!st.desde} />
      <Lugares modo={st.modo} yo={cerca.yo} />
      <Guias visita={visita} />
    </div>
  );
}

/* ── Cerca de mí: solo si la persona lo pide; el punto no se guarda ni sale con precisión exacta ── */
const RADIO = 800;
function useCerca() {
  const t = useT();
  const [yo, setYo] = useState<Punto | null>(null);
  const [estado, setEstado] = useState<"" | "buscando" | string>("");
  const pedir = () => {
    if (!navigator.geolocation) { setEstado(t("Este navegador no comparte la ubicación.", "This browser can't share your location.")); return; }
    setEstado("buscando");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        const punto = { lat: p.coords.latitude, lon: p.coords.longitude };
        const enCiudad = punto.lat > 5.9 && punto.lat < 6.6 && punto.lon > -75.9 && punto.lon < -75.2;
        setYo(enCiudad ? punto : null);
        setEstado(enCiudad ? "" : t("Todavía no estás en Medellín. Cuando llegues, úsalo y mira lo que tienes al lado.", "You're not in Medellín yet. Use this once you arrive and see what's next to you."));
      },
      (e) => setEstado(e.code === 1 ? t("No diste permiso de ubicación. Puedes activarlo en el navegador.", "Location permission was denied. You can turn it on in your browser.") : t("Paila, no pudimos ubicarte. Intenta de nuevo.", "Oops, we couldn't locate you. Try again.")),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 });
  };
  return { yo, estado, pedir, quitar: () => { setYo(null); setEstado(""); } };
}

function CercaDeMi({ c }: { c: ReturnType<typeof useCerca> }) {
  const t = useT();
  const { lang } = useLang();
  const { data = [], isLoading, isError } = useOfertasDescubre(c.yo);
  const alLado = c.yo ? data.filter((o) => o.lat != null && o.lon != null && !o.ubicacion_aprox).map((o) => ({ o, m: metros(c.yo!, { lat: o.lat!, lon: o.lon! }) })).filter((x) => x.m <= RADIO).sort((a, b) => a.m - b.m)[0]?.o : undefined;
  return (
    <section className="ds-ancho ds-cerca" aria-live="polite" data-testid="cerca">
      {!c.yo ? (
        <>
          <button type="button" className="ds-accion ds-accion-fuerte" disabled={c.estado === "buscando"} onClick={c.pedir}><MapPin size={18} aria-hidden />{c.estado === "buscando" ? t("Buscándote…", "Finding you…") : t("Ver lo que tengo cerca", "See what's near me")}</button>
          <p className="ds-tenue">{c.estado && c.estado !== "buscando" ? c.estado : t("Usamos tu ubicación solo para ordenar esta página. No la guardamos.", "We only use your location to sort this page. We don't store it.")}</p>
        </>
      ) : isLoading ? <p className="ds-tenue">{t("Buscando ofertas cerca…", "Looking for deals nearby…")}</p>
      : isError ? <p>{t("No pudimos cargar las ofertas. Recarga la página.", "We couldn't load the deals. Reload the page.")}</p>
      : alLado ? (
        <a className="ds-allado" href={`/negocio/${alLado.tienda_id}`}>
          <span>{t(`A ${distancia(c.yo, alLado, lang)} de ti`, `${distancia(c.yo, alLado, lang)} from you`)}</span>
          <strong><AutoTranslate text={alLado.tipo} /> · <Name>{alLado.negocio}</Name></strong>
          <span>{t("Guarda el cupón antes de entrar", "Save the coupon before you go in")}</span>
        </a>
      ) : <p>{t("No hay ofertas a menos de 800 m. Abajo están los lugares, del más cercano al más lejano.", "No deals within 800 m. The places below go from nearest to farthest.")}</p>}
      {c.yo && <button type="button" className="ds-texto" onClick={c.quitar}>{t("Dejar de usar mi ubicación", "Stop using my location")}</button>}
    </section>
  );
}

/* ── Ofertas ── */
function Ofertas({ yo }: { yo: Punto | null }) {
  const t = useT();
  const { data = [], isLoading, isError } = useOfertasDescubre(yo);
  if (isLoading || isError) return null;
  const lejos = (o: OfertaD) => (yo && o.lat != null && o.lon != null && !o.ubicacion_aprox ? metros(yo, { lat: o.lat, lon: o.lon }) : Infinity);
  const orden = yo ? [...data].sort((a, b) => (lejos(a) === lejos(b) ? 0 : lejos(a) - lejos(b))) : data;
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ds-of">
      <div className="ds-cabeza">
        <h2 id="ds-of">{t("Ofertas de negocios locales", "Deals from local businesses")}</h2>
        {data.length > 0 && <a href="/perfil?como=miembro&tab=plan">{t("Ver las que guardé", "See my saved deals")}</a>}
      </div>
      {data.length ? <div className="ds-ofertas">{orden.map((o) => <Cupon key={o.id} o={o} yo={yo} />)}</div> : (
        <div className="ds-vacio">
          <p><strong>{t("Todavía no hay ofertas publicadas.", "No deals published yet.")}</strong></p>
          <p>{t("¿Tienes un negocio?", "Do you own a business?")} <a href="/negocios/unirse">{t("Publica la primera", "Publish the first one")}</a></p>
        </div>
      )}
    </section>
  );
}

/* ── Lo mejor del barrio: solo las categorías que ya tienen un negocio ── */
function LoMejor() {
  const t = useT();
  const { data = [] } = useHotspots();
  const CAT = categoriasHotspot(t);
  if (!data.length) return null;
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ds-mejor" data-testid="lo-mejor">
      <div className="ds-cabeza"><h2 id="ds-mejor">{t("Lo mejor del barrio", "Best of the neighborhood")}</h2></div>
      <div className="ds-mejor">
        {CATEGORIAS_HOTSPOT.filter((c) => data.some((h) => h.categoria === c)).map((c) => (
          <div key={c}>
            <h3>{CAT[c].nombre}</h3>
            <p className="ds-tenue">{CAT[c].busca}</p>
            <ul>
              {data.filter((h) => h.categoria === c).map((h) => (
                <li key={h.id}>
                  <FotoExterna url={h.foto_url} ancho={240} />
                  <div>
                    <a className="ds-nombre" href={`/negocio/${h.tienda_id}`}><Name>{h.negocio}</Name></a>
                    <p><AutoTranslate text={h.descripcion} /></p>
                    <p className="ds-tenue">{h.barrio && <><Name>{titleCase(h.barrio)}</Name> · </>}{t("Patrocinado", "Sponsored")}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── Agenda ── */
const DIAS_VISIBLES = 4;
const POR_DIA = 4;

function Agenda({ desde, hasta, hoy, viaje }: { desde: string; hasta: string; hoy: string; viaje: boolean }) {
  const t = useT();
  const dia = useDia();
  const { data = [], isLoading, isError } = useEventosDescubre(desde, hasta);
  const [todo, setTodo] = useState(false);
  const dias = porDia(data, hasta);
  const ver = todo ? dias : dias.slice(0, DIAS_VISIBLES);
  const hayMas = !todo && (dias.length > DIAS_VISIBLES || ver.some(([, l]) => l.length > POR_DIA));
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ds-ag">
      <div className="ds-cabeza">
        <h2 id="ds-ag">{viaje ? t("Mientras estás aquí", "While you're here") : t("Qué hacer estos días", "What's on these days")}</h2>
        <a href="/eventos/todos">{t("Todos los eventos", "All events")}</a>
      </div>
      {isLoading ? <p role="status" className="ds-tenue">{t("Buscando eventos…", "Looking for events…")}</p>
        : isError ? <p role="alert">{t("No pudimos cargar los eventos. Recarga la página.", "We couldn't load the events. Reload the page.")}</p>
        : !dias.length ? <div className="ds-vacio"><p>{t("No hay eventos publicados para esas fechas.", "No events published for those dates.")} <a href="/eventos/todos">{t("Ver otras fechas", "See other dates")}</a></p></div>
        : ver.map(([d, lista]) => (
          <div key={d} className="ds-dia">
            <h3>{d === hoy ? t("Hoy", "Today") : dia(d)}</h3>
            <ul>{(todo ? lista : lista.slice(0, POR_DIA)).map((e) => <Evento key={e.id} e={e} />)}</ul>
          </div>
        ))}
      {hayMas && <button type="button" className="ds-mas" onClick={() => setTodo(true)}>{t("Ver toda la agenda", "See the full schedule")}</button>}
    </section>
  );
}

function Evento({ e }: { e: EventoD }) {
  const t = useT();
  const { lang } = useLang();
  const ref = useImpression({ entity_type: "evento", entity_id: String(e.id) });
  const href = safeHref(e.url_externo);
  // Medianoche exacta es "sin hora" en las fuentes que se importan.
  const hora = e.fecha_inicio.slice(11, 16);
  const cuando = hora && hora !== "00:00"
    ? new Date(`2000-01-01T${hora}:00`).toLocaleTimeString(lang === "en" ? "en-US" : "es-CO", { hour: "numeric", minute: "2-digit" }) : null;
  const titulo = <AutoTranslate text={e.titulo} />;
  return (
    <li ref={ref} className="ds-evento">
      <FotoExterna key={e.foto_url} url={e.foto_url} ancho={160} vacio={<span className="ds-sinfoto" aria-hidden />} />
      <div>
        {href ? <a href={href} target="_blank" rel="noopener noreferrer" onClick={() => track("evento_view", { entity_type: "evento", entity_id: String(e.id) })}>{titulo}</a> : <strong>{titulo}</strong>}
        <p>{[cuando, e.barrio_nombre && titleCase(e.barrio_nombre), e.gratuito ? t("Gratis", "Free") : null].filter(Boolean).join(" · ")}</p>
      </div>
      <BotonGuardar tipo="evento" id={e.id} nombre={e.titulo} />
    </li>
  );
}

/* ── Lugares ── */
function Lugares({ modo, yo }: { modo: Modo; yo: Punto | null }) {
  const t = useT();
  const [grupo, setGrupo] = useState<GrupoId | null>(null);
  const [texto, setTexto] = useState("");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(12);
  useEffect(() => { const x = setTimeout(() => setQ(texto.trim()), 350); return () => clearTimeout(x); }, [texto]);
  useEffect(() => { setGrupo(null); setLimit(12); }, [modo]);
  const { data, isLoading, isError } = useNegociosDescubre(modo, grupo, q, limit, yo);
  const grupos = GRUPOS.filter((g) => data?.grupos[g.id]);
  const nada = !!data && !grupos.length;
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ds-lu">
      <div className="ds-cabeza"><h2 id="ds-lu">{modo === "visita" ? t("Lugares para conocer", "Places to try") : t("Negocios cerca de ti", "Businesses near you")}</h2></div>
      {isLoading ? <p role="status" className="ds-tenue">{t("Buscando lugares…", "Looking for places…")}</p>
        : isError ? <p role="alert">{t("No pudimos cargar los lugares. Recarga la página.", "We couldn't load the places. Reload the page.")}</p>
        : nada ? (
          <div className="ds-vacio">
            <p><strong>{t("Estamos escogiendo los primeros lugares.", "We're choosing the first places.")}</strong></p>
            <p>{t("¿Tienes un café, restaurante o spa?", "Do you run a café, restaurant or spa?")} <a href="/negocios/crear">{t("Regístralo gratis", "List it for free")}</a></p>
          </div>
        ) : (
          <>
            <div className="ds-filtros">
              <button type="button" aria-pressed={!grupo} onClick={() => setGrupo(null)}>{t("Todo", "All")}</button>
              {grupos.map((g) => <button key={g.id} type="button" aria-pressed={grupo === g.id} onClick={() => { setGrupo(g.id); setLimit(12); }}>{t(g.es, g.en)}</button>)}
              <input type="search" value={texto} maxLength={80} onChange={(e) => setTexto(e.target.value)} placeholder={t("Buscar por nombre", "Search by name")} aria-label={t("Buscar un lugar", "Search for a place")} />
            </div>
            {data!.negocios.length ? <div className="ds-lugares">{data!.negocios.map((n) => <Lugar key={n.id} n={n} yo={yo} />)}</div>
              : <p>{t("Nada con ese filtro. Prueba otro nombre u otra categoría.", "Nothing matches. Try another name or category.")}</p>}
            {data!.total > data!.negocios.length && limit < 48 && <button type="button" className="ds-mas" onClick={() => setLimit(limit + 12)}>{t("Ver más lugares", "See more places")}</button>}
          </>
        )}
    </section>
  );
}

/* ── Guías: solo páginas que ya existen ── */
function Guias({ visita }: { visita: boolean }) {
  const t = useT();
  const barrios = { href: "/#explorar", titulo: t("Los barrios, uno por uno", "The neighborhoods, one by one"), texto: t("Ábrelos en el mapa y mira qué tiene cada uno.", "Open them on the map and see what each one offers.") };
  const blog = { href: "/blog", titulo: t("Noticias e historias", "News and stories"), texto: t("Lo que pasa en la ciudad, contado por barrio.", "What's happening in the city, told by neighborhood.") };
  const items = visita
    ? [barrios, blog, { href: "/map", titulo: t("¿Te quieres quedar?", "Thinking of staying?"), texto: t("Mira inmuebles en arriendo y en venta.", "Browse homes for rent and for sale.") }]
    : [blog, barrios, { href: "/suscribirse", titulo: t("Recibe el boletín", "Get the newsletter"), texto: t("Regálanos tu correo y te mandamos los eventos y novedades.", "Give us your email and we'll send you events and news.") }];
  return (
    <section className="ds-ancho ds-seccion" aria-labelledby="ds-gu">
      <div className="ds-cabeza"><h2 id="ds-gu">{visita ? t("Antes de salir", "Before you head out") : t("Para estar al día", "Keep up")}</h2></div>
      <ul className="ds-guias">{items.map((i) => <li key={i.href}><a href={i.href}><strong>{i.titulo}</strong><span>{i.texto}</span></a></li>)}</ul>
    </section>
  );
}
