import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const apiFetch = vi.fn();
vi.mock("@/lib/apiClient", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
import { Tour3DFotos } from "@/components/Tour3DFotos";
import type { FloorPlan } from "@/lib/floorplan";

const plan = { v: 2, W: 8, H: 4, ext: 0, levels: [{ n: "Piso 1", rooms: [
  { t: "social", n: "Sala", x: 0, y: 0, w: 4, h: 4 }, { t: "alc", n: "Alcoba", x: 4, y: 0, w: 4, h: 4 }] }] } as unknown as FloorPlan;
type Srv = { habilitado: boolean; fotos: string[]; rooms: Record<string, { foto?: string }>; version: string; plan_listo: boolean; max_espacios: number; clips_restantes: number };
let srv: Srv;
let qc: QueryClient;
const puts = () => apiFetch.mock.calls.filter((c) => c[1]?.method === "PUT").map((c) => JSON.parse(c[1].body));
const mount = () => { qc = new QueryClient({ defaultOptions: { queries: { retry: false } } }); return render(<QueryClientProvider client={qc}><Tour3DFotos listingId="L" plan={plan} /></QueryClientProvider>); };
const elegir = async (i: number, foto: number) => {
  fireEvent.click((await screen.findAllByText(/Elegir foto|Cambiar/))[i]);
  fireEvent.click(screen.getAllByLabelText("Usar esta foto")[foto]);
};

beforeEach(() => {
  srv = { habilitado: true, fotos: ["a.jpg", "b.jpg"], rooms: { alcoba: { foto: "a.jpg" } }, version: "v1", plan_listo: true, max_espacios: 16, clips_restantes: 20 };
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (_u: string, o?: { method?: string }) => (o?.method === "PUT" ? { version: "v9" } : structuredClone(srv)));
});
afterEach(cleanup);

describe("Tour3DFotos: guardar sin pisar a otra pestaña", () => {
  it("un refresco con cambios ajenos no adelanta la versión del borrador y avisa del choque", async () => {
    mount();
    await elegir(0, 1);                                         // borrador: sala = b.jpg
    srv = { ...srv, rooms: { alcoba: { foto: "b.jpg" } }, version: "v2" };   // otra pestaña guardó
    await qc.invalidateQueries({ queryKey: ["realtor", "tour3d"] });
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect((screen.getByText("Guardar fotos de la vista 3D") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Guardar mis cambios encima"));          // decisión explícita: ahí sí usa v2
    await waitFor(() => expect(puts()).toEqual([{ rooms: { sala: "b.jpg", alcoba: "a.jpg" }, version: "v2" }]));
  });

  it("un 412 conserva el borrador y no deja resolver hasta tener lo último guardado", async () => {
    mount();
    await elegir(0, 1);
    let soltar: () => void = () => {};
    const espera = new Promise<void>((r) => { soltar = r; });
    apiFetch.mockImplementation(async (_u: string, o?: { method?: string }) => {
      if (o?.method === "PUT") throw Object.assign(new Error("cambió"), { status: 412 });
      await espera;                                                           // la respuesta nueva tarda
      return { ...structuredClone(srv), rooms: { alcoba: { foto: "b.jpg" } }, version: "v2" };
    });
    fireEvent.click(screen.getByText("Guardar fotos de la vista 3D"));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(puts()[0].version).toBe("v1");
    expect((screen.getByText("Ver lo que se guardó") as HTMLButtonElement).disabled).toBe(true);
    soltar();
    await waitFor(() => expect((screen.getByText("Ver lo que se guardó") as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByText("Ver lo que se guardó"));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(screen.getAllByText("Sin foto").length).toBe(1);                   // la sala (mi borrador) se soltó
    expect(document.querySelector('img[src="b.jpg"]')).toBeTruthy();          // y la alcoba muestra lo de la otra pestaña
  });

  it("un rechazo de negocio (plano oculto) muestra su motivo, no un choque entre pestañas", async () => {
    mount();
    await elegir(0, 1);
    apiFetch.mockImplementation(async (_u: string, o?: { method?: string }) => {
      if (o?.method === "PUT") throw Object.assign(new Error("El plano de este inmueble está oculto"), { status: 409 });
      return structuredClone(srv);
    });
    fireEvent.click(screen.getByText("Guardar fotos de la vista 3D"));
    expect(await screen.findByText("El plano de este inmueble está oculto")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("no borra lo que su plano no conoce, ni inventa cambios por el orden", async () => {
    srv.rooms = { "terraza-nueva": { foto: "b.jpg" }, alcoba: { foto: "a.jpg" } };   // otro orden y un espacio que este plano no tiene
    mount();
    await screen.findByText("1 de 16 espacios con foto");
    expect((screen.getByText("Guardar fotos de la vista 3D") as HTMLButtonElement).disabled).toBe(true);
    await elegir(0, 1);
    fireEvent.click(screen.getByText("Guardar fotos de la vista 3D"));
    await waitFor(() => expect(puts()).toEqual([{ rooms: { "terraza-nueva": "b.jpg", sala: "b.jpg", alcoba: "a.jpg" }, version: "v1" }]));
  });

  it("con el plano oculto solo deja quitar; en el tope no deja agregar", async () => {
    srv.plan_listo = false;
    mount();
    expect(await screen.findByText(/El plano de este inmueble está oculto/)).toBeTruthy();
    expect((screen.getByText("Elegir foto") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByText("Cambiar"));
    expect(screen.queryAllByLabelText("Usar esta foto").length).toBe(0);
    fireEvent.click(screen.getByText("Quitar"));
    fireEvent.click(screen.getByText("Guardar fotos de la vista 3D"));
    await waitFor(() => expect(puts()).toEqual([{ rooms: {}, version: "v1" }]));
    cleanup();
    srv = { ...srv, plan_listo: true, max_espacios: 1 };
    mount();
    expect(await screen.findByText("1 de 1 espacios con foto")).toBeTruthy();
    expect((screen.getByText("Elegir foto") as HTMLButtonElement).disabled).toBe(true);
  });
});
