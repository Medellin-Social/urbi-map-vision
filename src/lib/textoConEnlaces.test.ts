import { describe, expect, it } from "vitest";
import { partirEnlaces } from "./textoConEnlaces";

describe("partirEnlaces", () => {
  it("deja el texto simple como un solo trozo", () => {
    expect(partirEnlaces("Hola mundo")).toEqual([{ texto: "Hola mundo" }]);
  });
  it("separa negrita y enlaces internos", () => {
    expect(partirEnlaces("Acepta los [Términos](/terminos) de **EASE Association**.")).toEqual([
      { texto: "Acepta los " },
      { texto: "Términos", href: "/terminos" },
      { texto: " de " },
      { texto: "EASE Association", negrita: true },
      { texto: "." },
    ]);
  });
  it("no convierte en enlace algo que no sea interno o https", () => {
    expect(partirEnlaces("[malo](javascript:alert(1))")).toEqual([{ texto: "[malo](javascript:alert(1)" }, { texto: ")" }]);
    expect(partirEnlaces("[sic](https://www.sic.gov.co)")).toEqual([{ texto: "sic", href: "https://www.sic.gov.co" }]);
  });
  it("los marcadores [[PLACEHOLDER]] se conservan tal cual", () => {
    const t = "NIT [[NIT]], domicilio [[DOMICILIO]]";
    expect(partirEnlaces(t).map((x) => x.texto).join("")).toBe(t);
  });
});
