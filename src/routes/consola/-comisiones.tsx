// Comisiones de afiliados y embajadores. Cada venta que paga alguien referido (o vendida en el barrio de un
// embajador) queda aquí con su monto, su % y su comisión en USD. Dos cosas por hacer:
//   1) completar el monto de las ventas que llegaron sin valor (destacados manuales, Listing Member...)
//   2) pagarle a cada persona y dejarlo marcado. Marcar «pagada» solo REGISTRA: el pago real se hace por fuera.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useTrm } from "@/hooks/useTrm";
import { toast } from "sonner";
import { K } from "@/design/tokens";
import { AccessError } from "./-sections";

type Fuente = "afiliado" | "embajador";
type Estado = "por_pagar" | "pagada" | "anulada";
type Item = {
  fuente: Fuente; id: number; referidor_id: number; codigo: string; referidor_nombre: string | null;
  referidor_email: string; origen: string; producto_tipo: string | null; producto_ref: string | null;
  pago_tipo: "primero" | "recurrente" | "override" | null; monto_usd: number | null; comision_pct: number | null;
  comision_usd: number | null; liquidacion: Estado; nota: string | null; liquidada_at: string | null;
  fecha: string | null; cliente: string | null;
};
type Persona = {
  fuente: Fuente; referidor_id: number; codigo: string; nombre: string | null; email: string;
  por_pagar_usd: number; pagado_usd: number; sin_monto: number; ventas_por_pagar: number;
  pago_metodo: string | null; pago_detalle: string | null;
};
type Libro = {
  resumen: { por_pagar_usd: number; pagado_usd: number; anulado_usd: number; sin_monto: number; ventas: number; ventas_usd: number };
  por_persona: Persona[];
  items: Item[];
};

const usd = (n: number | null | undefined) =>
  n == null ? "—" : `US$${n.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "—");
const PAGO = { primero: "Primer pago", recurrente: "Pago siguiente", override: "Venta en su barrio" } as const;
const METODO: Record<string, string> = { transferencia: "Transferencia", nequi: "Nequi", daviplata: "Daviplata", paypal: "PayPal", otro: "Otra forma" };
const PRODUCTO: Record<string, string> = {
  plan: "Plan", suscripcion: "Suscripción", realtor_slot: "Agente preferido de zona", zona_patrocinada: "Zona patrocinada",
  certificacion: "Certificación de agente", inmueble_destacado: "Inmueble destacado", vista_3d: "Vista 3D",
  negocio_featured: "Negocio destacado", evento_destacado: "Evento destacado",
};
const ESTADOS: Array<[Estado | "sin_monto" | "", string]> = [
  ["por_pagar", "Por pagar"], ["sin_monto", "Falta el monto"], ["pagada", "Pagadas"], ["anulada", "Anuladas"], ["", "Todas"],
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

function FilaMonto({ it, onGuardar, ocupado }: { it: Item; onGuardar: (monto: number) => void; ocupado: boolean }) {
  const [v, setV] = useState(it.monto_usd != null ? String(it.monto_usd) : "");
  const n = Number(v.replace(",", "."));
  const valido = v.trim() !== "" && Number.isFinite(n) && n > 0 && n !== it.monto_usd;
  if (it.liquidacion === "pagada") return <span className="tabular-nums">{usd(it.monto_usd)}</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder="Monto" aria-label="Monto de la venta en USD"
        className="w-24 rounded-md border px-2 py-1 text-right text-sm tabular-nums" style={{ borderColor: it.monto_usd == null ? K.amarillo : K.line }} />
      {valido && (
        <button onClick={() => onGuardar(n)} disabled={ocupado} className="rounded-full px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
          style={{ background: K.teal, color: "#fff" }}>Guardar</button>
      )}
    </span>
  );
}

export function ComisionesTabla() {
  const qc = useQueryClient();
  const { valor: trm } = useTrm();
  const [estado, setEstado] = useState<Estado | "sin_monto" | "">("por_pagar");
  const [tipo, setTipo] = useState<Fuente | "">("");
  const [liquidando, setLiquidando] = useState<Persona | null>(null);
  const [nota, setNota] = useState("");

  const qs = new URLSearchParams();
  if (estado) qs.set("estado", estado);
  if (tipo) qs.set("tipo", tipo);
  const { data, isLoading, error } = useQuery<Libro>({
    queryKey: ["admin", "comisiones", estado, tipo],
    queryFn: () => apiFetch<Libro>(`${API_ENDPOINTS.adminComisiones}${qs.toString() ? `?${qs}` : ""}`),
  });
  const refrescar = () => qc.invalidateQueries({ queryKey: ["admin", "comisiones"] });

  const editar = useMutation({
    mutationFn: ({ it, cuerpo }: { it: Item; cuerpo: { monto_usd?: number; accion?: "pagar" | "anular" | "reabrir"; nota?: string } }) =>
      apiFetch<Item>(API_ENDPOINTS.adminComision(it.fuente, it.id), { method: "PATCH", body: JSON.stringify(cuerpo) }),
    onSuccess: () => { refrescar(); toast.success("Listo"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo guardar"),
  });
  const liquidar = useMutation({
    mutationFn: (p: Persona) =>
      apiFetch<{ ventas: number; total_usd: number; sin_monto: number }>(API_ENDPOINTS.adminComisionesLiquidar, {
        method: "POST", body: JSON.stringify({ fuente: p.fuente, referidor_id: p.referidor_id, nota: nota.trim() || undefined }),
      }),
    onSuccess: (r) => { refrescar(); setLiquidando(null); setNota(""); toast.success(`Marcadas como pagadas: ${r.ventas} ventas por ${usd(r.total_usd)}`); },
    onError: (e) => toast.error((e as Error).message || "No se pudo liquidar"),
  });

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  const r = data.resumen;
  const cop = (n: number) => (trm ? `aprox. $${Math.round(n * trm).toLocaleString("es-CO")} COP` : undefined);
  const porPagar = data.por_persona.filter((p) => p.por_pagar_usd > 0 || p.sin_monto > 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta titulo="Por pagar" valor={usd(r.por_pagar_usd)} sub={cop(r.por_pagar_usd)} color={K.amarillo} />
        <Tarjeta titulo="Ya pagado" valor={usd(r.pagado_usd)} sub={cop(r.pagado_usd)} color={K.teal} />
        <Tarjeta titulo="Ventas sin monto" valor={String(r.sin_monto)} sub={r.sin_monto ? "Completa el monto para calcular la comisión" : "Todo al día"} color={r.sin_monto ? K.rojo : K.teal} />
        <Tarjeta titulo="Vendido con referidos" valor={usd(r.ventas_usd)} sub={`${r.ventas} ventas`} color={K.azul} />
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold" style={{ color: K.ink }}>A quién pagarle</h3>
        {porPagar.length === 0 ? (
          <p className="text-sm" style={{ color: K.muted }}>Nadie tiene comisiones por pagar.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                  <th className="px-4 py-3 font-medium">Persona</th>
                  <th className="px-4 py-3 font-medium">Cómo cobra</th>
                  <th className="px-4 py-3 text-right font-medium">Por pagar</th>
                  <th className="px-4 py-3 text-right font-medium">Ya pagado</th>
                  <th className="px-4 py-3 text-right font-medium" />
                </tr>
              </thead>
              <tbody>
                {porPagar.map((p) => (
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
                    <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.ink }}>
                      <div className="font-semibold">{usd(p.por_pagar_usd)}</div>
                      <div className="text-xs" style={{ color: K.muted }}>{p.ventas_por_pagar - p.sin_monto} ventas{p.sin_monto > 0 && <span style={{ color: K.rojo }}> · {p.sin_monto} sin monto</span>}</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.muted }}>{usd(p.pagado_usd)}</td>
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => { setLiquidando(p); setNota(""); }} disabled={p.por_pagar_usd <= 0}
                        className="rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-40" style={{ background: K.teal, color: "#fff" }}>
                        Marcar pagado
                      </button>
                    </td>
                  </tr>
                ))}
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
            <table className="w-full min-w-[980px] text-sm">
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
                {data.items.map((it) => (
                  <tr key={`${it.fuente}-${it.id}`} className="border-b align-top last:border-0" style={{ borderColor: K.line }}>
                    <td className="px-4 py-3 whitespace-nowrap" style={{ color: K.muted }}>{fecha(it.fecha)}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium" style={{ color: K.ink }}>{it.referidor_nombre ?? "—"}</div>
                      <div className="text-xs" style={{ color: K.muted }}>{it.fuente === "embajador" ? "Embajador" : "Afiliado"} · <span className="font-mono">{it.codigo}</span></div>
                    </td>
                    <td className="px-4 py-3" style={{ color: K.ink }}>
                      <div>{it.producto_tipo ? (PRODUCTO[it.producto_tipo] ?? it.producto_tipo) : "—"}{it.producto_ref ? <span style={{ color: K.muted }}> · {it.producto_ref}</span> : null}</div>
                      <div className="text-xs" style={{ color: K.muted }}>{it.pago_tipo ? PAGO[it.pago_tipo] : ""}{it.cliente ? ` · ${it.cliente}` : ""}</div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <FilaMonto it={it} ocupado={editar.isPending} onGuardar={(m) => editar.mutate({ it, cuerpo: { monto_usd: m } })} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums" style={{ color: K.muted }}>{it.comision_pct != null ? `${it.comision_pct}%` : "—"}</td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums" style={{ color: it.comision_usd == null ? K.rojo : K.ink }}>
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
                      {it.liquidacion === "por_pagar" ? (
                        <span className="inline-flex gap-1.5">
                          <button onClick={() => editar.mutate({ it, cuerpo: { accion: "pagar" } })} disabled={editar.isPending || it.comision_usd == null}
                            title={it.comision_usd == null ? "Primero completa el monto" : "Marcar como pagada"}
                            className="rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-40" style={{ background: K.teal, color: "#fff" }}>Pagar</button>
                          <button onClick={() => { if (window.confirm("¿Anular esta comisión? No se le pagará a la persona.")) editar.mutate({ it, cuerpo: { accion: "anular" } }); }}
                            disabled={editar.isPending} className="rounded-full border px-3 py-1 text-[11px] font-semibold disabled:opacity-50"
                            style={{ borderColor: K.coral, color: K.coral }}>Anular</button>
                        </span>
                      ) : (
                        <button onClick={() => editar.mutate({ it, cuerpo: { accion: "reabrir" } })} disabled={editar.isPending}
                          className="rounded-full border px-3 py-1 text-[11px] font-semibold disabled:opacity-50" style={{ borderColor: K.line, color: K.muted }}>Reabrir</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {liquidando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,32,29,.45)" }}>
          <div className="w-full max-w-md space-y-3 rounded-xl p-5" style={{ background: "#FFFFFF" }}>
            <p className="text-sm font-medium" style={{ color: K.ink }}>
              Marcar como pagado: {usd(liquidando.por_pagar_usd)} a {liquidando.nombre ?? liquidando.email}
            </p>
            <p className="text-xs" style={{ color: K.muted }}>
              Esto solo deja el registro: el pago lo haces tú por fuera ({liquidando.pago_metodo ? `${METODO[liquidando.pago_metodo] ?? liquidando.pago_metodo}: ${liquidando.pago_detalle ?? "sin datos"}` : "todavía no dejó sus datos de pago"}).
              {liquidando.sin_monto > 0 && ` Las ${liquidando.sin_monto} ventas sin monto no se incluyen.`}
            </p>
            <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={500} placeholder="Nota (opcional): por ejemplo, Nequi 27 dic"
              className="w-full rounded-md border p-2 text-sm" style={{ borderColor: K.line }} />
            <div className="flex justify-end gap-2">
              <button onClick={() => setLiquidando(null)} className="rounded-full border px-4 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.muted }}>Cancelar</button>
              <button onClick={() => liquidar.mutate(liquidando)} disabled={liquidar.isPending}
                className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.teal, color: "#fff" }}>Ya les pagué</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
