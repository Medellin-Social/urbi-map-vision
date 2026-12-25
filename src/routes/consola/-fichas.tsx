// Piezas compartidas de la consola para REVISAR antes de decidir: contacto con botones para
// llamar o escribir, ficha con lo que la persona declaró, recorrido, qué verificar y rechazo
// con motivo. Todas las secciones (Bandeja, Agentes, Listings, Programa, Contenido) las usan
// para mostrar lo mismo y no dar nada por sentado.
import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Name } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import {
  Check, X, Phone, Mail, MessageCircle, Info, AlertTriangle, Lock, KeyRound, ChevronDown, ChevronUp, ExternalLink,
} from "@/lib/icons";
import { K } from "@/design/tokens";

// ── Fechas y teléfonos ────────────────────────────────────────────────────────
export const fmtFecha = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const fmtFechaHora = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";

/** «hace 3 días», para saber cuánto lleva esperando algo sin hacer cuentas con fechas. */
export function hace(s: string | null | undefined, ahora: number = Date.now()): string {
  if (!s) return "";
  const t = new Date(s).getTime();
  if (Number.isNaN(t)) return "";
  const ms = Math.max(0, ahora - t);
  const horas = Math.floor(ms / 3_600_000);
  const dias = Math.floor(ms / 86_400_000);
  if (horas < 1) return "hace minutos";
  if (dias < 1) return `hace ${horas} h`;
  if (dias === 1) return "ayer";
  if (dias < 14) return `hace ${dias} días`;
  if (dias < 60) return `hace ${Math.floor(dias / 7)} semanas`;
  if (dias < 730) return `hace ${Math.floor(dias / 30)} meses`;
  return `hace ${Math.floor(dias / 365)} años`;
}

/** Número de WhatsApp: 10 dígitos que empiezan por 3 son celular colombiano (+57). Un fijo (604…) o un
 *  número sin indicativo que no sea celular no tiene WhatsApp que valga: sin enlace antes que uno falso. */
export function waUrl(tel: string | null | undefined): string | null {
  let d = (tel ?? "").replace(/\D/g, "");
  if (d.length === 10) {
    if (!d.startsWith("3")) return null;
    d = `57${d}`;
  }
  return d.length >= 11 && d.length <= 15 ? `https://wa.me/${d}` : null;
}

export function telUrl(tel: string | null | undefined): string | null {
  const d = (tel ?? "").replace(/[^\d+]/g, "");
  return d.replace(/\D/g, "").length >= 7 ? `tel:${d}` : null;
}

// ── Contacto ──────────────────────────────────────────────────────────────────
const chip = "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold";

/** Cómo hablar con la persona, con el dato a la vista y un toque para llamar, WhatsApp o correo. */
export function Contacto({ telefono, email, vacio = "No dejó teléfono ni correo" }: {
  telefono?: string | null; email?: string | null; vacio?: string;
}) {
  const tel = telUrl(telefono);
  const wa = waUrl(telefono);
  if (!telefono && !email) return <span className="text-xs" style={{ color: K.coral }}>{vacio}</span>;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      {telefono
        ? <span className="font-medium" style={{ color: K.ink }}>{telefono}</span>
        : <span style={{ color: K.coral }}>Sin teléfono</span>}
      {tel && <a href={tel} className={chip} style={{ borderColor: K.line, color: K.tealDeep }}><Phone className="h-3 w-3" /> Llamar</a>}
      {wa && <a href={wa} target="_blank" rel="noopener noreferrer" className={chip} style={{ borderColor: K.line, color: K.tealDeep }}><MessageCircle className="h-3 w-3" /> WhatsApp</a>}
      {email && <a href={`mailto:${email}`} className={`${chip} max-w-full`} style={{ borderColor: K.line, color: K.tealDeep }}><Mail className="h-3 w-3 shrink-0" /> <span className="truncate">{email}</span></a>}
    </div>
  );
}

// ── Átomos de ficha ───────────────────────────────────────────────────────────
export function Dato({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2 text-xs sm:grid-cols-[150px_1fr]">
      <dt style={{ color: K.muted }}>{label}</dt>
      <dd className="min-w-0 break-words" style={{ color: K.ink }}>{children}</dd>
    </div>
  );
}

export const NoDeclaro = () => <span style={{ color: K.muted }}>No declaró</span>;

export function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h4 className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: K.tealDeep }}>{titulo}</h4>
      {children}
    </section>
  );
}

export function Enlace({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline" style={{ color: K.tealDeep }}>
      {children} <ExternalLink className="h-3 w-3" />
    </a>
  );
}

/** Aviso corto y claro: «qué es esto» o «qué pasa si…». Es lo que quita lo «dado por sentado». */
export function Nota({ tono = "info", titulo, children }: { tono?: "info" | "alerta"; titulo?: string; children: ReactNode }) {
  const alerta = tono === "alerta";
  return (
    <div className="flex gap-2 rounded-lg p-3 text-xs leading-relaxed" role={alerta ? "alert" : undefined}
      style={{ background: alerta ? K.coralLight : K.tealLight, color: K.ink }}>
      {alerta
        ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: K.coral }} />
        : <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: K.tealDeep }} />}
      <div className="min-w-0">
        {titulo && <div className="font-semibold">{titulo}</div>}
        {children}
      </div>
    </div>
  );
}

/** Lista de cosas que el equipo debe comprobar antes de aprobar. `aviso` pinta en rojo lo que falta. */
export function QueVerificar({ items }: { items: { texto: string; aviso?: boolean }[] }) {
  if (!items.length) return null;
  return (
    <Bloque titulo="Qué verificar antes de decidir">
      <ul className="space-y-1 text-xs">
        {items.map((it, i) => (
          <li key={i} className="flex gap-2" style={{ color: it.aviso ? K.coral : K.ink }}>
            <span aria-hidden className="mt-0.5 shrink-0">{it.aviso ? "⚠" : "☐"}</span>
            <span>{it.texto}</span>
          </li>
        ))}
      </ul>
    </Bloque>
  );
}

export type Paso = { ok: boolean | null; titulo: string; detalle?: ReactNode };

/** El recorrido de la persona en la plataforma: lo hecho (verde), lo que falta (gris) y lo que preocupa (rojo). */
export function Recorrido({ pasos }: { pasos: Paso[] }) {
  return (
    <ol className="space-y-2">
      {pasos.map((p, i) => (
        <li key={i} className="flex gap-2.5 text-xs">
          <span aria-hidden className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
            style={{ background: p.ok === true ? K.teal : p.ok === false ? K.coral : K.line }}>
            {p.ok === true ? "✓" : p.ok === false ? "!" : ""}
          </span>
          <div className="min-w-0">
            <div className="font-medium" style={{ color: p.ok === null ? K.muted : K.ink }}>{p.titulo}</div>
            {p.detalle && <div style={{ color: K.muted }}>{p.detalle}</div>}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Botón de acordeón para abrir la ficha completa. */
export function VerTodo({ abierto, onClick, etiqueta = "Ver todo" }: { abierto: boolean; onClick: () => void; etiqueta?: string }) {
  return (
    <button onClick={onClick} aria-expanded={abierto}
      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.tealDeep }}>
      {abierto ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      {abierto ? "Ocultar" : etiqueta}
    </button>
  );
}

export function BotonAprobar({ children, onClick, disabled, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" style={{ background: K.teal }}>
      <Check className="h-3.5 w-3.5" /> {children}
    </button>
  );
}

export function BotonRechazar({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={{ borderColor: K.coral, color: K.coral }}>
      <X className="h-3.5 w-3.5" /> {children}
    </button>
  );
}

/** Rechazar siempre dice POR QUÉ: el motivo queda guardado y se le avisa a quien lo envió. */
export function MotivoRechazo({ ayuda, onEnviar, onCancelar, pendiente, minimo = 5 }: {
  ayuda: string; onEnviar: (motivo: string) => void; onCancelar: () => void; pendiente?: boolean; minimo?: number;
}) {
  const [motivo, setMotivo] = useState("");
  return (
    <div className="space-y-2 border-t p-3" style={{ borderColor: K.line }}>
      <label className="block text-xs font-medium" style={{ color: K.ink }}>
        {ayuda}
        <textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} data-testid="motivo-rechazo"
          className="mt-1.5 w-full rounded-lg border p-2 text-sm font-normal" style={{ borderColor: K.line, color: K.ink }} />
      </label>
      <div className="flex gap-2">
        <button onClick={() => onEnviar(motivo.trim())} disabled={pendiente || motivo.trim().length < minimo} data-testid="enviar-rechazo"
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" style={{ background: K.coral }}>
          <X className="h-3.5 w-3.5" /> Enviar rechazo
        </button>
        <button onClick={onCancelar} className="rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.muted }}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

// ── ¿Salen los correos? ───────────────────────────────────────────────────────
/** Al aprobar o rechazar se «avisa por correo»; si el envío no está configurado, ese aviso NO sale. */
export function useCorreoConfigurado(): boolean | undefined {
  const q = useQuery<{ configurado: boolean }>({
    queryKey: ["admin", "correo-estado"],
    queryFn: () => apiFetch<{ configurado: boolean }>(API_ENDPOINTS.adminCorreoEstado),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data?.configurado;
}

export function AvisoCorreo() {
  const ok = useCorreoConfigurado();
  if (ok !== false) return null;
  return (
    <Nota tono="alerta" titulo="Los correos no están saliendo">
      Cuando apruebes o rechaces, el aviso por correo no llega a la persona (falta configurar el envío). Avísale tú por
      teléfono o WhatsApp con los botones de contacto.
    </Nota>
  );
}

// ── Re-auth por password (capa 3) ──────────────────────────────────────────────
// Acciones que otorgan o revocan acceso pagado (cambiar plan, activar/desactivar
// usuario, aprobar/suspender agente) piden la contraseña del admin de nuevo antes
// de ejecutarse. Un token robado ya-adentro no puede escalar acceso en silencio.
export function usePasswordPrompt() {
  const [pending, setPending] = useState<{ resolve: (pw: string) => void; reject: () => void; label: string } | null>(null);
  const ask = (label: string) =>
    new Promise<string>((resolve, reject) => setPending({ resolve, reject, label }));
  const modal = pending ? (
    <PasswordModal label={pending.label}
      onConfirm={(pw) => { pending.resolve(pw); setPending(null); }}
      onCancel={() => { pending.reject(); setPending(null); }} />
  ) : null;
  return { ask, modal };
}

function PasswordModal({ label, onConfirm, onCancel }: { label: string; onConfirm: (pw: string) => void; onCancel: () => void }) {
  const [pw, setPw] = useState("");
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,32,29,0.45)" }}>
      <div className="w-full max-w-sm rounded-xl border p-5" style={{ borderColor: K.line, background: "#FFFFFF" }}>
        <div className="mb-3 flex items-center gap-2" style={{ color: K.tealDeep }}>
          <Lock className="h-4 w-4" />
          <span className="text-sm font-semibold">Confirma tu contraseña</span>
        </div>
        <p className="mb-3 text-xs" style={{ color: K.muted }}>{label}</p>
        <input
          type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && pw) onConfirm(pw); if (e.key === "Escape") onCancel(); }}
          placeholder="Tu contraseña de admin"
          className="mb-3 w-full rounded-md border px-3 py-2 text-sm"
          style={{ borderColor: K.line, color: K.ink }}
        />
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-lg px-3 py-1.5 text-xs font-medium" style={{ color: K.muted }}>Cancelar</button>
          <button onClick={() => pw && onConfirm(pw)} disabled={!pw}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
            style={{ background: K.tealDeep }}>
            <KeyRound className="h-3.5 w-3.5" /> Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}

// ═══ Agentes inmobiliarios ═════════════════════════════════════════════════════
export type Agente = {
  id: string; email: string; nombre: string; telefono: string | null; estado: string; created_at: string;
  // Lo que el agente declaró al registrarse: con esto el equipo verifica antes de aprobar.
  tiene_cuenta?: boolean; correo_verificado?: boolean | null;
  titulo?: string | null; bio?: string | null; foto_url?: string | null; anios_experiencia?: number | null;
  zonas_servicio?: string[]; idiomas?: string[]; especialidades?: string[]; licencias?: string[];
  agencia_nombre?: string | null; agencia_nit?: string | null; agencia_verificada?: boolean | null;
  motivo_estado?: string | null;
  // Su recorrido en la plataforma.
  cuenta_creada?: string | null; ultimo_ingreso?: string | null;
  certificado?: boolean | null; cert_cuota_pagada_at?: string | null; cert_plan?: string | null; cert_plan_vence?: string | null;
  listings_publicados?: number; listings_total?: number; zonas_activas?: number; anuncios_vinculados?: number;
};

export function pasosAgente(a: Pick<Agente, "created_at" | "tiene_cuenta" | "correo_verificado" | "cuenta_creada" | "ultimo_ingreso" | "estado" | "certificado" | "cert_cuota_pagada_at" | "cert_plan" | "listings_publicados" | "listings_total" | "zonas_activas" | "anuncios_vinculados" | "motivo_estado">): Paso[] {
  const n = (v?: number) => v ?? 0;
  const pasos: Paso[] = [
    { ok: true, titulo: "Envió su solicitud de agente", detalle: `${fmtFecha(a.created_at)} · ${hace(a.created_at)}` },
  ];
  if (a.tiene_cuenta === false) {
    pasos.push({ ok: false, titulo: "Sin cuenta", detalle: "Perfil importado: su dueño aún no lo reclama." });
  } else {
    pasos.push({ ok: true, titulo: "Tiene cuenta", detalle: a.cuenta_creada ? `Creada ${fmtFecha(a.cuenta_creada)}` : undefined });
    pasos.push(a.correo_verificado
      ? { ok: true, titulo: "Correo confirmado" }
      : { ok: null, titulo: "Correo sin confirmar", detalle: "No es un problema por sí solo: hoy el registro no exige confirmar el correo." });
    pasos.push(a.ultimo_ingreso
      ? { ok: true, titulo: "Último ingreso", detalle: `${fmtFecha(a.ultimo_ingreso)} · ${hace(a.ultimo_ingreso)}` }
      : { ok: null, titulo: "Nunca ha vuelto a entrar", detalle: "Solo se registró." });
  }
  const estados: Record<string, Paso> = {
    pendiente: { ok: null, titulo: "Esperando tu decisión" },
    activo: { ok: true, titulo: "Aprobado y activo" },
    rechazado: { ok: false, titulo: "Rechazado", detalle: a.motivo_estado ?? undefined },
    inactivo: { ok: false, titulo: "Suspendido", detalle: a.motivo_estado ?? undefined },
  };
  pasos.push(estados[a.estado] ?? { ok: null, titulo: a.estado });
  if (a.estado === "activo" || a.certificado || a.cert_cuota_pagada_at) {
    pasos.push({
      ok: a.certificado ? true : null,
      titulo: a.certificado ? "Agente certificado" : "Sin certificación",
      detalle: a.cert_cuota_pagada_at ? `Inscripción pagada ${fmtFecha(a.cert_cuota_pagada_at)}` : undefined,
    });
    pasos.push({
      ok: n(a.zonas_activas) + n(a.listings_publicados) + n(a.anuncios_vinculados) > 0 ? true : null,
      titulo: "Actividad",
      detalle: `${n(a.listings_publicados)} de ${n(a.listings_total)} listings publicados · ${n(a.zonas_activas)} zonas activas · ${n(a.anuncios_vinculados)} anuncios vinculados`,
    });
  }
  return pasos;
}

export function verificarAgente(a: Agente): { texto: string; aviso?: boolean }[] {
  const out: { texto: string; aviso?: boolean }[] = [];
  out.push(a.telefono
    ? { texto: "Llámalo o escríbele por WhatsApp y confirma que fue él quien se registró." }
    : { texto: "No dejó teléfono: pídele un contacto por correo antes de aprobar.", aviso: true });
  out.push(a.licencias?.length
    ? { texto: "Comprueba que cada licencia o matrícula declarada existe y está vigente." }
    : { texto: "No declaró licencias ni matrícula: pídele cómo ejerce antes de aprobar.", aviso: true });
  if (a.agencia_nombre) out.push({ texto: `Confirma que de verdad trabaja en ${a.agencia_nombre}${a.agencia_verificada ? "" : " (la agencia aún no está verificada)"}.` });
  if (a.tiene_cuenta === false) out.push({ texto: "Es un perfil importado sin cuenta: no se puede aprobar hasta que su dueño lo reclame.", aviso: true });
  return out;
}

/** Todo lo que el agente declaró, su recorrido y qué comprobar. Es la pantalla para decidir. */
export function DatosAgente({ a, conVerificacion = false, sinContacto = false }: { a: Agente; conVerificacion?: boolean; sinContacto?: boolean }) {
  const lista = (v?: string[]) => (v && v.length ? v.join(", ") : null);
  return (
    <div className="space-y-4 border-t px-3 py-3" style={{ borderColor: K.line, background: K.surface }} data-testid="datos-agente">
      {!sinContacto && (
        <Bloque titulo="Contacto">
          <Contacto telefono={a.telefono} email={a.email} />
        </Bloque>
      )}
      <Bloque titulo="Lo que declaró">
        <dl className="space-y-1.5">
          <Dato label="Título">{a.titulo || <NoDeclaro />}</Dato>
          <Dato label="Experiencia">{a.anios_experiencia != null ? `${a.anios_experiencia} años` : <NoDeclaro />}</Dato>
          <Dato label="Licencias">
            {a.licencias?.length ? <ul className="list-disc pl-4">{a.licencias.map((l, i) => <li key={i}>{l}</li>)}</ul> : <NoDeclaro />}
          </Dato>
          <Dato label="Agencia">
            {a.agencia_nombre
              ? <>{a.agencia_nombre}{a.agencia_nit ? ` · NIT ${a.agencia_nit}` : ""}{a.agencia_verificada ? " · verificada" : " · sin verificar"}</>
              : "Independiente"}
          </Dato>
          <Dato label="Zonas">{lista(a.zonas_servicio) ?? <NoDeclaro />}</Dato>
          <Dato label="Idiomas">{lista(a.idiomas) ?? <NoDeclaro />}</Dato>
          <Dato label="Especialidades">{lista(a.especialidades) ?? <NoDeclaro />}</Dato>
          <Dato label="Presentación">{a.bio ? <span className="whitespace-pre-line">{a.bio}</span> : <NoDeclaro />}</Dato>
          <Dato label="Foto">{a.foto_url ? <Enlace href={a.foto_url}>Abrir foto</Enlace> : <NoDeclaro />}</Dato>
        </dl>
      </Bloque>
      <Bloque titulo="Su recorrido"><Recorrido pasos={pasosAgente(a)} /></Bloque>
      {conVerificacion && <QueVerificar items={verificarAgente(a)} />}
    </div>
  );
}

/** Todas las acciones sobre un agente. Aprobar, reactivar y suspender piden tu contraseña; rechazar pide el motivo. */
export function useAgenteAcciones() {
  const qc = useQueryClient();
  const { ask, modal } = usePasswordPrompt();
  const run = useMutation({
    mutationFn: ({ url, body }: { url: string; body?: Record<string, unknown>; ok: string }) =>
      apiFetch<void>(url, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["admin", "agentes"] });
      qc.invalidateQueries({ queryKey: ["pend", "realtors"] });
      toast.success(v.ok);
    },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const conClave = async (label: string, fn: (password: string) => void) => {
    try { fn(await ask(label)); } catch { /* cancelado */ }
  };
  return {
    pendiente: run.isPending,
    modal,
    aprobar: (a: Agente) => conClave(`Aprobar a ${a.nombre} le da acceso pagado a zonas patrocinadas.`,
      (password) => run.mutate({ url: API_ENDPOINTS.adminAgenteAprobar(a.id), body: { password }, ok: `${a.nombre} ya es agente activo` })),
    rechazar: (a: Agente, motivo: string) =>
      run.mutate({ url: API_ENDPOINTS.adminAgenteRechazar(a.id), body: { motivo }, ok: "Solicitud rechazada" }),
    suspender: (a: Agente) => conClave(`Suspender a ${a.nombre} revoca su acceso pagado ya activo.`,
      (password) => run.mutate({ url: API_ENDPOINTS.adminAgenteSuspender(a.id), body: { motivo: "Suspendido desde la consola", password }, ok: "Agente suspendido" })),
    reactivar: (a: Agente, desde: string) => conClave(
      desde === "rechazado" ? `Volver a poner a ${a.nombre} en la cola de revisión.` : `Reactivar a ${a.nombre} le devuelve su acceso pagado.`,
      (password) => run.mutate({ url: API_ENDPOINTS.adminAgenteReactivar(a.id), body: { password }, ok: desde === "rechazado" ? "Vuelve a la cola de revisión" : "Agente reactivado" })),
  };
}

/** Un agente que espera decisión: resumen, ficha completa y los dos botones. Misma tarjeta en Bandeja y en Agentes. */
export function AgentePendiente({ a, inicialAbierto = false, acciones }: {
  a: Agente; inicialAbierto?: boolean; acciones: ReturnType<typeof useAgenteAcciones>;
}) {
  const [abierto, setAbierto] = useState(inicialAbierto);
  const [rechazando, setRechazando] = useState(false);
  const sinCuenta = a.tiene_cuenta === false;
  return (
    <div className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="agente-pendiente">
      <div className="flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="min-w-0 space-y-1.5">
          <div className="font-medium" style={{ color: K.ink }}><Name>{a.nombre}</Name></div>
          <div className="text-[11px]" style={{ color: K.muted }}>
            Se registró {hace(a.created_at)} · {a.agencia_nombre ?? "Independiente"}
            {a.licencias?.length ? ` · ${a.licencias.length} licencia${a.licencias.length > 1 ? "s" : ""}` : " · sin licencias declaradas"}
          </div>
          <Contacto telefono={a.telefono} email={a.email} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <VerTodo abierto={abierto} onClick={() => setAbierto(!abierto)} etiqueta="Ver datos" />
          <BotonAprobar onClick={() => acciones.aprobar(a)} disabled={acciones.pendiente || sinCuenta}
            title={sinCuenta ? "Sin cuenta: no se puede aprobar hasta que su dueño reclame el perfil" : undefined}>Aprobar</BotonAprobar>
          <BotonRechazar onClick={() => setRechazando(!rechazando)} disabled={acciones.pendiente}>Rechazar</BotonRechazar>
        </div>
      </div>
      {abierto && (
        <>
          <DatosAgente a={a} conVerificacion sinContacto />
          <div className="border-t px-3 py-3" style={{ borderColor: K.line }}>
            <Nota titulo="Qué pasa con cada botón">
              <b>Aprobar</b>: queda activo, puede publicar, comprar zonas y pedir la certificación (te pedimos tu contraseña).{" "}
              <b>Rechazar</b>: no queda activo y le avisamos tu motivo; puede corregir y reenviar la solicitud.
            </Nota>
          </div>
        </>
      )}
      {rechazando && (
        <MotivoRechazo ayuda="¿Qué debe corregir? Este texto es lo que se le dice al agente."
          pendiente={acciones.pendiente}
          onCancelar={() => setRechazando(false)}
          onEnviar={(m) => { acciones.rechazar(a, m); setRechazando(false); }} />
      )}
    </div>
  );
}
