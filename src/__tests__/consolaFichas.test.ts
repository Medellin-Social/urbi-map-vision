// Consola: los helpers con los que el equipo lee a quién va a aprobar o rechazar.
// Lo que importa: el contacto sirve para llamar de verdad y la lista «qué verificar» avisa lo que falta.
import { describe, expect, it } from "vitest";
import {
  hace, waUrl, telUrl, pasosAgente, verificarAgente, type Agente,
} from "@/routes/consola/-fichas";

const HORA = 3_600_000;
const DIA = 24 * HORA;
const AHORA = Date.parse("2026-12-25T12:00:00Z");
const antes = (ms: number) => new Date(AHORA - ms).toISOString();

describe("hace", () => {
  it("dice cuánto lleva esperando, en palabras", () => {
    expect(hace(antes(10 * 60_000), AHORA)).toBe("hace minutos");
    expect(hace(antes(5 * HORA), AHORA)).toBe("hace 5 h");
    expect(hace(antes(DIA + HORA), AHORA)).toBe("ayer");
    expect(hace(antes(6 * DIA), AHORA)).toBe("hace 6 días");
    expect(hace(antes(21 * DIA), AHORA)).toBe("hace 3 semanas");
    expect(hace(antes(90 * DIA), AHORA)).toBe("hace 3 meses");
    expect(hace(antes(800 * DIA), AHORA)).toBe("hace 2 años");
  });
  it("sin fecha o con fecha rota no inventa nada", () => {
    expect(hace(null, AHORA)).toBe("");
    expect(hace(undefined, AHORA)).toBe("");
    expect(hace("no es fecha", AHORA)).toBe("");
  });
  it("una fecha futura no sale negativa", () => {
    expect(hace(new Date(AHORA + DIA).toISOString(), AHORA)).toBe("hace minutos");
  });
});

describe("waUrl / telUrl", () => {
  it("un celular colombiano de 10 dígitos se abre en WhatsApp con +57", () => {
    expect(waUrl("300 111 2233")).toBe("https://wa.me/573001112233");
    expect(waUrl("(300) 111-2233")).toBe("https://wa.me/573001112233");
  });
  it("respeta un número que ya trae el indicativo", () => {
    expect(waUrl("+57 300 111 2233")).toBe("https://wa.me/573001112233");
    expect(waUrl("+1 305 555 0100")).toBe("https://wa.me/13055550100");
  });
  it("un fijo o un dato incompleto no genera un enlace falso de WhatsApp", () => {
    expect(waUrl("604 444 5555")).toBeNull();
    expect(waUrl("123")).toBeNull();
    expect(waUrl("")).toBeNull();
    expect(waUrl(null)).toBeNull();
  });
  it("telUrl conserva el + y descarta el ruido", () => {
    expect(telUrl("+57 300-111-2233")).toBe("tel:+573001112233");
    expect(telUrl("604 444 5555")).toBe("tel:6044445555");
    expect(telUrl("12")).toBeNull();
    expect(telUrl(undefined)).toBeNull();
  });
});

const base: Agente = {
  id: "a1", email: "ana@example.com", nombre: "Ana", telefono: "3001112233", estado: "pendiente",
  usuario_id: 7, created_at: antes(2 * DIA), tiene_cuenta: true, correo_verificado: false,
  licencias: ["RNA 123"], zonas_servicio: [], idiomas: [], especialidades: [],
} as unknown as Agente;

describe("pasosAgente — el recorrido", () => {
  it("cuenta la historia: solicitud, cuenta, correo, ingreso y estado actual", () => {
    const pasos = pasosAgente(base);
    expect(pasos[0]).toMatchObject({ ok: true, titulo: "Envió su solicitud de agente" });
    const titulos = pasos.map((p) => p.titulo);
    expect(titulos).toContain("Tiene cuenta");
    expect(titulos).toContain("Correo sin confirmar");
    expect(titulos).toContain("Nunca ha vuelto a entrar");
    expect(titulos).toContain("Esperando tu decisión");
  });
  it("un correo sin confirmar no es una falta: hoy el registro no lo exige", () => {
    const paso = pasosAgente(base).find((p) => p.titulo === "Correo sin confirmar")!;
    expect(paso.ok).toBeNull();
  });
  it("un perfil importado sin cuenta lo dice y no inventa ingreso", () => {
    const pasos = pasosAgente({ ...base, tiene_cuenta: false });
    expect(pasos.some((p) => p.titulo === "Sin cuenta" && p.ok === false)).toBe(true);
    expect(pasos.some((p) => p.titulo === "Tiene cuenta")).toBe(false);
  });
  it("un rechazo muestra el motivo que se dio", () => {
    const pasos = pasosAgente({ ...base, estado: "rechazado", motivo_estado: "Licencia vencida" });
    expect(pasos.find((p) => p.titulo === "Rechazado")?.detalle).toBe("Licencia vencida");
  });
});

describe("verificarAgente — qué comprobar antes de aprobar", () => {
  it("con todo declarado pide llamar y comprobar la licencia, sin avisos", () => {
    const l = verificarAgente(base);
    expect(l.some((x) => /Llámalo/.test(x.texto))).toBe(true);
    expect(l.some((x) => /licencia/i.test(x.texto))).toBe(true);
    expect(l.some((x) => x.aviso)).toBe(false);
  });
  it("sin teléfono ni licencias avisa, para no aprobar a ciegas", () => {
    const l = verificarAgente({ ...base, telefono: "", licencias: [] });
    expect(l.filter((x) => x.aviso)).toHaveLength(2);
  });
  it("menciona la agencia y si aún no está verificada", () => {
    const l = verificarAgente({ ...base, agencia_nombre: "Casa Viva", agencia_verificada: false });
    expect(l.some((x) => x.texto.includes("Casa Viva") && x.texto.includes("no está verificada"))).toBe(true);
  });
  it("un perfil importado sin cuenta no se puede aprobar", () => {
    const l = verificarAgente({ ...base, tiene_cuenta: false });
    expect(l.some((x) => x.aviso && /sin cuenta/.test(x.texto))).toBe(true);
  });
});

describe("reclamos de inmuebles — la consola usa el flujo que enruta al dueño", () => {
  // /agent-program/admin/reclamos consultaba columnas que no existen (500 en producción) y no enrutaba el lead.
  it("lista y resuelve por /admin/reclamos, no por /agent-program", async () => {
    const { API_ENDPOINTS } = await import("@/config/api");
    expect(API_ENDPOINTS.adminReclamos("pendiente")).toMatch(/\/admin\/reclamos\?estado=pendiente$/);
    expect(API_ENDPOINTS.adminReclamoResolver("abc")).toMatch(/\/admin\/reclamos\/abc\/resolver$/);
    expect(API_ENDPOINTS.adminReclamos("pendiente")).not.toContain("agent-program");
    expect(API_ENDPOINTS.adminReclamoResolver("abc")).not.toContain("agent-program");
  });
});
