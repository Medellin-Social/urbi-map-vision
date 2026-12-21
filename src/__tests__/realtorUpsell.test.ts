import { describe, expect, it } from "vitest";
import { clasificarEstado, etapaUpsell, type UpsellInfo } from "@/components/agentes/RealtorUpsell";
import type { MiEstado } from "@/lib/agentProgram";

const base = { estado: "activo", cert_cuota_pagada_at: null, certificado: false, preferente: [] } as unknown as MiEstado;
const ag = (over: Partial<MiEstado> = {}): UpsellInfo => ({ tipo: "agente", estado: { ...base, ...over } as MiEstado });
const NO: UpsellInfo = { tipo: "no-agente" };
const OCULTO: UpsellInfo = { tipo: "oculto" };

describe("etapaUpsell: qué se le vende a quién", () => {
  it("visitante: solo en páginas públicas", () => {
    expect(etapaUpsell(false, null, true)).toBe("visitante");
    expect(etapaUpsell(false, null, false)).toBeNull();
  });
  it("usuario logueado que no es agente: igual que visitante", () => {
    expect(etapaUpsell(true, NO, true)).toBe("visitante");
    expect(etapaUpsell(true, NO, false)).toBeNull();
  });
  it("estado desconocido o cuenta deshabilitada: nunca se vende", () => {
    expect(etapaUpsell(true, OCULTO, true)).toBeNull();
    expect(etapaUpsell(true, undefined, true)).toBeNull();
  });
  it("agente sin certificación pagada → certificación", () => {
    expect(etapaUpsell(true, ag(), false)).toBe("certificacion");
  });
  it("agente pendiente de activación → nada (aún no puede pagar)", () => {
    expect(etapaUpsell(true, ag({ estado: "pendiente" }), true)).toBeNull();
  });
  it("agente que ya pagó la certificación y no tiene zona → zona", () => {
    expect(etapaUpsell(true, ag({ cert_cuota_pagada_at: "2026-12-15T00:00:00Z" }), false)).toBe("zona");
    expect(etapaUpsell(true, ag({ certificado: true }), false)).toBe("zona");
  });
  it("agente con certificación y zona → nada", () => {
    expect(etapaUpsell(true, ag({ certificado: true, preferente: [{ zona_nivel: "barrio", zona_codigo: "x", fecha_fin: null }] }), true)).toBeNull();
  });
  it("agente rechazado o inactivo → nada", () => {
    expect(etapaUpsell(true, ag({ estado: "rechazado" }), true)).toBeNull();
    expect(etapaUpsell(true, ag({ estado: "inactivo" }), true)).toBeNull();
  });
});

describe("clasificarEstado: respuesta de /agent-program/mi-estado", () => {
  it("200 → agente", () => { expect(clasificarEstado(200, base).tipo).toBe("agente"); });
  it("403 'No eres agente' y 401 → no-agente", () => {
    expect(clasificarEstado(403, { detail: "No eres agente" }).tipo).toBe("no-agente");
    expect(clasificarEstado(401, null).tipo).toBe("no-agente");
  });
  it("cuenta deshabilitada, 500 o sin cuerpo → oculto", () => {
    expect(clasificarEstado(403, { detail: "Tu cuenta de agente no está habilitada" }).tipo).toBe("oculto");
    expect(clasificarEstado(500, null).tipo).toBe("oculto");
    expect(clasificarEstado(200, null).tipo).toBe("oculto");
  });
});
