import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

const BARRIOS = [
  { id: 236, nombre: "PROVENZA", municipio: "MEDELLIN", comuna: "EL POBLADO" },
  { id: 237, nombre: "LAS LOMAS", municipio: "MEDELLIN", comuna: "EL POBLADO" },
  { id: 51, nombre: "CARLOS E. RESTREPO", municipio: "MEDELLIN", comuna: "LAURELES ESTADIO" },
  { id: 900, nombre: "NIQUIA", municipio: "BELLO", comuna: "BELLO" },
  { id: 999, nombre: "PANAMA CENTRO", municipio: "PANAMA", comuna: "PANAMA" },
];
vi.mock("@/lib/apiClient", () => ({ apiFetch: vi.fn(async () => BARRIOS) }));

import { ComunaBarrioSelect } from "@/components/ComunaBarrioSelect";

const comunaLista = () => (screen.getByTestId("zona-comuna") as HTMLSelectElement).disabled === false;

let ultimo: number | null = null;
function Harness() {
  const [v, setV] = useState<number | null>(null);
  const [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  ultimo = v;
  return (
    <QueryClientProvider client={qc}>
      <ComunaBarrioSelect value={v} onChange={setV} labelStyle={{}} inputStyle={{}} />
    </QueryClientProvider>
  );
}

describe("ComunaBarrioSelect: primero la comuna, después el barrio", () => {
  afterEach(cleanup);

  it("no muestra la lista de barrios hasta elegir una comuna", async () => {
    render(<Harness />);
    await waitFor(() => expect(comunaLista()).toBe(true));
    expect(screen.queryByTestId("zona-barrio")).toBeNull();
  });

  it("al elegir la comuna aparece la lista de SUS barrios y se puede elegir uno", async () => {
    render(<Harness />);
    await waitFor(() => expect(comunaLista()).toBe(true));
    fireEvent.change(screen.getByTestId("zona-comuna"), { target: { value: "c:EL POBLADO" } });
    const barrio = await screen.findByTestId("zona-barrio");
    const nombres = Array.from(barrio.querySelectorAll("option")).map((o) => o.textContent);
    expect(nombres).toEqual(["Selecciona el barrio…", "Provenza", "Las Lomas"]);
    fireEvent.change(barrio, { target: { value: "236" } });
    expect(ultimo).toBe(236);
  });

  it("cambiar de comuna borra el barrio elegido", async () => {
    render(<Harness />);
    await waitFor(() => expect(comunaLista()).toBe(true));
    fireEvent.change(screen.getByTestId("zona-comuna"), { target: { value: "c:EL POBLADO" } });
    fireEvent.change(await screen.findByTestId("zona-barrio"), { target: { value: "237" } });
    expect(ultimo).toBe(237);
    fireEvent.change(screen.getByTestId("zona-comuna"), { target: { value: "c:LAURELES ESTADIO" } });
    expect(ultimo).toBeNull();
  });

  it("lista los municipios del Valle y deja fuera lo que no es del Valle (Panamá)", async () => {
    render(<Harness />);
    await waitFor(() => expect(comunaLista()).toBe(true));
    const opciones = Array.from(screen.getByTestId("zona-comuna").querySelectorAll("option")).map((o) => o.textContent);
    expect(opciones).toContain("Bello");
    expect(opciones).toContain("El Poblado");
    expect(opciones).not.toContain("Panama");
  });
});
