// La escalera del agente: UNA sola secuencia para todo el sitio (portada, real estate,
// /agentes/programa, mi programa y el aviso). Lógica pura; la vista está en EscaleraAgente.tsx.
import type { UpsellInfo } from "@/components/agentes/RealtorUpsell";

export type PasoId = "miembro" | "agente" | "certificado" | "destacado" | "barrio" | "comuna";
/** hecho = ya lo tiene · revision = envió todo, falta que se lo aprueben · curso = pagado, falta terminarlo · abierto = lo puede hacer ya ·
 *  espera = su cuenta de agente no está activa, todavía no puede comprarlo. */
export type PasoEstado = "hecho" | "revision" | "curso" | "abierto" | "espera";
export type Paso = { id: PasoId; estado: PasoEstado; href: string };
export type Escalera = { pasos: Paso[]; siguiente: PasoId | null; cuentaAgente: string | null; sinInmuebles: boolean };
export type ResumenAgente = { destacados: number; publicados: number } | null;

const CERT = "/agentes/certificacion";
export const RUTA_DESTACAR = "/realtor/dashboard?section=listings";
export const rutaZona = (n: "barrio" | "comuna") => `/planes/featured-realtor?zona_nivel=${n}#zona`;

/** null = no se sabe quién mira (cuenta deshabilitada o estado ilegible): no se le vende nada. */
export function calcularEscalera(logueado: boolean, info: UpsellInfo | null | undefined, resumen: ResumenAgente): Escalera | null {
  if (logueado && info?.tipo === "oculto") return null;
  const e = logueado && info?.tipo === "agente" ? info.estado : null;
  const activo = e?.estado === "activo";
  const pagoCert = !!e?.cert_cuota_pagada_at;
  // Certificación enviada: no le toca hacer nada, la revisa el equipo.
  const c = e?.certificacion;
  const enRevision = pagoCert && !!c && c.examen_estado !== "pendiente"
    && c.examen_estado !== "no_aprobado" && c.revision_estado !== "no_aprobado";
  const zona = (n: "barrio" | "comuna") => !!e?.preferente?.some((z) => z.zona_nivel === n);
  const sinInmuebles = !!resumen && resumen.publicados === 0;
  const compra = (hecho: boolean): PasoEstado => (hecho ? "hecho" : e && !activo ? "espera" : "abierto");

  const pasos: Paso[] = [
    { id: "miembro", estado: logueado ? "hecho" : "abierto", href: "/register" },
    { id: "agente", estado: activo ? "hecho" : e ? "espera" : "abierto", href: "/agentes/registro" },
    { id: "certificado", estado: e?.certificado ? "hecho" : pagoCert && activo ? (enRevision ? "revision" : "curso") : compra(false), href: pagoCert ? CERT : `${CERT}?pagar=1` },
    { id: "destacado", estado: compra((resumen?.destacados ?? 0) > 0),
      // Sin cuenta de agente: primero el registro, y al terminar cae en sus inmuebles.
      href: !e ? `/agentes/registro?volver=${encodeURIComponent(RUTA_DESTACAR)}` : sinInmuebles ? "/publicar" : RUTA_DESTACAR },
    { id: "barrio", estado: compra(zona("barrio")), href: rutaZona("barrio") },
    { id: "comuna", estado: compra(zona("comuna")), href: rutaZona("comuna") },
  ];

  let siguiente: PasoId | null;
  if (!e) siguiente = "agente"; // el registro de agente también crea la cuenta: un paso menos
  else if (!activo) siguiente = null;
  else siguiente = pasos.find((p) => p.estado !== "hecho" && p.estado !== "revision")?.id ?? null;
  return { pasos, siguiente, cuentaAgente: e?.estado ?? null, sinInmuebles };
}
