// «Propiedades destacadas» de la página de barrio: primero lo que alguien destacó (de ese barrio, de su
// comuna o de toda la ciudad); si no hay nada, inmuebles de agentes preferentes de la comuna → del barrio →
// al azar. Todo viene de /comunidad/barrio-page; la página no pide el listado general.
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

  it("cada tarjeta destacada dice su alcance: barrio, comuna o toda la ciudad", () => {
    expect(pagina).toMatch(/destacado_nivel === 'barrio'/);
    expect(pagina).toMatch(/destacado_nivel === 'comuna'/);
    expect(pagina).toMatch(/Destacado en toda la ciudad/);
  });

  it("el hook conoce de dónde salen los inmuebles (destacados, preferentes, azar)", () => {
    expect(hook).toMatch(/listings_origen/);
    for (const o of ["destacados", "preferentes_comuna", "preferentes_barrio", "aleatorio"]) expect(hook).toContain(o);
  });

  it("el título y la etiqueta cambian según el origen: solo lo destacado se llama «destacado»", () => {
    expect(pagina).toMatch(/listingsOrigen === 'destacados'/);
    expect(pagina).toMatch(/Propiedades de agentes preferentes/);
    expect(pagina).toMatch(/Propiedades en la zona/);
    expect(pagina).toMatch(/Agente preferente de la comuna/);
    expect(pagina).toMatch(/Agente preferente del barrio/);
  });
});

describe("barrio: lista desplegable «Cambiar de barrio»", () => {
  const pagina = leer("routes/barrio.$slug.tsx");
  it("las opciones llevan fondo blanco propio: el select es oscuro y la lista lo hereda", () => {
    const opcion = pagina.split("\n").find((l) => l.includes("<option key={x.slug}")) ?? "";
    expect(opcion).toContain("background: '#fff'");
    expect(opcion).toContain("color: '#111418'");
  });
});
