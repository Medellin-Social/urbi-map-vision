// Modelo financiero del simulador (cliente). La API da el ingreso neto mensual
// (ingreso − vacancia − costos) y la valorización del barrio; aquí se arma lo que un
// inversionista pregunta: cuánta plata pone, cuánto le queda al mes con crédito,
// cuánto gana a N años y la TIR. Todo con supuestos visibles y editables.

export type Supuestos = {
  conCredito: boolean;
  cuotaInicialPct: number;   // % del precio que pone de contado
  tasaEA: number;            // tasa efectiva anual del crédito (como la cotizan los bancos en Colombia)
  plazoAnos: number;
  gastosCompraPct: number;   // escritura + registro + beneficencia (comprador)
  comisionVentaPct: number;  // costo de vender al final del horizonte
  alzaArriendoPct: number;   // cuánto sube el ingreso cada año (≈ IPC)
  valorizacionPct: number;   // valorización anual del inmueble
  horizonte: number;         // años
};

export type AnoProyeccion = {
  ano: number;
  valor: number;            // valor del inmueble ese año
  saldoDeuda: number;       // lo que aún se le debe al banco
  patrimonio: number;       // valor − deuda
  flujoAno: number;         // ingreso neto − cuotas de ese año
  flujoAcumulado: number;
  gananciaTotal: number;    // (patrimonio + flujo acumulado) − capital propio
};

export type Resultado = {
  precio: number;
  capitalPropio: number;     // cuota inicial (o todo) + gastos de compra
  gastosCompra: number;
  montoCredito: number;
  cuotaMes: number;
  ingresoNetoMes: number;    // antes de crédito
  flujoMes: number;          // lo que queda en el bolsillo (año 1)
  cashOnCashPct: number | null; // flujo anual / capital propio
  recuperoAnos: number | null;  // años hasta recuperar el capital propio solo con flujo
  tirPct: number | null;        // TIR del horizonte, incluyendo vender al final
  gananciaTotal: number;        // al final del horizonte, ya vendido y pagada la deuda
  multiplo: number | null;      // cuántas veces recuperas tu capital
  proyeccion: AnoProyeccion[];
};

/** Tasa mensual equivalente a una efectiva anual. */
export const mensualDeEA = (ea: number) => Math.pow(1 + ea / 100, 1 / 12) - 1;

export function cuotaFija(monto: number, tasaEA: number, anos: number): number {
  const i = mensualDeEA(tasaEA), n = anos * 12;
  if (monto <= 0 || n <= 0) return 0;
  return i > 0 ? (monto * i) / (1 - Math.pow(1 + i, -n)) : monto / n;
}

/** Saldo de la deuda después de `meses` pagos. */
export function saldo(monto: number, tasaEA: number, anos: number, meses: number): number {
  const i = mensualDeEA(tasaEA), n = anos * 12;
  if (meses >= n || monto <= 0) return 0;
  const c = cuotaFija(monto, tasaEA, anos);
  return i > 0 ? monto * Math.pow(1 + i, meses) - c * ((Math.pow(1 + i, meses) - 1) / i) : monto - c * meses;
}

/** TIR anual por bisección (flujos anuales, año 0 negativo). null si no hay cambio de signo. */
export function tir(flujos: number[]): number | null {
  const vpn = (r: number) => flujos.reduce((s, f, t) => s + f / Math.pow(1 + r, t), 0);
  let lo = -0.99, hi = 1.5;
  if (vpn(lo) * vpn(hi) > 0) return null;
  for (let k = 0; k < 200; k++) {
    const mid = (lo + hi) / 2;
    if (vpn(lo) * vpn(mid) <= 0) hi = mid; else lo = mid;
  }
  return ((lo + hi) / 2) * 100;
}

export function modelar(precio: number, ingresoNetoMes: number, s: Supuestos): Resultado {
  const gastosCompra = precio * s.gastosCompraPct / 100;
  const montoCredito = s.conCredito ? precio * (1 - s.cuotaInicialPct / 100) : 0;
  const capitalPropio = precio - montoCredito + gastosCompra;
  const cuotaMes = s.conCredito ? cuotaFija(montoCredito, s.tasaEA, s.plazoAnos) : 0;

  const proyeccion: AnoProyeccion[] = [];
  let acum = 0;
  const flujos = [-capitalPropio];
  let recupero: number | null = null;
  for (let a = 1; a <= s.horizonte; a++) {
    const ingresoAno = ingresoNetoMes * 12 * Math.pow(1 + s.alzaArriendoPct / 100, a - 1);
    const mesesPagados = Math.min(a * 12, s.plazoAnos * 12);
    const mesesEsteAno = Math.max(0, mesesPagados - Math.min((a - 1) * 12, s.plazoAnos * 12));
    const cuotasAno = s.conCredito ? cuotaMes * mesesEsteAno : 0;
    const flujoAno = ingresoAno - cuotasAno;
    const prev = acum;
    acum += flujoAno;
    if (recupero == null && acum >= capitalPropio && flujoAno > 0) recupero = a - 1 + (capitalPropio - prev) / flujoAno;
    const valor = precio * Math.pow(1 + s.valorizacionPct / 100, a);
    const saldoDeuda = s.conCredito ? saldo(montoCredito, s.tasaEA, s.plazoAnos, a * 12) : 0;
    const patrimonio = valor - saldoDeuda;
    proyeccion.push({ ano: a, valor, saldoDeuda, patrimonio, flujoAno, flujoAcumulado: acum, gananciaTotal: patrimonio + acum - capitalPropio });
    // Último año: se vende (menos comisión) y se paga la deuda.
    flujos.push(a === s.horizonte ? flujoAno + valor * (1 - s.comisionVentaPct / 100) - saldoDeuda : flujoAno);
  }
  const ult = proyeccion[proyeccion.length - 1];
  const ventaNeta = ult ? ult.valor * (1 - s.comisionVentaPct / 100) - ult.saldoDeuda : 0;
  const gananciaTotal = ult ? ventaNeta + ult.flujoAcumulado - capitalPropio : 0;
  const flujoMes = ingresoNetoMes - cuotaMes;
  return {
    precio, capitalPropio, gastosCompra, montoCredito, cuotaMes, ingresoNetoMes, flujoMes,
    cashOnCashPct: capitalPropio > 0 ? (flujoMes * 12 / capitalPropio) * 100 : null,
    recuperoAnos: recupero,
    tirPct: tir(flujos),
    gananciaTotal,
    multiplo: capitalPropio > 0 ? (gananciaTotal + capitalPropio) / capitalPropio : null,
    proyeccion,
  };
}
