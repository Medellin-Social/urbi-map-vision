import { describe, expect, it } from "vitest";
import { destinoPerfil, personasDe, RUTA_PERSONA, TABS_LOCALES, type DatosPersona } from "@/lib/personas";

const base: DatosPersona = { agente: null, embajador: null, afiliado: null, negocios: [], inmuebles: { como_dueno: 0 } };
const activo = { estado: "activo" as const, barrio: "Laureles" };

describe("personasDe: quién eres", () => {
  it("cuenta nueva: solo miembro", () => expect(personasDe(base)).toEqual(["miembro"]));
  it("API anterior, sin los campos nuevos: no se rompe", () =>
    expect(personasDe({ agente: null, negocios: [], inmuebles: {} })).toEqual(["miembro"]));
  it("todas a la vez, en orden de prioridad", () =>
    expect(personasDe({ agente: {}, embajador: activo, afiliado: activo, negocios: [{}], inmuebles: { como_dueno: 2 } }))
      .toEqual(["agente", "embajador", "afiliado", "negocio", "propietario", "miembro"]));
  it("una solicitud en revisión todavía no da pantalla; una cuenta pausada sí la conserva", () => {
    expect(personasDe({ ...base, embajador: { estado: "en_revision", barrio: null } })).toEqual(["miembro"]);
    expect(personasDe({ ...base, embajador: { estado: "pausado", barrio: null } })).toEqual(["embajador", "miembro"]);
  });
});

describe("destinoPerfil: qué pantalla se abre", () => {
  it("agente, embajador y afiliado salen de /perfil a su propio espacio", () => {
    for (const p of ["agente", "embajador", "afiliado"] as const)
      expect(destinoPerfil([p, "miembro"], null, null)).toEqual({ ir: RUTA_PERSONA[p] });
  });
  it("la pantalla del agente y la del embajador no son la misma", () =>
    expect(RUTA_PERSONA.agente).not.toBe(RUTA_PERSONA.embajador));
  it("negocio, propietario y miembro abren su primera pestaña", () => {
    expect(destinoPerfil(["negocio", "miembro"], null, null)).toEqual({ persona: "negocio", tab: "negocios" });
    expect(destinoPerfil(["propietario", "miembro"], null, null)).toEqual({ persona: "propietario", tab: "inmuebles" });
    expect(destinoPerfil(["miembro"], null, null)).toEqual({ persona: "miembro", tab: "resumen" });
  });
  it("no se puede abrir la pantalla de lo que no eres", () => {
    expect(destinoPerfil(["miembro"], "agente", null)).toEqual({ persona: "miembro", tab: "resumen" });
    expect(destinoPerfil(["agente", "miembro"], "negocio", null)).toEqual({ ir: RUTA_PERSONA.agente });
  });
  it("un agente puede ver lo personal, y los enlaces viejos ?tab= siguen abriendo", () => {
    expect(destinoPerfil(["agente", "miembro"], "miembro", "historial")).toEqual({ persona: "miembro", tab: "historial" });
    expect(destinoPerfil(["agente", "miembro"], null, "favoritos")).toEqual({ persona: "miembro", tab: "favoritos" });
    expect(destinoPerfil(["agente", "propietario", "miembro"], null, "inmuebles")).toEqual({ persona: "propietario", tab: "inmuebles" });
    expect(destinoPerfil(["agente", "miembro"], null, "inversor")).toEqual({ ir: RUTA_PERSONA.agente });
  });
  it("?tab=cuenta abre los datos de verdad aunque la persona principal viva fuera de /perfil", () => {
    expect(destinoPerfil(["agente", "miembro"], null, "cuenta")).toEqual({ ir: `${RUTA_PERSONA.agente}&tab=cuenta` });
    expect(destinoPerfil(["embajador", "miembro"], null, "cuenta")).toEqual({ persona: "miembro", tab: "cuenta" });
  });
  it("?tab=cuenta abre los datos en la pantalla principal", () =>
    expect(destinoPerfil(["negocio", "miembro"], null, "cuenta")).toEqual({ persona: "negocio", tab: "cuenta" }));
  it("el negocio no ve inmuebles ni el propietario ve negocios", () => {
    expect(TABS_LOCALES.negocio).not.toContain("inmuebles");
    expect(TABS_LOCALES.propietario).not.toContain("negocios");
  });
  it("cada pestaña vive en una sola persona, salvo «cuenta»", () => {
    const ids = Object.values(TABS_LOCALES).flat().filter((x) => x !== "cuenta");
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("quien compra cupos abre sus ofertas aunque su pantalla principal sea otra", () =>
    expect(destinoPerfil(["agente", "negocio", "miembro"], null, "ofertas")).toEqual({ persona: "negocio", tab: "ofertas" }));
});
