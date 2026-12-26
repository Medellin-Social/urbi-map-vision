// Embajadores & Afiliados. Nadie queda activo al aplicar: la solicitud llega a la pestaña «Solicitudes»
// y recién al aprobarla se crean la cuenta, el código y el panel. Las otras dos pestañas gestionan a
// los ya aprobados (activar/desactivar es cambio de privilegio → pide la contraseña del admin).
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Users, Share2, MapPinned, Inbox } from "@/lib/icons";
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
      <p className="text-sm" style={{ color: K.muted }}>{data.length} embajadores · {activos} activos · uno por barrio</p>
      {data.length === 0 ? (
        <p className="text-sm" style={{ color: K.muted }}>Aún no hay embajadores. Aparecen aquí cuando apruebas su solicitud.</p>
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
        <p className="text-sm" style={{ color: K.muted }}>Aún no hay afiliados. Aparecen aquí cuando apruebas su solicitud.</p>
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


type Solicitud = {
  fuente: string; id: number; tipo: "embajador" | "afiliado" | "pasante"; nombre: string; email: string;
  telefono: string | null; detalle: string | null; barrio: string | null; estado: string; codigo: string | null;
  motivo: string | null; redes: string | null; experiencia: string | null; motivacion: string | null;
  codigo_solicitado: string | null; created_at: string | null;
};

function SolicitudesTabla() {
  const qc = useQueryClient();
  const [verTodas, setVerTodas] = useState(false);
  const [rechazando, setRechazando] = useState<Solicitud | null>(null);
  const [motivo, setMotivo] = useState("");
  const { data, isLoading, error } = useQuery<{ aplicaciones: Solicitud[] }>({
    queryKey: ["admin", "solicitudes-referidores"],
    queryFn: () => apiFetch<{ aplicaciones: Solicitud[] }>(API_ENDPOINTS.adminAplicaciones),
  });
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["admin", "solicitudes-referidores"] });
    qc.invalidateQueries({ queryKey: ["admin", "embajadores"] });
    qc.invalidateQueries({ queryKey: ["admin", "afiliados"] });
  };
  const aprobar = useMutation({
    mutationFn: (id: number) => apiFetch<{ codigo: string }>(API_ENDPOINTS.adminAplicacionAprobar(id), { method: "POST" }),
    onSuccess: (r) => { refrescar(); toast.success(`Aprobada. Código: ${r.codigo}`); },
    onError: (e) => toast.error((e as Error).message || "No se pudo aprobar"),
  });
  const rechazar = useMutation({
    mutationFn: ({ id, motivo }: { id: number; motivo: string }) =>
      apiFetch<void>(API_ENDPOINTS.adminAplicacionRechazar(id), { method: "POST", body: JSON.stringify({ motivo }) }),
    onSuccess: () => { refrescar(); setRechazando(null); setMotivo(""); toast.success("Solicitud rechazada"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo rechazar"),
  });

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  // Solo referidores (embajador/afiliado); las pasantías tienen su propia gestión.
  const todas = data.aplicaciones.filter((a) => a.fuente === "referidor");
  const pendientes = todas.filter((a) => a.estado === "nuevo" || a.estado === "revisando");
  const lista = verTodas ? todas : pendientes;
  const estadoStyle = (e: string) =>
    e === "aprobado" ? { background: K.tealLight, color: K.tealDeep }
    : e === "rechazado" ? { background: K.coralLight, color: K.coral }
    : { background: K.surface, color: K.ink };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" style={{ color: K.muted }}>
          {pendientes.length} por revisar · nadie queda activo hasta que lo apruebas aquí
        </p>
        <button onClick={() => setVerTodas((v) => !v)} className="rounded-full border px-3 py-1 text-xs font-semibold"
          style={{ borderColor: K.line, color: K.muted }}>
          {verTodas ? "Ver solo pendientes" : `Ver todas (${todas.length})`}
        </button>
      </div>
      {lista.length === 0 ? (
        <p className="text-sm" style={{ color: K.muted }}>
          {verTodas ? "Todavía nadie ha aplicado." : "No hay solicitudes por revisar."}
        </p>
      ) : (
        <div className="space-y-3">
          {lista.map((s) => {
            const pendiente = s.estado === "nuevo" || s.estado === "revisando";
            return (
              <div key={s.id} className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-medium" style={{ color: K.ink }}>
                      {s.nombre}{" "}
                      <span className="ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase" style={{ background: K.surface, color: K.muted }}>{s.tipo}</span>
                    </div>
                    <div className="text-xs" style={{ color: K.muted }}>
                      {s.email}{s.telefono ? ` · ${s.telefono}` : ""}{s.created_at ? ` · ${new Date(s.created_at).toLocaleDateString("es-CO")}` : ""}
                    </div>
                  </div>
                  <span className="rounded-full px-2.5 py-1 text-[11px] font-semibold" style={estadoStyle(s.estado)}>{s.estado}</span>
                </div>
                <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
                  {s.barrio && <div><dt className="text-xs" style={{ color: K.muted }}>Barrio</dt><dd style={{ color: K.ink }}><Name>{s.barrio}</Name></dd></div>}
                  {s.codigo_solicitado && <div><dt className="text-xs" style={{ color: K.muted }}>Código que pidió</dt><dd className="font-mono" style={{ color: K.ink }}>{s.codigo_solicitado}</dd></div>}
                  {s.detalle && <div><dt className="text-xs" style={{ color: K.muted }}>Canal principal</dt><dd style={{ color: K.ink }}>{s.detalle}</dd></div>}
                  {s.redes && <div className="sm:col-span-2"><dt className="text-xs" style={{ color: K.muted }}>Redes / perfiles</dt><dd className="break-words" style={{ color: K.ink }}>{s.redes}</dd></div>}
                  {s.motivacion && <div className="sm:col-span-2"><dt className="text-xs" style={{ color: K.muted }}>Por qué quiere ser {s.tipo}</dt><dd style={{ color: K.ink }}>{s.motivacion}</dd></div>}
                  {s.experiencia && <div className="sm:col-span-2"><dt className="text-xs" style={{ color: K.muted }}>Experiencia</dt><dd style={{ color: K.ink }}>{s.experiencia}</dd></div>}
                  {s.codigo && <div><dt className="text-xs" style={{ color: K.muted }}>Código asignado</dt><dd className="font-mono" style={{ color: K.ink }}>{s.codigo}</dd></div>}
                  {s.estado === "rechazado" && s.motivo && <div className="sm:col-span-2"><dt className="text-xs" style={{ color: K.muted }}>Motivo del rechazo</dt><dd style={{ color: K.ink }}>{s.motivo}</dd></div>}
                </dl>
                {pendiente && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={() => aprobar.mutate(s.id)} disabled={aprobar.isPending}
                      className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                      style={{ background: K.teal, color: "#fff" }}>Aprobar</button>
                    <button onClick={() => { setRechazando(s); setMotivo(""); }} disabled={rechazar.isPending}
                      className="rounded-full border px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                      style={{ borderColor: K.coral, color: K.coral }}>Rechazar</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {rechazando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,32,29,.45)" }}>
          <div className="w-full max-w-md space-y-3 rounded-xl p-5" style={{ background: "#FFFFFF" }}>
            <p className="text-sm font-medium" style={{ color: K.ink }}>Rechazar la solicitud de {rechazando.nombre}</p>
            <p className="text-xs" style={{ color: K.muted }}>Le llega por correo y la ve en su panel. Escribe el motivo con respeto y de forma concreta.</p>
            <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={500}
              className="w-full rounded-md border p-2 text-sm" style={{ borderColor: K.line }} placeholder="Ej: no encontramos actividad en las redes que compartiste" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setRechazando(null)} className="rounded-full border px-4 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.muted }}>Cancelar</button>
              <button onClick={() => rechazar.mutate({ id: rechazando.id, motivo: motivo.trim() })}
                disabled={motivo.trim().length < 3 || rechazar.isPending}
                className="rounded-full px-4 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ background: K.coral, color: "#fff" }}>Rechazar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function EmbajadoresSection() {
  const [sub, setSub] = useState<"solicitudes" | "embajadores" | "afiliados">("solicitudes");
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {([["solicitudes", "Solicitudes", Inbox], ["embajadores", "Embajadores", Users], ["afiliados", "Afiliados", Share2]] as const).map(([id, label, Icon]) => (
          <button key={id} onClick={() => setSub(id)}
            className="inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
            style={sub === id ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            <Icon className="h-3.5 w-3.5" /> {label}
          </button>
        ))}
      </div>
      {sub === "solicitudes" ? <SolicitudesTabla /> : sub === "embajadores" ? <EmbajadoresTabla /> : <AfiliadosTabla />}
    </div>
  );
}
