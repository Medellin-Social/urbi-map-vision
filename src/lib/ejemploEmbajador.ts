// Ejemplo de ingresos de la página /embajador, calculado con las reglas reales del programa
// (api/services/referido_comun.py) y no a ojo. Si cambia un porcentaje o el precio, se cambia aquí
// y ejemploEmbajador.test.ts avisa qué textos de la página y del diccionario en inglés quedan viejos.
//
// Modelo (mes a mes, por cohortes): cada mes entran 2 negocios tuyos por semana y 1 negocio por semana que
// trae otra persona a tu barrio. Nadie cancela. Cada cohorte paga el mismo plan todos los meses.
// - Negocio tuyo: 50% del primer mes, 10% cada mes siguiente, 7,5% desde que cumple 24 meses.
// - Negocio de otra persona en tu barrio (override): 5% de cada pago, 2,5% desde que cumple 24 meses.
// Los 24 meses cuentan desde el primer pago de ese negocio (igual que el backend).

export const SUPUESTOS = {
  /** Mismo precio de ejemplo que usa la página de afiliados (el precio de Featured Business no está confirmado). */
  precioCop: 317_000,
  tuyosPorSemana: 2,
  deOtrosPorSemana: 1,
  /** La TRM de respaldo del sitio (api/config USD_TO_COP). */
  trm: 4100,
  primeroPct: 50,
  recurrentePct: 10,
  recurrenteDespuesPct: 7.5,
  overridePct: 5,
  overrideDespuesPct: 2.5,
  mesesTarifaInicial: 24,
} as const;

export type Supuestos = { [K in keyof typeof SUPUESTOS]: number };

const SEMANAS_POR_MES = 52 / 12;

/** Lo que gana el embajador en el mes `mes` (1 = el primero), en COP. */
export function ingresoMes(mes: number, s: Supuestos = SUPUESTOS): number {
  const tuyos = s.tuyosPorSemana * SEMANAS_POR_MES;
  const deOtros = s.deOtrosPorSemana * SEMANAS_POR_MES;
  let total = tuyos * s.precioCop * (s.primeroPct / 100);
  for (let cohorte = 1; cohorte < mes; cohorte++) {
    const pct = mes - cohorte >= s.mesesTarifaInicial ? s.recurrenteDespuesPct : s.recurrentePct;
    total += tuyos * s.precioCop * (pct / 100);
  }
  for (let cohorte = 1; cohorte <= mes; cohorte++) {
    const pct = mes - cohorte >= s.mesesTarifaInicial ? s.overrideDespuesPct : s.overridePct;
    total += deOtros * s.precioCop * (pct / 100);
  }
  return total;
}

export function ingresoAcumulado(hastaMes: number, s: Supuestos = SUPUESTOS): number {
  let total = 0;
  for (let m = 1; m <= hastaMes; m++) total += ingresoMes(m, s);
  return total;
}

/** Negocios tuyos que ya pagan de forma recurrente en `mes` (sin contar los que entran ese mes). */
export function clientesRecurrentes(mes: number, s: Supuestos = SUPUESTOS): number {
  return s.tuyosPorSemana * SEMANAS_POR_MES * (mes - 1);
}

/** "~$1.4M" (millones de pesos, un decimal, punto decimal como en el resto de la página). */
export function millonesCop(cop: number): string {
  const m = cop / 1_000_000;
  return `~$${m >= 10 ? Math.round(m) : m.toFixed(1)}M`;
}

/** "~US$9.7K" */
export function milesUsd(cop: number, s: Supuestos = SUPUESTOS): string {
  return `~US$${(cop / s.trm / 1000).toFixed(1)}K`;
}

/** Todo lo que muestra la página, ya formateado. */
export function ejemplo(s: Supuestos = SUPUESTOS) {
  const anio1 = ingresoAcumulado(12, s);
  return {
    mes1: millonesCop(ingresoMes(1, s)),
    mes6: millonesCop(ingresoMes(6, s)),
    mes12: millonesCop(ingresoMes(12, s)),
    mes24: millonesCop(ingresoMes(24, s)),
    anio1Usd: milesUsd(anio1, s),
    anio1Cop: `~$${Math.round(anio1 / 1_000_000)}M`,
    clientes24: Math.round(clientesRecurrentes(24, s) / 10) * 10,
  };
}
