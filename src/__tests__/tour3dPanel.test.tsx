import { describe, it, expect, afterEach, vi, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const apiFetch = vi.fn();
vi.mock("@/lib/apiClient", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { Tour3DPanel, type Tour3DEstado } from "@/components/Tour3DPanel";

const base: Tour3DEstado = {
  habilitado: true, incluidas: 3, usadas: 1, disponibles: 2, precio_extra_usd: 25, modo_pago: "ghl_stripe",
  listings: [
    { id: "a", titulo: "Apto Provenza", plan_listo: true, tour3d: "incluido", activa: true, oferta: null, con_foto: 0, con_video: 0 },
    { id: "b", titulo: "Casa Laureles", plan_listo: true, tour3d: null, activa: false, oferta: "incluida", con_foto: 0, con_video: 0 },
    { id: "c", titulo: "Lote sin plano", plan_listo: false, tour3d: null, activa: false, oferta: null, con_foto: 0, con_video: 0 },
  ],
};
let estado: Tour3DEstado;
const calls = () => apiFetch.mock.calls.map((c) => [String(c[0]).split("/tour3d/")[1], c[1]?.body && JSON.parse(c[1].body)]);
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><Tour3DPanel /></QueryClientProvider>);

beforeEach(() => {
  estado = structuredClone(base);
  apiFetch.mockReset();
  apiFetch.mockImplementation(async (url: string) => (url.endsWith("/estado") ? estado : url.endsWith("/checkout") ? { modo: "ghl_stripe", checkout_url: "" } : {}));
});
afterEach(cleanup);

describe("Tour3DPanel: 3 vistas incluidas, una por una; la adicional se paga", () => {
  it("no se muestra a quien no tiene patrocinio de comuna", async () => {
    estado.habilitado = false;
    const { container } = mount();
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());
    expect(container.querySelector("[data-testid=tour3d-panel]")).toBeNull();
  });

  it("muestra el cupo y pide confirmar antes de gastar una incluida", async () => {
    mount();
    expect((await screen.findByTestId("tour3d-cupo")).textContent).toBe("2 de 3 disponibles");
    expect(screen.getByText("Primero dibuja, confirma y muestra el plano en Editar.")).toBeTruthy();
    fireEvent.click(screen.getByText("Usar una vista incluida"));
    expect(calls().some(([p]) => p === "activar")).toBe(false);          // un toque no gasta
    fireEvent.click(screen.getByText("Confirmar: usa 1 vista incluida"));
    await waitFor(() => expect(calls()).toContainEqual(["activar", { listing_id: "b" }]));
  });

  it("sin cupo ofrece la adicional con su precio, no la incluida", async () => {
    estado.usadas = 3; estado.disponibles = 0; estado.listings[1].oferta = "extra";
    mount();
    fireEvent.click(await screen.findByText("Agregar vista 3D · US$25"));
    await waitFor(() => expect(calls()).toContainEqual(["checkout", { listing_id: "b" }]));
    expect(screen.queryByText("Usar una vista incluida")).toBeNull();
  });

  it("sin pasarela configurada no ofrece comprar", async () => {
    estado.usadas = 3; estado.disponibles = 0; estado.modo_pago = "no_disponible"; estado.listings[1].oferta = "extra";
    mount();
    expect(await screen.findByText(/escríbenos para activarla/)).toBeTruthy();
    expect(screen.queryByText(/Agregar vista 3D/)).toBeNull();
  });

  it("la vista activa dice dónde elegir las fotos, o cuántas lleva", async () => {
    estado.listings.push({ id: "d", titulo: "Apto Poblado", plan_listo: true, tour3d: "extra", activa: true, oferta: null, con_foto: 4, con_video: 2 });
    mount();
    expect(await screen.findByText("Falta elegir la foto de cada espacio: Editar → Vista 3D.")).toBeTruthy();
    expect(screen.getByText("4 espacios con foto · 2 con video")).toBeTruthy();
  });
});
