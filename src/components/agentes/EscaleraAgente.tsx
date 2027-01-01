// La escalera del agente, con un botón en cada paso y el siguiente resaltado.
// Beneficios: solo los que el sitio ya entrega (misma regla que RealtorUpsell). Precios: PRECIOS_USD.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { authCredentials, authHeaders } from "@/lib/apiClient";
import { PRECIOS_USD as P, usd } from "@/lib/agentProgram";
import { calcularEscalera, RUTA_DESTACAR, rutaZona, type Escalera, type PasoId, type ResumenAgente } from "@/lib/escaleraAgente";
import { useT } from "@/lib/i18n";
import { leerCuenta, leerEstado, UPSELL_QUERY_KEY, type UpsellInfo } from "./RealtorUpsell";
import "./escalera-agente.css";

type T = (es: string, en: string) => string;

async function leerResumen(): Promise<ResumenAgente> {
  try {
    const r = await fetch(API_ENDPOINTS.cuentaResumen, { headers: authHeaders(), credentials: authCredentials });
    if (!r.ok) return null;
    const d = await r.json();
    return { destacados: d?.destacados?.length ?? 0, publicados: d?.inmuebles?.publicados_agente ?? d?.inmuebles?.publicados ?? 0 };
  } catch {
    return null;
  }
}

/** Quién mira y qué le falta. `listo` = ya se sabe (antes se pinta la versión de visitante, sin resaltar). */
export function useEscalera(): { listo: boolean; cuenta: string | null; escalera: Escalera | null } {
  const [cuenta, setCuenta] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    const leer = () => setCuenta(leerCuenta());
    leer();
    window.addEventListener("medellin-social:user", leer);
    window.addEventListener("storage", leer);
    return () => {
      window.removeEventListener("medellin-social:user", leer);
      window.removeEventListener("storage", leer);
    };
  }, []);
  const logueado = !!cuenta;
  const { data: info, isFetched } = useQuery<UpsellInfo>({
    queryKey: [...UPSELL_QUERY_KEY, cuenta ?? ""], queryFn: leerEstado, enabled: logueado, staleTime: 5 * 60_000, retry: false,
  });
  const esAgente = info?.tipo === "agente";
  const { data: resumen, isFetched: conResumen } = useQuery<ResumenAgente>({
    queryKey: ["escalera-resumen", cuenta ?? ""], queryFn: leerResumen, enabled: logueado && esAgente, staleTime: 60_000, retry: false,
  });
  const listo = cuenta !== undefined && (!logueado || (isFetched && (!esAgente || conResumen)));
  return { listo, cuenta: cuenta ?? null, escalera: calcularEscalera(listo && logueado, info, resumen ?? null) };
}

export function copiaPaso(id: PasoId, t: T, { sinInmuebles = false, pasos }: Pick<Escalera, "pasos"> & { sinInmuebles?: boolean }) {
  const cert = pasos.find((p) => p.id === "certificado")?.estado;
  const certPagada = cert === "curso" || cert === "revision";
  const mes = t("/mes", "/mo");
  return {
    miembro: {
      nombre: t("Miembro de la comunidad", "Community member"), precio: t("Gratis", "Free"),
      gana: t("Guarda inmuebles y sigue lo que pasa en tu barrio.", "Save properties and follow what happens in your barrio."),
      como: t("Crea tu cuenta con tu correo.", "Create your account with your email."), boton: t("Crear mi cuenta", "Create my account"),
    },
    agente: {
      nombre: t("Agente inmobiliario", "Real estate agent"), precio: t("Gratis", "Free"),
      gana: t("Tu perfil sale junto a tus inmuebles y los interesados te escriben a ti.", "Your profile shows next to your listings and leads write to you."),
      como: t("Llena un formulario corto. Incluye tu cuenta.", "Fill in one short form. Your account is included."), boton: t("Registrarme como agente", "Register as an agent"),
    },
    certificado: {
      nombre: t("Agente certificado", "Certified agent"), precio: certPagada ? t("Inscripción pagada", "Enrollment paid") : `${usd(P.cert_cuota)} + ${usd(P.cert_mensual)}${mes}`,
      gana: t("La insignia aparece en tu perfil y en tus inmuebles.", "The badge shows on your profile and your listings."),
      como: cert === "revision" ? t("Ya enviaste todo. Te avisamos cuando lo revisemos.", "You sent everything. We'll let you know once we review it.")
        : certPagada ? t("Te falta enviar tu trayectoria y aprobar el examen.", "You still need to send your track record and pass the exam.")
        : t("Paga, envía tu trayectoria y aprueba el examen.", "Pay, send your track record and pass the exam."),
      boton: cert === "revision" ? t("Ver mi certificación", "View my certification") : certPagada ? t("Continuar mi certificación", "Continue my certification") : t("Certificarme", "Get certified"),
    },
    destacado: {
      nombre: t("Inmueble destacado", "Featured listing"), precio: t(`Desde ${usd(P.destacado_desde)}/mes`, `From ${usd(P.destacado_desde)}/mo`),
      gana: t("Tu inmueble sale entre los primeros de su zona en el mapa.", "Your listing shows among the first in its area on the map."),
      como: sinInmuebles ? t("Primero publica un inmueble. Después toca «Destacar».", "First post a listing. Then tap “Feature”.")
        : t("Elige uno de tus inmuebles y toca «Destacar».", "Pick one of your listings and tap “Feature”."),
      boton: sinInmuebles ? t("Publicar un inmueble", "Post a listing") : t("Destacar un inmueble", "Feature a listing"),
    },
    barrio: {
      nombre: t("Agente preferente de barrio", "Barrio preferred agent"), precio: t("Según el barrio", "Varies by barrio"),
      gana: t("Tu tarjeta rota en los inmuebles sin agente de tu barrio. Solo 2 cupos.", "Your card rotates on your barrio's listings without an agent. Only 2 slots."),
      como: t("Elige tu barrio y paga. No exige certificación.", "Choose your barrio and pay. No certification needed."), boton: t("Elegir mi barrio", "Choose my barrio"),
    },
    comuna: {
      nombre: t("Agente preferente de comuna", "Comuna preferred agent"), precio: t("Según la comuna", "Varies by comuna"),
      gana: t("Tu tarjeta rota en los inmuebles sin agente de toda tu comuna. Solo 4 cupos.", "Your card rotates on listings without an agent across your whole comuna. Only 4 slots."),
      como: t("Elige tu comuna y paga. No exige certificación.", "Choose your comuna and pay. No certification needed."), boton: t("Elegir mi comuna", "Choose my comuna"),
    },
  }[id];
}

/** Qué más puede hacer en un paso que ya tiene. */
const MAS: Partial<Record<PasoId, { href: string; texto: [string, string] }>> = {
  certificado: { href: "/agentes/certificacion", texto: ["Ver mi certificación", "View my certification"] },
  destacado: { href: RUTA_DESTACAR, texto: ["Destacar otro inmueble", "Feature another listing"] },
  barrio: { href: rutaZona("barrio"), texto: ["Ver zonas de barrio", "View barrio zones"] },
  comuna: { href: rutaZona("comuna"), texto: ["Ver zonas de comuna", "View comuna zones"] },
};

export function EscaleraAgente({ origen, titulo, nivel: H = "h2", className = "" }: {
  /** Dónde está puesta. */
  origen: string; titulo?: string; nivel?: "h1" | "h2"; className?: string;
}) {
  const t = useT();
  const { listo, escalera } = useEscalera();
  const ref = useRef<HTMLElement>(null);
  const [sube, setSube] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([x]) => { if (x.isIntersecting) { setSube(true); io.disconnect(); } }, { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  if (!escalera) return null;
  const { pasos, siguiente, cuentaAgente } = escalera;
  const sig = listo ? siguiente : null;
  const aviso = cuentaAgente === "pendiente"
    ? t("Nuestro equipo está revisando tu cuenta de agente. Cuando la aprobemos podrás seguir con los demás pasos.", "Our team is reviewing your agent account. Once approved you can continue with the other steps.")
    : cuentaAgente && cuentaAgente !== "activo"
    ? t("Tu cuenta de agente no está habilitada. Escríbenos a hola@medellin.social.", "Your agent account isn't enabled. Write to us at hola@medellin.social.")
    : null;
  const todo = listo && !!cuentaAgente && !aviso && pasos.every((p) => p.estado === "hecho");

  return (
    <section ref={ref} className={`esc ${className}`} data-testid="escalera-agente" data-origen={origen} data-sube={sube || undefined}>
      <header className="esc-cabeza">
        <H className="esc-titulo">{titulo ?? t("Crece como agente en Medellín Social", "Grow as an agent on Medellín Social")}</H>
        <p className="esc-intro">
          {aviso ?? (todo ? t("¡Listo! Ya tienes todos los niveles.", "You already have every level.")
            : sig ? `${t("Tu siguiente paso:", "Your next step:")} ${copiaPaso(sig, t, escalera).nombre}. ${copiaPaso(sig, t, escalera).como}`
            : t("Empieza gratis y sube cuando quieras.", "Start free and move up whenever you want."))}
        </p>
      </header>
      <ol className="esc-pasos">
        {pasos.map((p, i) => {
          const c = copiaPaso(p.id, t, escalera);
          const esSig = p.id === sig;
          return (
            <li key={p.id} id={`paso-${p.id}`} className="esc-paso" data-paso={p.id} data-estado={listo ? p.estado : "abierto"} data-siguiente={esSig || undefined}
              aria-current={esSig ? "step" : undefined} style={{ "--i": i } as React.CSSProperties}>
              <span className="esc-num" aria-hidden="true">{listo && p.estado === "hecho" ? "✓" : i + 1}</span>
              <h3 className="esc-nombre">{c.nombre}</h3>
              <p className="esc-precio">{c.precio}</p>
              <p className="esc-gana">{c.gana}</p>
              {!(listo && p.estado === "hecho") && <p className="esc-como">{c.como}</p>}
              {listo && p.estado === "hecho" ? <p className="esc-listo">{t("Ya lo tienes", "You have it")}{MAS[p.id] && <a href={MAS[p.id]!.href}>{t(...MAS[p.id]!.texto)}</a>}</p>
                : listo && p.estado === "espera" ? <p className="esc-listo">{t("Cuando se active tu cuenta", "Once your account is active")}</p>
                : <a className="esc-boton" href={p.href}>{c.boton}</a>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
