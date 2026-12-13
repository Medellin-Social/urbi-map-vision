import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const apiFetch = vi.fn();
vi.mock("@/lib/apiClient", () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

import { ZonaProductos, textoRango, etiquetaMoneda, type ZonaProductosOut } from "@/components/planes/ZonaProductos";

const t = (es: string) => es;

const DATA: ZonaProductosOut = {
  patrocinio_exclusivo: {
    cupos_por_zona: { barrio: 1, comuna: 1 },
    precio_mensual: {
      barrio: { desde: 120000, hasta: 400000, moneda: "COP" },
      comuna: { desde: 600000, hasta: 2000000, moneda: "COP" },
    },
  },
  realtor_preferido: {
    cupos_por_zona: { barrio: 4, comuna: 8 },
    precio_mensual: {
      barrio: { desde: 500, hasta: 1500, moneda: "USD" },
      comuna: null,
    },
  },
};

function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ZonaProductos ctaExclusivo={{ href: "/realtor/dashboard?tab=zonas", label: "Comprar en mi panel" }} ctaPreferido={{ href: "/planes/featured-realtor#zona", label: "Ver cupos" }} />
    </QueryClientProvider>,
  );
}

describe("ZonaProductos: dos productos de zona, cada uno con su moneda", () => {
  afterEach(() => { cleanup(); apiFetch.mockReset(); });

  it("textoRango usa la moneda que manda el API y nunca inventa un número", () => {
    expect(textoRango({ desde: 500, hasta: 500, moneda: "USD" })).toBe("$500 USD");
    expect(textoRango({ desde: 500, hasta: 1500, moneda: "USD" })).toBe("$500 – $1.500 USD");
    expect(textoRango({ desde: 120000, hasta: 400000, moneda: "COP" })).toBe("$120.000 – $400.000 COP");
    expect(textoRango(null)).toBeNull();
    expect(textoRango({ desde: 0, hasta: 0, moneda: "USD" })).toBeNull();
  });

  it("etiqueta de moneda explícita por producto", () => {
    expect(etiquetaMoneda("COP", t)).toMatch(/pesos colombianos \(COP\)/);
    expect(etiquetaMoneda("USD", t)).toMatch(/dólares \(USD\)/);
    expect(etiquetaMoneda(null, t)).toBe("Precio a consultar");
  });

  it("muestra los dos productos separados, con su moneda, y 'Consúltanos' sin dato", async () => {
    apiFetch.mockResolvedValue(DATA);
    renderIt();
    const exclusivo = await screen.findByTestId("producto-exclusivo");
    const preferido = screen.getByTestId("producto-preferido");
    expect(within(exclusivo).getByText("Patrocinio exclusivo de zona")).toBeTruthy();
    expect(within(preferido).getByText("Agente Inmobiliario Preferido")).toBeTruthy();
    expect(await within(exclusivo).findByText(/\(COP\)/)).toBeTruthy();
    expect(within(preferido).getByText(/\(USD\)/)).toBeTruthy();
    expect(within(exclusivo).getByText(/\$120\.000 – \$400\.000 COP/)).toBeTruthy();
    expect(within(preferido).getByText(/\$500 – \$1\.500 USD/)).toBeTruthy();
    // comuna del Preferido sin precio → contacto, no un número
    expect(within(preferido).getByText("Consúltanos")).toBeTruthy();
    expect(within(preferido).queryByText(/COP/)).toBeNull();
    expect(within(exclusivo).queryByText(/USD/)).toBeNull();
    // cada uno lleva a su propio checkout
    expect(within(exclusivo).getByText("Comprar en mi panel").closest("a")?.getAttribute("href")).toBe("/realtor/dashboard?tab=zonas");
    expect(within(preferido).getByText("Ver cupos").closest("a")?.getAttribute("href")).toBe("/planes/featured-realtor#zona");
    expect(apiFetch).toHaveBeenCalledWith(expect.stringMatching(/\/zonas\/productos$/), { skipAuth: true });
  });

  it("avisa cuando hay zonas con precio por confirmar (estimados no se anuncian)", async () => {
    apiFetch.mockResolvedValue({
      ...DATA,
      realtor_preferido: { ...DATA.realtor_preferido, por_confirmar: { barrio: true, comuna: false } },
    });
    renderIt();
    const nota = await screen.findByTestId("producto-preferido-por-confirmar");
    expect(nota.textContent).toMatch(/precio confirmado/);
    expect(screen.queryByTestId("producto-exclusivo-por-confirmar")).toBeNull();
  });

  it("si el API falla, no muestra precios inventados", async () => {
    apiFetch.mockRejectedValue(new Error("Error 500"));
    renderIt();
    const exclusivo = await screen.findByTestId("producto-exclusivo");
    await within(exclusivo).findAllByText("Consúltanos");
    expect(within(exclusivo).queryByText(/\$/)).toBeNull();
  });
});
