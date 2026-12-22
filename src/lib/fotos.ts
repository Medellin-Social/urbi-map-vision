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

/** undefined si la URL es el relleno que quedó cuando el sitio no tenía dónde guardar fotos:
 *  no hay archivo detrás, así que se muestra "sin foto" y no una imagen rota. */
export function fotoReal(url: string | null | undefined): string | undefined {
  return url && !url.startsWith("https://placeholder.s3.amazonaws.com/") ? url : undefined;
}

const TIPOS_FOTO = ["image/jpeg", "image/png", "image/webp"];
const PESO_MAX = 8 * 1024 * 1024; // el servidor corta en 10 MB
const LADO_MAX = 2560;

/** Deja la foto lista para subir: las muy pesadas o de otro formato (HEIC de iPhone)
 *  se convierten a JPG en el navegador. Si no se puede leer, explica qué hacer. */
export async function prepararFoto(f: File): Promise<File> {
  if (TIPOS_FOTO.includes(f.type) && f.size <= PESO_MAX) return f;
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(f);
  } catch {
    throw new Error(`No pudimos leer "${f.name}". Guárdala como JPG o PNG y súbela de nuevo.`);
  }
  const k = Math.min(1, LADO_MAX / Math.max(bmp.width, bmp.height));
  const cv = document.createElement("canvas");
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  const cx = cv.getContext("2d");
  if (cx) {
    cx.fillStyle = "#fff"; // un PNG transparente no queda con fondo negro
    cx.fillRect(0, 0, cv.width, cv.height);
    cx.drawImage(bmp, 0, 0, cv.width, cv.height);
  }
  bmp.close();
  const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, "image/jpeg", 0.86));
  if (!blob) throw new Error(`No pudimos preparar "${f.name}". Guárdala como JPG y súbela de nuevo.`);
  return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
}
