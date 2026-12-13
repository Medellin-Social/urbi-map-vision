// Cuenta › Mis zonas: los dos productos de zona + compra del patrocinio exclusivo (COP).
// Movido desde dashboard.tsx (split mecánico). Prefijo "-": no es ruta.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, MapPinned, Plus } from "lucide-react";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { formatCOP } from "@/lib/format";
import { Name } from "@/lib/i18n";
import { useRealtorPerfil } from "@/hooks/useRealtorDashboard";
import { ZonaProductos } from "@/components/planes/ZonaProductos";
import { C } from "./_kit";
import { IconChip, Panel, TONE, inputCls, useModalA11y } from "./-ui";

// ── Cuenta › Mis zonas ─────────────────────────────────────────────────────────
// Arriba, los DOS productos de zona lado a lado (moneda y diferencia claras) para que
// el realtor no los confunda; abajo, la compra del patrocinio exclusivo (COP). El
// Preferido (USD) se compra en /planes/featured-realtor.
export function MisZonasTab() {
  return (
    <div className="space-y-6">
      <ZonaProductos
        ctaExclusivo={{ href: "#comprar-zona", label: "Elegir zona exclusiva" }}
        ctaPreferido={{ href: "/planes/featured-realtor#zona", label: "Ver cupos de Preferido" }}
      />
      <div id="comprar-zona" className="scroll-mt-32">
        <ZonasCompraTab />
      </div>
    </div>
  );
}

// ── Zonas: comprar patrocinio (self-serve) ────────────────────────────────────
// El precio es POR ZONA (varía por nivel A/B/C/D): cada comuna/barrio trae su
// precio_mensual. El backend ya NO devuelve un `precios` plano {comuna,barrio}.
type ZonaDispItem = { nombre: string; nivel: string; precio_mensual: number };
type ZonasDisp = {
  comunas: ({ cd_comuna: number } & ZonaDispItem)[];
  barrios: ({ id: number; cd_comuna: number } & ZonaDispItem)[];
  ocupadas: { comuna: string[]; barrio: string[] };
};

export function ZonasCompraTab() {
  const qc = useQueryClient();
  const { data: perfil } = useRealtorPerfil();
  const [nivel, setNivel] = useState<"comuna" | "barrio">("comuna");
  const [comunaFiltro, setComunaFiltro] = useState("");
  const [comunaSel, setComunaSel] = useState("");
  const [barrioSel, setBarrioSel] = useState("");
  const [meses, setMeses] = useState(1);
  const [confirmando, setConfirmando] = useState(false);

  const disp = useQuery<ZonasDisp>({
    queryKey: ["zonas", "disponibles"],
    queryFn: () => apiFetch<ZonasDisp>(API_ENDPOINTS.zonasDisponibles),
  });

  const comprar = useMutation({
    mutationFn: async (body: { zona_nivel: string; zona_codigo: string; meses: number }) => {
      // Pasarela existente
      const r = await apiFetch<{ checkout_url?: string; modo?: string }>(API_ENDPOINTS.zonasCheckout, { method: "POST", body: JSON.stringify(body) });
      if (r.checkout_url) { window.location.href = r.checkout_url; return; }
      await apiFetch(API_ENDPOINTS.zonasConfirmarSimulado, { method: "POST", body: JSON.stringify(body) });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["realtor", "perfil"] });
      qc.invalidateQueries({ queryKey: ["zonas", "disponibles"] });
      setComunaSel(""); setBarrioSel(""); setConfirmando(false);
      toast.success("¡Zona adquirida! Ya patrocinas esa zona.");
    },
    onError: (e) => {
      setConfirmando(false);
      const m = String((e as Error).message);
      // Sin link de pago configurado el backend cae a "simulado", que en prod está
      // deshabilitado (403): decirlo claro en vez de un error genérico.
      toast.error(/409|ya tiene patrocinador/i.test(m) ? "Esa zona ya tiene patrocinador"
        : /deshabilitada|403/i.test(m) ? "El pago en línea de esta zona aún no está activo. Escríbenos a hola@medellin.social."
        : "No se pudo completar la compra");
    },
  });

  const ocupComuna = new Set(disp.data?.ocupadas.comuna ?? []);
  const ocupBarrio = new Set(disp.data?.ocupadas.barrio ?? []);
  const barriosDeComuna = (disp.data?.barrios ?? []).filter((b) => String(b.cd_comuna) === comunaFiltro);
  const zonaCodigo = nivel === "comuna" ? comunaSel : barrioSel;
  const puede = !!zonaCodigo;
  // Zona seleccionada → su precio_mensual (varía por nivel). Sin selección, 0.
  const zonaSel = nivel === "comuna"
    ? disp.data?.comunas.find((c) => String(c.cd_comuna) === comunaSel)
    : disp.data?.barrios.find((b) => String(b.id) === barrioSel);
  const zonaNombre = zonaSel?.nombre;
  const precioMes = zonaSel?.precio_mensual ?? 0;
  const total = precioMes * meses;
  // "desde $X/mes" para el botón de nivel: el mínimo entre las zonas de ese nivel.
  const precioDesde = (lvl: "comuna" | "barrio") => {
    const arr = lvl === "comuna" ? (disp.data?.comunas ?? []) : (disp.data?.barrios ?? []);
    const ps = arr.map((z) => z.precio_mensual).filter((p) => p > 0);
    return ps.length ? Math.min(...ps) : 0;
  };
  const onConfirmar = () => comprar.mutate({ zona_nivel: nivel, zona_codigo: zonaCodigo, meses });

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_300px]">
      <div className="space-y-5">
        <Panel icon={MapPinned} tone="brand" title="Mis zonas patrocinadas" count={perfil?.zonas_patrocinadas?.length ?? 0}
          subtitle="Los inmuebles que se publiquen en estas zonas te llegan como propietarios nuevos. Solo tú las patrocinas.">
          {(perfil?.zonas_patrocinadas?.length ?? 0) === 0 ? (
            <p className="text-[13px]" style={{ color: C.muted }}>Aún no patrocinas ninguna zona. Elige una abajo.</p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {perfil!.zonas_patrocinadas.map((z) => (
                <div key={z.codigo} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ background: C.soft }}>
                  <IconChip icon={MapPinned} tone={z.nivel === "comuna" ? "brand" : "warn"} size={32} />
                  <div className="min-w-0">
                    <div className="truncate text-[13.5px] font-semibold" style={{ color: C.ink }}><Name>{z.nombre}</Name></div>
                    <div className="text-[11.5px] capitalize" style={{ color: C.muted }}>{z.nivel} · activa</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel icon={Plus} tone="info" title="Comprar patrocinio exclusivo" subtitle="Una zona = un solo patrocinador (exclusiva). Precio en pesos (COP), pago mensual recurrente.">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>1 · Nivel</div>
          <div className="mb-5 grid grid-cols-2 gap-2 sm:max-w-md">
            {(["comuna", "barrio"] as const).map((n) => {
              const on = nivel === n;
              return (
                <button
                  key={n}
                  onClick={() => { setNivel(n); setComunaSel(""); setBarrioSel(""); }}
                  aria-pressed={on}
                  className="rounded-xl p-3 text-left transition"
                  style={on
                    ? { background: TONE.brand.bg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
                    : { background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}` }}
                >
                  <div className="text-[14px] font-bold" style={{ color: C.ink }}>{n === "comuna" ? "Comuna" : "Barrio"}</div>
                  <div className="text-[12px] tabular-nums" style={{ color: on ? TONE.brand.fg : C.muted }}>
                    {precioDesde(n) > 0
                      ? <>desde {formatCOP(precioDesde(n))}/mes</>
                      : disp.isLoading ? "…" : "Precio: consúltanos"}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>2 · Zona</div>
          {nivel === "barrio" && (
            <label className="mb-3 block text-sm">
              <span className="sr-only">Filtrar por comuna</span>
              <select
                value={comunaFiltro}
                onChange={(e) => { setComunaFiltro(e.target.value); setBarrioSel(""); }}
                className={`${inputCls} w-auto rounded-xl`}
              >
                <option value="">Elegir comuna…</option>
                {(disp.data?.comunas ?? []).map((c) => (
                  <option data-i18n-skip key={c.cd_comuna} value={String(c.cd_comuna)}>{c.nombre}</option>
                ))}
              </select>
            </label>
          )}

          <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
            {nivel === "comuna"
              ? (disp.data?.comunas ?? []).map((c) => {
                  const codigo = String(c.cd_comuna);
                  return (
                    <ZonaCard key={codigo} nombre={c.nombre} precio={c.precio_mensual} ocupada={ocupComuna.has(codigo)} selected={comunaSel === codigo}
                      onClick={() => setComunaSel(codigo)} />
                  );
                })
              : barriosDeComuna.map((b) => {
                  const codigo = String(b.id);
                  return (
                    <ZonaCard key={codigo} nombre={b.nombre} precio={b.precio_mensual} ocupada={ocupBarrio.has(codigo)} selected={barrioSel === codigo}
                      onClick={() => setBarrioSel(codigo)} />
                  );
                })}
            {nivel === "barrio" && !comunaFiltro && (
              <p className="col-span-full text-[13px]" style={{ color: C.muted }}>Elige una comuna arriba para ver sus barrios.</p>
            )}
          </div>
        </Panel>
      </div>

      {/* Resumen de compra */}
      <div className="lg:sticky lg:top-32">
        <Panel title="Resumen">
          <div className="mb-1 text-[11px] font-bold uppercase tracking-wide" style={{ color: C.muted }}>3 · Duración</div>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Meses">
            {[1, 3, 6, 12].map((m) => {
              const on = meses === m;
              return (
                <button key={m} type="button" aria-pressed={on} onClick={() => setMeses(m)}
                  className="min-h-[36px] rounded-lg text-[12.5px] font-semibold transition"
                  style={on
                    ? { background: TONE.brand.bg, color: TONE.brand.fg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
                    : { background: C.card, color: C.sub, boxShadow: `inset 0 0 0 1px ${C.line}` }}>
                  {m} {m === 1 ? "mes" : "meses"}
                </button>
              );
            })}
          </div>
          <dl className="mt-4 space-y-2 text-[13px]">
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Zona</dt><dd className="truncate font-semibold" style={{ color: C.ink }}>{zonaNombre ?? "—"}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Precio</dt><dd className="tabular-nums" style={{ color: C.ink }}>{formatCOP(precioMes)}/mes</dd></div>
            <div className="flex items-baseline justify-between gap-2 pt-2" style={{ borderTop: `1px solid ${C.line}` }}>
              <dt style={{ color: C.muted }}>Total</dt><dd className="text-[20px] font-bold tabular-nums" style={{ color: C.ink }}>{formatCOP(total)}</dd>
            </div>
          </dl>
          <button onClick={() => setConfirmando(true)} disabled={!puede}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
            style={{ background: C.brand }}>
            <Plus className="h-4 w-4" /> Comprar zona
          </button>
          <p className="mt-2 text-[11px]" style={{ color: C.muted }}>(Pasarela en conexión — modo demo por ahora.)</p>
        </Panel>
      </div>

      {confirmando && zonaNombre && (
        <ConfirmarCompraModal
          zonaNombre={zonaNombre}
          nivel={nivel}
          meses={meses}
          total={total}
          loading={comprar.isPending}
          onCancel={() => setConfirmando(false)}
          onConfirm={onConfirmar}
        />
      )}
    </div>
  );
}

function ZonaCard({ nombre, precio, ocupada, selected, onClick }: { nombre: string; precio?: number; ocupada: boolean; selected: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={ocupada}
      aria-pressed={selected}
      className="rounded-xl p-3 text-left text-[13px] transition disabled:cursor-not-allowed disabled:opacity-50"
      style={selected
        ? { background: TONE.brand.bg, boxShadow: `inset 0 0 0 2px ${C.brand}` }
        : { background: C.card, boxShadow: `inset 0 0 0 1px ${C.line}` }}
    >
      <div className="truncate font-semibold" style={{ color: C.ink }}>{nombre}</div>
      {precio != null && precio > 0 && (
        <div className="text-[11px] tabular-nums" style={{ color: C.muted }}>{formatCOP(precio)}/mes</div>
      )}
      <div className="mt-0.5 flex items-center gap-1 text-[11px] font-medium" style={{ color: ocupada ? C.muted : TONE.brand.fg }}>
        {ocupada ? <Lock className="h-3 w-3" /> : selected ? <Check className="h-3 w-3" /> : null}
        {ocupada ? "Ocupada" : selected ? "Seleccionada" : "Disponible"}
      </div>
    </button>
  );
}

function ConfirmarCompraModal({
  zonaNombre, nivel, meses, total, loading, onCancel, onConfirm,
}: {
  zonaNombre: string; nivel: "comuna" | "barrio"; meses: number; total: number;
  loading: boolean; onCancel: () => void; onConfirm: () => void;
}) {
  const dialogRef = useModalA11y(onCancel);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4" onClick={onCancel} role="dialog" aria-modal="true" aria-label="Confirmar compra de zona">
      <div className="absolute inset-0 bg-black/55 backdrop-blur-[2px]" />
      <div
        ref={dialogRef}
        className="paper-theme relative flex w-full max-w-md flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{ borderColor: C.line, background: C.card }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: "rgba(15,138,79,0.12)" }}>
            <MapPinned className="h-5 w-5" style={{ color: C.brand }} />
          </span>
          <div className="min-w-0">
            <h3 className="text-[17px] font-bold tracking-tight" style={{ color: C.ink }}>Confirmar patrocinio</h3>
            <p className="mt-0.5 text-xs" style={{ color: C.muted }}>Zona exclusiva para ti mientras esté activa</p>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-col gap-3 px-6 py-5" style={{ background: C.soft }}>
          <dl className="grid gap-2 rounded-xl border p-4 text-sm" style={{ borderColor: C.line, background: C.card, boxShadow: "0 1px 2px rgba(16,24,40,0.04)" }}>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Zona</dt><dd className="font-semibold" style={{ color: C.ink }}>{zonaNombre}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Nivel</dt><dd className="font-semibold" style={{ color: C.ink }}>{nivel === "comuna" ? "Comuna" : "Barrio"}</dd></div>
            <div className="flex justify-between gap-2"><dt style={{ color: C.muted }}>Duración</dt><dd className="font-semibold" style={{ color: C.ink }}>{meses} {meses === 1 ? "mes" : "meses"}</dd></div>
            <div className="flex justify-between gap-2 border-t pt-2" style={{ borderColor: C.line }}><dt style={{ color: C.muted }}>Total</dt><dd className="text-[18px] font-bold tabular-nums" style={{ color: C.brand }}>{formatCOP(total)}</dd></div>
          </dl>
          <p className="flex items-start gap-1.5 text-[12px] leading-snug" style={{ color: C.muted }}>
            <Lock className="mt-px h-3.5 w-3.5 shrink-0" /> Al confirmar, ningún otro agente podrá patrocinar esta zona mientras esté activa.
          </p>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t px-6 py-4" style={{ borderColor: C.line, background: C.soft }}>
          <button onClick={onCancel} disabled={loading} className="inline-flex min-h-[44px] items-center justify-center rounded-lg border px-4 text-sm font-medium transition hover:bg-black/5 disabled:opacity-50" style={{ borderColor: C.line, color: C.sub }}>
            Cancelar
          </button>
          <button onClick={onConfirm} disabled={loading} className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60" style={{ background: C.brand }}>
            {loading ? "Procesando…" : "Confirmar compra"}
          </button>
        </div>
      </div>
    </div>
  );
}
