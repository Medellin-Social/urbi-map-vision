// Embajadores & Afiliados — gestión, no aprobación. Hoy ambos se auto-aprueban al
// aplicar (first-come); aquí se revisa toda su info y se activa/desactiva la cuenta.
// Activar/desactivar es cambio de privilegio → pide la contraseña del admin.
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Users, Share2, MapPinned } from "@/lib/icons";
import { Name } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { toast } from "sonner";
import { K } from "@/design/tokens";
import { usePasswordPrompt, AccessError } from "./-sections";

type Embajador = {
  id: number; codigo: string; barrio_id: number | null; barrio: string | null;
  activo: boolean; verificado: boolean; comision_pct: number | null;
  total_referidos: number | null; total_ganado_usd: number | null; created_at: string | null;
  nombre: string | null; email: string; ventas_pagadas: number; ventas_pendientes: number;
};
type Afiliado = {
  id: number; codigo_referido: string; comision_pct: number | null; total_referidos: number | null;
  activo: boolean; created_at: string | null; nombre: string | null; email: string;
  ventas_pagadas: number; referidos_pendientes: number;
};

const pct = (n: number | null) => (n == null ? "—" : `${Number(n)}%`);

function EstadoToggle({ activo, onToggle, disabled }: { activo: boolean; onToggle: () => void; disabled?: boolean }) {
  return (
    <button onClick={onToggle} disabled={disabled} title="Click para activar/desactivar"
      className="rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50"
      style={activo ? { background: K.tealLight, color: K.tealDeep } : { background: K.coralLight, color: K.coral }}>
      {activo ? "Activo" : "Inactivo"}
    </button>
  );
}

function EmbajadoresTabla() {
  const qc = useQueryClient();
  const { ask, modal } = usePasswordPrompt();
  const { data, isLoading, error } = useQuery<Embajador[]>({
    queryKey: ["admin", "embajadores"],
    queryFn: () => apiFetch<Embajador[]>(API_ENDPOINTS.adminEmbajadores),
  });
  const toggle = useMutation({
    mutationFn: ({ id, activo, password }: { id: number; activo: boolean; password: string }) =>
      apiFetch<void>(API_ENDPOINTS.adminEmbajador(id), { method: "PATCH", body: JSON.stringify({ activo, password }) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "embajadores"] }); toast.success("Embajador actualizado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const onToggle = async (e: Embajador) => {
    try {
      const password = await ask(`${e.activo ? "Desactivar" : "Activar"} al embajador ${e.nombre ?? e.email}.`);
      toggle.mutate({ id: e.id, activo: !e.activo, password });
    } catch { /* cancelado */ }
  };

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  const activos = data.filter((e) => e.activo).length;
  return (
    <div className="space-y-3">
      {modal}
      <p className="text-sm" style={{ color: K.muted }}>{data.length} embajadores · {activos} activos · uno por barrio (first-come)</p>
      {data.length === 0 ? (
        <p className="text-sm" style={{ color: K.muted }}>Aún no hay embajadores. Cuando alguien aplique y quede su barrio libre, aparece aquí.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                <th className="px-4 py-3 font-medium">Embajador</th>
                <th className="px-4 py-3 font-medium">Barrio</th>
                <th className="px-4 py-3 font-medium">Código</th>
                <th className="px-4 py-3 text-right font-medium">Comisión</th>
                <th className="px-4 py-3 text-right font-medium">Ventas</th>
                <th className="px-4 py-3 text-center font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.map((e) => (
                <tr key={e.id} className="border-b last:border-0" style={{ borderColor: K.line }}>
                  <td className="px-4 py-3">
                    <div className="font-medium" style={{ color: K.ink }}>{e.nombre ?? "—"}{e.verificado && <span className="ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold align-middle" style={{ background: K.tealLight, color: K.tealDeep }}>✓</span>}</div>
                    <div className="text-xs" style={{ color: K.muted }}>{e.email}</div>
                  </td>
                  <td className="px-4 py-3" style={{ color: K.ink }}>
                    {e.barrio ? <span className="inline-flex items-center gap-1"><MapPinned className="h-3.5 w-3.5" style={{ color: K.teal }} /><Name>{e.barrio}</Name></span> : <span style={{ color: K.muted }}>—</span>}
                  </td>
                  <td className="px-4 py-3"><span className="rounded-md px-1.5 py-0.5 text-xs font-mono" style={{ background: K.surface, color: K.ink }}>{e.codigo}</span></td>
                  <td className="px-4 py-3 text-right" style={{ color: K.muted }}>{pct(e.comision_pct)}</td>
                  <td className="px-4 py-3 text-right" style={{ color: K.ink }}>
                    {e.ventas_pagadas}
                    {e.ventas_pendientes > 0 && <span className="text-xs" style={{ color: K.muted }}> (+{e.ventas_pendientes} pend.)</span>}
                  </td>
                  <td className="px-4 py-3 text-center"><EstadoToggle activo={e.activo} onToggle={() => onToggle(e)} disabled={toggle.isPending} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function AfiliadosTabla() {
  const qc = useQueryClient();
  const { ask, modal } = usePasswordPrompt();
  const { data, isLoading, error } = useQuery<Afiliado[]>({
    queryKey: ["admin", "afiliados"],
    queryFn: () => apiFetch<Afiliado[]>(API_ENDPOINTS.adminAfiliados),
  });
  const toggle = useMutation({
    mutationFn: ({ id, activo, password }: { id: number; activo: boolean; password: string }) =>
      apiFetch<void>(API_ENDPOINTS.adminAfiliado(id), { method: "PATCH", body: JSON.stringify({ activo, password }) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "afiliados"] }); toast.success("Afiliado actualizado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const onToggle = async (a: Afiliado) => {
    try {
      const password = await ask(`${a.activo ? "Desactivar" : "Activar"} al afiliado ${a.nombre ?? a.email}.`);
      toggle.mutate({ id: a.id, activo: !a.activo, password });
    } catch { /* cancelado */ }
  };

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  const activos = data.filter((a) => a.activo).length;
  return (
    <div className="space-y-3">
      {modal}
      <p className="text-sm" style={{ color: K.muted }}>{data.length} afiliados · {activos} activos · comisión por referido pagado</p>
      {data.length === 0 ? (
        <p className="text-sm" style={{ color: K.muted }}>Aún no hay afiliados. Aparecen aquí al aplicar.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                <th className="px-4 py-3 font-medium">Afiliado</th>
                <th className="px-4 py-3 font-medium">Código</th>
                <th className="px-4 py-3 text-right font-medium">Comisión</th>
                <th className="px-4 py-3 text-right font-medium">Referidos</th>
                <th className="px-4 py-3 text-center font-medium">Estado</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id} className="border-b last:border-0" style={{ borderColor: K.line }}>
                  <td className="px-4 py-3">
                    <div className="font-medium" style={{ color: K.ink }}>{a.nombre ?? "—"}</div>
                    <div className="text-xs" style={{ color: K.muted }}>{a.email}</div>
                  </td>
                  <td className="px-4 py-3"><span className="rounded-md px-1.5 py-0.5 text-xs font-mono" style={{ background: K.surface, color: K.ink }}>{a.codigo_referido}</span></td>
                  <td className="px-4 py-3 text-right" style={{ color: K.muted }}>{pct(a.comision_pct)}</td>
                  <td className="px-4 py-3 text-right" style={{ color: K.ink }}>
                    {a.ventas_pagadas}
                    {a.referidos_pendientes > 0 && <span className="text-xs" style={{ color: K.muted }}> (+{a.referidos_pendientes} pend.)</span>}
                  </td>
                  <td className="px-4 py-3 text-center"><EstadoToggle activo={a.activo} onToggle={() => onToggle(a)} disabled={toggle.isPending} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function EmbajadoresSection() {
  const [sub, setSub] = useState<"embajadores" | "afiliados">("embajadores");
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {([["embajadores", "Embajadores", Users], ["afiliados", "Afiliados", Share2]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setSub(id)}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
            style={sub === id ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {sub === "embajadores" ? <EmbajadoresTabla /> : <AfiliadosTabla />}
    </div>
  );
}
