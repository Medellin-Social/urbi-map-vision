import type { AnchorHTMLAttributes } from "react";

/** Un enlace que no se muestra cuando no tiene a dónde ir (teléfono que no sirve, sin WhatsApp…). */
export function Enlace({ href, ...resto }: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & { href: string | null | undefined; [data: `data-${string}`]: string }) {
  return href ? <a href={href} {...resto} /> : null;
}
