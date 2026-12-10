import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { seedFromListing, planoPublico, readPlanoFoto } from "@/lib/floorplan";
import { FloorplanViewer } from "@/components/FloorplanSvg";

const plan = seedFromListing(80, 3, 2, { tipo: "apartamento", niveles: 1 });
const auto = { ...plan, auto: true };
const foto = "https://cdn.test/planos/a.jpg";
afterEach(cleanup);

describe("planoPublico: el plano solo sale si el realtor marcó Mostrar", () => {
  it("la casilla manda, con dibujo o con foto", () => {
    expect(planoPublico({ floorplan: plan, mostrar_plano: false })).toBeNull();
    expect(planoPublico({ plano_url: foto, mostrar_plano: false })).toBeNull();
    expect(planoPublico({ floorplan: plan, mostrar_plano: true })?.plan).toBeTruthy();
    expect(planoPublico({ plano_url: foto, mostrar_plano: true })?.foto).toBe(foto);
  });
  it("la foto gana sobre el dibujo", () => {
    expect(planoPublico({ floorplan: plan, plano_url: foto, mostrar_plano: true })).toEqual({ foto, plan: null });
  });
  it("avisos sin la llave: confirmado sí, estimado no, foto no", () => {
    expect(planoPublico({ floorplan: plan })?.plan).toBeTruthy();
    expect(planoPublico({ floorplan: auto })).toBeNull();
    expect(planoPublico({ floorplan: plan, plano_url: foto })).toBeNull();
  });
  it("marcado pero sin plano, vacío o URL no web → nada", () => {
    expect(planoPublico({ mostrar_plano: true })).toBeNull();
    expect(planoPublico(null)).toBeNull();
    expect(readPlanoFoto({ plano_url: "javascript:alert(1)" })).toBeNull();
  });
});

describe("FloorplanViewer con foto", () => {
  it("muestra la foto y la amplía; oculta no pinta nada", () => {
    const { container, rerender } = render(<FloorplanViewer c={{ plano_url: foto, mostrar_plano: true }} />);
    expect(screen.getAllByAltText("Plano de la propiedad")).toHaveLength(1);
    fireEvent.click(screen.getByText("Ampliar"));
    expect(screen.getAllByAltText("Plano de la propiedad")).toHaveLength(2);
    rerender(<FloorplanViewer c={{ plano_url: foto, mostrar_plano: false }} />);
    expect(container.innerHTML).toBe("");
  });
});
