import { describe, expect, it } from "vitest";
import {
  aNumero, bajadaEn, bajadaEs, copDelPago, cuerpoFiscal, debajoDelMinimo, erroresFiscales, esAjuste, estaPagando, FISCAL_VACIO,
  fiscalDesdeApi, montoReembolsoValido, motivoValido, nombreDeCampoFiscal, pagosHechos, puedePagarse, resumenReembolso,
} from "./comisionesPrograma";

describe("aNumero", () => {
  it("acepta coma decimal, espacios y números", () => {
    expect(aNumero("12,5")).toBe(12.5);
    expect(aNumero(" 4 100 ")).toBe(4100);
    expect(aNumero(7)).toBe(7);
  });
  it("vacío o texto da null", () => {
    expect(aNumero("")).toBeNull();
    expect(aNumero("abc")).toBeNull();
    expect(aNumero(null)).toBeNull();
    expect(aNumero(Number.NaN)).toBeNull();
  });
});

describe("copDelPago", () => {
  it("COP = USD × TRM y neto = COP − retención", () => {
    expect(copDelPago(25.5, 4000, 1000)).toEqual({ monto_cop: 102000, neto_cop: 101000, retencion_invalida: false });
  });
  it("sin retención el neto es el total", () => {
    expect(copDelPago(10, 3900, null)).toEqual({ monto_cop: 39000, neto_cop: 39000, retencion_invalida: false });
  });
  it("sin TRM no se calcula nada", () => {
    expect(copDelPago(10, null, 0)).toEqual({ monto_cop: null, neto_cop: null, retencion_invalida: false });
    expect(copDelPago(10, 0, 0).monto_cop).toBeNull();
  });
  it("una retención mayor al total o negativa es inválida", () => {
    expect(copDelPago(10, 4000, 50000)).toEqual({ monto_cop: 40000, neto_cop: null, retencion_invalida: true });
    expect(copDelPago(10, 4000, -1).retencion_invalida).toBe(true);
  });
});

describe("validaciones de modales", () => {
  it("el motivo pide al menos 5 caracteres útiles", () => {
    expect(motivoValido("    ab  ")).toBe(false);
    expect(motivoValido("error de cobro")).toBe(true);
  });
  it("el monto de reembolso vacío es total; si se escribe debe ser positivo", () => {
    expect(montoReembolsoValido("")).toBe(true);
    expect(montoReembolsoValido("10,5")).toBe(true);
    expect(montoReembolsoValido("0")).toBe(false);
    expect(montoReembolsoValido("-3")).toBe(false);
    expect(montoReembolsoValido("x")).toBe(false);
  });
});

describe("filas de reembolso", () => {
  it("reconoce el ajuste", () => {
    expect(esAjuste({ pago_tipo: "ajuste" })).toBe(true);
    expect(esAjuste({ pago_tipo: "primero" })).toBe(false);
    expect(esAjuste({})).toBe(false);
  });
  it("un ajuste o un pago reembolsado no cuenta como pagando", () => {
    expect(estaPagando({ estado: "pagado" })).toBe(true);
    expect(estaPagando({ estado: "pagado", pago_tipo: "ajuste" })).toBe(false);
    expect(estaPagando({ estado: "pagado", reembolsado: true })).toBe(false);
    expect(estaPagando({ estado: "pendiente" })).toBe(false);
  });
});

describe("resumenReembolso", () => {
  it("si no tocó ninguna fila y ya estaba reembolsado, lo dice", () => {
    expect(resumenReembolso({ filas: 0, anuladas: 0, ajustes: 0, total_descontado_usd: 0, ya_reembolsadas: 2 }, "US$0.00")).toBe("Ese pago ya estaba reembolsado");
  });
  it("sin filas y sin reembolsos previos avisa que no había nada", () => {
    expect(resumenReembolso({ filas: 0, anuladas: 0, ajustes: 0, total_descontado_usd: 0 }, "US$0.00")).toBe("No había comisiones que reembolsar en ese pago");
  });
  it("cuenta filas, anuladas y descuentos", () => {
    expect(resumenReembolso({ filas: 2, anuladas: 1, ajustes: 1, total_descontado_usd: 12 }, "US$12.00"))
      .toBe("Reembolso aplicado: 2 comisiones, 1 anulada, 1 descuento por US$12.00 en su próximo pago");
    expect(resumenReembolso({ filas: 1, anuladas: 1, ajustes: 0, total_descontado_usd: 0 }, "US$0.00")).toBe("Reembolso aplicado: 1 comisión, 1 anulada");
  });
});

describe("mínimo de pago", () => {
  it("avisa solo si hay mínimo y lo por cobrar no llega", () => {
    expect(debajoDelMinimo(10, 20)).toBe(true);
    expect(debajoDelMinimo(20, 20)).toBe(false);
    expect(debajoDelMinimo(-5, 20)).toBe(true);
    expect(debajoDelMinimo(10, null)).toBe(false);
    expect(debajoDelMinimo(10, 0)).toBe(false);
  });
});

describe("datos fiscales", () => {
  it("nombres llanos para lo que falta", () => {
    expect(nombreDeCampoFiscal("numero_documento")).toBe("número de documento");
    expect(nombreDeCampoFiscal("numero_documento", true)).toBe("document number");
    expect(nombreDeCampoFiscal("campo_raro")).toBe("campo raro");
  });
  it("forma_de_cobro tiene su texto propio", () => {
    expect(nombreDeCampoFiscal("forma_de_cobro")).toBe("Cómo quieres cobrar (método de pago o número de cuenta)");
    expect(nombreDeCampoFiscal("forma_de_cobro", true)).toContain("paid");
  });
  it("el formulario parte de lo guardado sin los números reales", () => {
    const f = fiscalDesdeApi({ tipo_persona: "juridica", pais: "CO", tipo_documento: "NIT", numero_documento_mask: "••••12", razon_social: "Mi SAS", direccion: "Cl 1", ciudad: "Medellín" });
    expect(f.numero_documento).toBe("");
    expect(f.numero_cuenta).toBe("");
    expect(f.razon_social).toBe("Mi SAS");
    expect(fiscalDesdeApi(null)).toEqual(FISCAL_VACIO);
  });
  it("número vacío se manda vacío (dejar el que ya está) y la razón social solo va si es jurídica", () => {
    const base = { ...FISCAL_VACIO, direccion: " Cl 1 ", ciudad: "Medellín", razon_social: "X SAS" };
    const natural = cuerpoFiscal(base);
    expect(natural.numero_documento).toBe("");
    expect(natural.numero_cuenta).toBe("");
    expect("razon_social" in natural).toBe(false);
    expect(natural.direccion).toBe("Cl 1");
    expect(cuerpoFiscal({ ...base, tipo_persona: "juridica" }).razon_social).toBe("X SAS");
  });
  it("el país se manda en dos letras mayúsculas", () => {
    expect(cuerpoFiscal({ ...FISCAL_VACIO, pais: "co" }).pais).toBe("CO");
    expect(cuerpoFiscal({ ...FISCAL_VACIO, pais: "" }).pais).toBe("CO");
  });
  it("el número ya guardado cuenta como presente", () => {
    const f = { ...FISCAL_VACIO, direccion: "Cl 1", ciudad: "Medellín" };
    expect(erroresFiscales(f, { documento: true, cuenta: false })).toEqual([]);
    expect(erroresFiscales(f, { documento: false, cuenta: false })).toEqual(["numero_documento"]);
    expect(erroresFiscales({ ...f, tipo_persona: "juridica" }, { documento: true, cuenta: false })).toEqual(["razon_social"]);
  });
  it("solo se paga con datos completos o verificados", () => {
    expect(puedePagarse("incompletos")).toBe(false);
    expect(puedePagarse("completos")).toBe(true);
    expect(puedePagarse("verificados")).toBe(true);
    expect(puedePagarse(undefined)).toBe(false);
  });
});

describe("pagosHechos", () => {
  const p = { id: 1, fecha: "2027-01-05", monto_usd: 25, monto_cop: 100000, neto_cop: 98000, metodo: "nequi", referencia: "ABC" };
  it("lee pagos_hechos o, si no, pagos cuando es una lista", () => {
    expect(pagosHechos({ pagos_hechos: [p] })).toEqual([p]);
    expect(pagosHechos({ pagos: [p] })).toEqual([p]);
  });
  it("un contador numérico en pagos no es una lista", () => {
    expect(pagosHechos({ pagos: 3 })).toEqual([]);
    expect(pagosHechos({ pagos: 3, pagos_hechos: [p] })).toEqual([p]);
    expect(pagosHechos(null)).toEqual([]);
  });
});

describe("bajada a los 24 meses (embajador)", () => {
  const e = { meses_tarifa_inicial: 24, recurrente_despues_pct: 7.5, override_despues_pct: 2.5 };
  it("explica la bajada en español con coma decimal", () => {
    expect(bajadaEs(e, "recurrente")).toBe(" (7,5% después de 24 meses)");
    expect(bajadaEs(e, "override")).toBe(" (2,5% cuando ese negocio cumple 24 meses)");
  });
  it("y en inglés con punto decimal", () => {
    expect(bajadaEn(e, "recurrente")).toBe(" (7.5% after 24 months)");
    expect(bajadaEn(e, "override")).toBe(" (2.5% once that business reaches 24 months)");
  });
  it("sin bajada (afiliado o API vieja) no agrega nada", () => {
    expect(bajadaEs({}, "recurrente")).toBe("");
    expect(bajadaEn({}, "override")).toBe("");
    expect(bajadaEs({ recurrente_despues_pct: 7.5 }, "recurrente")).toBe("");
  });
});
