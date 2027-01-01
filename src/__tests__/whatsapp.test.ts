import { describe, expect, it } from "vitest";
import { llamarA, numeroWhatsapp, whatsappDe, whatsappNegocio } from "@/lib/whatsapp";

describe("WhatsApp: un número real o ningún enlace", () => {
  it("celular colombiano, con o sin indicativo", () => {
    for (const n of ["3105550000", "310 555 0000", "+57 310 555 0000", "573105550000", "0057 3105550000"]) expect(numeroWhatsapp(n)).toBe("573105550000");
  });
  it("un número extranjero conserva su indicativo", () => {
    expect(numeroWhatsapp("+1 305 555 0100")).toBe("13055550100");
    expect(numeroWhatsapp("+34 600 555 010")).toBe("34600555010");
  });
  it("un fijo no abre WhatsApp, salvo que esté en el campo de WhatsApp", () => {
    expect(whatsappNegocio({ telefono: "604 555 0000" })).toBeNull();
    expect(whatsappNegocio({ telefono: "576045550000" })).toBeNull();
    expect(whatsappNegocio({ whatsapp: "604 555 0000" })).toBe("https://wa.me/576045550000");
  });
  it("sin WhatsApp usa el celular; un dato incompleto no genera enlace", () => {
    expect(whatsappNegocio({ whatsapp: null, telefono: "3105550000" })).toBe("https://wa.me/573105550000");
    for (const n of ["44412345", "abc", "", null, undefined]) expect(whatsappDe(n)).toBeNull();
  });
  it("el mensaje va codificado una sola vez", () => {
    expect(whatsappDe("3105550000", "¿Hola & qué?")).toBe(`https://wa.me/573105550000?text=${encodeURIComponent("¿Hola & qué?")}`);
  });
  it("llamadas con indicativo", () => {
    expect(llamarA("604 555 0000")).toBe("tel:+576045550000");
    expect(llamarA("+1 305 555 0100")).toBe("tel:+13055550100");
    expect(llamarA(null)).toBeNull();
  });
  it("un número cortado, aunque lleve indicativo, no genera WhatsApp", () => {
    for (const n of ["+57 310555", "+573105", "5731055", "+12", "018000 123456", "1234567890"]) expect(numeroWhatsapp(n)).toBeNull();
    expect(whatsappNegocio({ whatsapp: "+57 310555", telefono: "3105550000" })).toBe("https://wa.me/573105550000");
  });
  it("llama a números viejos, extranjeros sin signo y líneas gratuitas", () => {
    expect(llamarA("13055550100")).toBe("tel:+13055550100");
    expect(llamarA("4441234")).toBe("tel:4441234");
    expect(llamarA("01 8000 123456")).toBe("tel:018000123456");
  });
  it("no adivina números con letras ni marca uno internacional cortado", () => {
    expect(numeroWhatsapp("abc3105550000")).toBeNull();
    expect(llamarA("+57 310555")).toBeNull();
    expect(llamarA("0057310")).toBeNull();
    expect(llamarA("44412345")).toBeNull();
    expect(numeroWhatsapp("(+57) 310 555 0000")).toBe("573105550000");
    expect(whatsappNegocio({ whatsapp: "abc3105550000", telefono: "3001112222" })).toBe("https://wa.me/573001112222");
  });
});
