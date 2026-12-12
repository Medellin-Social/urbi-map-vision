// Leads por visita en formato calendario (como Google Calendar).
// Escritorio: semana (lun–dom) con las visitas en su hora. Celular: un día a la vez
// con una tira de la semana arriba. Tocar una visita muestra su tarjeta completa
// (las mismas acciones de la lista). Sincronización con Google sin conectar cuenta:
// suscripción .ics (todas las visitas) + "Agregar a Google Calendar" por visita.
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, Calendar, Check, Globe2 } from "@/lib/icons";
import { API_BASE_URL } from "@/config/api";
import { realtorApi, type VisitaSolicitud } from "@/lib/realtorApi";
import { C } from "./_kit";
import { TONE } from "./-ui";

const H_INI = 7;   // 7 a. m.
const H_FIN = 21;  // 9 p. m.
const ALTO_H = 52; // px por hora
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const inicioSemana = (d: Date) => {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); // lunes
  return x;
};
const masDias = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const mismoDia = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const hora = (d: Date) => d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

// Solo las que ocupan agenda: confirmadas y por confirmar con fecha propuesta.
const enCalendario = (v: VisitaSolicitud) => !!v.fecha_visita && (v.estado === "confirmada" || v.estado === "pendiente");

const estilo = (v: VisitaSolicitud) => v.estado === "confirmada"
  ? { background: TONE.info.bg, border: `1px solid ${TONE.info.line}`, color: TONE.info.fg }
  : { background: TONE.warn.bg, border: `1px dashed ${TONE.warn.line}`, color: TONE.warn.fg };

/** Enlace "Agregar a Google Calendar" de UNA visita (sin conectar cuenta). */
export function googleCalendarUrl(v: VisitaSolicitud): string | null {
  if (!v.fecha_visita) return null;
  const ini = new Date(v.fecha_visita);
  const fin = new Date(ini.getTime() + 60 * 60 * 1000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const detalle = [`Inmueble: ${v.listing_titulo}`, v.telefono && `Teléfono: ${v.telefono}`, v.email && `Correo: ${v.email}`, v.mensaje && `Mensaje: ${v.mensaje}`]
    .filter(Boolean).join("\n");
  const q = new URLSearchParams({
    action: "TEMPLATE", text: `Visita: ${v.nombre}`, dates: `${f(ini)}/${f(fin)}`, details: detalle,
    location: [v.direccion, v.barrio].filter(Boolean).join(" · "), ctz: "America/Bogota",
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

export function CalendarioVisitas({ visitas, isMobile, detalle }: {
  visitas: VisitaSolicitud[];
  isMobile: boolean;
  /** Tarjeta completa de la visita (con sus acciones), la misma de la lista. */
  detalle: (v: VisitaSolicitud) => React.ReactNode;
}) {
  const hoy = new Date();
  const [semana, setSemana] = useState(() => inicioSemana(hoy));
  const [dia, setDia] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const [sel, setSel] = useState<string | null>(null);

  const eventos = useMemo(() => visitas.filter(enCalendario)
    .map((v) => ({ v, ini: new Date(v.fecha_visita!) }))
    .sort((a, b) => a.ini.getTime() - b.ini.getTime()), [visitas]);
  const dias = Array.from({ length: 7 }, (_, i) => masDias(semana, i));
  const delDia = (d: Date) => eventos.filter((e) => mismoDia(e.ini, d));
  const seleccionada = eventos.find((e) => e.v.id === sel)?.v ?? null;

  const moverSemana = (n: number) => {
    const s = masDias(semana, 7 * n);
    setSemana(s);
    setDia(isMobile ? s : dia);
    setSel(null);
  };
  const irHoy = () => { const s = inicioSemana(hoy); setSemana(s); const d = new Date(); d.setHours(0, 0, 0, 0); setDia(d); setSel(null); };
  const rango = `${dias[0].toLocaleDateString("es-CO", { day: "numeric", month: "short" })} – ${dias[6].toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })}`;
  const sinFecha = visitas.filter((v) => v.estado === "pendiente" && !v.fecha_visita).length;

  const navBtn = "grid h-10 w-10 place-items-center rounded-xl transition hover:bg-black/[0.04]";
  const barra = (
    <div className="flex flex-wrap items-center gap-2">
      <button onClick={irHoy} className="min-h-[40px] rounded-xl px-3 text-[13px] font-semibold" style={{ border: `1px solid ${C.line}`, color: C.ink }}>Hoy</button>
      <button onClick={() => moverSemana(-1)} aria-label="Semana anterior" className={navBtn} style={{ color: C.sub }}><ArrowLeft className="h-4 w-4" /></button>
      <button onClick={() => moverSemana(1)} aria-label="Semana siguiente" className={navBtn} style={{ color: C.sub }}><ArrowRight className="h-4 w-4" /></button>
      <span className="text-[14px] font-semibold capitalize" style={{ color: C.ink }}>{rango}</span>
      <span className="ml-auto flex items-center gap-3 text-[11.5px]" style={{ color: C.muted }}>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={estilo({ estado: "confirmada" } as VisitaSolicitud)} />Confirmada</span>
        <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={estilo({ estado: "pendiente" } as VisitaSolicitud)} />Por confirmar</span>
      </span>
    </div>
  );

  const avisoSinFecha = sinFecha > 0 && (
    <p className="text-[12px]" style={{ color: C.muted }}>
      {sinFecha === 1 ? "1 solicitud no tiene fecha propuesta" : `${sinFecha} solicitudes no tienen fecha propuesta`}: está{sinFecha === 1 ? "" : "n"} en la vista de lista.
    </p>
  );

  // ── Celular: un día ─────────────────────────────────────────────────────────
  if (isMobile) {
    const lista = delDia(dia);
    return (
      <div className="space-y-3">
        <SincronizarGoogle />
        {barra}
        <div className="grid grid-cols-7 gap-1">
          {dias.map((d, i) => {
            const on = mismoDia(d, dia);
            const n = delDia(d).length;
            return (
              <button key={i} onClick={() => setDia(d)} aria-pressed={on}
                className="flex min-h-[56px] flex-col items-center justify-center rounded-xl"
                style={on ? { background: C.brand, color: "#fff" } : { background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
                <span className="text-[10.5px] font-semibold uppercase" style={{ opacity: 0.8 }}>{DIAS[i]}</span>
                <span className={`text-[15px] font-bold ${mismoDia(d, hoy) && !on ? "underline" : ""}`}>{d.getDate()}</span>
                <span className="mt-0.5 h-1.5 w-1.5 rounded-full" style={{ background: n ? (on ? "#fff" : C.brand) : "transparent" }} />
              </button>
            );
          })}
        </div>
        <p className="text-[13px] font-semibold capitalize" style={{ color: C.ink }}>
          {dia.toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" })}
        </p>
        {lista.length === 0 ? (
          <p className="rounded-2xl px-4 py-6 text-center text-[13px]" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.muted }}>
            Sin visitas este día.
          </p>
        ) : lista.map(({ v, ini }) => (
          <div key={v.id} className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
            <div className="px-4 py-2 text-[12px] font-bold" style={estilo(v)}>{hora(ini)} · {v.estado === "confirmada" ? "Confirmada" : "Por confirmar"}</div>
            {detalle(v)}
          </div>
        ))}
        {avisoSinFecha}
      </div>
    );
  }

  // ── Escritorio: semana ──────────────────────────────────────────────────────
  // Rango de horas: 7 a. m.–9 p. m., ampliado si alguna visita cae fuera.
  const horasEv = eventos.filter((e) => e.ini >= semana && e.ini < masDias(semana, 7)).map((e) => e.ini.getHours());
  const hIni = Math.min(H_INI, ...horasEv);
  const hFin = Math.max(H_FIN, ...horasEv.map((h) => h + 1));
  const horas = Array.from({ length: hFin - hIni }, (_, i) => hIni + i);

  return (
    <div className="space-y-3">
      <SincronizarGoogle />
      {barra}
      <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
        <div className="grid grid-cols-[56px_repeat(7,minmax(0,1fr))]" style={{ borderBottom: `1px solid ${C.line}` }}>
          <span />
          {dias.map((d, i) => {
            const esHoy = mismoDia(d, hoy);
            return (
              <div key={i} className="px-2 py-2 text-center" style={{ borderLeft: `1px solid ${C.line}` }}>
                <div className="text-[11px] font-semibold uppercase" style={{ color: esHoy ? C.brand : C.muted }}>{DIAS[i]}</div>
                <div className="mx-auto grid h-8 w-8 place-items-center rounded-full text-[15px] font-bold"
                  style={esHoy ? { background: C.brand, color: "#fff" } : { color: C.ink }}>{d.getDate()}</div>
              </div>
            );
          })}
        </div>
        <div className="grid max-h-[620px] grid-cols-[56px_repeat(7,minmax(0,1fr))] overflow-y-auto">
          <div>
            {horas.map((h) => (
              <div key={h} className="pr-2 text-right text-[10.5px]" style={{ height: ALTO_H, color: C.muted }}>
                {new Date(2000, 0, 1, h).toLocaleTimeString("es-CO", { hour: "numeric" })}
              </div>
            ))}
          </div>
          {dias.map((d, i) => {
            // Visitas que se cruzan en el mismo día van lado a lado.
            const evs = delDia(d);
            const carril = evs.map((e, k) => evs.slice(0, k).filter((o) => e.ini.getTime() - o.ini.getTime() < 3600_000).length);
            const carriles = Math.max(1, ...carril.map((c) => c + 1));
            return (
              <div key={i} className="relative" style={{ borderLeft: `1px solid ${C.line}`, background: mismoDia(d, hoy) ? "rgba(15,138,79,0.03)" : undefined }}>
                {horas.map((h) => <div key={h} style={{ height: ALTO_H, borderTop: `1px solid ${C.line}` }} />)}
                {evs.map(({ v, ini }, k) => {
                  const top = ((ini.getHours() + ini.getMinutes() / 60) - hIni) * ALTO_H;
                  const ancho = 100 / carriles;
                  return (
                    <button key={v.id} onClick={() => setSel(v.id === sel ? null : v.id)}
                      className="absolute overflow-hidden rounded-lg px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:brightness-95"
                      style={{ ...estilo(v), top: top + 1, height: ALTO_H - 3, left: `calc(${carril[k] * ancho}% + 2px)`, width: `calc(${ancho}% - 4px)`,
                        outline: v.id === sel ? `2px solid ${C.ink}` : undefined }}
                      title={`${hora(ini)} · ${v.nombre} · ${v.listing_titulo}`}>
                      <div className="font-bold">{hora(ini)}</div>
                      <div className="truncate font-semibold">{v.nombre}</div>
                      <div className="truncate opacity-80">{v.listing_titulo}</div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
      {avisoSinFecha}
      {seleccionada ? (
        <div className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }}>
          {detalle(seleccionada)}
        </div>
      ) : eventos.length > 0 && (
        <p className="text-[12.5px]" style={{ color: C.muted }}>Toca una visita para ver todos sus datos y responderla.</p>
      )}
    </div>
  );
}

// Suscripción .ics: todas las visitas aparecen solas en Google Calendar.
function SincronizarGoogle() {
  const [abierto, setAbierto] = useState(false);
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["realtor", "calendario-token"],
    queryFn: () => realtorApi.getCalendarioToken(),
    enabled: abierto,
    staleTime: Infinity,
  });
  const cambiar = useMutation({
    mutationFn: () => realtorApi.getCalendarioToken(true),
    onSuccess: (d) => { qc.setQueryData(["realtor", "calendario-token"], d); toast.success("Listo: el enlace anterior ya no muestra tus visitas."); },
    onError: () => toast.error("No se pudo cambiar el enlace"),
  });
  const https = data ? `${API_BASE_URL}/realtor/calendario/feed/${data.token}.ics` : null;
  const webcal = https?.replace(/^https?:\/\//, "webcal://");
  const google = webcal ? `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(webcal)}` : null;

  if (!abierto) {
    return (
      <button onClick={() => setAbierto(true)} data-tour="visitas-google"
        className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 text-[13px] font-semibold transition hover:bg-black/[0.03]"
        style={{ border: `1px solid ${C.line}`, color: C.ink }}>
        <Globe2 className="h-4 w-4" style={{ color: C.brand }} /> Ver mis visitas en Google Calendar
      </button>
    );
  }
  return (
    <div className="space-y-2.5 rounded-2xl p-4" style={{ background: TONE.brand.bg, border: `1px solid ${TONE.brand.line}` }}>
      <div className="flex items-start gap-2">
        <Calendar className="mt-0.5 h-4 w-4 shrink-0" style={{ color: TONE.brand.fg }} />
        <div className="min-w-0 flex-1 text-[13px] leading-snug" style={{ color: C.ink }}>
          <p className="font-bold">Tus visitas en Google Calendar, solas</p>
          <p style={{ color: C.sub }}>Agrégalo una vez y cada visita confirmada o por confirmar aparece en tu Google Calendar. Google lo actualiza cada pocas horas; para algo urgente, usa «Agregar a Google Calendar» en la visita.</p>
        </div>
        <button onClick={() => setAbierto(false)} className="shrink-0 text-[12px] font-semibold" style={{ color: C.sub }}>Cerrar</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <a href={google ?? undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!google}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-[13px] font-bold text-white"
          style={{ background: C.brand, opacity: google ? 1 : 0.5, pointerEvents: google ? undefined : "none" }}>
          <Check className="h-4 w-4" /> Agregar a Google Calendar
        </a>
        <button disabled={!https}
          onClick={() => https && navigator.clipboard.writeText(https).then(() => toast.success("Enlace copiado (sirve para Apple u Outlook)"))}
          className="min-h-[44px] rounded-xl px-4 text-[13px] font-semibold disabled:opacity-50" style={{ background: C.card, border: `1px solid ${C.line}`, color: C.ink }}>
          Copiar enlace
        </button>
      </div>
      <p className="text-[11.5px] leading-snug" style={{ color: C.muted }}>
        Quien tenga este enlace ve tus visitas (nombre y teléfono del comprador). No lo compartas.{" "}
        <button onClick={() => cambiar.mutate()} disabled={cambiar.isPending} className="font-semibold underline underline-offset-2">
          {cambiar.isPending ? "Cambiando…" : "Cambiar enlace"}
        </button>
      </p>
    </div>
  );
}
