// Resumen de la cuenta: qué eres, qué tienes activo, qué resultado te da y qué sigue.
// Se usa en /perfil y en la sección Cuenta del dashboard del realtor (los agentes llegan ahí).
// Datos: GET /cuenta/resumen. No se anuncia como ganado lo que falta: el sello se llena por
// tramos y solo dice "Agente certificado" cuando el backend lo dice.
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import type { UrbiUser } from "@/lib/auth";
import { useLang, useT } from "@/lib/i18n";
import { Building2, GraduationCap, MapPin, Star, Store, User as UserIcon } from "@/lib/icons";
import { tipoInmuebleLabel } from "@/lib/tipoInmueble";
import { BuyLink } from "@/components/ventas/ProductCta";
import "./resumen-cuenta.css";

type Eval = "pendiente" | "enviado" | "aprobado" | "no_aprobado" | null;
type Nivel = "barrio" | "comuna" | "seccion";
export type ResumenData = {
  agente: null | {
    id: string; slug: string | null; estado: string; perfil_falta: ("foto" | "bio" | "telefono")[];
    listing_member_hasta: string | null;
    certificacion: { inscrito_at: string | null; certificado: boolean; examen_estado: Eval; revision_estado: Eval; curso_url: string | null };
    zonas: { nivel: Nivel; nombre: string | null; fecha_fin: string | null }[];
  };
  destacados: { id: string; tipo_inmueble: string | null; barrio: string | null; nivel: Nivel | null; zona: string | null; tipo: string | null; fecha_fin: string | null; publicado: boolean }[];
  negocios: { id: number; nombre: string; activo: boolean; planes: { tipo: "featured" | "hotspot" | "deal"; cantidad: number; fecha_fin: string | null }[]; impresiones_30d: number; clics_30d: number }[];
  inmuebles: {
    total: number; publicados: number; vistas_30d: number; vistas_previas: number; guardados_30d: number; visitas_30d: number; contactos_30d: number;
    mejor: null | { id: string; tipo_inmueble: string | null; barrio: string | null; map_id: number; vistas_30d: number };
  };
};

type T = (es: string, en: string) => string;
type Cert = NonNullable<ResumenData["agente"]>["certificacion"];
export const certRechazada = (c: Cert) => !c.certificado && (c.examen_estado === "no_aprobado" || c.revision_estado === "no_aprobado");
export type PasoCert = { id: string; label: string; hecho: boolean };

/** Los cuatro requisitos de la insignia (mismos que exige recalcular_certificado en el backend). */
export function pasosCertificacion(c: Cert, t: T): PasoCert[] {
  // Una solicitud rechazada no conserva avances: hay que enviar otra y aprobar todo en la misma.
  const enviada = c.examen_estado !== null && !certRechazada(c);
  return [
    { id: "inscripcion", label: t("Inscripción", "Enrollment"), hecho: !!c.inscrito_at },
    { id: "trayectoria", label: t("Trayectoria", "Track record"), hecho: enviada },
    { id: "examen", label: t("Examen", "Exam"), hecho: enviada && c.examen_estado === "aprobado" },
    { id: "revision", label: t("Revisión", "Review"), hecho: enviada && c.revision_estado === "aprobado" },
  ];
}

function useFecha() {
  const { lang } = useLang();
  return (s: string | null) => {
    if (!s) return "";
    // Una fecha sin hora se lee como UTC y en Colombia saldría el día anterior.
    const d = new Date(s.length === 10 ? `${s}T12:00:00` : s);
    return d.toLocaleDateString(lang === "en" ? "en-US" : "es-CO", { day: "numeric", month: "long", year: "numeric" });
  };
}

function Sello({ pasos, certificado }: { pasos: PasoCert[]; certificado: boolean }) {
  const t = useT();
  const hechos = certificado ? pasos.length : pasos.filter((p) => p.hecho).length;
  const R = 52, C = 2 * Math.PI * R, tramo = C / pasos.length, hueco = 7;
  return (
    <div className="rc-sello" data-certificado={certificado || undefined} role="img" data-testid="sello-certificacion"
      aria-label={certificado ? t("Agente certificado", "Certified agent") : t(`Certificación: ${hechos} de ${pasos.length} pasos completos`, `Certification: ${hechos} of ${pasos.length} steps complete`)}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        {pasos.map((p, i) => (
          <circle key={p.id} cx="60" cy="60" r={R} fill="none" strokeWidth="7" className={certificado || p.hecho ? "rc-arco rc-arco-hecho" : "rc-arco"}
            strokeDasharray={`${tramo - hueco} ${C - tramo + hueco}`} strokeDashoffset={-(i * tramo + hueco / 2)} transform="rotate(-90 60 60)"
            style={{ animationDelay: `${i * 90}ms` }} />
        ))}
      </svg>
      <span className="rc-sello-centro">
        <Star className="rc-estrella" />
        <span>{certificado ? t("Certificado", "Certified") : t(`${hechos} de ${pasos.length}`, `${hechos} of ${pasos.length}`)}</span>
      </span>
    </div>
  );
}

function Fila({ Icono, titulo, estado, tono = "activo", children, accion }: {
  Icono: typeof Star; titulo: ReactNode; estado: string; tono?: "activo" | "proceso" | "espera"; children: ReactNode; accion?: ReactNode;
}) {
  return (
    <li className="rc-fila">
      <span className="rc-fila-icono" aria-hidden="true"><Icono /></span>
      <div className="rc-fila-texto">
        <h3>{titulo}</h3>
        <p className={`rc-estado rc-estado-${tono}`}>{estado}</p>
        <div className="rc-detalle">{children}</div>
      </div>
      {accion && <div className="rc-fila-accion">{accion}</div>}
    </li>
  );
}


export function ResumenCuenta({ user }: { user: UrbiUser }) {
  const t = useT();
  const fecha = useFecha();
  const { lang } = useLang();
  const num = (n: number) => n.toLocaleString(lang === "en" ? "en-US" : "es-CO");
  const { data, isLoading, isError, refetch } = useQuery<ResumenData>({
    queryKey: ["cuenta-resumen", user.email],
    queryFn: () => apiFetch<ResumenData>(API_ENDPOINTS.cuentaResumen),
    staleTime: 60_000,
  });

  if (isLoading) return <div className="rc-carga" role="status">{t("Cargando tu cuenta…", "Loading your account…")}</div>;
  if (isError || !data) {
    return (
      <div className="rc-carga" role="alert">
        <p>{t("No pudimos cargar tu resumen.", "We couldn't load your summary.")}</p>
        <button type="button" className="rc-btn rc-btn-2" onClick={() => void refetch()}>{t("Volver a cargar", "Reload")}</button>
      </div>
    );
  }

  const { agente, negocios, destacados, inmuebles } = data;
  const cert = agente?.certificacion;
  const pasos = cert ? pasosCertificacion(cert, t) : [];
  const certificado = !!cert?.certificado;
  const enCurso = !!cert && !certificado && pasos.some((p) => p.hecho);
  const agenteActivo = agente?.estado === "activo";
  const conPlan = negocios.filter((n) => n.activo && n.planes.some((p) => p.tipo === "featured"));
  const inmueble = (tipo: string | null) => tipoInmuebleLabel(tipo, lang);
  const iniciales = user.name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase() || "U";
  const nivel = (n: Nivel | null) => (n === "barrio" ? t("barrio", "neighborhood") : n === "comuna" ? t("comuna", "commune") : t("sección Real Estate", "Real Estate section"));
  const hasta = (f: string | null) => (f ? t(`Activo hasta el ${fecha(f)}`, `Active until ${fecha(f)}`) : t("Activo", "Active"));

  const titulo = certificado ? t("Agente certificado", "Certified agent")
    : agente ? t("Agente inmobiliario", "Real estate agent")
    : negocios.length ? t("Negocio local", "Local business")
    : t("Miembro de la comunidad", "Community member");

  // Qué sigue: UNA sola acción, la que destraba lo que ya se empezó.
  const siguiente = !cert || !agenteActivo ? null
    : certificado ? null
    : !cert.inscrito_at ? { texto: t("Con la certificación, tu perfil muestra la insignia de agente certificado en el directorio.", "With certification, your profile shows the certified agent badge in the directory."), boton: t("Certificarme", "Get certified") }
    : certRechazada(cert) ? { texto: t("Tu última solicitud no fue aprobada. Tu inscripción sigue activa: puedes enviar una nueva.", "Your last application wasn't approved. Your enrollment is still active: you can send a new one."), boton: t("Enviar otra solicitud", "Send a new application") }
    : !pasos[1].hecho ? { texto: t("Tu inscripción está activa. Envía tu trayectoria para que podamos revisarla.", "Your enrollment is active. Send your track record so we can review it."), boton: t("Enviar mi trayectoria", "Send my track record") }
    : cert.examen_estado === "pendiente" ? { texto: t("Tu trayectoria ya llegó. Falta tu examen.", "We have your track record. Your exam is next."), boton: t("Continuar con el examen", "Continue to the exam") }
    : { texto: t("Ya hiciste tu parte. El equipo está revisando tu solicitud.", "You've done your part. The team is reviewing your application."), boton: t("Ver mi solicitud", "View my application") };

  const nada = !agente && !negocios.length && !destacados.length;
  const cambio = inmuebles.vistas_30d - inmuebles.vistas_previas;
  const cifras = [
    { n: inmuebles.vistas_30d, l: t("vistas de tus inmuebles", "views of your listings") },
    { n: inmuebles.contactos_30d, l: t("toques en tu botón de contacto", "taps on your contact button") },
    { n: inmuebles.visitas_30d, l: t("visitas solicitadas", "visits requested") },
    { n: inmuebles.guardados_30d, l: t("personas los guardaron", "people saved them") },
  ].filter((c) => c.n > 0);

  return (
    <div className="rc" data-testid="resumen-cuenta">
      <section className="rc-credencial" aria-label={t("Tu credencial", "Your membership card")}>
        <div className="rc-quien">
          <span className="rc-avatar">{user.avatar ? <img src={user.avatar} alt="" /> : iniciales}</span>
          <div>
            <h2>{user.name}</h2>
            <p className="rc-titulo">{titulo}</p>
            {agenteActivo && agente!.zonas.length > 0 && (
              <p className="rc-zonas">{t("Agente preferente en", "Preferred agent in")} {agente!.zonas.map((z) => z.nombre).filter(Boolean).join(", ")}</p>
            )}
            {conPlan.length > 0 && <p className="rc-zonas">{conPlan.map((n) => n.nombre).join(", ")}: {t("negocio destacado", "featured business")}</p>}
          </div>
        </div>
        {agente && !agenteActivo && (
          <div className="rc-siguiente"><p>{agente.estado === "pendiente"
            ? t("Tu cuenta de agente está pendiente de aprobación. Lo que ya pagaste queda guardado y se muestra al público cuando se active.", "Your agent account is pending approval. What you've paid for is saved and goes public once it's active.")
            : t("Tu cuenta de agente no está activa, así que tu perfil y tus beneficios no se muestran al público. Escríbenos para revisarla.", "Your agent account isn't active, so your profile and benefits aren't public. Contact us to review it.")}</p></div>
        )}
        {cert && <Sello pasos={pasos} certificado={certificado} />}
        {siguiente && (
          <div className="rc-siguiente">
            {enCurso && (
              <ol className="rc-pasos">
                {pasos.map((p) => <li key={p.id} data-hecho={p.hecho || undefined}>{p.label}<span className="sr-only">: {p.hecho ? t("completo", "complete") : t("pendiente", "pending")}</span></li>)}
              </ol>
            )}
            <p>{siguiente.texto}</p>
            <Link to="/agentes/certificacion" className="rc-btn">{siguiente.boton}</Link>
          </div>
        )}
      </section>

      <section aria-labelledby="rc-tienes">
        <h2 id="rc-tienes" className="rc-h2">{t("Lo que tienes", "What you have")}</h2>
        <ul className="rc-lista">
          {cert?.inscrito_at && (
            <Fila Icono={GraduationCap} titulo={t("Certificación de agente", "Agent certification")} tono={certificado ? "activo" : "proceso"}
              estado={certificado ? t("Insignia activa", "Badge active") : t(`Inscripción activa desde el ${fecha(cert.inscrito_at)}`, `Enrolled since ${fecha(cert.inscrito_at)}`)}
              accion={cert.curso_url && <a className="rc-btn rc-btn-2" href={cert.curso_url} target="_blank" rel="noopener noreferrer">{t("Abrir mi curso", "Open my course")}</a>}>
              <p>{certificado && !agenteActivo
                ? t("Se mostrará en el directorio cuando tu cuenta de agente esté activa.", "It will show in the directory once your agent account is active.")
                : certificado
                ? t("Tu perfil muestra la insignia de agente certificado en el directorio.", "Your profile shows the certified agent badge in the directory.")
                : t("Incluye el curso en español y en inglés. La insignia se activa al completar los cuatro pasos.", "Includes the course in Spanish and English. The badge turns on when all four steps are complete.")}</p>
            </Fila>
          )}
          {agente?.zonas.map((z, i) => (
            <Fila key={i} Icono={MapPin} titulo={t(`Agente preferente en ${z.nombre ?? nivel(z.nivel)}`, `Preferred agent in ${z.nombre ?? nivel(z.nivel)}`)} tono={agenteActivo ? "activo" : "espera"} estado={hasta(z.fecha_fin)}>
              <p>{agenteActivo
                ? t("Apareces entre los agentes de la zona y puedes destacar gratis un inmueble en venta y uno en arriendo.", "You appear among the area's agents and can feature one sale and one rental listing for free.")
                : t("Se mostrará cuando tu cuenta de agente esté activa.", "It will show once your agent account is active.")}</p>
            </Fila>
          ))}
          {destacados.map((d) => (
            <Fila key={d.id} Icono={Star} tono={d.publicado ? "activo" : "espera"} titulo={`${inmueble(d.tipo_inmueble)}${d.barrio ? ` ${t("en", "in")} ${d.barrio}` : ""}`} estado={d.publicado ? `${t("Destacado", "Featured")}. ${hasta(d.fecha_fin)}` : t(`${d.tipo === "pago" ? "Destacado pagado" : "Destacado incluido"}${d.fecha_fin ? ` hasta el ${fecha(d.fecha_fin)}` : ""}, pero el anuncio no está publicado`, `${d.tipo === "pago" ? "Feature paid" : "Feature included"}${d.fecha_fin ? ` until ${fecha(d.fecha_fin)}` : ""}, but the listing isn't published`)}>
              <p>{d.publicado ? t(`Sale entre los destacados de ${d.zona ?? nivel(d.nivel)}.`, `Shown among the featured listings in ${d.zona ?? nivel(d.nivel)}.`) : d.tipo === "pago" ? t("Publícalo para aprovechar los días que ya pagaste.", "Publish it to use the days you already paid for.") : t("Publícalo para que salga destacado.", "Publish it so it shows as featured.")}</p>
            </Fila>
          ))}
          {agente?.listing_member_hasta && (
            <Fila Icono={Building2} titulo="Listing Member" estado={hasta(agente.listing_member_hasta)}>
              <p>{t("Tu membresía de anuncios está activa.", "Your listing membership is active.")}</p>
            </Fila>
          )}
          {negocios.map((n) => {
            const pro = n.planes.some((p) => p.tipo === "featured");
            const planes = n.planes.map((p) => `${p.tipo === "featured" ? "Business Pro" : p.tipo === "hotspot" ? "Hot Spot" : p.cantidad > 1 ? t(`${p.cantidad} cupos de Deal`, `${p.cantidad} Deal slots`) : t("Cupo de Deal", "Deal slot")}${p.fecha_fin ? ` ${t("hasta el", "until")} ${fecha(p.fecha_fin)}` : ""}`).join(", ");
            return (
              <Fila key={n.id} Icono={Store} titulo={n.nombre} tono={n.activo ? "activo" : "espera"}
                estado={[!n.activo && t("En revisión por el equipo", "Under review by the team"), planes || (n.activo && t("Publicado gratis en el directorio", "Listed free in the directory"))].filter(Boolean).join(". ")}
                accion={n.activo && !pro && <BuyLink plan="business_pro" origen="perfil-resumen" tiendaId={n.id}>{t("Destacar mi negocio", "Feature my business")}</BuyLink>}>
                <p>{!n.activo ? t("Se mostrará en el directorio cuando el equipo lo apruebe.", "It will show in the directory once the team approves it.")
                  : pro ? t("Lleva el distintivo de destacado y sale en los servicios destacados.", "Carries the featured badge and appears in featured services.")
                  : t("Los vecinos lo encuentran en el directorio.", "Neighbors find it in the directory.")}</p>
                {n.impresiones_30d + n.clics_30d > 0 && <p><strong>{num(n.impresiones_30d)}</strong> {t("apariciones y", "appearances and")} <strong>{num(n.clics_30d)}</strong> {t("clics en WhatsApp, teléfono, mapa o web en 30 días", "clicks on WhatsApp, phone, map or website in 30 days")}</p>}
              </Fila>
            );
          })}
          {agente?.estado === "activo" && (
            <Fila Icono={UserIcon} titulo={t("Perfil público de agente", "Public agent profile")} estado={t("Activo y gratis", "Active and free")}
              accion={<Link className="rc-btn rc-btn-2" to="/agentes/$id" params={{ id: agente.slug || agente.id }}>{t("Ver mi perfil", "View my profile")}</Link>}>
              <p>{agente.perfil_falta.length
                ? t(`Te falta agregar: ${agente.perfil_falta.map((f) => ({ foto: "foto", bio: "biografía", telefono: "teléfono" })[f]).join(", ")}.`, `Still missing: ${agente.perfil_falta.map((f) => ({ foto: "photo", bio: "bio", telefono: "phone" })[f]).join(", ")}.`)
                : t("Sales en el directorio y puedes vincular todos los anuncios que representes.", "You're in the directory and can link every listing you represent.")}</p>
            </Fila>
          )}
          {nada && (
            <Fila Icono={UserIcon} titulo={t("Cuenta gratuita", "Free account")} estado={t("Activa", "Active")}
              accion={<a className="rc-btn rc-btn-2" href="/publicar">{t("Publicar un inmueble", "Post a property")}</a>}>
              <p>{t("Guarda barrios e inmuebles, y publica tu propiedad sin costo.", "Save neighborhoods and listings, and post your property at no cost.")}</p>
            </Fila>
          )}
        </ul>
      </section>

      {inmuebles.total > 0 ? (
        <section aria-labelledby="rc-result">
          <h2 id="rc-result" className="rc-h2">{t("Tus últimos 30 días", "Your last 30 days")}</h2>
          {cifras.length > 0 ? (
            <dl className="rc-cifras">
              {cifras.map((c) => <div key={c.l}><dt>{c.l}</dt><dd>{num(c.n)}</dd></div>)}
            </dl>
          ) : (
            <p className="rc-nota">{t("Tus inmuebles todavía no registran actividad.", "Your listings have no activity yet.")}</p>
          )}
          {inmuebles.vistas_previas > 0 && cambio !== 0 && (
            <p className="rc-nota">{cambio > 0
              ? t(`${cambio} vistas más que en los 30 días anteriores.`, `${cambio} more views than the previous 30 days.`)
              : t(`${-cambio} vistas menos que en los 30 días anteriores. Fotos nuevas o un precio actualizado ayudan.`, `${-cambio} fewer views than the previous 30 days. New photos or an updated price can help.`)}</p>
          )}
          {inmuebles.mejor && (
            <p className="rc-nota">
              {t("El más visto:", "Most viewed:")}{" "}
              <a href={`/map?listing=${inmuebles.mejor.map_id}`}>{inmueble(inmuebles.mejor.tipo_inmueble)}{inmuebles.mejor.barrio ? ` ${t("en", "in")} ${inmuebles.mejor.barrio}` : ""}</a>
              {t(`, con ${inmuebles.mejor.vistas_30d} vistas.`, `, with ${inmuebles.mejor.vistas_30d} views.`)}
            </p>
          )}
        </section>
      ) : agente?.estado === "activo" ? (
        <section aria-labelledby="rc-result">
          <h2 id="rc-result" className="rc-h2">{t("Tus resultados", "Your results")}</h2>
          <p className="rc-nota">{t("Publica tu primer inmueble y aquí verás cuántas personas lo ven, lo guardan y te contactan.", "Post your first listing and you'll see here how many people view it, save it and contact you.")}</p>
          <a className="rc-btn rc-btn-2" href="/publicar">{t("Publicar un inmueble", "Post a property")}</a>
        </section>
      ) : null}

      {agente?.estado === "activo" && agente.zonas.length === 0 && (
        <p className="rc-sumar">
          {t("¿Trabajas una zona en especial? Como agente preferente sales entre los agentes de esa zona.", "Focused on one area? As a preferred agent you appear among that area's agents.")}{" "}
          <Link to="/planes/featured-realtor">{t("Ver zonas disponibles", "See available areas")}</Link>
        </p>
      )}
    </div>
  );
}
