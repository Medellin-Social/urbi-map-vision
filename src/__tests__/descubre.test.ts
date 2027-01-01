import { describe, expect, it } from "vitest";
import { enlaceWhatsapp, esDeConsumo, hoyBogota, porDia, rango, sumarDias } from "@/lib/descubre";

describe("fechas de Descubre", () => {
  it("hoy es el día de Medellín, no el UTC", () => expect(hoyBogota(new Date("2026-12-29T03:00:00Z"))).toBe("2026-12-28"));
  it("suma días cruzando el año", () => expect(sumarDias("2026-12-28", 14)).toBe("2027-01-11"));
  it("residente o sin viaje: los próximos 14 días", () => {
    expect(rango("residente", "2027-02-01", "2027-02-05", "2026-12-28")).toEqual({ desde: "2026-12-28", hasta: "2027-01-11" });
    expect(rango("visita", null, null, "2026-12-28").desde).toBe("2026-12-28");
  });
  it("viaje futuro, en curso, sin regreso y ya terminado", () => {
    expect(rango("visita", "2027-02-01", "2027-02-05", "2026-12-28")).toEqual({ desde: "2027-02-01", hasta: "2027-02-05" });
    expect(rango("visita", "2026-12-20", "2026-12-30", "2026-12-28")).toEqual({ desde: "2026-12-28", hasta: "2026-12-30" });
    expect(rango("visita", "2027-02-01", null, "2026-12-28").hasta).toBe("2027-02-08");
    expect(rango("visita", "2026-11-01", "2026-11-05", "2026-12-28").desde).toBe("2026-12-28");
  });
  it("agrupa por día en orden y recorta lo que pasa del rango", () => {
    const e = (fecha_inicio: string) => ({ fecha_inicio });
    expect(porDia([e("2027-01-02T20:00:00"), e("2027-01-01T10:00:00"), e("2027-01-01T08:00:00"), e("2027-01-03T00:00:00")], "2027-01-02").map(([d, l]) => [d, l.length]))
      .toEqual([["2027-01-01", 2], ["2027-01-02", 1]]);
  });
});

describe("negocios de Descubre", () => {
  it("un café es de consumo; un plomero va al directorio", () => { expect(esDeConsumo("cafes")).toBe(true); expect(esDeConsumo("plomeria")).toBe(false); expect(esDeConsumo(null)).toBe(false); });
  it("WhatsApp: agrega 57 solo a números locales", () => {
    expect(enlaceWhatsapp({ whatsapp: "310 555 0000" })).toMatch(/^https:\/\/wa\.me\/573105550000\?text=/);
    expect(enlaceWhatsapp({ whatsapp: "+1 305 555 0000" })).toMatch(/^https:\/\/wa\.me\/13055550000\?text=/);
    expect(enlaceWhatsapp({ whatsapp: null })).toBeNull();
  });
});
