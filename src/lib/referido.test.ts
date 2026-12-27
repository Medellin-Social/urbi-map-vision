import { describe, expect, it } from "vitest";
import { CODIGO_RE, destinoReferido, enlaceReferido, utmDe } from "./referido";

describe("enlace corto de referidos", () => {
  it("el embajador con barrio conocido va a la página de su barrio, con ref y UTM por defecto", () => {
    const url = destinoReferido({ tipo: "embajador", codigo: "laura-poblado" }, "el-poblado", {});
    const [ruta, query] = url.split("?");
    expect(ruta).toBe("/barrio/el-poblado");
    const q = new URLSearchParams(query);
    expect(q.get("ref")).toBe("laura-poblado");
    expect(q.get("via")).toBe("enlace_corto");
    expect(q.get("utm_source")).toBe("embajador");
    expect(q.get("utm_medium")).toBe("referral");
    expect(q.get("utm_campaign")).toBe("laura-poblado");
  });

  it("el afiliado va a /planes", () => {
    expect(destinoReferido({ tipo: "afiliado", codigo: "vera" }, undefined, {}).startsWith("/planes?")).toBe(true);
  });

  it("un embajador sin barrio reconocible cae en el inicio, no en una página rota", () => {
    expect(destinoReferido({ tipo: "embajador", codigo: "laura" }, undefined, {}).startsWith("/?")).toBe(true);
  });

  it("quien comparte puede poner sus propios UTM y se respetan", () => {
    const url = destinoReferido({ tipo: "afiliado", codigo: "vera" }, undefined, {
      utm_source: "instagram",
      utm_content: "historia-1",
    });
    const q = new URLSearchParams(url.split("?")[1]);
    expect(q.get("utm_source")).toBe("instagram");
    expect(q.get("utm_content")).toBe("historia-1");
    expect(q.get("utm_medium")).toBe("referral");
  });

  it("utmDe solo toma los utm_* y recorta valores largos", () => {
    const largo = "x".repeat(300);
    const meta = utmDe(`?ref=abc&utm_source=whatsapp&otro=1&utm_term=${largo}`);
    expect(Object.keys(meta).sort()).toEqual(["utm_source", "utm_term"]);
    expect(meta.utm_term.length).toBe(100);
  });

  it("el enlace que se comparte es medellinsocial.com/<codigo> en minúsculas, y el canal va como utm_source", () => {
    const origen = window.location.origin; // en producción es https://www.medellinsocial.com
    expect(enlaceReferido("Vera-Zuluaga")).toBe(`${origen}/vera-zuluaga`);
    expect(enlaceReferido("vera", "whatsapp")).toBe(`${origen}/vera?utm_source=whatsapp`);
  });

  it("el formato de código rechaza lo que no cabe en una URL", () => {
    expect(CODIGO_RE.test("vera-zuluaga")).toBe(true);
    expect(CODIGO_RE.test("vera zuluaga")).toBe(false);
    expect(CODIGO_RE.test("vera/zuluaga")).toBe(false);
    expect(CODIGO_RE.test("robots.txt")).toBe(false);
  });
});
