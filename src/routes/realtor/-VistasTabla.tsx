import { useState } from "react";
import { useT, useLang } from "@/lib/i18n";
import { C } from "./_kit";
import { useVistasGuardadas, useActualizarVista, useEliminarVista } from "@/hooks/useRealtorDashboard";
import type { VistaGuardada } from "@/lib/realtorApi";

// Tabla bajo la comparación/simulación: dos segmentos — ⭐ Guardados y 🕘 Historial.
// El historial se registra solo en cada corrida (ver auto-log en los tabs). "Guardar"
// promueve una fila del historial a guardada (con nombre). Borrar pide confirmación
// (no un ✕ suelto). Todo es/en vía useT.
export function VistasTabla({ tipo, onOpen, filterModo }: {
  tipo: "comparador" | "simulador";
  onOpen: (v: VistaGuardada) => void;
  filterModo?: string;
}) {
  const t = useT();
  const { lang } = useLang();
  const { data: all = [] } = useVistasGuardadas(tipo);
  const actualizar = useActualizarVista(tipo);
  const eliminar = useEliminarVista(tipo);
  const [editId, setEditId] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [abierto, setAbierto] = useState(false);

  const vistas = filterModo ? all.filter((v) => (v.payload as { modo?: string }).modo === filterModo) : all;
  const guardados = vistas.filter((v) => v.guardado);
  const historial = vistas.filter((v) => !v.guardado);

  const fechaStr = (iso: string) =>
    new Date(iso).toLocaleString(lang === "en" ? "en-US" : "es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  const abrirEdicion = (v: VistaGuardada) => { setEditId(v.id); setNombre(v.nombre ?? ""); };
  const confirmarGuardar = () => {
    const n = nombre.trim();
    if (!n || !editId) return;
    actualizar.mutate({ id: editId, patch: { guardado: true, nombre: n } }, { onSuccess: () => { setEditId(null); setNombre(""); } });
  };
  const borrar = (v: VistaGuardada) => {
    const etiqueta = v.nombre || t("esta vista", "this view");
    if (window.confirm(t(`¿Eliminar "${etiqueta}"? No se puede deshacer.`, `Delete "${etiqueta}"? This can't be undone.`))) {
      eliminar.mutate(v.id);
    }
  };

  const act = "inline-flex min-h-[36px] items-center whitespace-nowrap rounded-lg px-2.5 text-[11.5px] font-semibold transition hover:opacity-85 disabled:opacity-50 sm:min-h-[30px]";

  const Fila = ({ v }: { v: VistaGuardada }) => (
    <tr style={{ borderTop: `1px solid ${C.line}` }}>
      <td className="py-2.5 pl-3 pr-2 align-middle">
        {editId === v.id ? (
          <div className="flex flex-wrap items-center gap-2">
            <input
              autoFocus value={nombre} maxLength={120}
              onChange={(e) => setNombre(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") confirmarGuardar(); if (e.key === "Escape") { setEditId(null); setNombre(""); } }}
              placeholder={t("Ponle un nombre…", "Give it a name…")} aria-label={t("Nombre", "Name")}
              className="min-h-[32px] w-48 rounded-lg border px-2.5 text-[12.5px] outline-none focus:ring-2 focus:ring-primary/25"
              style={{ borderColor: C.line, color: C.ink, background: "#fff" }}
            />
            <button onClick={confirmarGuardar} disabled={!nombre.trim() || actualizar.isPending} className={`${act} text-white`} style={{ background: C.brand }}>
              {t("Guardar", "Save")}
            </button>
            <button onClick={() => { setEditId(null); setNombre(""); }} className={act} style={{ border: `1px solid ${C.line}`, color: C.sub }}>
              {t("Cancelar", "Cancel")}
            </button>
          </div>
        ) : (
          // Celular: nombre + fecha apilados en la misma celda (la columna de fecha se oculta).
          <button onClick={() => onOpen(v)} className="flex flex-col text-left hover:underline" title={t("Abrir", "Open")}>
            <span className="text-[13px] font-semibold leading-snug" style={{ color: C.ink }} data-i18n-skip>{v.nombre || t("(sin nombre)", "(no name)")}</span>
            <span className="text-[11px] tabular-nums sm:hidden" style={{ color: C.muted }} data-i18n-skip>{fechaStr(v.created_at)}</span>
          </button>
        )}
      </td>
      <td className="hidden py-2.5 px-2 align-middle text-[11.5px] tabular-nums whitespace-nowrap sm:table-cell" style={{ color: C.muted }} data-i18n-skip>{fechaStr(v.created_at)}</td>
      <td className="py-2.5 pr-3 pl-1 align-middle sm:pl-2">
        {editId === v.id ? null : (
          // Celular: una sola línea con botones compactos (⭐ y 🗑 sin texto); escritorio igual que antes.
          <div className="flex flex-nowrap justify-end gap-1.5">
            <button onClick={() => onOpen(v)} className={act} style={{ border: `1px solid ${C.line}`, color: C.ink }}>{t("Abrir", "Open")}</button>
            {!v.guardado && (
              <button onClick={() => abrirEdicion(v)} className={`${act} text-white`} style={{ background: C.brand }} aria-label={t("Guardar", "Save")}>
                ⭐<span className="ml-1 hidden sm:inline">{t("Guardar", "Save")}</span>
              </button>
            )}
            <button onClick={() => borrar(v)} disabled={eliminar.isPending} className={act} style={{ border: `1px solid ${C.line}`, color: C.muted }} aria-label={t("Eliminar", "Delete")}>
              <span className="sm:hidden" aria-hidden>🗑</span><span className="hidden sm:inline">{t("Eliminar", "Delete")}</span>
            </button>
          </div>
        )}
      </td>
    </tr>
  );

  const Seccion = ({ titulo, rows }: { titulo: string; rows: VistaGuardada[] }) => (
    <div>
      <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted, background: C.soft, borderTop: `1px solid ${C.line}` }}>{titulo}</div>
      <table className="w-full border-collapse">
        <tbody>{rows.map((v) => <Fila key={v.id} v={v} />)}</tbody>
      </table>
    </div>
  );

  // Siempre arranca plegado (no se recuerda): ocupaba mucho y casi no se consulta.
  // El encabezado dice cuántas hay para que se sepa qué hay sin abrirlo.
  const resumen = [
    guardados.length > 0 && `${guardados.length} ${t(guardados.length === 1 ? "guardada" : "guardadas", "saved")}`,
    historial.length > 0 && `${historial.length} ${t("en historial", "in history")}`,
  ].filter(Boolean).join(" · ");

  return (
    <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
      <button type="button" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto}
        className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition hover:opacity-85">
        <span className="min-w-0">
          <span className="block text-[13px] font-bold tracking-tight" style={{ color: C.ink }}>{t("Historial y guardados", "History & saved")}</span>
          {resumen && <span className="block truncate text-[11.5px]" style={{ color: C.muted }} data-i18n-skip>{resumen}</span>}
        </span>
        <span className="shrink-0 text-[12px] font-semibold" style={{ color: C.brand }}>
          {abierto ? t("Ocultar ▴", "Hide ▴") : t("Ver ▾", "Show ▾")}
        </span>
      </button>
      {!abierto ? null : vistas.length === 0 ? (
        <p className="px-3 pb-4 text-[12.5px]" style={{ color: C.muted }}>
          {tipo === "comparador"
            ? t("Aún no hay comparaciones. Las que hagas aparecerán aquí.", "No comparisons yet. The ones you run will show up here.")
            : t("Aún no hay simulaciones. Las que corras aparecerán aquí.", "No simulations yet. The ones you run will show up here.")}
        </p>
      ) : (
        <div>
          {guardados.length > 0 && <Seccion titulo={`⭐ ${t("Guardados", "Saved")}`} rows={guardados} />}
          {historial.length > 0 && <Seccion titulo={`🕘 ${t("Historial", "History")}`} rows={historial} />}
        </div>
      )}
    </div>
  );
}
