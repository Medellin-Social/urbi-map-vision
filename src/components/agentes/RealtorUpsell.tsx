// Aviso de venta para agentes: muestra SIEMPRE el siguiente paso de pago que le falta
// a quien lo ve, y nada si ya lo tiene todo.
//   visitante / usuario que no es agente → certificación + zona preferente (solo si `publico`)
//   agente sin certificación pagada      → certificación ($99 inscripción + $9/mes)
//   agente con certificación, sin zona   → zona preferente (barrio / comuna)
//   agente con ambas                     → no se muestra
// Los precios salen de PRECIOS_USD (fuente de verdad = producto de GHL). Los beneficios
// que se nombran son los que el sitio ya entrega: insignia de certificado y rotación
// preferente (2 cupos por barrio, 4 por comuna). No agregar promesas nuevas aquí.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { authCredentials, authHeaders } from "@/lib/apiClient";
import { PRECIOS_USD as P, usd, type MiEstado } from "@/lib/agentProgram";
import { useT } from "@/lib/i18n";
import { K } from "@/design/tokens";

/** Certificación directo al pago (la página arranca el checkout con ?pagar=1). */
export const CERT_PAGO = "/agentes/certificacion?pagar=1";

export type UpsellEtapa = "visitante" | "certificacion" | "zona";
type Variante = "banda" | "tarjeta" | "linea";

const DIAS_OCULTO = 7;
/** La clave lleva la cuenta: ocultarlo no lo esconde para otro agente en el mismo navegador. */
const claveOculto = (e: UpsellEtapa, cuenta: string) => `medellin-social.upsell.oculto.${cuenta}.${e}`;
export const UPSELL_QUERY_KEY = ["agent-program", "upsell-estado"] as const;

/** Lo que sabemos de quien mira. "oculto" = cuenta de agente deshabilitada o estado que no se
 *  pudo leer: en la duda no se le vende nada (puede ser un cliente que ya pagó). */
export type UpsellInfo =
  | { tipo: "agente"; estado: MiEstado }
  | { tipo: "no-agente" }
  | { tipo: "oculto" };

/** Etapa de venta. null = no mostrar nada. Función pura (testeable). */
export function etapaUpsell(logueado: boolean, info: UpsellInfo | null | undefined, publico: boolean): UpsellEtapa | null {
  if (!logueado) return publico ? "visitante" : null;
  if (!info || info.tipo === "oculto") return null;
  if (info.tipo === "no-agente") return publico ? "visitante" : null;
  const e = info.estado;
  // Solo cuentas activas: certificación y zona preferente exigen cuenta activa para pagar.
  if (e.estado !== "activo") return null;
  if (!e.cert_cuota_pagada_at && !e.certificado) return "certificacion";
  if (!e.preferente?.length) return "zona";
  return null;
}

/** Clasifica la respuesta de /agent-program/mi-estado (403 "No eres agente" = usuario sin
 *  perfil de agente; cualquier otro 403, 5xx o fallo de red = no se sabe → oculto). */
export function clasificarEstado(status: number, cuerpo: unknown): UpsellInfo {
  if (status >= 200 && status < 300 && cuerpo && typeof cuerpo === "object") return { tipo: "agente", estado: cuerpo as MiEstado };
  const detalle = cuerpo && typeof cuerpo === "object" ? String((cuerpo as { detail?: unknown }).detail ?? "") : "";
  if (status === 401 || (status === 403 && /no eres agente/i.test(detalle))) return { tipo: "no-agente" };
  return { tipo: "oculto" };
}

/** Lee el estado SIN el manejo global de sesión vencida de apiFetch: este aviso vive en
 *  páginas públicas y un 401 aquí no debe mandar a nadie a /login. */
export async function leerEstado(): Promise<UpsellInfo> {
  try {
    const r = await fetch(API_ENDPOINTS.agentProgramMiEstado, { headers: authHeaders(), credentials: authCredentials });
    let cuerpo: unknown = null;
    try { cuerpo = await r.json(); } catch { /* sin cuerpo JSON */ }
    return clasificarEstado(r.status, cuerpo);
  } catch {
    return { tipo: "oculto" };
  }
}

export function leerCuenta(): string | null {
  try {
    const raw = localStorage.getItem("medellin-social.user");
    if (!raw) return null;
    const u = JSON.parse(raw) as { id?: unknown; email?: unknown };
    return String(u.id ?? u.email ?? "usuario");
  } catch {
    return null;
  }
}

export function RealtorUpsell({ variante = "banda", publico = false, origen, cerrable = false, style }: {
  variante?: Variante;
  /** true en páginas públicas: también se le muestra a visitantes y a usuarios que no son agentes. */
  publico?: boolean;
  /** Dónde está puesto (para saber qué ubicación vende): se manda como ?src= al destino. */
  origen: string;
  cerrable?: boolean;
  style?: React.CSSProperties;
}) {
  const t = useT();
  // El usuario vive en localStorage: se lee después de montar para no romper la hidratación.
  // cuenta: undefined = aún no se leyó · null = sin sesión · string = id de la cuenta.
  const [cuenta, setCuenta] = useState<string | null | undefined>(undefined);
  const [ocultas, setOcultas] = useState<Partial<Record<UpsellEtapa, boolean>>>({});
  useEffect(() => {
    const leer = () => {
      const c = leerCuenta();
      setCuenta(c);
      const o: Partial<Record<UpsellEtapa, boolean>> = {};
      if (c) {
        for (const e of ["visitante", "certificacion", "zona"] as const) {
          try {
            const v = Number(localStorage.getItem(claveOculto(e, c)) || 0);
            o[e] = v > 0 && Date.now() - v < DIAS_OCULTO * 86_400_000;
          } catch { /* sin almacenamiento */ }
        }
      }
      setOcultas(o);
    };
    leer();
    // Entrar o salir de la cuenta (en esta pestaña u otra) cambia a quién se le vende.
    window.addEventListener("medellin-social:user", leer);
    window.addEventListener("storage", leer);
    return () => {
      window.removeEventListener("medellin-social:user", leer);
      window.removeEventListener("storage", leer);
    };
  }, []);
  const logueado = !!cuenta;
  const { data: info, isFetched } = useQuery<UpsellInfo>({
    queryKey: [...UPSELL_QUERY_KEY, cuenta ?? ""],
    queryFn: leerEstado,
    enabled: logueado,
    staleTime: 5 * 60_000,
    retry: false,
  });

  if (cuenta === undefined) return null;
  if (logueado && !isFetched) return null;
  const etapa = etapaUpsell(logueado, info, publico);
  if (!etapa || (cerrable && ocultas[etapa])) return null;
  const estado = info?.tipo === "agente" ? info.estado : null;

  const precioCert = `${usd(P.cert_cuota)} ${t("de inscripción", "enrollment")} + ${usd(P.cert_mensual)}${t("/mes", "/mo")}`;
  const copia = {
    visitante: {
      ojo: t("Para agentes inmobiliarios", "For realtors"),
      titulo: t("Certifícate y sé el agente preferente de tu zona", "Get certified and become your area's preferred agent"),
      texto: t(
        `La certificación pone la insignia de agente certificado en tu perfil (${precioCert}). Con una zona preferente rotas en los inmuebles sin agente de tu barrio o comuna.`,
        `Certification puts the certified-agent badge on your profile (${precioCert}). With a preferred area you rotate on the listings without an agent in your barrio or comuna.`),
      // Un clic al pago: sin cuenta pasa por el registro (un formulario) y vuelve al checkout.
      cta: t("Certificarme", "Get certified"), a: CERT_PAGO,
      cta2: t("Elegir mi zona preferente", "Choose my preferred area"), a2: "/planes/featured-realtor#zona",
    },
    certificacion: {
      ojo: t("Tu siguiente paso", "Your next step"),
      titulo: t("Consigue la insignia de agente certificado", "Get the certified-agent badge"),
      texto: t(
        `Examen EASE y revisión de tu trayectoria. La insignia aparece en tu perfil y junto a los inmuebles que representas. ${precioCert}.`,
        `EASE exam and a review of your track record. The badge shows on your profile and next to the listings you represent. ${precioCert}.`),
      cta: t("Certificarme", "Get certified"), a: CERT_PAGO,
      // La zona preferente NO exige certificación: se ofrece al lado si aún no tiene una.
      cta2: estado?.preferente?.length ? undefined : t("Ver zonas preferentes", "See preferred areas"),
      a2: estado?.preferente?.length ? undefined : "/planes/featured-realtor",
    },
    zona: {
      ojo: t("Tu siguiente paso", "Your next step"),
      titulo: t("Sé el agente preferente de tu barrio o comuna", "Become the preferred agent in your barrio or comuna"),
      texto: t(
        "Solo 2 cupos por barrio y 4 por comuna. Rotas en los inmuebles sin agente de esa zona: tu tarjeta aparece junto al inmueble.",
        "Only 2 slots per barrio and 4 per comuna. You rotate on that area's listings without an agent: your card shows next to the listing."),
      cta: t("Elegir mi zona", "Choose my area"), a: "/planes/featured-realtor#zona",
      cta2: undefined, a2: undefined,
    },
  }[etapa];

  const cerrar = () => {
    if (cuenta) {
      try { localStorage.setItem(claveOculto(etapa, cuenta), String(Date.now())); } catch { /* sin almacenamiento: solo se oculta en esta vista */ }
    }
    setOcultas((o) => ({ ...o, [etapa]: true }));
  };

  if (variante === "linea") {
    // Versión de una línea: nombra la insignia y la zona con sus palabras (no "esta insignia").
    const enlace: React.CSSProperties = { color: K.teal, fontWeight: 700, textDecoration: "underline" };
    return (
      <p data-testid="realtor-upsell" data-etapa={etapa} data-origen={origen} style={{ fontSize: 13, color: K.muted, margin: 0, ...style }}>
        {etapa === "visitante" ? t("¿Eres agente?", "Are you a realtor?") : `${copia.ojo}:`}{" "}
        <a href={copia.a} style={enlace}>
          {etapa === "zona" ? copia.titulo : t("Consigue la insignia de agente certificado", "Get the certified-agent badge")}
        </a>
        {copia.a2 && (
          <>
            {" · "}
            <a href={copia.a2} style={enlace}>{t("Sé el agente preferente de tu zona", "Be your area's preferred agent")}</a>
          </>
        )}
      </p>
    );
  }

  const oscuro = variante === "banda";
  const btn: React.CSSProperties = {
    background: oscuro ? "#fff" : K.teal, color: oscuro ? K.tealDeep : "#fff", border: "none", borderRadius: 999,
    padding: "11px 20px", fontWeight: 800, fontSize: 13.5, textDecoration: "none", whiteSpace: "nowrap", display: "inline-block",
  };
  const btn2: React.CSSProperties = {
    ...btn, background: "transparent", color: oscuro ? "#fff" : K.teal,
    boxShadow: `inset 0 0 0 1.5px ${oscuro ? "rgba(255,255,255,.7)" : K.teal}`,
  };
  return (
    <aside
      data-testid="realtor-upsell" data-etapa={etapa} data-origen={origen}
      aria-label={copia.ojo}
      style={{
        position: "relative", display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 14,
        borderRadius: 16, padding: cerrable ? "16px 44px 16px 20px" : "16px 20px",
        background: oscuro ? `linear-gradient(125deg, ${K.tealDeep}, ${K.teal})` : K.tealLight,
        color: oscuro ? "#fff" : K.ink, border: oscuro ? "none" : `1px solid ${K.teal}`,
        ...style,
      }}
    >
      <div style={{ flex: "1 1 320px", minWidth: 0 }}>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "1.3px", textTransform: "uppercase", opacity: oscuro ? 0.85 : 1, color: oscuro ? "#fff" : K.tealDeep, marginBottom: 4 }}>
          {copia.ojo}
        </div>
        <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.15rem", lineHeight: 1.25, marginBottom: 4 }}>{copia.titulo}</div>
        <div style={{ fontSize: 13.5, lineHeight: 1.5, opacity: oscuro ? 0.92 : 1, color: oscuro ? "#fff" : K.muted }}>{copia.texto}</div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <a href={copia.a} style={btn} data-testid="realtor-upsell-cta">{copia.cta} →</a>
        {copia.cta2 && copia.a2 && <a href={copia.a2} style={btn2}>{copia.cta2}</a>}
      </div>
      {cerrable && (
        <button type="button" onClick={cerrar} aria-label={t("Ocultar por unos días", "Hide for a few days")}
          style={{ position: "absolute", top: 8, right: 10, background: "transparent", border: "none", cursor: "pointer", fontSize: 20, lineHeight: 1, color: oscuro ? "#fff" : K.muted, padding: 6 }}>
          ×
        </button>
      )}
    </aside>
  );
}
