// Fotos de muestra en tamaño estándar: no se baja una foto grande para mostrarla chiquita.
//
// - Google Places (fotos de negocios): la URL acepta el tamaño pedido
//   (maxWidthPx/maxHeightPx). Se pide al ancho mostrado × 2 (pantallas retina).
// - Fotos de otros sitios (eventos): no se pueden redimensionar desde aquí; esas se
//   muestran a tamaño fijo con carga diferida (loading="lazy") y aparecen suaves.

/** URL de la foto al ancho dado (px CSS). Si el origen no permite tamaño, la deja igual. */
export function fotoMiniatura(url: string | null | undefined, anchoCss: number): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname === "places.googleapis.com" && u.pathname.endsWith("/media")) {
      const px = String(Math.min(1200, Math.round(anchoCss * 2)));
      u.searchParams.set("maxWidthPx", px);
      u.searchParams.set("maxHeightPx", px);
      return u.toString();
    }
  } catch {
    /* URL relativa o rara: se usa tal cual */
  }
  return url;
}
