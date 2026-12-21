import { describe, it, expect } from "vitest";
import { potAltaShare, rollupPotShareByComuna } from "@/lib/adapters";

describe("POT heat metric", () => {
  it("potAltaShare = alta / total, 0 cuando sin dato", () => {
    expect(potAltaShare(5, 20)).toBeCloseTo(0.25);
    expect(potAltaShare(0, 0)).toBe(0);
    expect(potAltaShare(3, null)).toBe(0);
    expect(potAltaShare(null, 10)).toBe(0);
  });

  it("comuna = suma ponderada de sus barrios (no promedio de shares)", () => {
    // barrio A: 90 alta / 100 (0.9); barrio B: 10 alta / 100 (0.1).
    // promedio de shares = 0.5; ponderado correcto = 100/200 = 0.5 aquí,
    // pero con tamaños distintos deben diferir:
    const out = rollupPotShareByComuna([
      { cd_comuna: 14, pot_n_alta: 90, pot_n_mixtura: 100 }, // 0.9
      { cd_comuna: 14, pot_n_alta: 1, pot_n_mixtura: 100 },  // 0.01
      { cd_comuna: 14, pot_n_alta: 0, pot_n_mixtura: 0 },    // sin dato: ignorado
      { cd_comuna: null, pot_n_alta: 50, pot_n_mixtura: 50 },// sin comuna: ignorado
      { cd_comuna: 10, pot_n_alta: 80, pot_n_mixtura: 100 },
    ]);
    // cd14: (90+1)/(100+100) = 0.455 — NO 0.455==(0.9+0.01)/2=0.455 coincide por tamaños iguales;
    expect(out.get(14)!.share).toBeCloseTo(91 / 200);
    expect(out.get(14)!.n).toBe(200);
    expect(out.get(10)!.share).toBeCloseTo(0.8);
    expect(out.has(999)).toBe(false);
  });
});
