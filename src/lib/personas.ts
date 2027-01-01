// Quién eres decide qué pantalla ves. UNA sola regla para todo el sitio (menú, /perfil y los paneles):
// lógica pura, sin React. Una cuenta puede ser varias cosas a la vez; cada una tiene su propio espacio
// y ninguno mezcla datos ni herramientas de otro.
//
//   agente       → /realtor/dashboard  (bandeja, inmuebles, certificación, perfil público, horario)
//   embajador    → /embajador/panel    (su barrio, referidos, ganancias, perfil del barrio)
//   afiliado     → /afiliado/panel     (enlace, referidos, ganancias, datos de pago)
//   negocio      → /perfil?como=negocio
//   propietario  → /perfil?como=propietario
//   miembro      → /perfil?como=miembro  (toda cuenta lo es: su plan, su búsqueda de vivienda y sus eventos)
export type Persona = "agente" | "embajador" | "afiliado" | "negocio" | "propietario" | "miembro";
export type PersonaLocal = Extract<Persona, "negocio" | "propietario" | "miembro">;

export type EstadoPrograma = { estado: "activo" | "pausado" | "en_revision"; barrio: string | null } | null;

/** Lo mínimo de GET /cuenta/resumen. Los campos nuevos son opcionales: con la API anterior no se rompe. */
export type DatosPersona = {
  agente: unknown | null;
  embajador?: EstadoPrograma;
  afiliado?: EstadoPrograma;
  negocios: unknown[];
  inmuebles: { como_dueno?: number };
};

/** Orden = prioridad: la primera es la pantalla que abre «Mi cuenta». */
export function personasDe(d: DatosPersona): Persona[] {
  const tiene = (p?: EstadoPrograma) => !!p && p.estado !== "en_revision";
  const out: Persona[] = [];
  if (d.agente) out.push("agente");
  if (tiene(d.embajador)) out.push("embajador");
  if (tiene(d.afiliado)) out.push("afiliado");
  if (d.negocios.length) out.push("negocio");
  if ((d.inmuebles.como_dueno ?? 0) > 0) out.push("propietario");
  out.push("miembro");
  return out;
}

export const RUTA_PERSONA: Record<Persona, string> = {
  agente: "/realtor/dashboard?section=cuenta",
  embajador: "/embajador/panel",
  afiliado: "/afiliado/panel",
  negocio: "/perfil?como=negocio",
  propietario: "/perfil?como=propietario",
  miembro: "/perfil?como=miembro",
};

export type TabPerfil =
  | "resumen" | "plan" | "favoritos" | "vivienda" | "eventos" | "historial"
  | "negocios" | "ofertas" | "ficha" | "inmuebles" | "visitas" | "cuenta";

/** Pestañas de cada pantalla de /perfil. La primera es la que abre. Un id vive en UNA sola persona (salvo
 *  "cuenta"): un ?tab= suelto abre la pantalla que lo tiene. */
export const TABS_LOCALES: Record<PersonaLocal, TabPerfil[]> = {
  negocio: ["negocios", "ofertas", "ficha", "cuenta"],
  propietario: ["inmuebles", "visitas", "cuenta"],
  miembro: ["resumen", "plan", "vivienda", "eventos", "favoritos", "historial", "cuenta"],
};

const esLocal = (p: Persona): p is PersonaLocal => p in TABS_LOCALES;

export type Destino = { ir: string } | { persona: PersonaLocal; tab: TabPerfil };

/**
 * Qué muestra /perfil. `como` gana si la cuenta de verdad es eso; un ?tab= suelto (enlaces viejos del
 * menú y de los correos) abre la pantalla que tiene esa pestaña; sin nada, la persona principal.
 */
export function destinoPerfil(personas: Persona[], como: string | null, tab: string | null): Destino {
  const abrir = (p: PersonaLocal): Destino => {
    const tabs = TABS_LOCALES[p];
    return { persona: p, tab: tabs.find((x) => x === tab) ?? tabs[0] };
  };
  const pedida = personas.find((p) => p === como);
  if (pedida) return esLocal(pedida) ? abrir(pedida) : { ir: RUTA_PERSONA[pedida] };
  const principal = personas[0] ?? "miembro";
  if (tab === "cuenta") {
    // Los datos de acceso: el agente los tiene en su espacio; embajador y afiliado, en el personal.
    if (principal === "agente") return { ir: `${RUTA_PERSONA.agente}&tab=cuenta` };
    return abrir(esLocal(principal) ? principal : "miembro");
  }
  if (tab) {
    const dueña = personas.filter(esLocal).find((p) => (TABS_LOCALES[p] as string[]).includes(tab));
    if (dueña) return abrir(dueña);
  }
  return esLocal(principal) ? abrir(principal) : { ir: RUTA_PERSONA[principal] };
}
