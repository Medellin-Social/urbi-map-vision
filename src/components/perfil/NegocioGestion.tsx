// Lo que el dueño maneja: sus ofertas (una por cupo pagado) y su ficha pública.
import { ComoFunciona } from "@/components/ComoFunciona";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FotoUpload } from "@/components/FotoUpload";
import { BuyLink } from "@/components/ventas/ProductCta";
import { API_BASE_URL, API_ENDPOINTS } from "@/config/api";
import { useCuentaResumen } from "@/hooks/useCuentaResumen";
import { apiFetch } from "@/lib/apiClient";
import type { UrbiUser } from "@/lib/auth";
import { hoyBogota } from "@/lib/descubre";
import { useT } from "@/lib/i18n";
import { Tag } from "@/lib/icons";
import { Cargando } from "./MiembroPaneles";
import { Fila, useFecha } from "./ResumenCuenta";
import { ValidarCupon } from "./ValidarCupon";
import { HotspotsDe } from "./HotspotsPanel";
import { MisVideos } from "@/components/panel/Crecer";
import "./resumen-cuenta.css";

const URL_NEG = (id: number) => `${API_BASE_URL}/business/mi-negocio/${id}`;
const ETIQUETA = { fontSize: 14, fontWeight: 600, display: "block", marginBottom: 6 } as const;

/** Con varios negocios se elige cuál; con uno, va directo. */
function useNegocioElegido(user: UrbiUser) {
  const t = useT();
  const { data } = useCuentaResumen(user.email);
  const negocios = data?.negocios ?? [];
  // ?negocio= viene de «Editar ficha» u «Ofertas» de un negocio concreto y se conserva al cambiar de pestaña.
  const [elegido, setElegido] = useState<number | null>(() => Number(new URLSearchParams(window.location.search).get("negocio")) || null);
  const elegir = (id: number) => {
    setElegido(id);
    const u = new URL(window.location.href);
    u.searchParams.set("negocio", String(id));
    window.history.replaceState(window.history.state, "", u);
  };
  const negocio = negocios.find((n) => n.id === elegido) ?? negocios[0];
  const selector = negocios.length > 1 && (
    <label className="pf-campo" style={{ maxWidth: 360 }}>{t("Negocio", "Business")}
      <select className="pf-in" value={negocio?.id} onChange={(e) => elegir(Number(e.target.value))}>{negocios.map((n) => <option key={n.id} value={n.id}>{n.nombre}</option>)}</select>
    </label>
  );
  return { negocio, selector };
}

type Oferta = {
  id: number; tipo: string; descripcion: string; condiciones: string | null; codigo: string | null; fecha_inicio: string | null; fecha_fin: string | null;
  motivo_rechazo: string | null; estado: "en_revision" | "programada" | "publicada" | "pausada" | "terminada" | "rechazada" | "retirada"; vistas: number; guardadas: number; usadas: number; canjeadas: number;
};
type Ofertas = { cupos: number; libres: number; ofertas: Oferta[] };

export function OfertasPanel({ user }: { user: UrbiUser }) {
  const { negocio, selector } = useNegocioElegido(user);
  if (!negocio) return <Cargando />;
  return <div className="rc" data-testid="ofertas-panel" data-i18n-skip>{selector}<ComoFunciona video="negocio" /><OfertasDe key={negocio.id} id={negocio.id} activo={negocio.activo} /><HotspotsDe key={`h${negocio.id}`} id={negocio.id} activo={negocio.activo} /></div>;
}

function OfertasDe({ id, activo }: { id: number; activo: boolean }) {
  const t = useT();
  const fecha = useFecha();
  const qc = useQueryClient();
  const clave = ["negocio-ofertas", id];
  const q = useQuery<Ofertas>({ queryKey: clave, queryFn: () => apiFetch(`${URL_NEG(id)}/ofertas`) });
  const [base, setBase] = useState<(Oferta & { n: number }) | null>(null);
  const refrescar = () => void qc.invalidateQueries({ queryKey: clave });
  const retirar = useMutation({
    mutationFn: (o: number) => apiFetch<void>(`${URL_NEG(id)}/ofertas/${o}/retirar`, { method: "POST" }),
    onSuccess: () => { refrescar(); toast.success(t("Oferta retirada. El cupo quedó libre.", "Deal withdrawn. The slot is free again.")); },
    onError: (e) => toast.error((e as Error).message),
  });
  if (!q.data) return <Cargando error={q.isError} reintentar={() => void q.refetch()} />;
  const { cupos, libres, ofertas } = q.data;
  const repetir = (o: Oferta) => { setBase({ ...o, n: (base?.n ?? 0) + 1 }); document.getElementById("nueva-oferta")?.scrollIntoView({ behavior: "smooth" }); };
  const E = {
    en_revision: [t("En revisión por el equipo", "Under review by the team"), "proceso"], programada: [t("Programada", "Scheduled"), "proceso"], publicada: [t("Publicada", "Live"), "activo"], pausada: [t("Pausada: tu negocio no está visible", "Paused: your business isn't visible"), "proceso"],
    terminada: [t("Terminada", "Ended"), "espera"], rechazada: [t("No se publicó", "Not published"), "espera"], retirada: [t("Retirada", "Withdrawn"), "espera"],
  } as const;
  return (
    <>
      {ofertas.some((o) => o.guardadas > 0 || o.estado === "publicada") && (
        <section>
          <h2 className="rc-h2">{t("Validar un cupón", "Validate a coupon")}</h2>
          <p className="rc-nota">{t("Escanea el QR del cliente con la cámara del celular o escribe su código.", "Scan the customer's QR with your phone camera or type their code.")}</p>
          <ValidarCupon />
        </section>
      )}
      <section id="nueva-oferta">
        <h2 className="rc-h2">{t("Nueva oferta", "New deal")}</h2>
        {!activo ? <p className="rc-nota">{t("Podrás crear ofertas cuando el equipo apruebe tu negocio.", "You can create deals once the team approves your business.")}</p>
          : libres > 0 ? <NuevaOferta key={base?.n ?? 0} id={id} base={base} listo={refrescar} libres={libres} />
          : (
            <>
              <p className="rc-nota">{cupos ? t("Tus cupos están ocupados. Retira una oferta o suma otro cupo.", "All your slots are in use. Withdraw a deal or add another slot.")
                : t("Tu oferta sale en Descubre, donde buscan visitantes y vecinos. Cada cupo mantiene una oferta publicada.", "Your deal appears in Discover, where visitors and neighbors look. Each slot keeps one deal live.")}</p>
              <span className="rc-fila-accion"><BuyLink plan="deal" origen="perfil-ofertas" tiendaId={id}>{cupos ? t("Sumar un cupo", "Add a slot") : t("Comprar un cupo", "Buy a slot")}</BuyLink></span>
            </>
          )}
      </section>
      {ofertas.length > 0 && (
        <section>
          <h2 className="rc-h2">{t("Tus ofertas", "Your deals")}</h2>
          <ul className="rc-lista">
            {ofertas.map((o) => (
              <Fila key={o.id} Icono={Tag} titulo={o.tipo} estado={E[o.estado][0]} tono={E[o.estado][1]}
                accion={["en_revision", "programada", "publicada", "pausada"].includes(o.estado) && (
                  <button type="button" className="pf-link pf-link-rojo" disabled={retirar.isPending}
                    onClick={() => window.confirm(t(`¿Retirar «${o.tipo}»? No se puede deshacer.`, `Withdraw “${o.tipo}”? This can't be undone.`)) && retirar.mutate(o.id)}>{t("Retirar", "Withdraw")}</button>
                ) || (libres > 0 && activo && <button type="button" className="pf-link" onClick={() => repetir(o)}>{t("Repetir oferta", "Run it again")}</button>)}>
                <p>{o.descripcion}</p>
                {(o.fecha_inicio || o.fecha_fin) && <p>{[o.fecha_inicio && t(`Desde el ${fecha(o.fecha_inicio)}`, `From ${fecha(o.fecha_inicio)}`), o.fecha_fin && t(`hasta el ${fecha(o.fecha_fin)}`, `until ${fecha(o.fecha_fin)}`)].filter(Boolean).join(" ")}</p>}
                {o.codigo && <p>{t("Código", "Code")}: <strong>{o.codigo}</strong></p>}
                {o.motivo_rechazo && <p>{t("Motivo", "Reason")}: {o.motivo_rechazo}</p>}
                {(o.estado === "publicada" || o.vistas + o.guardadas > 0) && (
                  <p><strong>{o.vistas}</strong> {t("la vieron", "saw it")}, <strong>{o.guardadas}</strong> {t("la guardaron", "saved it")}, <strong>{o.canjeadas}</strong> {t("la usaron en tu local", "used it at your place")}</p>
                )}
              </Fila>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function NuevaOferta({ id, listo, libres, base }: { id: number; listo: () => void; libres: number; base: Oferta | null }) {
  const t = useT();
  const vacia = { tipo: "", descripcion: "", condiciones: "", codigo: "", fecha_inicio: "", fecha_fin: "", foto_url: "" };
  const [f, setF] = useState(base ? { ...vacia, tipo: base.tipo, descripcion: base.descripcion, condiciones: base.condiciones ?? "", codigo: base.codigo ?? "" } : vacia);
  const poner = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const hoy = hoyBogota();
  const m = useMutation({
    mutationFn: () => apiFetch<void>(`${URL_NEG(id)}/ofertas`, { method: "POST", body: JSON.stringify(Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v.trim() || null]))) }),
    onSuccess: () => { setF(vacia); listo(); toast.success(t("¡Listo! Oferta enviada. La publicamos cuando el equipo la revise.", "Done! Deal sent. It goes live once the team reviews it.")); },
  });
  return (
    <form className="pf-form" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <p className="pf-todo" style={{ fontSize: 15 }}>{libres === 1 ? t("Tienes 1 cupo libre.", "You have 1 available slot.") : t(`Tienes ${libres} cupos libres.`, `You have ${libres} available slots.`)}</p>
      <label>{t("Oferta", "Deal")}<input required minLength={2} maxLength={40} value={f.tipo} onChange={poner("tipo")} placeholder={t("2x1, 20% de descuento…", "2-for-1, 20% off…")} /></label>
      <label>{t("Código (opcional)", "Code (optional)")}<input maxLength={24} pattern="[A-Za-z0-9\-]*" value={f.codigo} onChange={poner("codigo")} placeholder="MED20" /><small>{t("Solo letras, números y guion. Lo ve quien guarde la oferta.", "Letters, numbers and hyphens only. Shown to people who save the deal.")}</small></label>
      <label className="pf-todo">{t("Qué incluye", "What's included")}<input required minLength={5} maxLength={160} value={f.descripcion} onChange={poner("descripcion")} /></label>
      <label>{t("Empieza (opcional)", "Starts (optional)")}<input type="date" min={hoy} value={f.fecha_inicio} onChange={poner("fecha_inicio")} /></label>
      <label>{t("Termina (opcional)", "Ends (optional)")}<input type="date" min={f.fecha_inicio || hoy} value={f.fecha_fin} onChange={poner("fecha_fin")} /></label>
      <label className="pf-todo">{t("Condiciones (opcional)", "Conditions (optional)")}<textarea maxLength={300} value={f.condiciones} onChange={poner("condiciones")} placeholder={t("De lunes a jueves, una por persona.", "Monday to Thursday, one per person.")} /></label>
      {m.isError && <p role="alert" className="pf-error pf-todo">{(m.error as Error).message}</p>}
      <div className="pf-todo"><button className="rc-btn" disabled={m.isPending}>{t("Enviar oferta", "Send deal")}</button></div>
    </form>
  );
}

/* ── Ficha ── */
const CAMPOS = ["nombre", "descripcion", "direccion", "telefono", "whatsapp", "instagram", "website", "foto_url"] as const;
type Campo = (typeof CAMPOS)[number];
type Ficha = { id: number; ubicacion_aprox: boolean; activo: boolean; en_descubre: boolean; cambios_pendientes: Partial<Record<Campo, string | null>> | null } & Record<Campo, string | null>;

export function FichaPanel({ user }: { user: UrbiUser }) {
  const { negocio, selector } = useNegocioElegido(user);
  const q = useQuery<Ficha>({ queryKey: ["negocio-ficha", negocio?.id], queryFn: () => apiFetch(URL_NEG(negocio!.id)), enabled: !!negocio });
  return (
    <div className="rc" data-testid="ficha-panel" data-i18n-skip>
      {selector}
      {q.data ? <EditarFicha key={q.data.id} f={q.data} /> : <Cargando error={q.isError} reintentar={() => void q.refetch()} />}
    </div>
  );
}

function EditarFicha({ f }: { f: Ficha }) {
  const t = useT();
  const qc = useQueryClient();
  // Se edita sobre lo último que envió, aunque todavía esté en revisión.
  const [v, setV] = useState(() => Object.fromEntries(CAMPOS.map((c) => [c, (f.cambios_pendientes && c in f.cambios_pendientes ? f.cambios_pendientes[c] : f[c]) ?? ""])) as Record<Campo, string>);
  const poner = (c: Campo) => (e: { target: { value: string } }) => setV({ ...v, [c]: e.target.value });
  const m = useMutation({
    mutationFn: () => apiFetch<{ en_revision: boolean }>(URL_NEG(f.id), { method: "PATCH", body: JSON.stringify(v) }),
    onSuccess: (r) => {
      toast.success(r.en_revision ? t("Guardado. El equipo revisa los cambios antes de mostrarlos.", "Saved. The team reviews the changes before they show.") : t("Guardado. Ya se ve en tu ficha.", "Saved. It's live on your listing."));
      void qc.invalidateQueries({ queryKey: ["negocio-ficha", f.id] }); void qc.invalidateQueries({ queryKey: ["cuenta-resumen"] });
    },
  });
  const falta = ([["descripcion", t("descripción", "description")], ["foto_url", t("foto", "photo")], ["whatsapp", "WhatsApp"], ["direccion", t("dirección", "address")]] as [Campo, string][]).filter(([c]) => !v[c]).map(([, n]) => n);
  return (
    <section>
      <h2 className="rc-h2">{t("Tu ficha pública", "Your public listing")}</h2>
      <p className="rc-nota">{f.cambios_pendientes ? t("Tienes cambios en revisión. Mientras tanto se muestra la versión anterior.", "You have changes under review. The previous version stays visible meanwhile.")
        : falta.length ? t(`Para completarla falta: ${falta.join(", ")}.`, `Still missing: ${falta.join(", ")}.`) : t("Tu ficha está completa.", "Your listing is complete.")}</p>
      {f.activo && <EstoyAqui f={f} />}
      <form className="pf-form" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <label>WhatsApp<input type="tel" maxLength={30} value={v.whatsapp} onChange={poner("whatsapp")} placeholder="+57 310…" /></label>
        <label>{t("Teléfono", "Phone")}<input type="tel" maxLength={30} value={v.telefono} onChange={poner("telefono")} /></label>
        <label className="pf-todo">{t("Dirección", "Address")}<input maxLength={200} value={v.direccion} onChange={poner("direccion")} />
          {f.activo && <small>{t("WhatsApp, teléfono y dirección cambian al guardar. Lo de abajo lo revisa el equipo primero.", "WhatsApp, phone and address change when you save. The team reviews everything below first.")}</small>}</label>
        <label className="pf-todo">{t("Nombre", "Name")}<input required minLength={2} maxLength={120} value={v.nombre} onChange={poner("nombre")} /></label>
        <label className="pf-todo">{t("Descripción", "Description")}<textarea maxLength={2000} value={v.descripcion} onChange={poner("descripcion")} /></label>
        <label>Instagram<input maxLength={100} value={v.instagram} onChange={poner("instagram")} placeholder="@tunegocio" /></label>
        <label>{t("Sitio web", "Website")}<input type="url" maxLength={500} value={v.website} onChange={poner("website")} placeholder="https://" /></label>
        <div className="pf-todo"><FotoUpload endpoint={API_ENDPOINTS.subirFotoNegocio} value={v.foto_url} onChange={(u) => setV((p) => ({ ...p, foto_url: u }))} label={t("Foto", "Photo")} labelStyle={ETIQUETA} inputStyle={{}} /></div>
        {m.isError && <p role="alert" className="pf-error pf-todo">{(m.error as Error).message}</p>}
        <div className="pf-todo"><button className="rc-btn" disabled={m.isPending}>{t("Guardar cambios", "Save changes")}</button></div>
      </form>
      {f.activo && <><h2 className="rc-h2" style={{ marginTop: 40 }}>{t("Videos de tu negocio", "Videos of your business")}</h2><MisVideos negocio={f.id} /></>}
    </section>
  );
}

/** Sin punto exacto no sale en «cerca de mí»: el dueño lo marca parado en su local. */
function EstoyAqui({ f }: { f: Ficha }) {
  const t = useT();
  const qc = useQueryClient();
  const [aviso, setAviso] = useState("");
  const m = useMutation({
    mutationFn: (p: { lat: number; lon: number }) => apiFetch<void>(`${URL_NEG(f.id)}/ubicacion`, { method: "PUT", body: JSON.stringify(p) }),
    onSuccess: () => { setAviso(""); void qc.invalidateQueries({ queryKey: ["negocio-ficha", f.id] }); toast.success(t("Ubicación guardada. Ya sales en «cerca de mí».", "Location saved. You now show up in “near me”.")); },
    onError: (e) => setAviso((e as Error).message),
  });
  const pedir = () => {
    if (!navigator.geolocation) { setAviso(t("Este navegador no comparte la ubicación.", "This browser can't share your location.")); return; }
    setAviso(t("Buscando tu ubicación…", "Finding your location…"));
    navigator.geolocation.getCurrentPosition(
      (p) => (p.coords.accuracy > 150 ? setAviso(t("La señal no es precisa. Hazlo desde el celular, dentro del local.", "The signal isn't precise. Try from your phone, inside your place."))
        : window.confirm(t("¿Estás dentro de tu local ahora? Este punto se mostrará a los clientes.", "Are you inside your place right now? Customers will see this point.")) ? m.mutate({ lat: p.coords.latitude, lon: p.coords.longitude }) : setAviso("")),
      () => setAviso(t("No pudimos leer tu ubicación. Revisa el permiso del navegador.", "We couldn't read your location. Check the browser permission.")), { enableHighAccuracy: true, timeout: 15_000 });
  };
  return (
    <div className="pf-aviso" data-listo={!f.ubicacion_aprox}>
      <p>{f.ubicacion_aprox ? <><strong>{t("Aún no sales en «cerca de mí».", "You don't show up in “near me” yet.")}</strong> {t("Solo tenemos tu barrio. Marca el punto exacto desde tu local.", "We only have your neighborhood. Mark the exact point from your place.")}</>
        : t("Tu punto exacto está marcado: sales en «cerca de mí».", "Your exact point is set: you show up in “near me”.")}</p>
      <button type="button" className={f.ubicacion_aprox ? "rc-btn" : "pf-link"} disabled={m.isPending} onClick={pedir}>{f.ubicacion_aprox ? t("Estoy en mi local", "I'm at my place") : t("Corregir el punto", "Fix the point")}</button>
      {aviso && <p role="status">{aviso}</p>}
    </div>
  );
}
