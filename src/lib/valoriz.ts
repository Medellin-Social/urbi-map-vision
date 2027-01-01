// Valorización de vivienda usada — variación anual DANE (Medellín/Antioquia), publicada hasta DANE_LAST_YEAR.
// Fuente única: la consumen FloatingPanel (panel de barrio) y ListingDrawer (detalle).
// Antes estaba duplicada en FloatingPanel → movida acá para no divergir.
export const DANE_VARS = [11.9, 7.6, 7.8, 10.6, 8.7, 7.0, 7.1, 9.5, 15.9, 10.1, 8.3];
export const DANE_FIRST_YEAR = 2015; // DANE_VARS[0] = var 2015
/** Último año con variación DANE publicada (2025). Los años siguientes se estiman, ver daneVarEstimada. */
export const DANE_LAST_YEAR = DANE_FIRST_YEAR + DANE_VARS.length - 1;

/** Variación anual que se supone para los años que DANE aún no publica: el promedio de los últimos 5
 *  publicados (el mismo que usa la proyección a 5 años). Es una estimación, no un dato. */
export function daneVarEstimada(): number {
  const ult = DANE_VARS.slice(-5);
  return ult.reduce((s, v) => s + v, 0) / ult.length;
}
export const VALORIZ_MULT: Record<number, number> = { 5: 1.15, 4: 1.05, 3: 1.0 };

export function valorizMult(estrato: number): number {
  return VALORIZ_MULT[estrato] ?? 0.9;
}

export function calcValorizStats(estrato: number) {
  const mult = valorizMult(estrato);
  // Crecimiento compuesto 2015→2025
  const acumulado = DANE_VARS.reduce(
    (acc, v) => (1 + acc / 100) * (1 + (v * mult) / 100) * 100 - 100,
    0,
  );
  const ultimoAnio = DANE_VARS[DANE_VARS.length - 1] * mult;
  const avg5 = DANE_VARS.slice(-5).reduce((s, v) => s + v, 0) / 5;
  const proj5 = (Math.pow(1 + (avg5 * mult) / 100, 5) - 1) * 100;
  return {
    acumulado: Math.round(acumulado),
    ultimoAnio: parseFloat(ultimoAnio.toFixed(1)),
    proj5: Math.round(proj5),
  };
}

/** `estimado`: el año es posterior al último dato DANE publicado (variación supuesta, no publicada). */
export type ZonePoint = { year: number; precio: number; estimado?: boolean };

// ponytail: fuente provisional = DANE (índice de valorización de zona). El plan es
// reemplazarla por el CIERRE DE VENTA REAL (escrituras SNR/ORIPS por zona) cuando el
// pipeline de cierres esté listo — misma forma de serie {year, precio}, solo cambia
// el origen del dato. Mientras tanto se etiqueta como "tendencia de la zona (DANE)".
//
// Serie de precio de la ZONA por año, anclada al precio actual y back-calculada con
// las variaciones DANE × multiplicador de estrato. Es un modelo de tendencia de la
// zona (DANE), NO el historial de ventas de un inmueble concreto — etiquetarlo así.
// El precio actual es el de HOY: el último punto es el año en curso (`anioActual`), no el último año
// con dato DANE. Los años entre el último dato publicado y hoy usan daneVarEstimada() y salen marcados
// `estimado`. Devuelve [{year, precio, estimado?}] de DANE_FIRST_YEAR..anioActual.
export function zonePriceTrend(
  currentPrice: number,
  estrato: number,
  anioActual: number = new Date().getFullYear(),
): ZonePoint[] {
  const mult = valorizMult(estrato);
  const ultimo = Math.max(anioActual, DANE_LAST_YEAR);
  const n = ultimo - DANE_FIRST_YEAR + 1;
  // vars[i] = variación del año (DANE_FIRST_YEAR + i) frente al anterior.
  const est = daneVarEstimada();
  const vars = Array.from({ length: n }, (_, i) => (i < DANE_VARS.length ? DANE_VARS[i] : est));
  const precios: number[] = new Array(n);
  precios[n - 1] = currentPrice;
  // prev = cur / (1 + var_del_año_actual).
  for (let i = n - 1; i > 0; i--) {
    precios[i - 1] = precios[i] / (1 + (vars[i] * mult) / 100);
  }
  return precios.map((p, i) => {
    const year = DANE_FIRST_YEAR + i;
    return year > DANE_LAST_YEAR ? { year, precio: Math.round(p), estimado: true } : { year, precio: Math.round(p) };
  });
}
