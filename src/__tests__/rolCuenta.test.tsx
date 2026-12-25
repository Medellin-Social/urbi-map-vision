// Qué botones ve cada cuenta: visitante, cuenta que no es agente, agente. Una sola regla para todo el sitio.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ctasAgente, rolDeCuenta } from "@/lib/rolCuenta";
import { useRolCuenta } from "@/hooks/useRolCuenta";
import type { UpsellInfo } from "@/components/agentes/RealtorUpsell";
import type { MiEstado } from "@/lib/agentProgram";

const t = (es: string) => es;
const estado = (o: object = {}): MiEstado =>
  ({ estado: "activo", cert_cuota_pagada_at: null, certificado: false, certificacion: null, preferente: [], ...o }) as unknown as MiEstado;
const agente = (o: object = {}): UpsellInfo => ({ tipo: "agente", estado: estado(o) });
const textos = (info: UpsellInfo | null | undefined, logueado = true) => ctasAgente(rolDeCuenta(logueado, info), t).map((c) => c.texto);
const ZONA = (n: "barrio" | "comuna") => ({ zona_nivel: n, zona_codigo: "1", fecha_fin: null });

describe("rolDeCuenta — registro y suscripción", () => {
  it("visitante: se le invita a suscribirse y a ser agente", () => {
    const r = rolDeCuenta(false, null);
    expect(r.verSuscripcion).toBe(true);
    expect(r.verRegistroAgente).toBe(true);
    expect(r.esAgente).toBe(false);
    expect(ctasAgente(r, t)).toEqual([]);
  });
  it("cuenta que no es agente: ya está suscrita, pero sí ve «ser agente»", () => {
    const r = rolDeCuenta(true, { tipo: "no-agente" });
    expect(r.verSuscripcion).toBe(false);
    expect(r.verRegistroAgente).toBe(true);
    expect(ctasAgente(r, t)).toEqual([]);
  });
  it("agente: ni «suscríbete» ni «ser agente»", () => {
    const r = rolDeCuenta(true, agente());
    expect(r.verSuscripcion).toBe(false);
    expect(r.verRegistroAgente).toBe(false);
    expect(r.esAgente).toBe(true);
  });
  it("con sesión pero sin saber aún si es agente (o con la cuenta ilegible): no se le ofrece registrarse", () => {
    for (const info of [undefined, null, { tipo: "oculto" } as UpsellInfo]) {
      const r = rolDeCuenta(true, info);
      expect(r.verSuscripcion).toBe(false);
      expect(r.verRegistroAgente).toBe(false);
      expect(ctasAgente(r, t)).toEqual([]);
    }
  });
});

describe("ctasAgente — lo que un agente aún puede comprar", () => {
  it("agente activo sin nada: certificarse (directo al pago) y ser preferente", () => {
    const r = rolDeCuenta(true, agente());
    expect(ctasAgente(r, t).map((c) => c.id)).toEqual(["certificado", "preferente"]);
    expect(textos(agente())).toEqual(["Certificarme", "Ser agente preferente"]);
    expect(r.hrefCertificacion).toBe("/agentes/certificacion?pagar=1");
    expect(r.hrefPreferente).toBe("/planes/featured-realtor#zona");
  });
  it("ya certificado: solo le queda ser preferente", () => {
    expect(textos(agente({ certificado: true }))).toEqual(["Ser agente preferente"]);
  });
  it("con barrio pero sin comuna sigue pudiendo ser preferente; con ambas ya no", () => {
    expect(textos(agente({ certificado: true, preferente: [ZONA("barrio")] }))).toEqual(["Ser agente preferente"]);
    expect(textos(agente({ certificado: true, preferente: [ZONA("barrio"), ZONA("comuna")] }))).toEqual([]);
  });
  it("inscripción pagada: continúa su certificación sin volver a pagar", () => {
    const r = rolDeCuenta(true, agente({ cert_cuota_pagada_at: "2026-12-20T00:00:00Z" }));
    expect(ctasAgente(r, t)[0]).toMatchObject({ texto: "Continuar mi certificación", href: "/agentes/certificacion" });
  });
  it("trayectoria y examen enviados: puede ver su certificación", () => {
    const certificacion = { examen_estado: "enviado", revision_estado: "enviado" };
    expect(textos(agente({ cert_cuota_pagada_at: "2026-12-20T00:00:00Z", certificacion }))[0]).toBe("Ver mi certificación");
  });
  it("agente pendiente: no se le vende nada todavía, solo su solicitud", () => {
    for (const e of ["pendiente", "rechazado", "inactivo"]) {
      const r = rolDeCuenta(true, agente({ estado: e }));
      expect(r.verCertificarme).toBe(false);
      expect(r.verPreferente).toBe(false);
      expect(ctasAgente(r, t)).toEqual([{ id: "solicitud", href: "/agentes/mi-programa", texto: "Mi solicitud de agente" }]);
    }
  });
});

describe("useRolCuenta — lee la sesión y el estado del agente", () => {
  const envolver = () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client: qc }, children);
  };
  const responder = (status: number, cuerpo: unknown) =>
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } })));

  beforeEach(() => localStorage.clear());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });

  it("sin sesión: visitante, sin consultar nada", () => {
    responder(200, {});
    const { result } = renderHook(() => useRolCuenta(), { wrapper: envolver() });
    expect(result.current.verSuscripcion).toBe(true);
    expect(result.current.verRegistroAgente).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sesión de una cuenta que no es agente (403 «No eres agente»): sin suscripción, con «ser agente»", async () => {
    localStorage.setItem("medellin-social.user", JSON.stringify({ id: 5, email: "ana@example.com" }));
    responder(403, { detail: "No eres agente" });
    const { result } = renderHook(() => useRolCuenta(), { wrapper: envolver() });
    await waitFor(() => expect(result.current.verRegistroAgente).toBe(true));
    expect(result.current.verSuscripcion).toBe(false);
    expect(result.current.esAgente).toBe(false);
  });
  it("sesión de un agente activo: sin «ser agente», con certificarse y preferente", async () => {
    localStorage.setItem("medellin-social.user", JSON.stringify({ id: 6, email: "luis@example.com" }));
    responder(200, estado());
    const { result } = renderHook(() => useRolCuenta(), { wrapper: envolver() });
    await waitFor(() => expect(result.current.esAgente).toBe(true));
    expect(result.current.verSuscripcion).toBe(false);
    expect(result.current.verRegistroAgente).toBe(false);
    expect(result.current.verCertificarme).toBe(true);
    expect(result.current.verPreferente).toBe(true);
  });
});
