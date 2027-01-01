import { describe, it, expect } from "vitest";
import { zonePriceTrend, calcValorizStats, DANE_VARS, DANE_FIRST_YEAR, DANE_LAST_YEAR } from "@/lib/valoriz";

describe("zonePriceTrend", () => {
  it("con el último año DANE: ancla el último punto al precio actual y da 11 puntos crecientes", () => {
    const serie = zonePriceTrend(500_000_000, 5, DANE_LAST_YEAR);
    expect(serie.length).toBe(DANE_VARS.length); // 11 años 2015..2025
    expect(serie[serie.length - 1].precio).toBe(500_000_000); // ancla = precio actual
    expect(serie[0].year).toBe(DANE_FIRST_YEAR);
    expect(serie[serie.length - 1].year).toBe(DANE_FIRST_YEAR + DANE_VARS.length - 1);
    // DANE_VARS todos positivos → precio sube año a año (back-calc = pasado más barato)
    for (let i = 1; i < serie.length; i++) {
      expect(serie[i].precio).toBeGreaterThan(serie[i - 1].precio);
    }
  });

  it("el último punto es el año en curso, no el último año DANE, y los años sin dato salen estimados", () => {
    const serie = zonePriceTrend(500_000_000, 5, DANE_LAST_YEAR + 2);
    expect(serie.length).toBe(DANE_VARS.length + 2);
    const ult = serie[serie.length - 1];
    expect(ult.year).toBe(DANE_LAST_YEAR + 2);
    expect(ult.precio).toBe(500_000_000);
    expect(serie.filter((p) => p.estimado).map((p) => p.year)).toEqual([DANE_LAST_YEAR + 1, DANE_LAST_YEAR + 2]);
    expect(serie.find((p) => p.year === DANE_LAST_YEAR)?.estimado).toBeUndefined();
    for (let i = 1; i < serie.length; i++) expect(serie[i].precio).toBeGreaterThan(serie[i - 1].precio);
  });

  it("por defecto el año en curso sale del reloj", () => {
    const serie = zonePriceTrend(300_000_000, 4);
    expect(serie[serie.length - 1].year).toBe(Math.max(new Date().getFullYear(), DANE_LAST_YEAR));
  });

  it("un año anterior al último dato DANE no recorta la serie", () => {
    const serie = zonePriceTrend(300_000_000, 4, 2019);
    expect(serie.length).toBe(DANE_VARS.length);
    expect(serie.some((p) => p.estimado)).toBe(false);
  });

  it("estrato más alto = multiplicador mayor = pasado relativamente más barato", () => {
    const e5 = zonePriceTrend(500_000_000, 5)[0].precio;
    const e3 = zonePriceTrend(500_000_000, 3)[0].precio;
    expect(e5).toBeLessThan(e3); // más valorización ⇒ arranca más abajo para llegar al mismo hoy
  });

  it("calcValorizStats: acumulado > último año, proyección positiva", () => {
    const s = calcValorizStats(5);
    expect(s.acumulado).toBeGreaterThan(s.ultimoAnio);
    expect(s.proj5).toBeGreaterThan(0);
  });
});
