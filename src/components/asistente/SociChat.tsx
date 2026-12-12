/**
 * Soci — asistente del realtor (LLM open source local vía Ollama, solo consulta).
 *
 * Botón flotante abajo a la derecha (sobre la barra inferior en celular) que abre
 * el chat: hoja a pantalla completa en celular, tarjeta flotante en escritorio.
 * Solo se monta con VITE_ASISTENTE_HABILITADO=true (mientras se prueba en local).
 *
 * Backend: api/routers/asistente.py. Cada respuesta ya viene verificada por el
 * servidor; aquí solo se muestra, con qué datos se respondió y el 👍/👎.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { ArrowUp, Check, RotateCcw, X, AlertTriangle } from "@/lib/icons";
import { SociLogo } from "./SociLogo";
import { useIsMobile } from "@/hooks/use-mobile";

// ── API ────────────────────────────────────────────────────────────────────────

type Rol = "user" | "assistant";
type Estado = "ok" | "no_sabe" | "no_verificada" | "pide_cambio";
type Aviso = { prioridad: "alta" | "media" | "baja"; tipo: string; texto: string; donde: string };
type RespuestaChat = {
  respuesta: string;
  estado: Estado;
  herramientas: string[];
  modelo: string;
  id: number | null;
};
type Msg = {
  rol: Rol;
  texto: string;
  estado?: Estado;
  herramientas?: string[];
  id?: number | null;
  feedback?: 1 | -1;
  error?: boolean;
};

const BASE = `${API_BASE_URL}/realtor/asistente`;
const api = {
  avisos: () => apiFetch<{ avisos: Aviso[] }>(`${BASE}/avisos`),
  chat: (mensajes: { role: Rol; content: string }[]) =>
    apiFetch<RespuestaChat>(`${BASE}/chat`, { method: "POST", body: JSON.stringify({ mensajes }) }),
  feedback: (id: number, valor: 1 | -1) =>
    apiFetch<void>(`${BASE}/chat/${id}/feedback`, {
      method: "POST",
      body: JSON.stringify({ valor }),
    }),
};

export const SOCI_HABILITADO = import.meta.env.VITE_ASISTENTE_HABILITADO === "true";

// ── Estilo (misma paleta que la barra inferior del dashboard) ─────────────────

const BRAND = "#0B6B3D";
const BRAND_SOFT = "#E3F1E8";
const INK = "#111418";
const MUTED = "#5F6661";
const HAIR = "rgba(17,20,24,0.08)";

const FUENTE: Record<string, string> = {
  avisos_de_hoy: "Tus pendientes",
  mis_visitas: "Tus visitas",
  mis_listings: "Tus listings",
  mis_propietarios: "Tus propietarios",
  mercado_barrio: "Precios del barrio",
  mis_zonas: "Tus zonas",
};

const SUGERENCIAS = [
  "¿Qué tengo pendiente hoy?",
  "¿Cuál es mi mejor listing?",
  "¿Cuál listing debería destacar?",
  "¿Cuánto vale el m² en Laureles?",
  "¿Cómo calculo un crédito?",
];

// Mientras el modelo trabaja (tarda ~20–40 s en local) se rota el mensaje de estado.
const PENSANDO = [
  "Revisando tus datos…",
  "Consultando tus visitas y listings…",
  "Verificando cada cifra…",
  "Casi listo…",
];

const STORAGE_KEY = "soci.chat.v1";

// ── Botón flotante + panel ─────────────────────────────────────────────────────

export function SociChat() {
  const isMobile = useIsMobile();
  const [abierto, setAbierto] = useState(false);
  const { data } = useQuery({
    queryKey: ["soci", "avisos"],
    queryFn: api.avisos,
    staleTime: 60_000,
    retry: false,
  });
  const urgentes = data?.avisos.filter((a) => a.prioridad === "alta").length ?? 0;

  // Esc cierra.
  useEffect(() => {
    if (!abierto) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [abierto]);

  return (
    <>
      <AnimatePresence>
        {!abierto && (
          <motion.button
            key="fab"
            type="button"
            onClick={() => setAbierto(true)}
            initial={{ scale: 0.6, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.6, opacity: 0 }}
            whileTap={{ scale: 0.92 }}
            aria-label={
              urgentes ? `Abrir Soci, ${urgentes} pendientes urgentes` : "Abrir Soci, tu asistente"
            }
            className="fixed right-4 z-50 flex items-center gap-2 rounded-full py-3 pl-3 pr-4 text-white outline-none focus-visible:ring-4 focus-visible:ring-[#0B6B3D]/30 sm:right-6"
            style={{
              bottom: isMobile ? "calc(80px + env(safe-area-inset-bottom))" : 24,
              background: `linear-gradient(135deg, #0F8A4F 0%, ${BRAND} 100%)`,
              boxShadow: "0 10px 30px -8px rgba(11,107,61,.55), 0 2px 6px rgba(17,20,24,.12)",
            }}
          >
            <span className="grid h-9 w-9 place-items-center rounded-full ring-2 ring-white/70">
              <SociLogo size={36} />
            </span>
            <span className="text-[15px] font-semibold tracking-tight">Soci</span>
            {urgentes > 0 && (
              <span
                className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full px-1 text-[11px] font-bold text-white ring-2 ring-white"
                style={{ background: "#E5484D" }}
              >
                {urgentes}
              </span>
            )}
          </motion.button>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {abierto && (
          <>
            {isMobile && (
              <motion.div
                key="velo"
                className="fixed inset-0 z-[55] bg-black/30"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setAbierto(false)}
              />
            )}
            <motion.section
              key="panel"
              role="dialog"
              aria-label="Soci, tu asistente"
              initial={isMobile ? { y: "100%" } : { opacity: 0, y: 16, scale: 0.98 }}
              animate={isMobile ? { y: 0 } : { opacity: 1, y: 0, scale: 1 }}
              exit={isMobile ? { y: "100%" } : { opacity: 0, y: 16, scale: 0.98 }}
              transition={{ type: "spring", damping: 30, stiffness: 320 }}
              className={
                isMobile
                  ? "fixed inset-x-0 bottom-0 top-[6vh] z-[60] flex flex-col overflow-hidden rounded-t-3xl bg-white"
                  : "fixed bottom-6 right-6 z-[60] flex h-[min(680px,calc(100vh-48px))] w-[400px] flex-col overflow-hidden rounded-2xl bg-white"
              }
              style={{
                boxShadow: "0 24px 60px -12px rgba(17,20,24,.28), 0 0 0 1px rgba(17,20,24,.06)",
              }}
            >
              <Conversacion avisos={data?.avisos ?? []} onCerrar={() => setAbierto(false)} />
            </motion.section>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

// ── Conversación ───────────────────────────────────────────────────────────────

function Conversacion({ avisos, onCerrar }: { avisos: Aviso[]; onCerrar: () => void }) {
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]") as Msg[];
    } catch {
      return [];
    }
  });
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const finRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(msgs));
    finRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [msgs, enviando]);
  useEffect(() => inputRef.current?.focus(), []);

  const enviar = async (pregunta: string) => {
    const q = pregunta.trim();
    if (!q || enviando) return;
    const historial: Msg[] = [...msgs.filter((m) => !m.error), { rol: "user", texto: q }];
    setMsgs((m) => [...m, { rol: "user", texto: q }]);
    setTexto("");
    setEnviando(true);
    try {
      const r = await api.chat(
        historial.slice(-12).map((m) => ({ role: m.rol, content: m.texto.slice(0, 2000) })),
      );
      setMsgs((m) => [
        ...m,
        {
          rol: "assistant",
          texto: r.respuesta,
          estado: r.estado,
          herramientas: r.herramientas,
          id: r.id,
        },
      ]);
    } catch (e) {
      const msg = (e as Error).message ?? "";
      setMsgs((m) => [
        ...m,
        {
          rol: "assistant",
          error: true,
          texto: /503|no está disponible/i.test(msg)
            ? "Ahora mismo no estoy disponible. Intenta de nuevo en un momento."
            : "Algo falló al responder. Intenta de nuevo.",
        },
      ]);
    } finally {
      setEnviando(false);
      inputRef.current?.focus();
    }
  };

  const votar = async (i: number, valor: 1 | -1) => {
    const m = msgs[i];
    if (!m.id || m.feedback) return;
    setMsgs((all) => all.map((x, j) => (j === i ? { ...x, feedback: valor } : x)));
    try {
      await api.feedback(m.id, valor);
      if (valor === -1) toast("Gracias. El equipo revisará esta respuesta.");
    } catch {
      setMsgs((all) => all.map((x, j) => (j === i ? { ...x, feedback: undefined } : x)));
    }
  };

  const nueva = () => {
    setMsgs([]);
    sessionStorage.removeItem(STORAGE_KEY);
  };

  return (
    <>
      {/* Encabezado */}
      <header
        className="flex items-center gap-3 px-4 py-3"
        style={{ borderBottom: `1px solid ${HAIR}` }}
      >
        <SociAvatar size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-tight" style={{ color: INK }}>
            Soci
          </p>
          <p className="flex items-center gap-1.5 text-xs" style={{ color: MUTED }}>
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: "#22A05B" }} />
            Responde solo con tus datos reales
          </p>
        </div>
        {msgs.length > 0 && (
          <IconBtn label="Nueva conversación" onClick={nueva}>
            <RotateCcw className="h-[18px] w-[18px]" />
          </IconBtn>
        )}
        <IconBtn label="Cerrar" onClick={onCerrar}>
          <X className="h-5 w-5" />
        </IconBtn>
      </header>

      {/* Mensajes */}
      <div
        className="flex-1 overflow-y-auto px-4 py-4"
        style={{ background: "#F7F8F7" }}
        aria-live="polite"
      >
        {msgs.length === 0 ? (
          <Bienvenida avisos={avisos} onPreguntar={enviar} />
        ) : (
          <div className="space-y-4">
            {msgs.map((m, i) => (
              <Burbuja key={i} m={m} onVotar={(v) => votar(i, v)} />
            ))}
            {enviando && <Pensando />}
          </div>
        )}
        <div ref={finRef} />
      </div>

      {/* Sugerencias rápidas cuando ya hay conversación */}
      {msgs.length > 0 && !enviando && (
        <div
          className="flex gap-2 overflow-x-auto px-4 pb-1 pt-2 [scrollbar-width:none]"
          style={{ borderTop: `1px solid ${HAIR}` }}
        >
          {SUGERENCIAS.slice(0, 3).map((s) => (
            <Chip key={s} onClick={() => enviar(s)}>
              {s}
            </Chip>
          ))}
        </div>
      )}

      {/* Composer */}
      <form
        className="flex items-end gap-2 px-3 pb-[calc(12px+env(safe-area-inset-bottom))] pt-2"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(texto);
        }}
      >
        <div
          className="flex flex-1 items-end rounded-2xl bg-white px-3.5 py-2.5 transition focus-within:ring-2 focus-within:ring-[#0B6B3D]/25"
          style={{ border: `1px solid ${HAIR}` }}
        >
          <textarea
            ref={inputRef}
            value={texto}
            onChange={(e) => setTexto(e.target.value.slice(0, 2000))}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                enviar(texto);
              }
            }}
            rows={1}
            placeholder="Pregúntale a Soci…"
            aria-label="Escribe tu pregunta"
            className="max-h-32 min-h-[24px] flex-1 resize-none bg-transparent text-[15px] leading-6 outline-none placeholder:text-[#8A918C]"
            style={{ color: INK, fieldSizing: "content" } as React.CSSProperties}
          />
        </div>
        <button
          type="submit"
          disabled={!texto.trim() || enviando}
          aria-label="Enviar"
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-white transition active:scale-95 disabled:opacity-35"
          style={{ background: BRAND }}
        >
          <ArrowUp className="h-5 w-5" />
        </button>
      </form>
      <p className="pb-2 text-center text-[11px]" style={{ color: MUTED }}>
        Soci solo consulta: no cambia nada de tu cuenta.
      </p>
    </>
  );
}

// ── Piezas ─────────────────────────────────────────────────────────────────────

function Bienvenida({
  avisos,
  onPreguntar,
}: {
  avisos: Aviso[];
  onPreguntar: (q: string) => void;
}) {
  const top = avisos.slice(0, 3);
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center pt-2 text-center">
        <SociAvatar size={56} />
        <h2 className="mt-3 text-lg font-semibold tracking-tight" style={{ color: INK }}>
          Hola, soy Soci 👋
        </h2>
        <p className="mt-1 max-w-[290px] text-sm leading-relaxed" style={{ color: MUTED }}>
          Te ayudo a responder rápido, priorizar tus clientes y saber cómo van tus listings. Todo
          con tus datos reales.
        </p>
      </div>

      {top.length > 0 && (
        <div className="rounded-2xl bg-white p-3" style={{ border: `1px solid ${HAIR}` }}>
          <p
            className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide"
            style={{ color: MUTED }}
          >
            Lo más urgente ahora
          </p>
          <ul className="space-y-1.5">
            {top.map((a, i) => (
              <li
                key={i}
                className="flex gap-2.5 rounded-xl px-2 py-2"
                style={{ background: a.prioridad === "alta" ? "#FFF5F5" : "#F7F8F7" }}
              >
                <span
                  className="mt-1.5 h-2 w-2 shrink-0 rounded-full"
                  style={{
                    background:
                      a.prioridad === "alta"
                        ? "#E5484D"
                        : a.prioridad === "media"
                          ? "#F5A524"
                          : "#9AA19C",
                  }}
                />
                <div className="min-w-0">
                  <p className="text-[13.5px] leading-snug" style={{ color: INK }}>
                    {a.texto}
                  </p>
                  <p className="mt-0.5 text-xs" style={{ color: MUTED }}>
                    {a.donde}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {avisos.length > 3 && (
            <button
              type="button"
              onClick={() => onPreguntar("¿Qué tengo pendiente hoy?")}
              className="mt-2 w-full rounded-lg py-1.5 text-xs font-semibold"
              style={{ color: BRAND }}
            >
              Ver los {avisos.length} pendientes
            </button>
          )}
        </div>
      )}

      <div>
        <p
          className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide"
          style={{ color: MUTED }}
        >
          Prueba preguntando
        </p>
        <div className="flex flex-col gap-2">
          {SUGERENCIAS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onPreguntar(s)}
              className="rounded-xl bg-white px-3.5 py-2.5 text-left text-sm transition hover:bg-[#F1F7F3] active:scale-[0.99]"
              style={{ border: `1px solid ${HAIR}`, color: INK }}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Burbuja({ m, onVotar }: { m: Msg; onVotar: (v: 1 | -1) => void }) {
  if (m.rol === "user") {
    return (
      <div className="flex justify-end">
        <div
          className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md px-3.5 py-2.5 text-[15px] leading-relaxed text-white"
          style={{ background: BRAND }}
        >
          {m.texto}
        </div>
      </div>
    );
  }

  const reportado = m.estado === "no_sabe" || m.estado === "no_verificada";
  const fuentes = [
    ...new Set((m.herramientas ?? []).map((h) => (h.startsWith("guia:") ? "Guía de la app" : FUENTE[h])).filter(Boolean)),
  ];

  return (
    <div className="flex gap-2.5">
      <SociAvatar size={28} className="mt-0.5" />
      <div className="min-w-0 max-w-[88%]">
        <div
          className="rounded-2xl rounded-tl-md bg-white px-3.5 py-2.5 text-[15px] leading-relaxed"
          style={{ border: `1px solid ${m.error ? "#F3C7C8" : HAIR}`, color: INK }}
        >
          <TextoFormateado texto={m.texto} />
        </div>

        {(reportado || fuentes.length > 0) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5 px-1">
            {reportado && (
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ background: "#FFF4E5", color: "#8A5200" }}
              >
                <AlertTriangle className="h-3 w-3" /> Reportado al equipo
              </span>
            )}
            {fuentes.map((f) => (
              <span
                key={f}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                style={{ background: BRAND_SOFT, color: "#0B5132" }}
              >
                <Check className="h-3 w-3" /> {f}
              </span>
            ))}
          </div>
        )}

        {!m.error && m.id != null && (
          <div className="mt-1 flex items-center gap-1 px-0.5">
            <MiniBtn
              label="Copiar respuesta"
              onClick={() => {
                navigator.clipboard?.writeText(m.texto.replace(/\*\*/g, ""));
                toast("Copiado");
              }}
            >
              Copiar
            </MiniBtn>
            <MiniBtn
              label="Me sirvió"
              activo={m.feedback === 1}
              onClick={() => onVotar(1)}
              disabled={!!m.feedback}
            >
              👍
            </MiniBtn>
            <MiniBtn
              label="No me sirvió"
              activo={m.feedback === -1}
              onClick={() => onVotar(-1)}
              disabled={!!m.feedback}
            >
              👎
            </MiniBtn>
          </div>
        )}
      </div>
    </div>
  );
}

/** Negritas **así** y saltos de línea. Solo nodos de texto de React (nada de HTML crudo). */
function TextoFormateado({ texto }: { texto: string }) {
  const partes = useMemo(() => texto.split(/(\*\*[^*]+\*\*)/g), [texto]);
  return (
    <p className="whitespace-pre-wrap break-words">
      {partes.map((p, i) =>
        p.startsWith("**") && p.endsWith("**") ? (
          <strong key={i} className="font-semibold">
            {p.slice(2, -2)}
          </strong>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

function Pensando() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => Math.min(x + 1, PENSANDO.length - 1)), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex gap-2.5">
      <SociAvatar size={28} className="mt-0.5" />
      <div
        className="rounded-2xl rounded-tl-md bg-white px-3.5 py-3"
        style={{ border: `1px solid ${HAIR}` }}
      >
        <div className="flex items-center gap-2.5">
          <span className="flex gap-1">
            {[0, 1, 2].map((d) => (
              <motion.span
                key={d}
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: BRAND }}
                animate={{ opacity: [0.25, 1, 0.25], y: [0, -2, 0] }}
                transition={{ duration: 1.1, repeat: Infinity, delay: d * 0.15 }}
              />
            ))}
          </span>
          <AnimatePresence mode="wait">
            <motion.span
              key={i}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              className="text-[13px]"
              style={{ color: MUTED }}
            >
              {PENSANDO[i]}
            </motion.span>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

function SociAvatar({ size, className = "" }: { size: number; className?: string }) {
  return (
    <span
      className={`grid shrink-0 place-items-center rounded-full ${className}`}
      style={{ width: size, height: size, boxShadow: "0 0 0 1px rgba(17,20,24,.06)" }}
      aria-hidden
    >
      <SociLogo size={size} />
    </span>
  );
}

function IconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-9 w-9 place-items-center rounded-full transition hover:bg-black/5 active:scale-95"
      style={{ color: MUTED }}
    >
      {children}
    </button>
  );
}

function Chip({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-[13px] transition hover:bg-[#F1F7F3]"
      style={{ border: `1px solid ${HAIR}`, color: INK }}
    >
      {children}
    </button>
  );
}

function MiniBtn({
  label,
  onClick,
  children,
  activo,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  activo?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      className="rounded-md px-2 py-1 text-xs transition hover:bg-black/5 disabled:cursor-default disabled:hover:bg-transparent"
      style={{
        color: activo ? BRAND : MUTED,
        fontWeight: activo ? 600 : 400,
        opacity: disabled && !activo ? 0.4 : 1,
      }}
    >
      {children}
    </button>
  );
}
