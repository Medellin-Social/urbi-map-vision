// Qué botones de registro y de compra le corresponden a cada persona. UNA sola regla para todo el
// sitio (portada, real estate, pie, directorio, programa): lógica pura, sin React.
//
//   visitante (sin cuenta)  → Suscríbete / registrarse + Soy agente; precios de certificación y zona preferente.
//   cuenta que NO es agente → nada de «suscríbete» (ya tiene cuenta); sí «ser agente» + precios.
//   cuenta de agente        → nada de «suscríbete» ni «ser agente»; sí Certificarme y Agente preferente
//                             (solo lo que aún no tiene, y solo si su cuenta de agente ya está activa).
//   agente pendiente        → no se le vende nada todavía: solo un enlace a su solicitud.
//   se está leyendo / estado ilegible / cuenta deshabilitada → no se muestra ningún botón de registro:
//                             en la duda no se le ofrece registrarse a quien quizá ya lo hizo.
import type { UpsellInfo } from "@/components/agentes/RealtorUpsell";
import { calcularEscalera, type PasoEstado } from "@/lib/escaleraAgente";

type T = (es: string, en: string) => string;

export type RolCuenta = {
  logueado: boolean;
  /** Botones «Suscríbete / Regístrate» (crear cuenta): solo para quien no tiene cuenta. */
  verSuscripcion: boolean;
  /** Botones «Soy agente / Regístrate como agente»: visitante o cuenta confirmada como NO agente. */
  verRegistroAgente: boolean;
  esAgente: boolean;
  /** Cuenta de agente que el equipo aún no activa (pendiente, rechazada o suspendida). */
  agenteSinActivar: boolean;
  /** Estado de su certificación (null si no es agente activo). */
  certificado: PasoEstado | null;
  /** Agente activo al que aún le falta certificarse (o terminar/ver su certificación). */
  verCertificarme: boolean;
  /** Agente activo que aún no tiene una zona preferente de barrio y de comuna. */
  verPreferente: boolean;
  hrefCertificacion: string;
  hrefPreferente: string;
};

export const HREF_PREFERENTE = "/planes/featured-realtor#zona";

export function rolDeCuenta(logueado: boolean, info: UpsellInfo | null | undefined): RolCuenta {
  const noEsAgente = !logueado || info?.tipo === "no-agente";
  const e = logueado && info?.tipo === "agente" ? info.estado : null;
  const activo = e?.estado === "activo";
  const esc = activo ? calcularEscalera(true, info, null) : null;
  const paso = (id: "certificado" | "barrio" | "comuna") => esc?.pasos.find((p) => p.id === id);
  const cert = paso("certificado");
  const zonasHechas = paso("barrio")?.estado === "hecho" && paso("comuna")?.estado === "hecho";
  return {
    logueado,
    verSuscripcion: !logueado,
    verRegistroAgente: noEsAgente,
    esAgente: !!e,
    agenteSinActivar: !!e && !activo,
    certificado: cert?.estado ?? null,
    verCertificarme: activo && !!cert && cert.estado !== "hecho",
    verPreferente: activo && !zonasHechas,
    hrefCertificacion: cert?.href ?? "/agentes/certificacion?pagar=1",
    hrefPreferente: HREF_PREFERENTE,
  };
}

export type CtaAgente = { id: "certificado" | "preferente" | "solicitud"; href: string; texto: string };

/** Los botones de un agente: lo que aún puede comprar (o su solicitud, si todavía no está activo). */
export function ctasAgente(rol: RolCuenta, t: T): CtaAgente[] {
  if (!rol.esAgente) return [];
  if (rol.agenteSinActivar) {
    return [{ id: "solicitud", href: "/agentes/mi-programa", texto: t("Mi solicitud de agente", "My agent application") }];
  }
  const out: CtaAgente[] = [];
  if (rol.verCertificarme) {
    out.push({
      id: "certificado",
      href: rol.hrefCertificacion,
      texto: rol.certificado === "revision" ? t("Ver mi certificación", "View my certification")
        : rol.certificado === "curso" ? t("Continuar mi certificación", "Continue my certification")
        : t("Certificarme", "Get certified"),
    });
  }
  if (rol.verPreferente) {
    out.push({ id: "preferente", href: rol.hrefPreferente, texto: t("Ser agente preferente", "Become a preferred agent") });
  }
  return out;
}
