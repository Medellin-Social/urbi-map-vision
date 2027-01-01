// Pantalla personal (consumidor): su plan en la ciudad, su búsqueda de vivienda y los eventos que publicó.
import { ComoFunciona } from "@/components/ComoFunciona";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ComunaBarrioSelect } from "@/components/ComunaBarrioSelect";
import { API_BASE_URL, API_ENDPOINTS } from "@/config/api";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { useGuardados, useGuardar, usePreferencias, useSeguir } from "@/hooks/useDescubre";
import { apiFetch } from "@/lib/apiClient";
import { Qr } from "@/components/Qr";
import { calendario, enlaceWhatsapp, hoyBogota, type Guardado } from "@/lib/descubre";
import { formatCOP } from "@/lib/format";
import { AutoTranslate, Name, useLang, useT } from "@/lib/i18n";
import { Bell, Calendar, Clock, Store, Tag } from "@/lib/icons";
import { tipoInmuebleLabel } from "@/lib/tipoInmueble";
import { safeHref } from "@/lib/utils";
import { titleCase } from "@/lib/zonas";
import { Fila, useFecha } from "./ResumenCuenta";
import "./resumen-cuenta.css";

export type VisitaFila = {
  id: string; fecha_visita: string | null; estado: string; created_at: string | null; agente: string | null;
  inmueble_id: string | null; tipo_inmueble: string | null; barrio: string | null; listing_url?: string;
};

export function Cargando({ error, reintentar }: { error?: boolean; reintentar?: () => void }) {
  const t = useT();
  return error ? (
    <div className="rc-carga" role="alert">
      <p>{t("No pudimos cargar esto.", "We couldn't load this.")}</p>
      {reintentar && <button type="button" className="rc-btn rc-btn-2" onClick={reintentar}>{t("Volver a cargar", "Reload")}</button>}
    </div>
  ) : <div className="rc-carga" role="status">{t("Cargando…", "Loading…")}</div>;
}

export function useFechaHora() {
  const { lang } = useLang();
  return (iso: string) => new Date(iso).toLocaleString(lang === "en" ? "en-US" : "es-CO", { weekday: "short", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
}

export function useEstadoVisita() {
  const t = useT();
  return (e: string): { texto: string; tono: "activo" | "proceso" | "espera" } =>
    e === "confirmada" ? { texto: t("Confirmada", "Confirmed"), tono: "activo" }
      : e === "pendiente" ? { texto: t("Por confirmar", "Waiting for confirmation"), tono: "proceso" }
      : e === "realizada" || e === "completada" ? { texto: t("Realizada", "Done"), tono: "activo" }
      : e === "no_asistio" ? { texto: t("No se realizó", "Didn't take place"), tono: "espera" }
      : e === "cancelada" || e === "rechazada" ? { texto: t("Cancelada", "Cancelled"), tono: "espera" }
      : { texto: e.replace(/_/g, " "), tono: "espera" };
}

/* ── Resumen: qué puede hacer hoy, con lo que ya tiene ── */
export function HoyEnTuCuenta() {
  const t = useT();
  const { data = [] } = useGuardados();
  const hoy = hoyBogota();
  const proximos = data.filter((g) => g.fecha_plan && g.fecha_plan >= hoy).length;
  const ofertas = data.filter((g) => g.tipo === "oferta" && g.datos.vigente && !g.usado_at && !g.datos.validado_at).length;
  const perfil = (tab: string) => `/perfil?como=miembro&tab=${tab}`;
  const items = [
    { href: proximos ? perfil("plan") : "/descubre", titulo: proximos ? proximos === 1 ? t("1 cosa en tu plan", "1 thing in your plan") : t(`${proximos} cosas en tu plan`, `${proximos} things in your plan`) : t("Descubre Medellín", "Discover Medellín"),
      texto: proximos ? t("Mira qué sigue y cuándo.", "See what's next and when.") : t("Eventos, lugares y ofertas de negocios locales.", "Events, places and deals from local businesses.") },
    { href: ofertas ? perfil("plan") : "/descubre", titulo: ofertas ? ofertas === 1 ? t("1 oferta por usar", "1 deal to use") : t(`${ofertas} ofertas por usar`, `${ofertas} deals to use`) : t("Ofertas", "Deals"),
      texto: ofertas ? t("Muestra tu cupón en el local.", "Show your coupon at the place.") : t("Guarda una y recibe tu cupón aquí.", "Save one and get your coupon here.") },
    { href: perfil("vivienda"), titulo: t("Busco vivienda", "Home search"), texto: t("Tus visitas, alertas y búsquedas.", "Your viewings, alerts and searches.") },
    { href: perfil("eventos"), titulo: t("Mis eventos", "My events"), texto: t("Publica uno o cambia los tuyos.", "Publish one or edit yours.") },
  ];
  return (
    <section className="rc" style={{ marginTop: 36, gap: 0 }} aria-labelledby="hoy-cuenta" data-i18n-skip>
      <h2 id="hoy-cuenta" className="rc-h2">{t("Para ti", "For you")}</h2>
      <ul className="pf-atajos">{items.map((i) => <li key={i.titulo}><a href={i.href}><strong>{i.titulo}</strong><span>{i.texto}</span></a></li>)}</ul>
    </section>
  );
}

/* ── Mi plan ── */
export function PlanPanel() {
  const t = useT();
  const fecha = useFecha();
  const q = useGuardados();
  const { data: prefs } = usePreferencias();
  if (q.isError) return <Cargando error reintentar={() => void q.refetch()} />;
  if (!q.data) return <Cargando />;
  const hoy = hoyBogota();
  const con = q.data.filter((g) => g.fecha_plan && g.fecha_plan >= hoy);
  const dias = [...new Set(con.map((g) => g.fecha_plan!))].sort();
  const sin = q.data.filter((g) => !g.fecha_plan);
  const pasados = q.data.filter((g) => g.fecha_plan && g.fecha_plan < hoy);
  const viaje = prefs?.modo === "visita" && prefs.viaje_desde
    ? t(`Tu viaje: ${fecha(prefs.viaje_desde)}${prefs.viaje_hasta ? ` a ${fecha(prefs.viaje_hasta)}` : ""}.`, `Your trip: ${fecha(prefs.viaje_desde)}${prefs.viaje_hasta ? ` to ${fecha(prefs.viaje_hasta)}` : ""}.`) : null;
  const lista = (l: Guardado[]) => <ul className="rc-lista">{l.map((g) => <ItemPlan key={`${g.tipo}-${g.id}`} g={g} hoy={hoy} />)}</ul>;
  return (
    <div className="rc" data-testid="plan-panel" data-i18n-skip>
      <section>
        <h2 className="rc-h2">{t("Mi plan", "My plan")}</h2>
        <p className="rc-nota">{viaje} {q.data.length ? t("Ponle día a cada lugar para armar tu agenda.", "Give each place a day to build your schedule.")
          : t("Guarda eventos, lugares y ofertas en Descubre y aparecen aquí, ordenados por día.", "Save events, places and deals in Discover and they show up here, by day.")}</p>
        <div className="pf-acciones"><a className="rc-btn rc-btn-2" href="/descubre">{t("Buscar qué hacer", "Find things to do")}</a>{con.length > 0 && <Llevar items={con} />}</div>
        {dias.map((d) => <div key={d}><h3 className="pf-dia">{d === hoy ? t("Hoy", "Today") : fecha(d)}</h3>{lista(con.filter((g) => g.fecha_plan === d))}</div>)}
      </section>
      {sin.length > 0 && <section><h2 className="rc-h2">{t("Sin día todavía", "No day yet")}</h2>{lista(sin)}</section>}
      {pasados.length > 0 && <section><h2 className="rc-h2">{t("Ya pasó", "Past")}</h2>{lista(pasados)}</section>}
      <Sigues />
    </div>
  );
}

const tituloDe = (g: Guardado) => (g.tipo === "evento" ? g.datos.titulo : g.tipo === "negocio" ? g.datos.nombre : `${g.datos.tipo} · ${g.datos.negocio}`);

/** El plan sale de la página: a WhatsApp, para quien viaja contigo, y al calendario del celular. */
function Llevar({ items }: { items: Guardado[] }) {
  const t = useT();
  const fecha = useFecha();
  const orden = [...items].sort((a, b) => a.fecha_plan!.localeCompare(b.fecha_plan!));
  const hora = (g: Guardado) => (g.tipo === "evento" && g.datos.fecha_inicio.slice(11, 16) !== "00:00" ? g.datos.fecha_inicio.slice(11, 16) : null);
  const enlace = (g: Guardado) => (g.tipo === "negocio" ? `${window.location.origin}/negocio/${g.id}` : g.tipo === "oferta" ? `${window.location.origin}/negocio/${g.datos.tienda_id}` : safeHref(g.datos.url_externo) ?? null);
  const texto = () => [t("Mi plan en Medellín:", "My Medellín plan:"), ...[...new Set(orden.map((g) => g.fecha_plan!))].flatMap((d) => ["", `*${fecha(d)}*`, ...orden.filter((g) => g.fecha_plan === d).map((g) => [`• ${hora(g) ? `${hora(g)} ` : ""}${tituloDe(g)}`, enlace(g)].filter(Boolean).join(" "))]), "", `${window.location.origin}/descubre`].join("\n");
  const bajar = () => {
    const u = URL.createObjectURL(new Blob([calendario(orden.map((g) => ({ id: `${g.tipo}-${g.id}`, titulo: tituloDe(g), dia: g.fecha_plan!, hora: hora(g), lugar: g.datos.barrio && titleCase(g.datos.barrio), url: enlace(g) })))], { type: "text/calendar;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: u, download: "mi-plan-medellin.ics" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(u), 5000);
  };
  return (
    <>
      <button type="button" className="pf-link" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(texto())}`, "_blank", "noopener")}>{t("Enviar por WhatsApp", "Send on WhatsApp")}</button>
      <button type="button" className="pf-link" onClick={bajar}>{t("Pasar a mi calendario", "Add to my calendar")}</button>
    </>
  );
}

function Sigues() {
  const t = useT();
  const s = useSeguir();
  if (!s.lista.length) return null;
  return (
    <section>
      <h2 className="rc-h2">{t("Sigues", "Following")}</h2>
      <p className="rc-nota">{t("Sus ofertas y eventos nuevos llegan a tu campanita.", "Their new deals and events show up in your bell.")}</p>
      <ul className="rc-lista">{s.lista.map((x) => (
        <Fila key={`${x.tipo}-${x.id}`} Icono={x.tipo === "negocio" ? Store : Bell} titulo={<Name>{x.tipo === "barrio" ? titleCase(x.nombre) : x.nombre}</Name>} estado={x.tipo === "negocio" ? t("Negocio", "Business") : t("Barrio", "Neighborhood")}
          accion={<button type="button" className="pf-link pf-link-rojo" disabled={s.pendiente} onClick={() => s.alternar(x.tipo, x.id)}>{t("Dejar de seguir", "Unfollow")}</button>}>
          {x.tipo === "negocio" && <p><a className="pf-link" href={`/negocio/${x.id}`}>{t("Ver negocio", "See business")}</a></p>}
        </Fila>
      ))}</ul>
    </section>
  );
}

function ItemPlan({ g, hoy }: { g: Guardado; hoy: string }) {
  const t = useT();
  const fecha = useFecha();
  const acc = useGuardar();
  const qc = useQueryClient();
  const usar = useMutation({
    mutationFn: () => apiFetch<void>(`${API_BASE_URL}/cuenta/guardados/oferta/${g.id}/usar`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["guardados"] }),
    onError: (e) => toast.error((e as Error).message),
  });
  const nombre = g.tipo === "evento" ? g.datos.titulo : g.tipo === "negocio" ? g.datos.nombre : g.datos.tipo;
  const wa = g.tipo === "negocio" ? enlaceWhatsapp(g.datos) : null;
  const url = g.tipo === "evento" ? safeHref(g.datos.url_externo) : g.tipo === "negocio" ? safeHref(g.datos.website) : null;
  const estado = g.tipo === "evento" ? t("Evento", "Event") : g.tipo === "negocio" ? t("Lugar", "Place")
    : g.usado_at || g.datos.validado_at ? t("Oferta usada", "Deal used") : g.datos.vigente ? t("Oferta vigente", "Active deal") : t("Oferta terminada", "Deal ended");
  return (
    <Fila Icono={g.tipo === "evento" ? Calendar : g.tipo === "negocio" ? Store : Tag} titulo={g.tipo === "negocio" ? <Name>{nombre}</Name> : <AutoTranslate text={nombre} />} estado={estado}
      tono={g.tipo === "oferta" && (!g.datos.vigente || g.usado_at || g.datos.validado_at) ? "espera" : "activo"}>
      {g.tipo === "oferta" ? (
        <>
          <p><AutoTranslate text={g.datos.descripcion} /> · <a href={`/negocio/${g.datos.tienda_id}`} style={{ fontWeight: 700 }}><Name>{g.datos.negocio}</Name></a></p>
          {g.datos.condiciones && <p><AutoTranslate text={g.datos.condiciones} /></p>}
          {g.datos.vigente && g.datos.fecha_fin && <p>{t(`Hasta el ${fecha(g.datos.fecha_fin)}`, `Until ${fecha(g.datos.fecha_fin)}`)}</p>}
          {g.datos.vigente && g.datos.cupon && !g.usado_at && !g.datos.validado_at && (
            <details className="pf-cupon">
              <summary>{t("Mostrar mi cupón", "Show my coupon")}</summary>
              <Qr texto={`${window.location.origin}/cupon/${g.datos.cupon}`} lado={200} etiqueta={t("QR de tu cupón", "Your coupon's QR code")} />
              <span className="pf-codigo">{g.datos.cupon}</span>
              <p>{t("En el local lo escanean o escriben este código. Se usa una sola vez.", "Staff scan it or type this code. It works once.")}</p>
              {g.datos.codigo && <p>{t("Si compras por internet, usa", "Buying online? Use")} <strong>{g.datos.codigo}</strong></p>}
            </details>
          )}
        </>
      ) : <p>{[g.datos.barrio && titleCase(g.datos.barrio), g.tipo === "evento" && g.datos.fecha_inicio.slice(11, 16) !== "00:00" && g.datos.fecha_inicio.slice(11, 16)].filter(Boolean).join(" · ")}</p>}
      <div className="pf-acciones">
        {g.tipo !== "evento" && (
          <label style={{ fontWeight: 600 }}>{t("Día", "Day")}{" "}
            <input type="date" min={hoy} className="pf-in" style={{ width: "auto", minHeight: 40 }} value={g.fecha_plan ?? ""} onChange={(e) => acc.poner(g.id, g.tipo, e.target.value || null)} />
          </label>
        )}
        {wa && <a className="pf-link" href={wa} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        {g.tipo === "negocio" && <a className="pf-link" href={`/negocio/${g.id}`}>{t("Ver lugar", "See place")}</a>}
        {url && <a className="pf-link" href={url} target="_blank" rel="noopener noreferrer">{t("Ver detalles", "See details")}</a>}
        {g.tipo === "oferta" && g.datos.vigente && !g.usado_at && !g.datos.validado_at && <button type="button" className="pf-link" disabled={usar.isPending} onClick={() => usar.mutate()}>{t("Ya la usé", "I used it")}</button>}
        <button type="button" className="pf-link pf-link-rojo" disabled={acc.pendiente} aria-label={t(`Quitar ${nombre}`, `Remove ${nombre}`)} onClick={() => acc.quitar(g.tipo, g.id)}>{t("Quitar", "Remove")}</button>
      </div>
    </Fila>
  );
}

/* ── Busco vivienda ── */
type Alerta = { id: number; barrio_nombre: string; tipo_operacion: string; precio_max: number | null; tipo_inmueble: string | null; activa: boolean };

export function ViviendaPanel({ busquedas }: { busquedas: ReactNode }) {
  const t = useT();
  const { lang } = useLang();
  const cuando = useFechaHora();
  const estado = useEstadoVisita();
  const visitas = useQuery<VisitaFila[]>({ queryKey: ["cuenta", "visitas"], queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/visitas`) });
  return (
    <div className="rc" data-testid="vivienda-panel" data-i18n-skip>
      <ComoFunciona video="vivienda" />
      <section aria-labelledby="vv-vis">
        <h2 id="vv-vis" className="rc-h2">{t("Visitas que pediste", "Viewings you requested")}</h2>
        {!visitas.data ? <Cargando error={visitas.isError} reintentar={() => void visitas.refetch()} /> : visitas.data.length ? (
          <ul className="rc-lista">
            {visitas.data.map((v) => {
              const e = estado(v.estado);
              return (
                <Fila key={v.id} Icono={Clock} tono={e.tono} estado={e.texto}
                  titulo={<>{tipoInmuebleLabel(v.tipo_inmueble, lang)}{v.barrio && <> · <Name>{titleCase(v.barrio)}</Name></>}</>}>
                  <p>{v.fecha_visita ? cuando(v.fecha_visita) : t("Fecha por acordar", "Date to be agreed")}{v.agente && <> · {t("con", "with")} <Name>{v.agente}</Name></>}</p>
                </Fila>
              );
            })}
          </ul>
        ) : (
          <>
            <p className="rc-nota">{t("Cuando pidas visitar un inmueble, aquí verás la fecha y si ya la confirmaron.", "When you ask to view a home, you'll see the date here and whether it's confirmed.")}</p>
            <a className="rc-btn" href="/map">{t("Buscar inmuebles", "Browse homes")}</a>
          </>
        )}
      </section>
      <Alertas />
      <DeAfuera />
      <section>
        {busquedas}
        <ul className="pf-atajos">
          <li><a href="/perfil?como=miembro&tab=favoritos"><strong>{t("Inmuebles guardados", "Saved homes")}</strong><span>{t("Los que marcaste en el mapa.", "The ones you marked on the map.")}</span></a></li>
          <li><a href="/agentes"><strong>{t("Hablar con un agente", "Talk to an agent")}</strong><span>{t("Elige por barrio y por reseñas.", "Choose by neighborhood and reviews.")}</span></a></li>
          <li><a href="/#explorar"><strong>{t("Conocer los barrios", "Get to know the neighborhoods")}</strong><span>{t("Compara antes de decidir.", "Compare before you decide.")}</span></a></li>
        </ul>
      </section>
    </div>
  );
}

/** Para quien busca casa desde otro país: qué preguntar antes de firmar, listo para mandárselo al agente. */
function DeAfuera() {
  const t = useT();
  const { lang } = useLang();
  const [van, setVan] = useState<number[]>([]);
  const P: [string, string][] = [
    ["¿Puedo firmar con pasaporte o necesito cédula de extranjería?", "Can I sign with a passport or do I need a Colombian foreigner ID?"],
    ["¿Piden fiador, póliza de arrendamiento o pago adelantado?", "Do you ask for a co-signer, a rental insurance policy or advance payment?"],
    ["¿La administración y los servicios están incluidos? ¿Cuánto suman al mes?", "Are the building fee and utilities included? How much are they per month?"],
    ["¿Viene amoblado? ¿Hay inventario firmado?", "Is it furnished? Is there a signed inventory?"],
    ["¿Cuál es el contrato mínimo y qué pasa si me voy antes?", "What's the minimum lease and what happens if I leave early?"],
    ["¿Podemos hacer la visita por videollamada?", "Can we do the viewing by video call?"],
  ];
  const elegidas = P.filter((_, i) => van.includes(i));
  // El agente recibe el mensaje en español, aunque quien pregunta lea en inglés.
  const texto = ["Hola, me interesa un inmueble en Medellín. Antes de visitarlo quiero saber:", ...elegidas.map(([es]) => `• ${es}`)].join("\n");
  return (
    <section data-testid="de-afuera">
      <h2 className="rc-h2">{t("¿Vienes de otro país?", "Coming from abroad?")}</h2>
      <p className="rc-nota">{t("Marca lo que quieres saber y mándalo al agente.", "Tick what you want to know and send it to the agent. We write the message in Spanish.")}</p>
      <ul className="pf-preguntas">{P.map((p, i) => <li key={i}><label><input type="checkbox" checked={van.includes(i)} onChange={() => setVan((v) => (v.includes(i) ? v.filter((x) => x !== i) : [...v, i]))} /><span>{p[lang === "en" ? 1 : 0]}</span></label></li>)}</ul>
      <div className="pf-acciones">
        <button type="button" className="rc-btn" disabled={!elegidas.length} onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, "_blank", "noopener")}>{t("Enviar por WhatsApp", "Send on WhatsApp")}</button>
        <button type="button" className="pf-link" disabled={!elegidas.length} onClick={() => void navigator.clipboard.writeText(texto).then(() => toast.success(t("Copiado.", "Copied.")))}>{t("Copiar", "Copy")}</button>
      </div>
      <p className="rc-nota">{t("No envíes dinero antes de ver el inmueble y revisar el contrato.", "Don't send money before seeing the home and checking the contract.")}</p>
    </section>
  );
}

function Alertas() {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const { formatPrice, toCop, currency } = usePriceFormat();
  const clave = ["alertas-mis"];
  const { data, isError, refetch } = useQuery<Alerta[]>({ queryKey: clave, queryFn: () => apiFetch(API_ENDPOINTS.alertasMis) });
  const [abierto, setAbierto] = useState(false);
  const [barrio, setBarrio] = useState<number | null>(null);
  const [op, setOp] = useState("arriendo");
  const [max, setMax] = useState("");
  const alError = (e: unknown) => toast.error((e as Error).message || t("No se pudo guardar.", "Couldn't save."));
  const crear = useMutation({
    mutationFn: () => apiFetch<void>(API_ENDPOINTS.alertasCrear, { method: "POST", body: JSON.stringify({ barrio_id: barrio, tipo_operacion: op, precio_max: max.replace(/\D/g, "") ? toCop(Number(max.replace(/\D/g, ""))) : null }) }),
    onSuccess: () => { setAbierto(false); setMax(""); void qc.invalidateQueries({ queryKey: clave }); toast.success(t("¡Listo! Alerta creada.", "Done! Alert created.")); }, onError: alError,
  });
  const quitar = useMutation({ mutationFn: (id: number) => apiFetch<void>(API_ENDPOINTS.alertaDesactivar(id), { method: "DELETE" }), onSuccess: () => void qc.invalidateQueries({ queryKey: clave }), onError: alError });
  const activas = (data ?? []).filter((a) => a.activa);
  return (
    <section aria-labelledby="vv-al">
      <h2 id="vv-al" className="rc-h2">{t("Alertas de inmuebles", "Home alerts")}</h2>
      {!data ? <Cargando error={isError} reintentar={() => void refetch()} /> : activas.length ? (
        <ul className="rc-lista">
          {activas.map((a) => (
            <Fila key={a.id} Icono={Bell} titulo={<Name>{titleCase(a.barrio_nombre)}</Name>} estado={a.tipo_operacion === "venta" ? t("En venta", "For sale") : t("En arriendo", "For rent")}
              accion={<button type="button" className="pf-link pf-link-rojo" disabled={quitar.isPending} onClick={() => quitar.mutate(a.id)}>{t("Quitar", "Remove")}</button>}>
              <p>{[a.tipo_inmueble && tipoInmuebleLabel(a.tipo_inmueble, lang), a.precio_max ? t(`Hasta ${formatPrice(a.precio_max)}`, `Up to ${formatPrice(a.precio_max)}`) : t("Cualquier precio", "Any price")].filter(Boolean).join(" · ")}</p>
            </Fila>
          ))}
        </ul>
      ) : <p className="rc-nota">{t("Elige un barrio y un precio máximo para guardar tu alerta.", "Pick a neighborhood and a maximum price to save your alert.")}</p>}
      {!abierto ? <button type="button" className="rc-btn rc-btn-2" style={{ marginTop: 14 }} onClick={() => setAbierto(true)}>{t("Crear alerta", "Create alert")}</button> : (
        <form className="pf-form" onSubmit={(e) => { e.preventDefault(); if (barrio) crear.mutate(); }}>
          <ComunaBarrioSelect required value={barrio} onChange={setBarrio} labelStyle={{ fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 }} inputStyle={{}} />
          <label>{t("Para", "Looking to")}<select value={op} onChange={(e) => setOp(e.target.value)}><option value="arriendo">{t("Arrendar", "Rent")}</option><option value="venta">{t("Comprar", "Buy")}</option></select></label>
          <label>{t(`Precio máximo (${currency})`, `Maximum price (${currency})`)}<input inputMode="numeric" maxLength={16} value={max} onChange={(e) => setMax(e.target.value)} placeholder={currency === "USD" ? "900" : "3.000.000"} /></label>
          <div className="pf-todo pf-acciones">
            <button className="rc-btn" disabled={crear.isPending || !barrio}>{t("Guardar alerta", "Save alert")}</button>
            <button type="button" className="pf-link" onClick={() => setAbierto(false)}>{t("Cancelar", "Cancel")}</button>
          </div>
        </form>
      )}
    </section>
  );
}

/* ── Mis eventos ── */
type MiEvento = { id: number; titulo: string; descripcion: string | null; fecha_inicio: string; fecha_fin: string | null; url_externo: string | null; motivo_rechazo: string | null; estado: "publicado" | "en_revision" | "rechazado" | "cancelado"; guardados: number; clics: number };

export function EventosPanel() {
  const t = useT();
  const cuando = useFechaHora();
  const qc = useQueryClient();
  const clave = ["cuenta", "eventos"];
  const q = useQuery<MiEvento[]>({ queryKey: clave, queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/eventos`) });
  const [editando, setEditando] = useState<number | null>(null);
  const cancelar = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`${API_BASE_URL}/cuenta/eventos/${id}/cancelar`, { method: "POST" }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: clave }); toast.success(t("Evento cancelado. Ya no se muestra.", "Event cancelled. It's no longer shown.")); },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!q.data) return <Cargando error={q.isError} reintentar={() => void q.refetch()} />;
  const E = {
    publicado: { texto: t("Publicado", "Published"), tono: "activo" }, en_revision: { texto: t("En revisión por el equipo", "Under review by the team"), tono: "proceso" },
    rechazado: { texto: t("No se publicó", "Not published"), tono: "espera" }, cancelado: { texto: t("Cancelado", "Cancelled"), tono: "espera" },
  } as const;
  return (
    <div className="rc" data-testid="eventos-panel" data-i18n-skip>
      <section>
        <h2 className="rc-h2">{t("Eventos que publicaste", "Events you published")}</h2>
        {q.data.length ? (
          <ul className="rc-lista">
            {q.data.map((e) => (
              <Fila key={e.id} Icono={Calendar} titulo={e.titulo} estado={E[e.estado].texto} tono={E[e.estado].tono}>
                <p>{cuando(e.fecha_inicio)}</p>
                {e.motivo_rechazo && <p>{t("Motivo", "Reason")}: {e.motivo_rechazo}</p>}
                {e.estado === "publicado" && <p><strong>{e.clics}</strong> {t("clics y", "clicks and")} <strong>{e.guardados}</strong> {t("personas lo guardaron", "people saved it")}</p>}
                {e.estado !== "cancelado" && editando !== e.id && (
                  <div className="pf-acciones">
                    <button type="button" className="pf-link" onClick={() => setEditando(e.id)}>{t("Editar", "Edit")}</button>
                    <button type="button" className="pf-link pf-link-rojo" disabled={cancelar.isPending}
                      onClick={() => window.confirm(t(`¿Cancelar «${e.titulo}»? No se puede deshacer.`, `Cancel “${e.titulo}”? This can't be undone.`)) && cancelar.mutate(e.id)}>{t("Cancelar evento", "Cancel event")}</button>
                  </div>
                )}
                {editando === e.id && <EditarEvento e={e} cerrar={() => { setEditando(null); void qc.invalidateQueries({ queryKey: clave }); }} />}
              </Fila>
            ))}
          </ul>
        ) : <p className="rc-nota">{t("Todavía no has publicado ninguno. Envíalo y el equipo lo revisa antes de mostrarlo.", "You haven't published any yet. Submit one and the team reviews it before it goes live.")}</p>}
        <a className="rc-btn" style={{ marginTop: 18 }} href="/eventos/crear">{t("Publicar un evento", "Publish an event")}</a>
      </section>
    </div>
  );
}

function EditarEvento({ e, cerrar }: { e: MiEvento; cerrar: () => void }) {
  const t = useT();
  const [f, setF] = useState({ titulo: e.titulo, descripcion: e.descripcion ?? "", fecha_inicio: e.fecha_inicio.slice(0, 16), fecha_fin: e.fecha_fin?.slice(0, 16) ?? "", url_externo: e.url_externo ?? "" });
  const poner = (k: keyof typeof f) => (ev: { target: { value: string } }) => setF({ ...f, [k]: ev.target.value });
  const m = useMutation({
    mutationFn: () => apiFetch<void>(`${API_BASE_URL}/cuenta/eventos/${e.id}`, { method: "PATCH", body: JSON.stringify({ ...f, descripcion: f.descripcion || null, fecha_fin: f.fecha_fin || null, url_externo: f.url_externo || null }) }),
    onSuccess: () => { toast.success(t("Cambios enviados a revisión.", "Changes sent for review.")); cerrar(); },
  });
  return (
    <form className="pf-form" onSubmit={(ev) => { ev.preventDefault(); m.mutate(); }}>
      <label className="pf-todo">{t("Nombre", "Name")}<input required minLength={3} maxLength={200} value={f.titulo} onChange={poner("titulo")} /></label>
      <label>{t("Empieza", "Starts")}<input required type="datetime-local" value={f.fecha_inicio} onChange={poner("fecha_inicio")} /></label>
      <label>{t("Termina", "Ends")}<input type="datetime-local" min={f.fecha_inicio} value={f.fecha_fin} onChange={poner("fecha_fin")} /></label>
      <label className="pf-todo">{t("Enlace", "Link")}<input type="url" maxLength={500} value={f.url_externo} onChange={poner("url_externo")} placeholder="https://" /></label>
      <label className="pf-todo">{t("Descripción", "Description")}<textarea maxLength={3000} value={f.descripcion} onChange={poner("descripcion")} /></label>
      {m.isError && <p role="alert" className="pf-error pf-todo">{(m.error as Error).message}</p>}
      <p className="pf-todo">{t("Al guardar, el evento deja de mostrarse hasta que el equipo revise los cambios.", "When you save, the event is hidden until the team reviews the changes.")}</p>
      <div className="pf-todo pf-acciones">
        <button className="rc-btn" disabled={m.isPending}>{t("Enviar cambios", "Send changes")}</button>
        <button type="button" className="pf-link" onClick={cerrar}>{t("Volver", "Back")}</button>
      </div>
    </form>
  );
}
