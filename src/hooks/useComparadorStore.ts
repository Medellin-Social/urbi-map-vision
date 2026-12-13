import { useState, useCallback, useEffect } from "react";
import type { ApiListing } from "@/lib/adapters";

const LS_KEY = "comparador_listings";
export const MAX_COMPARADOR = 10;

/** Forma ÚNICA de un ítem del comparador, venga de donde venga (tarjeta de la lista,
 *  mini-popup o drawer con el detalle completo). El drawer pasaba su ApiListingDetail:
 *  sin `foto_principal` (trae `fotos[]`) → la miniatura salía 🏠 — y cargaba
 *  descripción/historial/fotos a localStorage. La tabla igual re-pide por id al backend;
 *  esto solo alimenta miniaturas/etiquetas → mismos campos para todos. */
function toCompItem(l: ApiListing & { fotos?: string[] | null }): ApiListing {
  return {
    id: l.id,
    url: l.url ?? null,
    fav_key: l.fav_key ?? null,
    fuente: l.fuente ?? null,
    fuente_display: l.fuente_display ?? null,
    tipo_operacion: l.tipo_operacion ?? null,
    tipo_inmueble: l.tipo_inmueble ?? null,
    precio_cop: l.precio_cop ?? null,
    precio_usd: l.precio_usd ?? null,
    area_m2: l.area_m2 ?? null,
    precio_m2: l.precio_m2 ?? null,
    habitaciones: l.habitaciones ?? null,
    banos: l.banos ?? null,
    barrio_id: l.barrio_id ?? null,
    barrio_nombre: l.barrio_nombre ?? null,
    barrio_display: l.barrio_display ?? null,
    municipio: l.municipio ?? null,
    lat: l.lat ?? null,
    lon: l.lon ?? null,
    foto_principal: l.foto_principal ?? l.fotos?.[0] ?? null,
  };
}

function loadFromStorage(): ApiListing[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    // Normaliza también lo guardado antes de este cambio (ítems del drawer sin foto).
    return raw ? (JSON.parse(raw) as ApiListing[]).map(toCompItem) : [];
  } catch {
    return [];
  }
}

// Module-level singleton — shared across all hook instances without context
let _listings: ApiListing[] = typeof window !== "undefined" ? loadFromStorage() : [];
const _listeners = new Set<() => void>();

function notifyAll() {
  _listeners.forEach((fn) => fn());
}

export function useComparadorStore() {
  const [listings, setListings] = useState<ApiListing[]>(_listings);

  useEffect(() => {
    const sync = () => setListings([..._listings]);
    _listeners.add(sync);
    return () => { _listeners.delete(sync); };
  }, []);

  const addListing = useCallback((listing: ApiListing) => {
    if (_listings.length >= MAX_COMPARADOR) return;
    if (_listings.some((l) => l.id === listing.id)) return;
    _listings = [..._listings, toCompItem(listing)];
    try { localStorage.setItem(LS_KEY, JSON.stringify(_listings)); } catch { /* localStorage no disponible o dato corrupto: se usa el default */ }
    notifyAll();
  }, []);

  const removeListing = useCallback((id: number) => {
    _listings = _listings.filter((l) => l.id !== id);
    try { localStorage.setItem(LS_KEY, JSON.stringify(_listings)); } catch { /* localStorage no disponible o dato corrupto: se usa el default */ }
    notifyAll();
  }, []);

  const clearAll = useCallback(() => {
    _listings = [];
    try { localStorage.removeItem(LS_KEY); } catch { /* localStorage no disponible o dato corrupto: se usa el default */ }
    notifyAll();
  }, []);

  const isSelected = useCallback((id: number) => listings.some((l) => l.id === id), [listings]);

  const canAdd = listings.length < MAX_COMPARADOR;

  return { listings, addListing, removeListing, clearAll, isSelected, canAdd, max: MAX_COMPARADOR };
}
