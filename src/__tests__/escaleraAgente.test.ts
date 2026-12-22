import { describe, expect, it } from "vitest";
import { calcularEscalera, type PasoId } from "@/lib/escaleraAgente";
import { rutaInterna } from "@/lib/rutaInterna";
import type { UpsellInfo } from "@/components/agentes/RealtorUpsell";
import type { MiEstado } from "@/lib/agentProgram";

const ag = (o: object = {}): UpsellInfo => ({ tipo: "agente", estado: { estado: "activo", cert_cuota_pagada_at: null, certificado: false, certificacion: null, preferente: [], ...o } as unknown as MiEstado });
const paso = (e: ReturnType<typeof calcularEscalera>, id: PasoId) => e!.pasos.find((p) => p.id === id)!;
const PAGO = "2026-12-20T00:00:00Z";

describe("calcularEscalera", () => {
  it("visitante: todo abierto y se le ofrece el registro de agente", () => {
    const e = calcularEscalera(false, null, null)!;
    expect(e.siguiente).toBe("agente");
    expect(e.pasos.every((p) => p.estado === "abierto")).toBe(true);
  });
  it("destacar sin ser agente pasa por el registro y vuelve a sus inmuebles", () => {
    const u = new URL(paso(calcularEscalera(true, { tipo: "no-agente" }, null), "destacado").href, "https://x.co");
    expect(u.pathname).toBe("/agentes/registro");
    expect(rutaInterna(u.searchParams.get("volver"))).toBe("/realtor/dashboard?section=listings");
  });
  it("miembro que no es agente: paso 1 hecho", () => {
    const e = calcularEscalera(true, { tipo: "no-agente" }, null);
    expect(paso(e, "miembro").estado).toBe("hecho");
    expect(e!.siguiente).toBe("agente");
  });
  it("cuenta ilegible: no se vende nada", () => expect(calcularEscalera(true, { tipo: "oculto" }, null)).toBeNull());
  it("agente nuevo → certificación, directo al pago", () => {
    const e = calcularEscalera(true, ag(), { destacados: 0, publicados: 2 });
    expect(e!.siguiente).toBe("certificado");
    expect(paso(e, "certificado").href).toContain("pagar=1");
  });
  it("certificación pagada sin terminar: se continúa y no se cobra otra vez", () => {
    const e = calcularEscalera(true, ag({ cert_cuota_pagada_at: PAGO }), null);
    expect(e!.siguiente).toBe("certificado");
    expect(paso(e, "certificado")).toMatchObject({ estado: "curso", href: "/agentes/certificacion" });
  });
  it("certificación en revisión → el siguiente es destacar", () => {
    const e = calcularEscalera(true, ag({ cert_cuota_pagada_at: PAGO, certificacion: { examen_estado: "enviado", revision_estado: "pendiente" } }), { destacados: 0, publicados: 1 });
    expect(e!.siguiente).toBe("destacado");
    expect(paso(e, "certificado").estado).toBe("revision");
  });
  it("sin inmuebles publicados: destacar lleva a publicar", () => {
    const e = calcularEscalera(true, ag({ certificado: true }), { destacados: 0, publicados: 0 });
    expect(e!.siguiente).toBe("destacado");
    expect(paso(e, "destacado").href).toBe("/publicar");
  });
  it("barrio y comuna se marcan por separado; con todo, no queda siguiente", () => {
    const z = (n: string) => ({ zona_nivel: n, zona_codigo: "1", fecha_fin: null });
    const r = { destacados: 1, publicados: 1 };
    expect(calcularEscalera(true, ag({ certificado: true, preferente: [z("barrio")] }), r)!.siguiente).toBe("comuna");
    expect(calcularEscalera(true, ag({ certificado: true, preferente: [z("barrio"), z("comuna")] }), r)!.siguiente).toBeNull();
  });
  it("cuenta pendiente: no se le vende hasta activarse", () => {
    const e = calcularEscalera(true, ag({ estado: "pendiente" }), null);
    expect(e!.siguiente).toBeNull();
    expect(paso(e, "barrio").estado).toBe("espera");
  });
});
