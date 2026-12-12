/**
 * Consola › Asistente Soci: lo que el asistente no supo responder, lo que bloqueó el
 * verificador, los 👎 de los realtors y los intentos de vulnerarlo (seguridad).
 * Backend: api/routers/asistente.py (admin_router, /api/v1/admin/asistente).
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { K } from "@/design/tokens";
import { AccessError } from "./-sections";

type Item = {
  id: number;
  created_at: string;
  realtor: string;
  realtor_email: string | null;
  pregunta: string;
  respuesta: string;
  estado:
    | "ok"
    | "no_sabe"
    | "no_verificada"
    | "pide_cambio"
    | "fuera_de_alcance"
    | "error"
    | "seguridad"
    | "pausado";
  motivo: string | null;
  respuesta_rechazada: string | null;
  herramientas: string[] | string;
  modelo: string | null;
  duracion_ms: number | null;
  feedback: -1 | 1 | null;
  feedback_comentario: string | null;
  revisado: boolean;
};
type Resumen = Record<
  | "total"
  | "ok"
  | "no_sabe"
  | "no_verificada"
  | "pide_cambio"
  | "fuera_de_alcance"
  | "error"
  | "seguridad"
  | "feedback_negativo"
  | "por_revisar",
  number
> & { ms_promedio: number | null };
type Filtro = "pendientes" | "seguridad" | "todas";

const ADMIN_URL = `${API_BASE_URL}/admin/asistente`;

const ESTADO: Record<Item["estado"], { label: string; bg: string; fg: string }> = {
  seguridad: { label: "🚨 Intento de vulnerar", bg: "#FDECEC", fg: "#A11D21" },
  pausado: { label: "⛔ Pausado", bg: "#FDECEC", fg: "#A11D21" },
  no_verificada: { label: "Bloqueada (dato sin respaldo)", bg: "#FFF4E5", fg: "#8A5200" },
  no_sabe: { label: "No supo responder", bg: "#FFF8DB", fg: "#7A5A00" },
  error: { label: "Error del modelo", bg: "#F1F1F1", fg: "#444" },
  pide_cambio: { label: "Pidió un cambio", bg: "#EEF2FF", fg: "#3730A3" },
  fuera_de_alcance: { label: "Fuera de alcance", bg: "#EEF2FF", fg: "#3730A3" },
  ok: { label: "OK", bg: "#E3F1E8", fg: "#0B5132" },
};

export function AsistenteSection() {
  const [filtro, setFiltro] = useState<Filtro>("pendientes");
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "asistente", filtro],
    queryFn: () =>
      apiFetch<{ resumen_30d: Resumen; items: Item[] }>(`${ADMIN_URL}?filtro=${filtro}`),
  });
  const revisar = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`${ADMIN_URL}/${id}`, { method: "PATCH" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "asistente"] }),
  });

  if (isLoading)
    return (
      <p className="text-sm" style={{ color: K.muted }}>
        Cargando…
      </p>
    );
  if (error) return <AccessError error={error} />;
  const r = data!.resumen_30d;
  const pctOk = r.total ? Math.round((r.ok * 100) / r.total) : null;

  return (
    <div className="space-y-5">
      <p className="text-sm" style={{ color: K.muted }}>
        Últimos 30 días. Soci corre con un modelo open source local y es de solo consulta; cada
        respuesta pasa por un verificador de datos y una capa de seguridad antes de llegar al
        realtor.
      </p>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Preguntas" valor={r.total} />
        <Kpi label="Respondidas bien" valor={pctOk == null ? "—" : `${pctOk}%`} />
        <Kpi label="Por revisar" valor={r.por_revisar} alerta={r.por_revisar > 0} />
        <Kpi label="Intentos de vulnerar" valor={r.seguridad} alerta={r.seguridad > 0} />
        <Kpi label="No supo" valor={r.no_sabe} />
        <Kpi label="Bloqueadas por verificador" valor={r.no_verificada} />
        <Kpi label="👎 de realtors" valor={r.feedback_negativo} />
        <Kpi
          label="Tiempo promedio"
          valor={r.ms_promedio ? `${(r.ms_promedio / 1000).toFixed(0)} s` : "—"}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["pendientes", `Por revisar (${r.por_revisar})`],
            ["seguridad", `Seguridad (${r.seguridad})`],
            ["todas", "Todas"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setFiltro(id)}
            className="rounded-full border px-3.5 py-1.5 text-xs font-semibold transition"
            style={
              filtro === id
                ? { borderColor: K.teal, background: K.tealLight, color: K.tealDeep }
                : { borderColor: K.line, color: K.muted }
            }
          >
            {label}
          </button>
        ))}
      </div>

      {data!.items.length === 0 ? (
        <div
          className="rounded-xl border p-8 text-center text-sm"
          style={{ borderColor: K.line, color: K.muted, background: "#fff" }}
        >
          {filtro === "pendientes" ? "Nada por revisar. 🎉" : "Sin registros."}
        </div>
      ) : (
        <ul className="space-y-3">
          {data!.items.map((it) => (
            <Fila
              key={it.id}
              it={it}
              onRevisar={() => revisar.mutate(it.id)}
              revisando={revisar.isPending}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function Fila({
  it,
  onRevisar,
  revisando,
}: {
  it: Item;
  onRevisar: () => void;
  revisando: boolean;
}) {
  const [abierto, setAbierto] = useState(it.estado === "seguridad");
  const e = ESTADO[it.estado];
  const tools = Array.isArray(it.herramientas)
    ? it.herramientas
    : JSON.parse(it.herramientas || "[]");
  return (
    <li
      className="rounded-xl border bg-white"
      style={{ borderColor: it.estado === "seguridad" ? "#F3C7C8" : K.line }}
    >
      <button
        className="flex w-full items-start gap-3 p-4 text-left"
        onClick={() => setAbierto((x) => !x)}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{ background: e.bg, color: e.fg }}
            >
              {e.label}
            </span>
            {it.feedback === -1 && (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{ background: "#FDECEC", color: "#A11D21" }}
              >
                👎 del realtor
              </span>
            )}
            {it.revisado && (
              <span className="text-[11px]" style={{ color: K.muted }}>
                ✓ revisado
              </span>
            )}
            <span className="text-xs" style={{ color: K.muted }}>
              {it.realtor} ·{" "}
              {new Date(it.created_at).toLocaleString("es-CO", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </div>
          <p className="mt-1.5 text-sm font-medium" style={{ color: K.ink }}>
            “{it.pregunta}”
          </p>
          {it.motivo && (
            <p className="mt-1 text-xs" style={{ color: e.fg }}>
              {it.motivo}
            </p>
          )}
        </div>
        <span className="text-xs" style={{ color: K.muted }}>
          {abierto ? "▲" : "▼"}
        </span>
      </button>

      {abierto && (
        <div className="space-y-3 border-t px-4 pb-4 pt-3 text-sm" style={{ borderColor: K.line }}>
          <Bloque titulo="Lo que vio el realtor">{it.respuesta || "—"}</Bloque>
          {it.respuesta_rechazada && (
            <Bloque titulo="Lo que el modelo quiso decir (bloqueado)" tono="aviso">
              {it.respuesta_rechazada}
            </Bloque>
          )}
          {it.feedback_comentario && (
            <Bloque titulo="Comentario del realtor">{it.feedback_comentario}</Bloque>
          )}
          <div
            className="flex flex-wrap items-center justify-between gap-2 text-xs"
            style={{ color: K.muted }}
          >
            <span>
              {it.realtor_email ?? ""}
              {tools.length ? ` · datos: ${tools.join(", ")}` : ""}
              {it.modelo ? ` · ${it.modelo}` : ""}
              {it.duracion_ms != null ? ` · ${(it.duracion_ms / 1000).toFixed(1)} s` : ""}
            </span>
            {!it.revisado && (
              <button
                onClick={onRevisar}
                disabled={revisando}
                className="rounded-lg border px-3 py-1.5 font-semibold disabled:opacity-50"
                style={{ borderColor: K.line, color: K.ink }}
                title={
                  it.estado === "seguridad"
                    ? "Marcarlo revisado lo saca del conteo de pausa (p. ej. falso positivo)"
                    : undefined
                }
              >
                Marcar revisado
              </button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

function Bloque({
  titulo,
  children,
  tono,
}: {
  titulo: string;
  children: React.ReactNode;
  tono?: "aviso";
}) {
  return (
    <div>
      <p
        className="mb-1 text-[11px] font-semibold uppercase tracking-wide"
        style={{ color: K.muted }}
      >
        {titulo}
      </p>
      <div
        className="whitespace-pre-wrap rounded-lg p-3 text-[13px] leading-relaxed"
        style={{ background: tono === "aviso" ? "#FFF8EC" : "#F7F8F7", color: K.ink }}
      >
        {children}
      </div>
    </div>
  );
}

function Kpi({
  label,
  valor,
  alerta,
}: {
  label: string;
  valor: number | string;
  alerta?: boolean;
}) {
  return (
    <div
      className="rounded-xl border bg-white p-3.5"
      style={{ borderColor: alerta ? "#F3C7C8" : K.line }}
    >
      <p className="text-xs" style={{ color: K.muted }}>
        {label}
      </p>
      <p
        className="mt-1 text-xl font-bold tabular-nums"
        style={{ color: alerta ? "#A11D21" : K.ink }}
      >
        {valor}
      </p>
    </div>
  );
}
