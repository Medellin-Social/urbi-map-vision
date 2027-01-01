import { describe, expect, it } from "vitest";
import { abiertoAhora, calendario, distancia, metros, urlReel } from "@/lib/descubre";
import { reporteDueno } from "@/routes/realtor/-ResultadosCharts";

const yo = { lat: 6.2447, lon: -75.5895 };
describe("cerca de mí", () => {
  it("mide en metros y kilómetros", () => {
    expect(metros(yo, yo)).toBe(0);
    expect(distancia(yo, { lat: 6.2474, lon: -75.5895, ubicacion_aprox: false }, "es")).toBe("300 m");
    expect(distancia(yo, { lat: 6.2627, lon: -75.5895, ubicacion_aprox: false }, "es")).toBe("2 km");
  });
  it("no inventa distancia con un punto aproximado o sin punto", () => {
    expect(distancia(yo, { lat: 6.2474, lon: -75.5895, ubicacion_aprox: true }, "es")).toBeNull();
    expect(distancia(yo, { lat: null, lon: null, ubicacion_aprox: false }, "es")).toBeNull();
    expect(distancia(null, { lat: 6.2, lon: -75.5, ubicacion_aprox: false }, "es")).toBeNull();
  });
});
describe("abierto ahora, en hora de Medellín", () => {
  const h = { periods: [{ open: { day: 2, hour: 8, minute: 0 }, close: { day: 2, hour: 18, minute: 0 } }, { open: { day: 6, hour: 20, minute: 0 }, close: { day: 0, hour: 2, minute: 0 } }] };
  it("martes a las 10 y a las 19", () => {
    expect(abiertoAhora(h, new Date("2026-12-29T15:00:00Z"))).toBe(true);
    expect(abiertoAhora(h, new Date("2026-12-30T00:00:00Z"))).toBe(false);
  });
  it("la noche del sábado sigue el domingo", () => {
    expect(abiertoAhora(h, new Date("2026-12-27T06:00:00Z"))).toBe(true);
    expect(abiertoAhora(h, new Date("2026-12-27T08:00:00Z"))).toBe(false);
  });
  it("sin horario no afirma nada", () => expect(abiertoAhora(null)).toBeNull());
});
describe("calendario", () => {
  const c = calendario([{ id: "a", titulo: "Cena, con; amigos", dia: "2026-12-31", hora: "19:30" }, { id: "b", titulo: "Paseo", dia: "2026-12-31" }]);
  it("con hora usa Bogotá y sin hora es todo el día", () => {
    expect(c).toContain("DTSTART;TZID=America/Bogota:20261231T193000");
    expect(c).toContain("DTEND;VALUE=DATE:20270101");
    expect(c).toContain("SUMMARY:Cena\\, con\\; amigos");
  });
});
it("los reels arrancan en silencio", () => {
  expect(urlReel({ plataforma: "tiktok", video_id: "123" })).toMatch(/autoplay=1&muted=1/);
  expect(urlReel({ plataforma: "youtube", video_id: "abc" })).toMatch(/autoplay=1&mute=1/);
  expect(urlReel({ plataforma: "instagram", video_id: "a/b" })).toBe("https://www.instagram.com/reel/a%2Fb/embed/");
});
it("el reporte al dueño usa singular y plural", () => {
  const r = reporteDueno({ id: "1", titulo: "Apto", vistas_30d: 1, favoritos: 2, visitas_30d: 0, dias_publicado: 20 } as Parameters<typeof reporteDueno>[0]);
  expect(r).toContain("1 vista del detalle");
  expect(r).toContain("2 personas lo tienen guardado en total");
  expect(r).toContain("Se está viendo poco");
  const en = reporteDueno({ id: "1", titulo: "Apto", vistas_30d: 1, favoritos: 2, visitas_30d: 0, dias_publicado: 20 } as Parameters<typeof reporteDueno>[0], "en");
  expect(en).toContain("1 listing view");
  expect(en).not.toMatch(/días|vista/);
});
