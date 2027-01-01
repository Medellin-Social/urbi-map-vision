import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ValidarCupon } from "@/components/perfil/ValidarCupon";

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/apiClient", () => ({ apiFetch }));

it("al escribir otro código desaparece el cupón anterior: no se canjea el de otro cliente", async () => {
  apiFetch.mockResolvedValue({ codigo: "AAAA2222", tipo: "2x1", descripcion: "Café", condiciones: null, tienda_id: 1, negocio: "X", vigente: true, validado_at: null });
  render(<QueryClientProvider client={new QueryClient()}><ValidarCupon inicial="AAAA2222" /></QueryClientProvider>);
  const usar = () => screen.queryByRole("button", { name: /marcar como usado|mark as used/i });
  await waitFor(() => expect(usar()).not.toBeNull());
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "BBBB3333" } });
  expect(usar()).toBeNull();
});
