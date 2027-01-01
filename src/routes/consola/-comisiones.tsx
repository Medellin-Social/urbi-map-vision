// Comisiones de afiliados y embajadores. Cada venta que paga alguien referido (o vendida en el barrio de un
// embajador) queda aquí con su monto, su % y su comisión en USD. Cuatro cosas por hacer:
//   1) completar el monto de las ventas que llegaron sin valor (destacados manuales, Listing Member...)
//   2) registrar cada pago que se le hace a una persona: se guarda con la TRM del día, la retención, la referencia
//      de la transferencia y el comprobante. El dinero se mueve por fuera; aquí queda el soporte. Solo se paga si la
//      persona dejó sus datos fiscales, y un pago mal registrado se revierte con un motivo.
//   3) reembolsar una venta cuando el cliente pide su plata: si la comisión ya se pagó, se le descuenta del siguiente pago.
//   4) revisar los datos para pagar de cada persona y marcarlos como verificados.
import { useEffect, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useTrm } from "@/hooks/useTrm";
import { toast } from "sonner";
import { K } from "@/design/tokens";
import {
  aNumero, copDelPago, debajoDelMinimo, esAjuste, ESTADO_FISCAL_LABEL, montoReembolsoValido, motivoValido, puedePagarse,
  resumenReembolso, type EstadoFiscal, type Fuente, type ReembolsoResultado,
} from "@/lib/comisionesPrograma";
import { AccessError } from "./-sections";

type Estado = "por_pagar" | "pagada" | "anulada";
type PagoTipo = "primero" | "recurrente" | "override" | "ajuste";
type Item = {
  fuente: Fuente; id: number; referidor_id: number; codigo: string; referidor_nombre: string | null;
  referidor_email: string; origen: string; producto_tipo: string | null; producto_ref: string | null;
  pago_ref: string | null; pago_tipo: PagoTipo | null; monto_usd: number | null; comision_pct: number | null;
  comision_usd: number | null; liquidacion: Estado; liquidacion_id: number | null; reembolsado_at: string | null;
  ajusta_id: number | null; nota: string | null; liquidada_at: string | null; fecha: string | null; cliente: string | null;
};
type Persona = {
  fuente: Fuente; referidor_id: number; codigo: string; nombre: string | null; email: string;
  por_pagar_usd: number; pagado_usd: number; sin_monto: number; ventas_por_pagar: number;
  pago_metodo: string | null; pago_detalle: string | null; datos_fiscales: EstadoFiscal;
};
type Libro = {
  resumen: { por_pagar_usd: number; pagado_usd: number; anulado_usd: number; sin_monto: number; ventas: number; ventas_usd: number; minimo_pago_usd?: number };
  por_persona: Persona[];
  items: Item[];
};
type Lote = {
  id: number; fuente: Fuente; referidor_id: number; nombre: string | null; codigo: string; fecha: string;
  monto_usd: number; trm_cop: number | null; monto_cop: number | null; retencion_cop: number | null; neto_cop: number | null;
  metodo: string | null; referencia: string | null; comprobante_url: string | null; soporte_numero: string | null;
  estado: "pagada" | "revertida"; ventas: number; liquidado_por: string | null; nota: string | null; revertido_motivo: string | null;
};
type PagoRegistrado = { id: number; monto_usd: number; neto_cop: number | null; ventas: number; sin_monto: number };
type FiscalAdmin = {
  tipo_persona: string | null; pais: string | null; tipo_documento: string | null; numero_documento: string | null;
  razon_social: string | null; direccion: string | null; ciudad: string | null; banco: string | null;
  tipo_cuenta: string | null; numero_cuenta: string | null; titular: string | null; verificado: boolean;
  pago_metodo: string | null; pago_detalle: string | null;
};

const usd = (n: number | null | undefined) =>
  n == null ? "—" : `${n < 0 ? "−" : ""}US$${Math.abs(n).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const copFmt = (n: number | null | undefined) => (n == null ? "—" : `$${Math.round(n).toLocaleString("es-CO")} COP`);
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "—");
const PAGO: Record<PagoTipo, string> = { primero: "Primer pago", recurrente: "Pago siguiente", override: "Venta en su barrio", ajuste: "Reembolso" };
const METODO: Record<string, string> = { transferencia: "Transferencia", nequi: "Nequi", daviplata: "Daviplata", paypal: "PayPal", otro: "Otra forma" };
const PRODUCTO: Record<string, string> = {
  plan: "Plan", suscripcion: "Suscripción", realtor_slot: "Agente preferido de zona", zona_patrocinada: "Zona patrocinada",
  certificacion: "Certificación de agente", inmueble_destacado: "Inmueble destacado", vista_3d: "Vista 3D",
  negocio_featured: "Negocio destacado", evento_destacado: "Evento destacado",
};
const ESTADOS: Array<[Estado | "sin_monto" | "", string]> = [
  ["por_pagar", "Por pagar"], ["sin_monto", "Falta el monto"], ["pagada", "Pagadas"], ["anulada", "Anuladas"], ["", "Todas"],
];
const FISCAL_CAMPOS: Array<[keyof FiscalAdmin, string]> = [
  ["tipo_persona", "Tipo de persona"], ["razon_social", "Razón social"], ["pais", "País"], ["tipo_documento", "Tipo de documento"],
  ["numero_documento", "Número de documento"], ["direccion", "Dirección"], ["ciudad", "Ciudad"], ["banco", "Banco o billetera"],
  ["tipo_cuenta", "Tipo de cuenta"], ["numero_cuenta", "Cuenta, celular o correo"], ["titular", "Titular"],
];

function Tarjeta({ titulo, valor, sub, color }: { titulo: string; valor: string; sub?: string; color: string }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF", borderLeft: `4px solid ${color}` }}>
      <div className="text-xs" style={{ color: K.muted }}>{titulo}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: K.ink }}>{valor}</div>
      {sub && <div className="mt-0.5 text-xs" style={{ color: K.muted }}>{sub}</div>}
    </div>
  );
}

function ChipFiscal({ estado }: { estado: EstadoFiscal }) {
  const estilo = estado === "verificados" ? { background: K.azulLight, color: K.azul }
    : estado === "completos" ? { background: K.tealLight, color: K.tealDeep }
    : { background: K.coralLight, color: K.coral };
  return <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={estilo}>{ESTADO_FISCAL_LABEL[estado] ?? estado}</span>;
}

function Modal({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4" style={{ background: "rgba(20,32,29,.45)" }}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="max-h-full w-full max-w-md space-y-3 overflow-y-auto rounded-xl p-5" style={{ background: "#FFFFFF" }}>
        <p className="text-sm font-semibold" style={{ color: K.ink }}>{titulo}</p>
        {children}
      </div>
    </div>
  );
}

function Campo({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium" style={{ color: K.ink }}>
      {label}
      <div className="mt-1">{children}</div>
      {hint && <span className="mt-0.5 block text-[11px] font-normal" style={{ color: K.muted }}>{hint}</span>}
    </label>
  );
}

const inputCls = "w-full rounded-md border p-2 text-sm";

function Botones({ onCancel, children }: { onCancel: () => void; children: ReactNode }) {
  return (
    <div className="flex justify-end gap-2 pt-1">
      <button type="button" onClick={onCancel} className="rounded-full border px-4 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.muted }}>Cancelar</button>
      {children}
    </div>
  );
}

function FilaMonto({ it, onGuardar, ocupado }: { it: Item; onGuardar: (monto: number) => void; ocupado: boolean }) {
  const [v, setV] = useState(it.monto_usd != null ? String(it.monto_usd) : "");
  const n = aNumero(v);
  const valido = v.trim() !== "" && n != null && n > 0 && n !== it.monto_usd;
  if (it.liquidacion === "pagada" || esAjuste(it) || it.reembolsado_at) return <span className="tabular-nums">{usd(it.monto_usd)}</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="Monto" aria-label="Monto de la venta en USD"
        className="w-24 rounded-md border px-2 py-1 text-right text-sm tabular-nums" style={{ borderColor: it.monto_usd == null ? K.amarillo : K.line }} />
      {valido && (
        <button onClick={() => onGuardar(n as number)} disabled={ocupado} className="rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
          style={{ background: K.teal, color: "#fff" }}>Guardar</button>
      )}
    </span>
  );
}

/* ── Registrar un pago ── */
function RegistrarPagoModal({ p, minimo, onClose, onHecho }: { p: Persona; minimo?: number; onClose: () => void; onHecho: (r: PagoRegistrado) => void }) {
  const { valor: trmVivo } = useTrm();
  const [trm, setTrm] = useState("");
  const [trmTocada, setTrmTocada] = useState(false);
  const [retencion, setRetencion] = useState("0");
  const [referencia, setReferencia] = useState("");
  const [comprobante, setComprobante] = useState("");
  const [soporte, setSoporte] = useState("");
  const [nota, setNota] = useState("");
  // La TRM del día llega asíncrona: se rellena solo si la persona aún no la tocó.
  useEffect(() => { if (trmVivo != null && !trmTocada) setTrm(String(Math.round(trmVivo * 100) / 100)); }, [trmVivo, trmTocada]);

  const trmN = aNumero(trm);
  const retN = aNumero(retencion) ?? 0;
  const calc = copDelPago(p.por_pagar_usd, trmN, retN);
  const bajoMinimo = debajoDelMinimo(p.por_pagar_usd, minimo);

  const registrar = useMutation({
    mutationFn: () => apiFetch<PagoRegistrado>(API_ENDPOINTS.adminComisionesLiquidar, {
      method: "POST",
      body: JSON.stringify({
        fuente: p.fuente, referidor_id: p.referidor_id,
        ...(trmN ? { trm_cop: trmN } : {}), retencion_cop: retN,
        ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        ...(comprobante.trim() ? { comprobante_url: comprobante.trim() } : {}),
        ...(soporte.trim() ? { soporte_numero: soporte.trim() } : {}),
        ...(nota.trim() ? { nota: nota.trim() } : {}),
      }),
    }),
    onSuccess: onHecho,
  });

  return (
    <Modal titulo={`Registrar pago a ${p.nombre ?? p.email}`}>
      <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: K.muted }}>
        <span>{p.fuente === "embajador" ? "Embajador" : "Afiliado"} · <span className="font-mono">{p.codigo}</span></span>
        <ChipFiscal estado={p.datos_fiscales} />
      </div>
      <p className="text-xs" style={{ color: K.muted }}>
        Esto deja el soporte: el dinero lo envías tú por fuera ({p.pago_metodo ? `${METODO[p.pago_metodo] ?? p.pago_metodo}: ${p.pago_detalle ?? "sin datos"}` : "todavía no dejó su forma de pago"}).
        {p.sin_monto > 0 && ` Las ${p.sin_monto} ventas sin monto no se incluyen.`}
      </p>
      <div className="rounded-lg border p-3 text-sm" style={{ borderColor: K.line, background: K.surface }}>
        <div className="flex items-baseline justify-between"><span style={{ color: K.muted }}>Monto neto a pagar</span><strong className="tabular-nums" style={{ color: K.ink }}>{usd(p.por_pagar_usd)}</strong></div>
        <div className="mt-1 flex items-baseline justify-between"><span style={{ color: K.muted }}>En pesos (USD × TRM)</span><span className="tabular-nums">{copFmt(calc.monto_cop)}</span></div>
        <div className="mt-1 flex items-baseline justify-between"><span style={{ color: K.muted }}>Menos retención</span><span className="tabular-nums">{copFmt(retN)}</span></div>
        <div className="mt-1 flex items-baseline justify-between border-t pt-1" style={{ borderColor: K.line }}>
          <span className="font-medium" style={{ color: K.ink }}>A transferir</span>
          <strong className="tabular-nums" style={{ color: calc.neto_cop == null ? K.muted : K.ink }}>{copFmt(calc.neto_cop)}</strong>
        </div>
      </div>
      {bajoMinimo && <p className="text-xs" style={{ color: K.rojo }}>Está por debajo del mínimo de {usd(minimo)}: el sistema puede no dejarlo registrar.</p>}
      <div className="grid grid-cols-2 gap-3">
        <Campo label="TRM (COP por USD)" hint={trmVivo == null ? "No hay TRM cargada: escríbela" : "Viene de la TRM de hoy; puedes cambiarla"}>
          <input value={trm} onChange={(e) => { setTrm(e.target.value); setTrmTocada(true); }} inputMode="decimal" className={inputCls} style={{ borderColor: K.line }} />
        </Campo>
        <Campo label="Retención (COP)" hint={calc.retencion_invalida ? "No puede ser mayor al total" : undefined}>
          <input value={retencion} onChange={(e) => setRetencion(e.target.value)} inputMode="decimal" className={inputCls} style={{ borderColor: calc.retencion_invalida ? K.rojo : K.line }} />
        </Campo>
      </div>
      <Campo label="Referencia de la transferencia (recomendada)">
        <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      <Campo label="Enlace al comprobante (opcional)">
        <input value={comprobante} onChange={(e) => setComprobante(e.target.value)} maxLength={500} inputMode="url" placeholder="https://" className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      <Campo label="N.º de cuenta de cobro o factura (opcional)">
        <input value={soporte} onChange={(e) => setSoporte(e.target.value)} maxLength={80} className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      <Campo label="Nota (opcional)">
        <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      {registrar.isError && <p role="alert" className="text-xs" style={{ color: K.rojo }}>{(registrar.error as Error).message || "No se pudo registrar el pago"}</p>}
      <Botones onCancel={onClose}>
        <button type="button" onClick={() => registrar.mutate()} disabled={registrar.isPending || calc.retencion_invalida}
          className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.teal, color: "#fff" }}>Registrar pago</button>
      </Botones>
    </Modal>
  );
}

/* ── Datos para pagar (los ve solo la consola) ── */
function DatosFiscalesModal({ p, onClose, onCambio }: { p: Persona; onClose: () => void; onCambio: () => void }) {
  const { data, isLoading, error, refetch } = useQuery<FiscalAdmin>({
    queryKey: ["admin", "comisiones", "fiscal", p.fuente, p.referidor_id],
    queryFn: () => apiFetch<FiscalAdmin>(API_ENDPOINTS.adminComisionesFiscal(p.fuente, p.referidor_id)),
  });
  const verificar = useMutation({
    mutationFn: () => apiFetch<unknown>(API_ENDPOINTS.adminComisionesFiscalVerificar(p.fuente, p.referidor_id), { method: "POST" }),
    onSuccess: () => { toast.success("Datos marcados como verificados"); void refetch(); onCambio(); },
    onError: (e) => toast.error((e as Error).message || "No se pudo verificar"),
  });
  return (
    <Modal titulo={`Datos para pagar a ${p.nombre ?? p.email}`}>
      {isLoading ? <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>
        : error || !data ? <p role="alert" className="text-sm" style={{ color: K.rojo }}>{(error as Error | null)?.message || "Esta persona todavía no dejó sus datos"}</p>
        : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <ChipFiscal estado={data.verificado ? "verificados" : p.datos_fiscales} />
              <span style={{ color: K.muted }}>Cómo prefiere cobrar: {data.pago_metodo ? `${METODO[data.pago_metodo] ?? data.pago_metodo}${data.pago_detalle ? ` · ${data.pago_detalle}` : ""}` : "sin elegir"}</span>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
              {FISCAL_CAMPOS.map(([k, label]) => (
                <div key={k} className="contents">
                  <dt className="text-xs" style={{ color: K.muted }}>{label}</dt>
                  <dd className="break-all" style={{ color: data[k] ? K.ink : K.muted }}>{(data[k] as string | null) || "—"}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      <Botones onCancel={onClose}>
        {data && !data.verificado && (
          <button type="button" onClick={() => verificar.mutate()} disabled={verificar.isPending}
            className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.teal, color: "#fff" }}>Marcar verificados</button>
        )}
      </Botones>
    </Modal>
  );
}

/* ── Reembolsar una venta ── */
function ReembolsoModal({ it, onClose, onHecho }: { it: Item; onClose: () => void; onHecho: (r: ReembolsoResultado) => void }) {
  const [motivo, setMotivo] = useState("");
  const [monto, setMonto] = useState("");
  const valido = motivoValido(motivo) && montoReembolsoValido(monto);
  const reembolsar = useMutation({
    mutationFn: () => apiFetch<ReembolsoResultado>(API_ENDPOINTS.adminComisionesReembolsos, {
      method: "POST",
      body: JSON.stringify({ pago_ref: it.pago_ref, motivo: motivo.trim(), ...(monto.trim() ? { monto_reembolso_usd: aNumero(monto) } : {}) }),
    }),
    onSuccess: onHecho,
  });
  return (
    <Modal titulo="Reembolsar esta venta">
      <p className="text-xs" style={{ color: K.muted }}>
        {it.producto_tipo ? (PRODUCTO[it.producto_tipo] ?? it.producto_tipo) : "Venta"} de {it.cliente ?? "un cliente"}
        {it.monto_usd != null ? ` por ${usd(it.monto_usd)}` : ""} (pago <span className="font-mono">{it.pago_ref}</span>).
        {" "}Si ya le pagamos esa comisión, se le descontará de su próximo pago.
      </p>
      <Campo label="Motivo (obligatorio)" hint="Mínimo 5 caracteres">
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      <Campo label="Monto reembolsado en USD (opcional)" hint="Vacío = se reembolsa todo el pago">
        <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" className={inputCls} style={{ borderColor: montoReembolsoValido(monto) ? K.line : K.rojo }} />
      </Campo>
      {reembolsar.isError && <p role="alert" className="text-xs" style={{ color: K.rojo }}>{(reembolsar.error as Error).message || "No se pudo reembolsar"}</p>}
      <Botones onCancel={onClose}>
        <button type="button" onClick={() => reembolsar.mutate()} disabled={!valido || reembolsar.isPending || !it.pago_ref}
          className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.coral, color: "#fff" }}>Reembolsar</button>
      </Botones>
    </Modal>
  );
}

/* ── Revertir un pago registrado por error ── */
function RevertirModal({ l, onClose, onHecho }: { l: Lote; onClose: () => void; onHecho: () => void }) {
  const [motivo, setMotivo] = useState("");
  const revertir = useMutation({
    mutationFn: () => apiFetch<unknown>(API_ENDPOINTS.adminComisionesLoteRevertir(l.id), { method: "POST", body: JSON.stringify({ motivo: motivo.trim() }) }),
    onSuccess: onHecho,
  });
  return (
    <Modal titulo={`Revertir el pago #${l.id}`}>
      <p className="text-xs" style={{ color: K.muted }}>
        {usd(l.monto_usd)} a {l.nombre ?? l.codigo} del {fecha(l.fecha)}. Las {l.ventas} ventas vuelven a «por pagar». Úsalo solo si el pago se registró por error.
      </p>
      <Campo label="Motivo (obligatorio)" hint="Mínimo 5 caracteres">
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} className={inputCls} style={{ borderColor: K.line }} />
      </Campo>
      {revertir.isError && <p role="alert" className="text-xs" style={{ color: K.rojo }}>{(revertir.error as Error).message || "No se pudo revertir"}</p>}
      <Botones onCancel={onClose}>
        <button type="button" onClick={() => revertir.mutate()} disabled={!motivoValido(motivo) || revertir.isPending}
          className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.coral, color: "#fff" }}>Revertir pago</button>
      </Botones>
    </Modal>
  );
}

export function ComisionesTabla() {
  const qc = useQueryClient();
  const { valor: trm } = useTrm();
  const [estado, setEstado] = useState<Estado | "sin_monto" | "">("por_pagar");
  const [tipo, setTipo] = useState<Fuente | "">("");
  const [pagando, setPagando] = useState<Persona | null>(null);
  const [viendoDatos, setViendoDatos] = useState<Persona | null>(null);
  const [reembolsando, setReembolsando] = useState<Item | null>(null);
  const [revirtiendo, setRevirtiendo] = useState<Lote | null>(null);

  const qs = new URLSearchParams();
  if (estado) qs.set("estado", estado);
  if (tipo) qs.set("tipo", tipo);
  const { data, isLoading, error } = useQuery<Libro>({
    queryKey: ["admin", "comisiones", "libro", estado, tipo],
    queryFn: () => apiFetch<Libro>(`${API_ENDPOINTS.adminComisiones}${qs.toString() ? `?${qs}` : ""}`),
  });
  const { data: lotes } = useQuery<Lote[]>({
    queryKey: ["admin", "comisiones", "lotes", tipo],
    queryFn: () => apiFetch<Lote[]>(`${API_ENDPOINTS.adminComisionesLotes}${tipo ? `?fuente=${tipo}` : ""}`),
  });
  const refrescar = () => qc.invalidateQueries({ queryKey: ["admin", "comisiones"] });

  const editar = useMutation({
    mutationFn: ({ it, cuerpo }: { it: Item; cuerpo: { monto_usd?: number; accion?: "anular" | "reabrir"; nota?: string } }) =>
      apiFetch<Item>(API_ENDPOINTS.adminComision(it.fuente, it.id), { method: "PATCH", body: JSON.stringify(cuerpo) }),
    onSuccess: () => { void refrescar(); toast.success("Listo"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo guardar"),
  });

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  const r = data.resumen;
  const minimo = r.minimo_pago_usd;
  const cop = (n: number) => (trm ? `aprox. $${Math.round(n * trm).toLocaleString("es-CO")} COP` : undefined);
  const porPagar = data.por_persona.filter((p) => p.por_pagar_usd !== 0 || p.sin_monto > 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta titulo="Por pagar" valor={usd(r.por_pagar_usd)} sub={cop(r.por_pagar_usd)} color={K.amarillo} />
        <Tarjeta titulo="Ya pagado" valor={usd(r.pagado_usd)} sub={cop(r.pagado_usd)} color={K.teal} />
        <Tarjeta titulo="Ventas sin monto" valor={String(r.sin_monto)} sub={r.sin_monto ? "Completa el monto para calcular la comisión" : "Todo al día"} color={r.sin_monto ? K.rojo : K.teal} />
        <Tarjeta titulo="Vendido con referidos" valor={usd(r.ventas_usd)} sub={`${r.ventas} ventas`} color={K.azul} />
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold" style={{ color: K.ink }}>A quién pagarle</h3>
          {minimo ? <span className="text-xs" style={{ color: K.muted }}>Se paga desde {usd(minimo)} por persona</span> : null}
        </div>
        {porPagar.length === 0 ? (
          <p className="text-sm" style={{ color: K.muted }}>Nadie tiene comisiones por pagar.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                  <th className="px-4 py-3 font-medium">Persona</th>
                  <th className="px-4 py-3 font-medium">Cómo cobra</th>
                  <th className="px-4 py-3 font-medium">Datos fiscales</th>
                  <th className="px-4 py-3 text-right font-medium">Por pagar</th>
                  <th className="px-4 py-3 text-right font-medium">Ya pagado</th>
                  <th className="px-4 py-3 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {porPagar.map((p) => {
                  const fiscalOk = puedePagarse(p.datos_fiscales);
                  const bajo = debajoDelMinimo(p.por_pagar_usd, minimo);
                  return (
                    <tr key={`${p.fuente}-${p.referidor_id}`} className="border-b last:border-0" style={{ borderColor: K.line }}>
                      <td className="px-4 py-3">
                        <div className="font-medium" style={{ color: K.ink }}>{p.nombre ?? "—"}</div>
                        <div className="text-xs" style={{ color: K.muted }}>
                          {p.fuente === "embajador" ? "Embajador" : "Afiliado"} · <span className="font-mono">{p.codigo}</span> · {p.email}
                        </div>
                      </td>
                      <td className="px-4 py-3" style={{ color: K.ink }}>
                        {p.pago_metodo ? (
                          <><div>{METODO[p.pago_metodo] ?? p.pago_metodo}</div><div className="break-all text-xs" style={{ color: K.muted }}>{p.pago_detalle ?? "sin datos"}</div></>
                        ) : <span className="text-xs" style={{ color: K.rojo }}>Aún no dejó sus datos de pago</span>}
                      </td>
                      <td className="px-4 py-3">
                        <ChipFiscal estado={p.datos_fiscales} />
                        <div><button onClick={() => setViendoDatos(p)} className="mt-1 text-xs font-semibold underline" style={{ color: K.azul }}>Ver datos para pagar</button></div>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.ink }}>
                        <div className="font-semibold" style={{ color: p.por_pagar_usd < 0 ? K.rojo : K.ink }}>{usd(p.por_pagar_usd)}</div>
                        <div className="text-xs" style={{ color: K.muted }}>
                          {p.ventas_por_pagar - p.sin_monto} ventas{p.sin_monto > 0 && <span style={{ color: K.rojo }}> · {p.sin_monto} sin monto</span>}
                        </div>
                        {p.por_pagar_usd < 0 && <div className="text-xs" style={{ color: K.rojo }}>Saldo a nuestro favor por reembolsos</div>}
                        {bajo && p.por_pagar_usd >= 0 && <div className="text-xs" style={{ color: K.muted }}>Debajo del mínimo</div>}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.muted }}>{usd(p.pagado_usd)}</td>
                      <td className="px-4 py-3 text-right">
                        <button onClick={() => setPagando(p)} disabled={p.por_pagar_usd <= 0 || !fiscalOk}
                          title={!fiscalOk ? "Faltan sus datos fiscales" : p.por_pagar_usd <= 0 ? "No hay saldo por pagar" : "Registrar el pago"}
                          className="rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40" style={{ background: K.teal, color: "#fff" }}>
                          Registrar pago
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold" style={{ color: K.ink }}>Ventas</h3>
          <div className="flex flex-wrap items-center gap-2">
            {ESTADOS.map(([id, label]) => (
              <button key={id || "todas"} onClick={() => setEstado(id)} className="rounded-full border px-3 py-1 text-xs font-semibold"
                style={estado === id ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>{label}</button>
            ))}
            <select value={tipo} onChange={(e) => setTipo(e.target.value as Fuente | "")} aria-label="Tipo de referidor"
              className="rounded-full border px-3 py-1 text-xs font-semibold" style={{ borderColor: K.line, color: K.muted }}>
              <option value="">Afiliados y embajadores</option>
              <option value="afiliado">Solo afiliados</option>
              <option value="embajador">Solo embajadores</option>
            </select>
          </div>
        </div>
        {data.items.length === 0 ? (
          <p className="text-sm" style={{ color: K.muted }}>No hay ventas con ese filtro.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <table className="w-full min-w-[1020px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Gana</th>
                  <th className="px-4 py-3 font-medium">Venta</th>
                  <th className="px-4 py-3 text-right font-medium">Monto cobrado</th>
                  <th className="px-4 py-3 text-right font-medium">%</th>
                  <th className="px-4 py-3 text-right font-medium">Comisión</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {data.items.map((it) => {
                  const ajuste = esAjuste(it);
                  const puedeReembolsar = !ajuste && !!it.pago_ref && !it.reembolsado_at && it.liquidacion !== "anulada";
                  return (
                    <tr key={`${it.fuente}-${it.id}`} className="border-b align-top last:border-0" style={{ borderColor: K.line, background: ajuste ? "#FFF5F3" : undefined }}>
                      <td className="px-4 py-3 whitespace-nowrap" style={{ color: K.muted }}>{fecha(it.fecha)}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium" style={{ color: K.ink }}>{it.referidor_nombre ?? "—"}</div>
                        <div className="text-xs" style={{ color: K.muted }}>{it.fuente === "embajador" ? "Embajador" : "Afiliado"} · <span className="font-mono">{it.codigo}</span></div>
                      </td>
                      <td className="px-4 py-3" style={{ color: K.ink }}>
                        <div>
                          {ajuste && <span className="mr-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ background: K.coralLight, color: K.rojo }}>Reembolso</span>}
                          {it.producto_tipo ? (PRODUCTO[it.producto_tipo] ?? it.producto_tipo) : "—"}{it.producto_ref ? <span style={{ color: K.muted }}> · {it.producto_ref}</span> : null}
                        </div>
                        <div className="text-xs" style={{ color: K.muted }}>{it.pago_tipo && !ajuste ? PAGO[it.pago_tipo] : ""}{it.cliente ? `${it.pago_tipo && !ajuste ? " · " : ""}${it.cliente}` : ""}</div>
                        {it.reembolsado_at && <div className="mt-1 text-xs font-semibold" style={{ color: K.rojo }}>Reembolsado el {fecha(it.reembolsado_at)}</div>}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <FilaMonto it={it} ocupado={editar.isPending} onGuardar={(m) => editar.mutate({ it, cuerpo: { monto_usd: m } })} />
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.muted }}>{it.comision_pct != null ? `${it.comision_pct}%` : "—"}</td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums" style={{ color: ajuste || it.comision_usd == null ? K.rojo : K.ink }}>
                        {it.comision_usd == null ? "Falta monto" : usd(it.comision_usd)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                          style={it.liquidacion === "pagada" ? { background: K.tealLight, color: K.tealDeep } : it.liquidacion === "anulada" ? { background: K.coralLight, color: K.coral } : { background: "#FFF6CC", color: "#6B5300" }}>
                          {it.liquidacion === "pagada" ? "Pagada" : it.liquidacion === "anulada" ? "Anulada" : "Por pagar"}
                        </span>
                        {it.liquidacion === "pagada" && it.liquidada_at && <div className="mt-1 text-xs" style={{ color: K.muted }}>{fecha(it.liquidada_at)}</div>}
                        {it.nota && <div className="mt-1 max-w-[180px] break-words text-xs" style={{ color: K.muted }}>{it.nota}</div>}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {ajuste ? null : (
                          <span className="inline-flex flex-wrap justify-end gap-1.5">
                            {it.liquidacion === "por_pagar" && (
                              <button onClick={() => { if (window.confirm("¿Anular esta comisión? No se le pagará a la persona.")) editar.mutate({ it, cuerpo: { accion: "anular" } }); }}
                                disabled={editar.isPending} className="rounded-full border px-3 py-1 text-[11px] font-semibold disabled:opacity-50"
                                style={{ borderColor: K.coral, color: K.coral }}>Anular</button>
                            )}
                            {it.liquidacion === "pagada" && it.liquidacion_id != null && (
                              <span className="self-center text-[11px]" style={{ color: K.muted }}>Pagada en el pago #{it.liquidacion_id}</span>
                            )}
                            {((it.liquidacion === "pagada" && it.liquidacion_id == null) || it.liquidacion === "anulada") && (
                              <button onClick={() => editar.mutate({ it, cuerpo: { accion: "reabrir" } })} disabled={editar.isPending}
                                className="rounded-full border px-3 py-1 text-[11px] font-semibold disabled:opacity-50" style={{ borderColor: K.line, color: K.muted }}>Reabrir</button>
                            )}
                            {puedeReembolsar && (
                              <button onClick={() => setReembolsando(it)} className="rounded-full border px-3 py-1 text-[11px] font-semibold"
                                style={{ borderColor: K.coral, color: K.coral }}>Reembolsar</button>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: K.ink }}>Pagos hechos</h3>
        {!lotes || lotes.length === 0 ? (
          <p className="text-sm" style={{ color: K.muted }}>Todavía no se ha registrado ningún pago.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                  <th className="px-4 py-3 font-medium">Pago</th>
                  <th className="px-4 py-3 font-medium">Fecha</th>
                  <th className="px-4 py-3 font-medium">Persona</th>
                  <th className="px-4 py-3 text-right font-medium">USD</th>
                  <th className="px-4 py-3 text-right font-medium">COP neto</th>
                  <th className="px-4 py-3 font-medium">Referencia</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {lotes.map((l) => (
                  <tr key={l.id} className="border-b align-top last:border-0" style={{ borderColor: K.line, opacity: l.estado === "revertida" ? 0.65 : 1 }}>
                    <td className="px-4 py-3 font-mono text-xs" style={{ color: K.muted }}>#{l.id}</td>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ color: K.muted }}>{fecha(l.fecha)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium" style={{ color: K.ink }}>{l.nombre ?? "—"}</div>
                      <div className="text-xs" style={{ color: K.muted }}>{l.fuente === "embajador" ? "Embajador" : "Afiliado"} · <span className="font-mono">{l.codigo}</span> · {l.ventas} ventas</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.ink }}>{usd(l.monto_usd)}</td>
                    <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.ink }}>
                      {copFmt(l.neto_cop)}
                      {l.trm_cop != null && <div className="text-xs" style={{ color: K.muted }}>TRM {l.trm_cop.toLocaleString("es-CO")}{l.retencion_cop ? ` · retención ${copFmt(l.retencion_cop)}` : ""}</div>}
                    </td>
                    <td className="px-4 py-3" style={{ color: K.ink }}>
                      <div className="break-all">{l.referencia ?? "—"}</div>
                      {l.soporte_numero && <div className="text-xs" style={{ color: K.muted }}>Soporte {l.soporte_numero}</div>}
                      {l.comprobante_url && <a href={l.comprobante_url} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold underline" style={{ color: K.azul }}>Ver comprobante</a>}
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                        style={l.estado === "pagada" ? { background: K.tealLight, color: K.tealDeep } : { background: K.coralLight, color: K.coral }}>
                        {l.estado === "pagada" ? "Pagada" : "Revertida"}
                      </span>
                      {l.revertido_motivo && <div className="mt-1 max-w-[200px] break-words text-xs" style={{ color: K.muted }}>{l.revertido_motivo}</div>}
                      {l.liquidado_por && <div className="mt-1 text-xs" style={{ color: K.muted }}>{l.liquidado_por}</div>}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {l.estado === "pagada" && (
                        <button onClick={() => setRevirtiendo(l)} className="rounded-full border px-3 py-1 text-[11px] font-semibold" style={{ borderColor: K.coral, color: K.coral }}>Revertir</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {pagando && (
        <RegistrarPagoModal p={pagando} minimo={minimo} onClose={() => setPagando(null)}
          onHecho={(res) => {
            void refrescar(); setPagando(null);
            toast.success(`Pago registrado: ${usd(res.monto_usd)}${res.neto_cop != null ? ` (${copFmt(res.neto_cop)} netos)` : ""}`);
          }} />
      )}
      {viendoDatos && <DatosFiscalesModal p={viendoDatos} onClose={() => setViendoDatos(null)} onCambio={() => void refrescar()} />}
      {reembolsando && (
        <ReembolsoModal it={reembolsando} onClose={() => setReembolsando(null)}
          onHecho={(res) => {
            void refrescar(); setReembolsando(null);
            const texto = resumenReembolso(res, usd(res.total_descontado_usd));
            if (res.filas === 0) toast.info(texto); else toast.success(texto);
          }} />
      )}
      {revirtiendo && (
        <RevertirModal l={revirtiendo} onClose={() => setRevirtiendo(null)}
          onHecho={() => { void refrescar(); setRevirtiendo(null); toast.success("Pago revertido: las ventas volvieron a «por pagar»"); }} />
      )}
    </div>
  );
}
