// Agendar visita (popup estilo Zillow). Extraído tal cual de ListingDrawer.tsx (dic 2026).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { X, ChevronLeft, ChevronRight, Clock, Check, Calendar } from "@/lib/icons";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { auth } from "@/lib/auth";
import { HabeasCheckbox } from "@/components/ConsentFields";
import { getLastContact, saveLastContact } from "@/lib/lastContact";
import { toast } from "sonner";
import type { ApiListingAgente } from "@/lib/adapters";
import { useLang, Name } from "@/lib/i18n";

// ─── Agendar visita — popup estilo Zillow (día con flechas + hora desplegable) ──

const DIAS_VENTANA = 5; // días visibles por página

// toLocaleDateString('es') da "lun."/"ene." (minúscula + punto); normalizamos a
// "Lun"/"Ene" para conservar el estilo previo. EN sale "Mon"/"Oct" tal cual.
export const cap = (s: string) => s.replace(/\.$/, "").replace(/^\p{L}/u, (c) => c.toUpperCase());

type DiaInfo = { date: Date; label: string; sub: string; largo: string };
const dateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function dayInfo(d: Date, lang: string): DiaInfo {
  const loc = lang === "en" ? "en-US" : "es-CO";
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const d0 = new Date(d); d0.setHours(0, 0, 0, 0);
  const diff = Math.round((d0.getTime() - t0.getTime()) / 86400000);
  const hoy = lang === "en" ? "Today" : "Hoy";
  const manana = lang === "en" ? "Tomorrow" : "Mañana";
  // Chip angosto en móvil: "Mañana/Tomorrow" no cabe → día corto (el recap `largo` sí dice Mañana).
  const label = diff === 0 ? hoy : cap(d.toLocaleDateString(loc, { weekday: "short" }));
  const largo = diff === 0 ? hoy : diff === 1 ? manana : cap(d.toLocaleDateString(loc, { weekday: "long" }));
  const mes = cap(d.toLocaleDateString(loc, { month: "short" }));
  return { date: d, label, sub: `${d.getDate()} ${mes}`, largo };
}
function proximosDias(n: number, lang: string): DiaInfo[] {
  const dias: DiaInfo[] = [];
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    dias.push(dayInfo(d, lang));
  }
  return dias;
}

function horasVisita(): string[] {
  const out: string[] = [];
  for (let h = 8; h <= 18; h++) {
    for (const m of [0, 30]) {
      if (h === 18 && m === 30) break;
      const ampm = h < 12 ? "AM" : "PM";
      const hh = h <= 12 ? h : h - 12;
      out.push(`${hh}:${String(m).padStart(2, "0")} ${ampm}`);
    }
  }
  return out;
}

// Select compacto reutilizado por los 4 campos de calificación del lead.
function CampoSelect({
  label, value, onChange, opciones,
}: { label: string; value: string; onChange: (v: string) => void; opciones: [string, string][] }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">{label}</div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none rounded-xl px-3 py-2.5 text-sm transition focus:outline-none"
        style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: value ? "#111418" : "#6E726E" }}
      >
        <option value="">Sin especificar</option>
        {opciones.map(([v, txt]) => (
          <option key={v} value={v} style={{ color: "#111418" }}>{txt}</option>
        ))}
      </select>
    </div>
  );
}

export function ScheduleVisitModal({
  agente, agenteElegidoId, listingId, listingUrl, onClose,
}: {
  agente?: ApiListingAgente | null;
  /** Agente que el comprador eligió a mano en la ficha (bloque de comuna/barrio). */
  agenteElegidoId?: string | null;
  listingId?: number | null; listingUrl?: string | null;
  /** (sin uso: el servidor resuelve la zona del inmueble) */
  barrioId?: number | string | null;
  onClose: () => void;
}) {
  const { lang } = useLang();
  // El SERVIDOR decide quién atiende la visita (agente fijo del inmueble o la zona
  // con la regla 2:1 comuna/barrio) y devuelve su calendario junto con quién es.
  // Ese mismo agente se manda al crear la visita → agenda de A ⇒ visita para A.
  // (Antes: calendario del patrocinador de comuna, visita a otro, y /siguiente
  // avanzaba la rotación con solo abrir este modal.)
  const [agenteVisita, setAgenteVisita] = useState<{ id: string; nombre: string; foto_url?: string | null; agencia_nombre?: string | null } | null>(null);
  const [slotMap, setSlotMap] = useState<Record<string, string[]> | null>(null);
  // `refresco` = tras un 409: se aceptan también slots vacíos (todo ocupado) en vez de
  // caer al horario genérico, que ofrecería horas que el servidor va a rechazar.
  const cargarSlots = useCallback((refresco = false) => {
    if (listingId == null) return Promise.resolve();
    return apiFetch<{ configured: boolean; slots: Record<string, string[]>; agent?: { id: string; nombre: string; foto_url?: string | null; agencia_nombre?: string | null } | null }>(
      API_ENDPOINTS.listingSlots(listingId, agenteElegidoId),
    )
      .then((r) => {
        setAgenteVisita(r.agent ?? null);
        if (r.configured && (refresco || Object.keys(r.slots).length)) setSlotMap(r.slots);
      })
      .catch(() => {});
  }, [listingId, agenteElegidoId]);
  useEffect(() => { void cargarSlots(); }, [cargarSlots]);
  // Nombre a mostrar: el que resolvió el servidor; mientras carga, el de la ficha.
  const nombreAgente = agenteVisita?.nombre ?? agente?.nombre ?? null;

  const [page, setPage] = useState(0);
  const [diaIdx, setDiaIdx] = useState(0);
  const [hora, setHora] = useState("");
  // Autofill por cuenta: nombre del usuario logueado; teléfono = el último que usó
  // esta cuenta al agendar (no viene en el perfil). Aislado por email (lastContact).
  const [nombre, setNombre] = useState(() => auth.get()?.name ?? getLastContact().nombre ?? "");
  const [telefono, setTelefono] = useState(() => getLastContact().telefono ?? "");
  const [habeas, setHabeas] = useState(false);
  // Calificación del lead (Zillow paso 2) — opcional, colapsada: no frena el envío.
  const [mostrarMas, setMostrarMas] = useState(false);
  const [intencion, setIntencion] = useState("");
  const [presupuesto, setPresupuesto] = useState("");
  const [plazo, setPlazo] = useState("");
  const [credito, setCredito] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState<string | null>(null);  // recap "cuando" tras confirmar
  const enviandoRef = useRef(false);  // guard síncrono: dos clics antes del re-render no duplican el POST
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const realMode = !!slotMap;
  const dias = useMemo<DiaInfo[]>(
    () => (slotMap ? Object.keys(slotMap).sort().map((iso) => dayInfo(new Date(iso + "T12:00:00"), lang)) : proximosDias(30, lang)),
    [slotMap, lang],
  );
  const diaSel = dias[Math.min(diaIdx, dias.length - 1)];
  const horas = realMode ? (diaSel ? slotMap![dateKey(diaSel.date)] ?? [] : []) : horasVisita();

  const maxPage = Math.max(0, Math.ceil(dias.length / DIAS_VENTANA) - 1);
  const visibles = dias.slice(page * DIAS_VENTANA, page * DIAS_VENTANA + DIAS_VENTANA);
  const puedeEnviar = !!hora && nombre.trim().length > 1 && telefono.replace(/\D/g, "").length >= 7 && (!!auth.get() || habeas);

  async function confirmar() {
    if (!puedeEnviar || enviando || enviandoRef.current || !diaSel) return;
    const dia = diaSel;
    const cuando = `${dia.largo} ${dia.sub} ${lang === "en" ? "at" : "a las"} ${hora}`;
    const [hm, ampm] = hora.split(" ");
    const [hh, mm] = hm.split(":").map(Number);
    // Los slots son hora de Bogotá (UTC-5, sin DST; así los valida el servidor). Se envía con
    // offset explícito: usar la zona del navegador corría la hora a compradores fuera de Colombia.
    const h24 = ampm === "PM" ? (hh === 12 ? 12 : hh + 12) : (hh === 12 ? 0 : hh);
    const fechaIso = `${dateKey(dia.date)}T${String(h24).padStart(2, "0")}:${String(mm).padStart(2, "0")}:00-05:00`;

    // Persistir la solicitud para la agenda del realtor.
    enviandoRef.current = true;
    setEnviando(true);
    try {
      // Sin id routeable NO se puede registrar → error (antes se mostraba
      // "¡Visita solicitada!" sin enviar nada y el lead se perdía en silencio).
      if (!listingUrl) throw new Error("Este inmueble no tiene identificador para agendar.");
      await apiFetch(API_ENDPOINTS.visitas, {
        method: "POST",
        body: JSON.stringify({
          listing_url: listingUrl,
          nombre: nombre.trim(),
          telefono: telefono.trim(),
          habeas_data: habeas || !!auth.get(),
          fecha_visita: fechaIso,
          mensaje: cuando,
          // Calificación del lead — solo se mandan los que el usuario llenó.
          intencion: intencion || undefined,
          presupuesto: presupuesto || undefined,
          plazo: plazo || undefined,
          credito: credito || undefined,
          // El agente cuyo calendario vio el comprador (el servidor valida que atienda
          // la zona). Sin agente → el backend enruta al buzón interno por email.
          agent_id: agenteVisita?.id ?? undefined,
          sin_agente: !agenteVisita && !agente,
        }),
      });
      // Recuerda el contacto para la próxima vez (por cuenta) → autofill del teléfono.
      saveLastContact({ nombre: nombre.trim(), telefono: telefono.trim() });
      // Confirmación SOLO tras POST exitoso. El agente la ve en su agenda y
      // contacta al interesado. El usuario cierra con "Listo".
      setEnviado(cuando);
    } catch (e) {
      // 409 del servidor: el horario se ocupó mientras el comprador decidía → que elija otro.
      const choque = e instanceof Error && e.message.startsWith("Ese horario");
      if (choque) { setHora(""); void cargarSlots(true); }  // refresca slots: el ocupado ya no aparece
      toast.error(choque ? (e as Error).message : "No pudimos registrar la visita. Intenta de nuevo.");
    } finally {
      enviandoRef.current = false;
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Agendar visita"
        className="relative w-full max-w-md overflow-hidden rounded-2xl"
        style={{ background: "#FFFFFF", boxShadow: "0 25px 60px rgba(0,0,0,0.25)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Confirmación — recap tras enviar; cubre el formulario hasta "Listo". */}
        {enviado && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white px-8 py-10 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-full" style={{ background: "#E7F4EC" }}>
              <Check className="h-7 w-7" style={{ color: "#0F8A4F" }} />
            </div>
            <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif", color: "#111418" }}>
              ¡Visita solicitada!
            </h3>
            <p className="text-sm font-medium capitalize" style={{ color: "#111418" }}>{enviado}</p>
            {nombreAgente && <p className="text-[13px]" style={{ color: "#5B5F5C" }}>{lang === "en" ? "With" : "Con"} <Name>{nombreAgente}</Name></p>}
            <p className="mt-1 text-[13px]" style={{ color: "#5B5F5C" }}>Te contactaremos pronto para confirmar.</p>
            <button
              onClick={onClose}
              className="mt-4 rounded-xl px-6 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
              style={{ background: "#0F8A4F" }}
            >
              Listo
            </button>
          </div>
        )}
        {/* Header con acento */}
        <div className="px-6 pt-6 pb-5" style={{ background: "linear-gradient(135deg, #0F8A4F 0%, #0A5C36 100%)" }}>
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-2.5 text-white">
              <Calendar className="h-5 w-5" />
              <h3 className="text-lg font-bold" style={{ fontFamily: "'Fraunces', Georgia, serif" }}>
                Agendar una visita
              </h3>
            </div>
            <button onClick={onClose} aria-label="Cerrar" type="button" className="grid h-7 w-7 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          {nombreAgente && (
            <p className="mt-1.5 text-[13px] text-white/85">
              {lang === "en" ? "With" : "Con"} <Name>{nombreAgente}</Name>{agenteVisita?.agencia_nombre ? ` · ${agenteVisita.agencia_nombre}` : ""}
            </p>
          )}
        </div>

        <div className="space-y-5 px-6 py-5">
          {/* Día — flechas laterales + ventana de días */}
          <div>
            <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Elige un día</div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                aria-label="Días anteriores"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition disabled:opacity-30"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#0F8A4F" }}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <div className="grid flex-1 grid-cols-5 gap-1.5">
                {visibles.map((d) => {
                  const abs = dias.indexOf(d);
                  const sel = abs === diaIdx;
                  return (
                    <button
                      key={abs}
                      onClick={() => { setDiaIdx(abs); setHora(""); }}
                      aria-pressed={sel}
                      aria-label={`${d.largo} ${d.sub}`}
                      className="flex min-w-0 flex-col items-center rounded-xl py-2 text-center transition"
                      style={sel
                        ? { background: "#0F8A4F", color: "#FFFFFF", boxShadow: "0 2px 8px rgba(29,158,117,0.3)" }
                        : { background: "#F3F0E8", color: "#5B5F5C" }}
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wide">{d.label}</span>
                      <span className="text-[13px] font-bold leading-tight">{d.date.getDate()}</span>
                      <span className="text-[9px] opacity-75">{cap(d.date.toLocaleDateString(lang === "en" ? "en-US" : "es-CO", { month: "short" }))}</span>
                    </button>
                  );
                })}
              </div>
              <button
                onClick={() => setPage((p) => Math.min(maxPage, p + 1))}
                disabled={page === maxPage}
                aria-label="Días siguientes"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full transition disabled:opacity-30"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#0F8A4F" }}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Hora — lista desplegable */}
          <div>
            <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Elige una hora</div>
            <div className="relative">
              <select
                value={hora}
                aria-label="Hora de la visita"
                onChange={(e) => setHora(e.target.value)}
                className="w-full appearance-none rounded-xl px-4 py-3 pr-10 text-sm font-medium transition focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: hora ? "#111418" : "#6E726E" }}
              >
                <option value="" disabled>Selecciona una hora</option>
                {horas.map((h) => (
                  <option key={h} value={h} style={{ color: "#111418" }}>{h}</option>
                ))}
              </select>
              <Clock className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E726E]" />
            </div>
          </div>

          {/* Contacto del solicitante — para que el agente devuelva la llamada */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Tu nombre</div>
              <input
                value={nombre}
                aria-label="Tu nombre"
                autoComplete="name"
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre"
                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#111418" }}
              />
            </div>
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B5F5C]">Tu teléfono</div>
              <input
                value={telefono}
                aria-label="Tu teléfono"
                autoComplete="tel"
                onChange={(e) => setTelefono(e.target.value)}
                inputMode="tel"
                placeholder="300 000 0000"
                className="w-full rounded-xl px-3 py-2.5 text-sm focus:outline-none"
                style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF", color: "#111418" }}
              />
            </div>
          </div>

          {!auth.get() && <HabeasCheckbox checked={habeas} onChange={setHabeas} />}

          {/* Calificación del lead — opcional, colapsada. Al agente le llega "con
              quién habla" (presupuesto/plazo/crédito); no obliga para no frenar. */}
          <div>
            <button
              type="button"
              onClick={() => setMostrarMas((v) => !v)}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-semibold uppercase tracking-wider transition"
              style={{ color: "#5B5F5C", background: mostrarMas ? "#F3F0E8" : "transparent" }}
            >
              <span>Cuéntanos más para preparar tu visita (opcional)</span>
              <ChevronRight className={`h-4 w-4 transition-transform ${mostrarMas ? "rotate-90" : ""}`} />
            </button>
            {mostrarMas && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <CampoSelect label="¿Para qué?" value={intencion} onChange={setIntencion}
                  opciones={[["vivir", "Para vivir"], ["invertir", "Para invertir"]]} />
                <CampoSelect label="Presupuesto" value={presupuesto} onChange={setPresupuesto}
                  opciones={[["<200M", "Menos de $200M"], ["200-500M", "$200M – $500M"], ["500-1000M", "$500M – $1.000M"], [">1000M", "Más de $1.000M"]]} />
                <CampoSelect label="¿Cuándo?" value={plazo} onChange={setPlazo}
                  opciones={[["ya", "Lo antes posible"], ["1-3m", "1 a 3 meses"], ["3-6m", "3 a 6 meses"], ["explorando", "Solo explorando"]]} />
                <CampoSelect label="Crédito" value={credito} onChange={setCredito}
                  opciones={[["contado", "De contado"], ["aprobado", "Crédito aprobado"], ["en_tramite", "En trámite"], ["no", "Aún no"]]} />
              </div>
            )}
          </div>

          <button
            onClick={confirmar}
            disabled={!puedeEnviar || enviando}
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-40"
            style={{ background: "#0F8A4F" }}
          >
            <Calendar className="h-4 w-4" />
            {enviando ? "Enviando…" : "Solicitar visita"}
          </button>
        </div>
      </div>
    </div>
  );
}
