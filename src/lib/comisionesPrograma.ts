// Lógica pura de los paneles de afiliados y embajadores y de la consola de comisiones:
// pagos con TRM y retención, filas de reembolso, datos fiscales y validaciones de los formularios.
// Sin React ni red: se prueba en comisionesPrograma.test.ts.

export type Fuente = "afiliado" | "embajador";

/** Lo que la API manda del esquema del embajador: a los N meses del primer pago de un cliente la comisión baja. */
export type BajadaEsquema = {
  meses_tarifa_inicial?: number;
  recurrente_despues_pct?: number;
  override_despues_pct?: number;
};

const pctTexto = (n: number, en: boolean): string => (en ? String(n) : String(n).replace(".", ","));

function bajada(e: BajadaEsquema, cual: "recurrente" | "override", en: boolean): string {
  const pct = cual === "recurrente" ? e.recurrente_despues_pct : e.override_despues_pct;
  const meses = e.meses_tarifa_inicial;
  if (pct == null || !meses) return "";
  const p = pctTexto(pct, en);
  if (cual === "recurrente") return en ? ` (${p}% after ${meses} months)` : ` (${p}% después de ${meses} meses)`;
  return en ? ` (${p}% once that business reaches ${meses} months)` : ` (${p}% cuando ese negocio cumple ${meses} meses)`;
}

/** Aclaración de la bajada en español, con un espacio delante. Vacía si no hay bajada (el afiliado no baja). */
export const bajadaEs = (e: BajadaEsquema, cual: "recurrente" | "override"): string => bajada(e, cual, false);
/** Lo mismo en inglés. */
export const bajadaEn = (e: BajadaEsquema, cual: "recurrente" | "override"): string => bajada(e, cual, true);

/** Pasa a número lo que escribió la persona. Acepta coma decimal; vacío o no numérico da null. */
export function aNumero(v: string | number | null | undefined): number | null {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const limpio = v.trim().replace(/\s/g, "").replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

export type PagoCop = { monto_cop: number | null; neto_cop: number | null; retencion_invalida: boolean };

/** COP = USD × TRM (sin decimales). Neto = COP − retención. La retención no puede pasar del total. */
export function copDelPago(usd: number, trm: number | null, retencion: number | null): PagoCop {
  if (trm == null || !(trm > 0) || !Number.isFinite(usd)) return { monto_cop: null, neto_cop: null, retencion_invalida: false };
  const monto = Math.round(usd * trm);
  const ret = retencion ?? 0;
  const invalida = ret < 0 || ret > monto;
  return { monto_cop: monto, neto_cop: invalida ? null : monto - ret, retencion_invalida: invalida };
}

/** Motivo obligatorio (reembolsos y reversión de pagos): mínimo de caracteres útiles. */
export function motivoValido(v: string, min = 5): boolean {
  return v.trim().length >= min;
}

/** Monto de reembolso parcial: vacío = total (válido); si se escribe, debe ser > 0. */
export function montoReembolsoValido(v: string): boolean {
  if (v.trim() === "") return true;
  const n = aNumero(v);
  return n != null && n > 0 && n <= 1_000_000;
}

type ConTipo = { pago_tipo?: string | null };
type ConEstado = ConTipo & { estado?: string | null; reembolsado?: boolean | null };

/** Fila de comisión negativa por un reembolso del cliente. */
export const esAjuste = (x: ConTipo): boolean => x.pago_tipo === "ajuste";

/** Una persona cuenta como «pagando» si tiene un pago vigente: no es un ajuste ni fue reembolsado. */
export const estaPagando = (x: ConEstado): boolean => x.estado === "pagado" && !esAjuste(x) && !x.reembolsado;

/** ¿La comisión de este pago está debajo del mínimo para que la paguemos? */
export function debajoDelMinimo(porCobrarUsd: number, minimoUsd: number | null | undefined): boolean {
  return minimoUsd != null && minimoUsd > 0 && porCobrarUsd < minimoUsd;
}

/* ── Datos fiscales ── */
export type DatosFiscales = {
  tipo_persona: "natural" | "juridica";
  pais: string;
  tipo_documento: string;
  numero_documento: string;
  razon_social: string;
  direccion: string;
  ciudad: string;
  banco: string;
  tipo_cuenta: string;
  numero_cuenta: string;
  titular: string;
};

export const FISCAL_VACIO: DatosFiscales = {
  tipo_persona: "natural", pais: "CO", tipo_documento: "CC", numero_documento: "", razon_social: "",
  direccion: "", ciudad: "", banco: "", tipo_cuenta: "", numero_cuenta: "", titular: "",
};

export const TIPOS_DOCUMENTO = ["CC", "CE", "NIT", "PASAPORTE", "TAX_ID", "OTRO"] as const;
export const TIPOS_CUENTA = ["ahorros", "corriente", "billetera", "paypal"] as const;

/** Nombre llano (es, en) de cada campo que la API dice que falta. */
const FALTA: Record<string, [string, string]> = {
  tipo_persona: ["tipo de persona", "type of person"],
  pais: ["país", "country"],
  tipo_documento: ["tipo de documento", "document type"],
  numero_documento: ["número de documento", "document number"],
  razon_social: ["razón social", "company name"],
  direccion: ["dirección", "address"],
  ciudad: ["ciudad", "city"],
  banco: ["banco", "bank"],
  tipo_cuenta: ["tipo de cuenta", "account type"],
  numero_cuenta: ["número de cuenta", "account number"],
  titular: ["titular de la cuenta", "account holder"],
  pago_metodo: ["cómo quieres que te paguemos", "how you want to be paid"],
  pago_detalle: ["datos para el pago", "payment details"],
  forma_de_cobro: ["Cómo quieres cobrar (método de pago o número de cuenta)", "How you want to be paid (payment method or account number)"],
};

export function nombreDeCampoFiscal(campo: string, en = false): string {
  const par = FALTA[campo];
  return par ? par[en ? 1 : 0] : campo.replace(/_/g, " ");
}

/** Qué mandar en el PUT: el número de documento y de cuenta vacíos significan «dejar el que ya está». */
export function cuerpoFiscal(f: DatosFiscales): Record<string, string> {
  const out: Record<string, string> = {
    tipo_persona: f.tipo_persona, pais: (f.pais || "CO").trim().toUpperCase().slice(0, 2), tipo_documento: f.tipo_documento,
    numero_documento: f.numero_documento.trim(), direccion: f.direccion.trim(), ciudad: f.ciudad.trim(),
    numero_cuenta: f.numero_cuenta.trim(),
  };
  if (f.tipo_persona === "juridica" && f.razon_social.trim()) out.razon_social = f.razon_social.trim();
  if (f.banco.trim()) out.banco = f.banco.trim();
  if (f.tipo_cuenta) out.tipo_cuenta = f.tipo_cuenta;
  if (f.titular.trim()) out.titular = f.titular.trim();
  return out;
}

export type DatosFiscalesApi = {
  tipo_persona: "natural" | "juridica"; pais: string; tipo_documento: string; numero_documento_mask?: string | null;
  razon_social?: string | null; direccion?: string | null; ciudad?: string | null; banco?: string | null;
  tipo_cuenta?: string | null; numero_cuenta_mask?: string | null; titular?: string | null;
};

/** Lo que devuelve la API al formulario: los números reales nunca vuelven, solo la máscara. */
export function fiscalDesdeApi(d: DatosFiscalesApi | null | undefined): DatosFiscales {
  if (!d) return { ...FISCAL_VACIO };
  return {
    tipo_persona: d.tipo_persona === "juridica" ? "juridica" : "natural",
    pais: d.pais || "CO", tipo_documento: d.tipo_documento || "CC", numero_documento: "",
    razon_social: d.razon_social ?? "", direccion: d.direccion ?? "", ciudad: d.ciudad ?? "",
    banco: d.banco ?? "", tipo_cuenta: d.tipo_cuenta ?? "", numero_cuenta: "", titular: d.titular ?? "",
  };
}

/** Errores del formulario antes de enviar. El número ya guardado (máscara) cuenta como presente. */
export function erroresFiscales(f: DatosFiscales, yaGuardado: { documento: boolean; cuenta: boolean }): string[] {
  const e: string[] = [];
  if (!f.numero_documento.trim() && !yaGuardado.documento) e.push("numero_documento");
  if (!f.direccion.trim()) e.push("direccion");
  if (!f.ciudad.trim()) e.push("ciudad");
  if (f.tipo_persona === "juridica" && !f.razon_social.trim()) e.push("razon_social");
  return e;
}

/* ── Consola: estado de datos fiscales de cada persona ── */
export type EstadoFiscal = "incompletos" | "completos" | "verificados";

export const ESTADO_FISCAL_LABEL: Record<EstadoFiscal, string> = {
  incompletos: "Datos incompletos", completos: "Datos completos", verificados: "Datos verificados",
};

/** Se puede registrar un pago solo con datos fiscales completos o verificados. */
export const puedePagarse = (e: EstadoFiscal | null | undefined): boolean => e === "completos" || e === "verificados";

/* ── Consola: resultado de un reembolso ── */
export type ReembolsoResultado = {
  filas: number; anuladas: number; ajustes: number; total_descontado_usd: number; ya_reembolsadas?: number;
};

/** Texto del aviso tras reembolsar. `usdTexto` ya viene formateado (ej. «US$12.00»). */
export function resumenReembolso(res: ReembolsoResultado, usdTexto: string): string {
  if (res.filas === 0) {
    return (res.ya_reembolsadas ?? 0) > 0 ? "Ese pago ya estaba reembolsado" : "No había comisiones que reembolsar en ese pago";
  }
  const partes = [`${res.filas} ${res.filas === 1 ? "comisión" : "comisiones"}`];
  if (res.anuladas > 0) partes.push(`${res.anuladas} ${res.anuladas === 1 ? "anulada" : "anuladas"}`);
  if (res.ajustes > 0) partes.push(`${res.ajustes} ${res.ajustes === 1 ? "descuento" : "descuentos"} por ${usdTexto} en su próximo pago`);
  return `Reembolso aplicado: ${partes.join(", ")}`;
}

/* ── Pagos que ya le hicimos a la persona ── */
export type PagoHechoApi = {
  id: number; fecha: string; monto_usd: number; monto_cop: number | null; neto_cop: number | null;
  metodo: string | null; referencia: string | null;
};

/** La lista viene en `pagos_hechos` o, si el panel no tiene ya un contador con ese nombre, en `pagos`. */
export function pagosHechos(panel: { pagos?: unknown; pagos_hechos?: unknown } | null | undefined): PagoHechoApi[] {
  if (!panel) return [];
  if (Array.isArray(panel.pagos_hechos)) return panel.pagos_hechos as PagoHechoApi[];
  return Array.isArray(panel.pagos) ? (panel.pagos as PagoHechoApi[]) : [];
}
