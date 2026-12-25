// «Propiedades destacadas» de la página de barrio = SOLO inmuebles que alguien destacó
// (de ese barrio, de su comuna o de toda la ciudad). No se rellena con listings genéricos.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const leer = (f: string) => readFileSync(resolve(__dirname, "..", f), "utf8");

describe("barrio: propiedades destacadas", () => {
  const hook = leer("hooks/useDatosBarrio.ts");
  const pagina = leer("routes/barrio.$slug.tsx");

  it("el hook ya no pide el listado general de la comuna", () => {
    expect(hook).not.toMatch(/useListings/);
  });

  it("los destacados salen de /comunidad/barrio-page (listings_destacados)", () => {
    expect(hook).toMatch(/listings_destacados/);
    expect(hook).toMatch(/comunidad\/barrio-page/);
  });

  it("la página pinta esa lista y no otra", () => {
    expect(pagina).toMatch(/page\?\.listings_destacados/);
    expect(pagina).not.toMatch(/datos\.listings/);
  });

  it("cada tarjeta dice su alcance: barrio, comuna o toda la ciudad", () => {
    expect(pagina).toMatch(/destacado_nivel === 'barrio'/);
    expect(pagina).toMatch(/destacado_nivel === 'comuna'/);
    expect(pagina).toMatch(/Destacado en toda la ciudad/);
  });
});
