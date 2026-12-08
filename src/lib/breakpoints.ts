// Single source of truth for responsive breakpoints (px). Tailwind `md` = 768, `lg` = 1024.
export const BREAKPOINTS = {
  /** < MOBILE_MAX: phone layout (bottom sheets, single column). */
  mobile: 768,
  /** < TABLET_MAX: phone + tablet portrait (wide valley fit). */
  tablet: 1024,
  /** < FILTER_BAR_MAX: la barra de filtros del mapa pasa a layout móvil de 2 filas
   *  (buscador arriba). La fila desktop de 9 filtros solo cabe ≥1180; 1024-1180 clipeaba. */
  filterBar: 1180,
} as const;

export const MOBILE_QUERY = `(max-width: ${BREAKPOINTS.mobile - 1}px)`;
export const TABLET_QUERY = `(max-width: ${BREAKPOINTS.tablet - 1}px)`;
export const FILTER_BAR_QUERY = `(max-width: ${BREAKPOINTS.filterBar - 1}px)`;

export function isMobileWidth(w: number): boolean {
  return w < BREAKPOINTS.mobile;
}
export function isTabletWidth(w: number): boolean {
  return w < BREAKPOINTS.tablet;
}
