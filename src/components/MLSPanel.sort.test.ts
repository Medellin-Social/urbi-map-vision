import { describe, it, expect } from "vitest";
import { sortListings, separarFueraPoligono } from "./MLSPanel";
import type { ApiListing } from "@/lib/adapters";

const L = (id: number, precio_cop: number | null, area_m2: number | null, precio_m2: number | null) =>
  ({ id, precio_cop, area_m2, precio_m2 } as unknown as ApiListing);

describe("sortListings", () => {
  const base = [L(1, 300, 50, 6), L(2, 100, 90, 1), L(3, 200, 70, 3)];

  it("destacados conserva orden del server", () => {
    expect(sortListings(base, "destacados").map((x) => x.id)).toEqual([1, 2, 3]);
  });
  it("precio asc/desc", () => {
    expect(sortListings(base, "precio_asc").map((x) => x.id)).toEqual([2, 3, 1]);
    expect(sortListings(base, "precio_desc").map((x) => x.id)).toEqual([1, 3, 2]);
  });
  it("precio/m² asc/desc", () => {
    expect(sortListings(base, "precio_m2_asc").map((x) => x.id)).toEqual([2, 3, 1]);
    expect(sortListings(base, "precio_m2_desc").map((x) => x.id)).toEqual([1, 3, 2]);
  });
  it("área asc/desc", () => {
    expect(sortListings(base, "area_asc").map((x) => x.id)).toEqual([1, 3, 2]);
    expect(sortListings(base, "area_desc").map((x) => x.id)).toEqual([2, 3, 1]);
  });
  it("nulls van al final (no rompen orden)", () => {
    const withNull = [L(1, 300, 50, 10), L(2, null, null, null), L(3, 200, 70, 30)];
    expect(sortListings(withNull, "precio_asc").map((x) => x.id)).toEqual([3, 1, 2]);
    expect(sortListings(withNull, "precio_desc").map((x) => x.id)).toEqual([1, 3, 2]);
  });
  it("no muta el array original", () => {
    const orig = [...base];
    sortListings(base, "precio_asc");
    expect(base.map((x) => x.id)).toEqual(orig.map((x) => x.id));
  });
});

describe("separarFueraPoligono", () => {
  const F = (id: number, fuera?: boolean | null) => ({ id, fuera_poligono: fuera } as unknown as ApiListing);

  it("los de fuera van al final y cada grupo conserva su orden", () => {
    const { dentro, fuera } = separarFueraPoligono([F(1, true), F(2), F(3, true), F(4, false), F(5, null), F(6, true)]);
    expect(dentro.map((x) => x.id)).toEqual([2, 4, 5]);
    expect(fuera.map((x) => x.id)).toEqual([1, 3, 6]);
  });
  it("sin el campo (respuesta vieja del server) todo cuenta como dentro", () => {
    const { dentro, fuera } = separarFueraPoligono([F(1), F(2), F(3)]);
    expect(dentro.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(fuera).toEqual([]);
  });
  it("no muta el array original", () => {
    const orig = [F(1, true), F(2)];
    const copia = [...orig];
    separarFueraPoligono(orig);
    expect(orig).toEqual(copia);
  });
});
