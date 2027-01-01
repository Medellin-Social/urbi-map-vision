import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { clientesRecurrentes, ejemplo, ingresoAcumulado, ingresoMes, milesUsd, millonesCop, SUPUESTOS } from "./ejemploEmbajador";

const fuente = (ruta: string) => readFileSync(resolve(__dirname, "..", ruta), "utf-8");

describe("modelo del ejemplo de ingresos del embajador", () => {
  it("mes 1: 50% de lo que cierra + 5% del negocio de otra persona", () => {
    // 8,67 negocios × $317K × 50% + 4,33 negocios × $317K × 5%
    expect(ingresoMes(1)).toBeCloseTo(1_442_350, -1);
  });

  it("antes de los 24 meses todo paga 10% (tuyos) y 5% (de otros)", () => {
    expect(ingresoMes(6)).toBeCloseTo(3_159_433, -1);
    expect(ingresoMes(12)).toBeCloseTo(5_219_933, -1);
    expect(ingresoMes(24)).toBeCloseTo(9_340_933, -1);
  });

  it("desde el mes 25 la primera cohorte baja a 7,5% y 2,5%, y el total igual sigue subiendo", () => {
    const tuyos = (2 * 52) / 12;
    const otros = 52 / 12;
    const bajaPrimeraCohorte = tuyos * SUPUESTOS.precioCop * ((10 - 7.5) / 100) + otros * SUPUESTOS.precioCop * ((5 - 2.5) / 100);
    const sinBajada = ingresoMes(24) + tuyos * SUPUESTOS.precioCop * 0.1 + otros * SUPUESTOS.precioCop * 0.05;
    expect(ingresoMes(25)).toBeCloseTo(sinBajada - bajaPrimeraCohorte, -1);
    expect(ingresoMes(25)).toBeGreaterThan(ingresoMes(24));
    expect(ingresoMes(36)).toBeGreaterThan(ingresoMes(25));
  });

  it("sin la bajada daría más: la regla de los 24 meses está en el cálculo", () => {
    const sinBajada = { ...SUPUESTOS, recurrenteDespuesPct: 10, overrideDespuesPct: 5 };
    expect(ingresoMes(36, sinBajada)).toBeGreaterThan(ingresoMes(36));
    expect(ingresoMes(24, sinBajada)).toBeCloseTo(ingresoMes(24), 2);
  });

  it("año 1 acumulado", () => {
    expect(ingresoAcumulado(12)).toBeCloseTo(39_973_700, -2);
    expect(clientesRecurrentes(24)).toBeCloseTo(199.33, 1);
  });

  it("formatos", () => {
    expect(millonesCop(1_442_350)).toBe("~$1.4M");
    expect(millonesCop(39_973_700)).toBe("~$40M");
    expect(milesUsd(39_973_700)).toBe("~US$9.7K");
  });

  it("los números que muestra la página", () => {
    expect(ejemplo()).toEqual({
      mes1: "~$1.4M", mes6: "~$3.2M", mes12: "~$5.2M", mes24: "~$9.3M",
      anio1Usd: "~US$9.7K", anio1Cop: "~$40M", clientes24: 200,
    });
  });
});

describe("la página /embajador usa exactamente lo que da el modelo", () => {
  const e = ejemplo();
  const pagina = fuente("routes/embajador.tsx");
  const diccionario = fuente("lib/i18n-phrases.ts");

  it("las cifras de la página salen del modelo", () => {
    for (const s of [
      `Ejemplo: ${e.anio1Usd} el año 1`,
      `n: '${e.mes1}'`, `n: '${e.mes6}'`, `n: '${e.mes12}'`,
      `Ejemplo del año 1: ${e.anio1Usd} (${e.anio1Cop} COP)`,
      `Mes 24: ${e.mes24} COP al mes`,
      `Cerca de ${e.clientes24} clientes directos × ${SUPUESTOS.recurrentePct}%`,
      `$${SUPUESTOS.precioCop / 1000}K COP al mes`,
    ]) expect(pagina, s).toContain(s);
  });

  it("no quedan las cifras viejas del modelo de 15%", () => {
    for (const viejo of ["US$34K", "$109M", "$17M", "$7.8M", "cuando madura", "1 afiliado por semana"]) {
      expect(pagina, viejo).not.toContain(viejo);
    }
  });

  it("cada texto con cifras tiene su traducción al inglés", () => {
    for (const s of [
      `Comisión por resultados. Ejemplo: ${e.anio1Usd} el año 1`,
      `Estamos buscando embajadores. Ejemplo: ${e.anio1Usd} el año 1`,
      `💰 Ejemplo del año 1: ${e.anio1Usd} (${e.anio1Cop} COP)`,
      `📈 Mes 24: ${e.mes24} COP al mes`,
    ]) expect(diccionario, s).toContain(`["${s}", "`);
  });
});
