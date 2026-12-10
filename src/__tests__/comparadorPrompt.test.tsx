import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/components/LockedField", () => ({ useIsAgente: () => true }));

import { ComparadorBadge } from "@/components/ComparadorBadge";
import { useComparadorStore } from "@/hooks/useComparadorStore";
import { auth } from "@/lib/auth";
import type { ApiListing } from "@/lib/adapters";

let store: ReturnType<typeof useComparadorStore>;
function Harness() {
  store = useComparadorStore();
  return <ComparadorBadge />;
}

/** Entra con la cuenta, vacía la bandeja y agrega 2 inmuebles uno a uno. */
function seleccionarDos(email: string) {
  cleanup();
  auth.set({ name: "Test", email });
  render(<Harness />);
  act(() => store.clearAll());
  act(() => store.addListing({ id: 1 } as ApiListing));
  act(() => store.addListing({ id: 2 } as ApiListing));
}
const modal = () => screen.queryByText("¿Qué quieres hacer?");

describe("comparador: «No volver a mostrar» en ¿comparar o agregar más?", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("comparador_explicado", "1");
  });
  afterEach(cleanup);

  it("sin marcar la casilla, vuelve a salir", () => {
    seleccionarDos("a@test.co");
    fireEvent.click(screen.getByText(/Agregar más/));
    expect(modal()).toBeNull();
    seleccionarDos("a@test.co");
    expect(modal()).not.toBeNull();
  });

  it.each([/Agregar más/, /Comparar ahora/])("marcada + %s: se oculta solo para esa cuenta", (boton) => {
    seleccionarDos("a@test.co");
    fireEvent.click(screen.getByLabelText("No volver a mostrar"));
    fireEvent.click(screen.getByText(boton));
    seleccionarDos("a@test.co");
    expect(modal()).toBeNull();
    seleccionarDos("b@test.co");
    expect(modal()).not.toBeNull();
    seleccionarDos("A@test.co");
    expect(modal()).toBeNull();
  });
});
