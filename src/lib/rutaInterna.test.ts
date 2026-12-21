import { describe, expect, it } from "vitest";
import { rutaInterna } from "./rutaInterna";

describe("rutaInterna", () => {
  it("acepta rutas del sitio con query y hash", () => {
    expect(rutaInterna("/agentes/certificacion?pagar=1")).toBe("/agentes/certificacion?pagar=1");
    expect(rutaInterna("/planes/featured-realtor?zona_nivel=comuna&zona_codigo=11&meses=6#zona"))
      .toBe("/planes/featured-realtor?zona_nivel=comuna&zona_codigo=11&meses=6#zona");
  });
  it("rechaza todo lo que saca del sitio", () => {
    for (const malo of ["", null, undefined, "https://otro.com", "//otro.com", "/\\otro.com", "/\t/otro.com",
      "/\n/otro.com", "/ /otro.com", "javascript:alert(1)", "otro", "/a\\b"]) {
      expect(rutaInterna(malo as string)).toBeNull();
    }
  });
});
