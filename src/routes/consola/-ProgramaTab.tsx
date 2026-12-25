// Panel admin › Programa de agentes: certificaciones (examen EASE + revisión de
// trayectoria), vinculaciones agente↔anuncio, reclamos de inmuebles y leads de
// "Más información". Aprobar una certificación pide la contraseña del admin (re-auth).
// Cada solicitud muestra TODO lo que el agente envió y quién es, para decidir sin salir de aquí.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useT, Name } from "@/lib/i18n";
import { K } from "@/design/tokens";
import {
  Bloque, Contacto, Dato, DatosAgente, Enlace, Nota, NoDeclaro, QueVerificar, Recorrido, VerTodo, fmtFecha, hace,
  type Agente, type Paso,
} from "./-fichas";

type Sub = "certificaciones" | "representaciones" | "reclamos" | "leads";

// Lo que el backend adjunta del agente (perfil + recorrido) al lado de cada solicitud.
type AgenteFicha = Partial<Agente> | null;

export type Cert = {
  id: string; agent_id: string; nombre: string; email: string; telefono: string;
  anios_experiencia: number; n_transacciones: number; descripcion: string | null; documentos: string[];
  examen_evidencia_url: string | null; examen_estado: string; revision_estado: string; motivo: string | null;
  created_at: string; updated_at?: string; cert_cuota_pagada_at: string | null; cert_plan: string | null; cert_plan_vence: string | null; certificado: boolean;
  agente?: AgenteFicha;
};
export type Rep = {
  id: string; listing_url: string; estado: string; cobertura: string; relacion: string | null; motivo: string | null;
  created_at: string; agent_id: string; nombre: string; email: string; telefono: string; otro_aprobado: string | null;
  agente?: AgenteFicha;
};
// Reclamos de dueños sobre inmuebles de portales: los resuelve /admin/reclamos, que al aprobar le pasa el
// lead al agente de la zona (no confundir con el de /agent-program, que no enruta).
export type Reclamo = {
  id: string; listing_url: string; fuente: string | null; estado: string; nombre_contacto: string | null; telefono: string | null;
  email_contacto: string | null; matricula_declarada: string | null; mensaje: string | null; nota?: string | null;
  created_at: string; reclamantes?: number; intake_id?: string | null;
};
type LeadServicio = {
  id: string; tipo: string; nombre: string; email: string | null; telefono: string | null; barrio: string | null;
  listing_url: string | null; mensaje: string | null; estado: string; created_at: string;
};

const card = "rounded-xl border p-4";
const fmt = (s: string | null) => (s ? new Date(s).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" }) : "—");

function Btn({ children, onClick, tone = "teal", disabled }: { children: React.ReactNode; onClick: () => void; tone?: "teal" | "coral" | "ghost"; disabled?: boolean }) {
  const style = tone === "teal" ? { background: K.tealDeep, color: "#fff" }
    : tone === "coral" ? { background: "#FFFFFF", color: K.coral, border: `1px solid ${K.coral}` }
    : { background: "#FFFFFF", color: K.ink, border: `1px solid ${K.line}` };
  return (
    <button onClick={onClick} disabled={disabled} className="rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50" style={style}>
      {children}
    </button>
  );
}

function Pills<T extends string>({ value, options, onChange }: { value: T; options: [T, string, number?][]; onChange: (v: T) => void }) {
  return (
    <div className="mb-4 flex flex-wrap gap-2">
      {options.map(([v, l, n]) => (
        <button key={v} onClick={() => onChange(v)} className="rounded-full px-3 py-1 text-xs font-semibold"
          style={value === v ? { background: K.teal, color: "#fff" } : { background: "#fff", color: K.muted, border: `1px solid ${K.line}` }}>
          {l}{n != null ? <> <span className="font-bold">{n}</span></> : null}
        </button>
      ))}
    </div>
  );
}

/** Prompt de contraseña (re-auth) + motivo opcional/obligatorio. */
function usePrompt() {
  const t = useT();
  const [p, setP] = useState<null | { label: string; password: boolean; motivo: boolean; resolve: (v: { password: string; motivo: string }) => void; reject: () => void }>(null);
  const ask = (label: string, opts: { password?: boolean; motivo?: boolean }) =>
    new Promise<{ password: string; motivo: string }>((resolve, reject) =>
      setP({ label, password: !!opts.password, motivo: !!opts.motivo, resolve, reject }));
  const [pw, setPw] = useState("");
  const [mot, setMot] = useState("");
  const cerrar = () => { setPw(""); setMot(""); setP(null); };
  const modal = p ? (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "rgba(20,32,29,0.45)" }}>
      <div className="w-full max-w-sm rounded-xl border p-5" style={{ borderColor: K.line, background: "#FFFFFF" }}>
        <p className="mb-3 text-sm font-semibold" style={{ color: K.ink }}>{p.label}</p>
        {p.motivo && (
          <textarea value={mot} onChange={(e) => setMot(e.target.value)} maxLength={1000} autoFocus
            placeholder={t("Motivo (se le dice a quien lo envió)", "Reason (sent to the applicant)")}
            className="mb-3 w-full rounded-md border px-3 py-2 text-sm" style={{ borderColor: K.line, color: K.ink, minHeight: 70 }} />
        )}
        {p.password && (
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={!p.motivo}
            placeholder={t("Tu contraseña de admin", "Your admin password")}
            className="mb-3 w-full rounded-md border px-3 py-2 text-sm" style={{ borderColor: K.line, color: K.ink }} />
        )}
        <div className="flex justify-end gap-2">
          <button onClick={() => { p.reject(); cerrar(); }} className="rounded-lg px-3 py-1.5 text-xs font-medium" style={{ color: K.muted }}>{t("Cancelar", "Cancel")}</button>
          <button disabled={(p.password && !pw) || (p.motivo && !mot.trim())}
            onClick={() => { p.resolve({ password: pw, motivo: mot.trim() }); cerrar(); }}
            className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" style={{ background: K.tealDeep }}>
            {t("Confirmar", "Confirm")}
          </button>
        </div>
      </div>
    </div>
  ) : null;
  return { ask, modal };
}

export function ProgramaTab() {
  const t = useT();
  const [sub, setSub] = useState<Sub>("certificaciones");
  // Los conteos usan las mismas consultas (y caché) que cada pestaña: no cuestan nada extra.
  const certs = useQuery<Cert[]>({ queryKey: ["admin", "prog-cert", "abiertas"], queryFn: () => apiFetch<Cert[]>(API_ENDPOINTS.adminCertificaciones("abiertas")) });
  const reps = useQuery<Rep[]>({ queryKey: ["admin", "prog-rep", "solicitado"], queryFn: () => apiFetch<Rep[]>(API_ENDPOINTS.adminRepresentaciones("solicitado")) });
  const recl = useQuery<Reclamo[]>({ queryKey: ["admin", "prog-recl", "pendiente"], queryFn: () => apiFetch<Reclamo[]>(API_ENDPOINTS.adminReclamos("pendiente")) });
  return (
    <div>
      <h2 className="mb-1 text-xl font-bold" style={{ color: K.ink, fontFamily: K.serif }}>{t("Programa de agentes", "Agent program")}</h2>
      <p className="mb-4 text-xs" style={{ color: K.muted }}>
        {t("Todo lo que los agentes piden dentro del programa: certificarse, vincularse a un anuncio y reclamar un inmueble. Cada solicitud muestra lo que enviaron y cómo contactarlos.",
           "Everything agents ask for in the program: get certified, link to a listing and claim a property. Each request shows what they sent and how to reach them.")}
      </p>
      <Pills<Sub> value={sub} onChange={setSub} options={[
        ["certificaciones", t("Certificaciones", "Certifications"), certs.data?.length],
        ["representaciones", t("Vinculaciones de anuncios", "Listing links"), reps.data?.length],
        ["reclamos", t("Reclamos de inmuebles", "Property claims"), recl.data?.length],
        ["leads", t("Leads de servicio", "Service leads")],
      ]} />
      {sub === "certificaciones" && <Certificaciones />}
      {sub === "representaciones" && <Representaciones />}
      {sub === "reclamos" && <Reclamos />}
      {sub === "leads" && <LeadsServicio />}
    </div>
  );
}

function useAccion(keys: unknown[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ url, body, method = "POST" }: { url: string; body: unknown; method?: string }) =>
      apiFetch(url, { method, body: JSON.stringify(body) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: keys });
      qc.invalidateQueries({ queryKey: ["pend", "programa"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      toast.success("Listo");
    },
    onError: (e: Error) => toast.error(e.message || "Error"),
  });
}

// ── Estados con palabras de persona ──────────────────────────────────────────
const EXAMEN: Record<string, { ok: boolean | null; texto: string }> = {
  pendiente: { ok: null, texto: "Aún no entrega la evidencia del examen" },
  enviado: { ok: null, texto: "Entregó la evidencia: falta que la revises" },
  aprobado: { ok: true, texto: "Examen aprobado" },
  no_aprobado: { ok: false, texto: "Examen no aprobado" },
};
const REVISION: Record<string, { ok: boolean | null; texto: string }> = {
  enviado: { ok: null, texto: "Envió su trayectoria: falta que la revises" },
  pendiente: { ok: null, texto: "Trayectoria pendiente" },
  aprobado: { ok: true, texto: "Trayectoria aprobada" },
  no_aprobado: { ok: false, texto: "Trayectoria no aprobada" },
};

/** Agente completo (para la ficha) a partir de lo que trae la solicitud. */
const agenteDe = (s: { agent_id: string; nombre: string; email: string; telefono: string; created_at: string; agente?: AgenteFicha }, extra: Partial<Agente> = {}): Agente => ({
  id: s.agent_id, nombre: s.nombre, email: s.email, telefono: s.telefono,
  estado: "activo", created_at: s.created_at, ...s.agente, ...extra,
});

// ── Certificación ────────────────────────────────────────────────────────────
export function CertCard({ c, abierta = true, inicialAbierto = false }: { c: Cert; abierta?: boolean; inicialAbierto?: boolean }) {
  const t = useT();
  const [ver, setVer] = useState(inicialAbierto);
  const [perfil, setPerfil] = useState(false);
  const accion = useAccion(["admin", "prog-cert"]);
  const { ask, modal } = usePrompt();

  async function resolver(campo: "examen" | "revision", decision: "aprobado" | "no_aprobado") {
    try {
      const nombreCampo = campo === "examen" ? t("examen EASE", "EASE exam") : t("revisión de trayectoria", "track-record review");
      const r = await ask(
        decision === "aprobado" ? t(`Aprobar ${nombreCampo} de ${c.nombre}`, `Approve ${nombreCampo} for ${c.nombre}`)
          : t(`No aprobar ${nombreCampo} de ${c.nombre}`, `Reject ${nombreCampo} for ${c.nombre}`),
        { password: decision === "aprobado", motivo: decision === "no_aprobado" });
      accion.mutate({ url: API_ENDPOINTS.adminCertificacionResolver(c.id), body: { campo, decision, motivo: r.motivo || null, password: r.password || null } });
    } catch { /* cancelado */ }
  }

  const ex = EXAMEN[c.examen_estado] ?? { ok: null, texto: c.examen_estado };
  const rv = REVISION[c.revision_estado] ?? { ok: null, texto: c.revision_estado };
  const pasos: Paso[] = [
    { ok: rv.ok, titulo: `1 · Trayectoria — ${rv.texto}`, detalle: `${c.anios_experiencia} años de experiencia · ${c.n_transacciones} transacciones declaradas` },
    { ok: ex.ok, titulo: `2 · Examen EASE — ${ex.texto}`, detalle: c.examen_evidencia_url ? <Enlace href={c.examen_evidencia_url}>Abrir evidencia</Enlace> : "Sin enlace de evidencia" },
    { ok: c.cert_cuota_pagada_at ? true : null, titulo: `3 · Inscripción ($99 única) — ${c.cert_cuota_pagada_at ? "pagada" : "sin pagar"}`,
      detalle: c.cert_cuota_pagada_at ? fmt(c.cert_cuota_pagada_at) : "Se paga después de aprobar el examen y la trayectoria." },
  ];
  const verificar = [
    c.documentos.length
      ? { texto: `Abre los ${c.documentos.length} documento${c.documentos.length > 1 ? "s" : ""} y confirma que respaldan los ${c.n_transacciones} negocios declarados.` }
      : { texto: "No adjuntó documentos: la trayectoria no tiene respaldo.", aviso: true as const },
    { texto: `Llámalo y pregúntale por sus últimos negocios para contrastar con los ${c.anios_experiencia} años declarados.` },
    c.examen_evidencia_url
      ? { texto: "Abre la evidencia del examen y confirma que la nota alcanza para aprobar." }
      : { texto: "Todavía no envía evidencia del examen: aprueba el examen solo si ya viste su resultado en el curso.", aviso: true as const },
  ];

  return (
    <div className={card} style={{ borderColor: K.line, background: "#fff" }} data-testid="admin-cert">
      {modal}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="font-semibold" style={{ color: K.ink }}>
            <Name>{c.nombre}</Name>
            {c.certificado && <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: K.tealLight, color: K.tealDeep }}>{t("CERTIFICADO", "CERTIFIED")}</span>}
          </div>
          <div className="text-[11px]" style={{ color: K.muted }}>Pidió certificarse {hace(c.created_at)} ({fmt(c.created_at)})</div>
          <Contacto telefono={c.telefono} email={c.email} />
        </div>
        <VerTodo abierto={ver} onClick={() => setVer(!ver)} etiqueta="Ver lo que envió" />
      </div>

      <div className="mt-3"><Recorrido pasos={pasos} /></div>
      {c.motivo && <div className="mt-2 text-xs" style={{ color: K.coral }}>{t("Último motivo", "Last reason")}: {c.motivo}</div>}

      {ver && (
        <div className="mt-3 space-y-4 rounded-lg p-3" style={{ background: K.surface }}>
          <Bloque titulo="Trayectoria que declaró">
            <dl className="space-y-1.5">
              <Dato label="Experiencia">{c.anios_experiencia} años</Dato>
              <Dato label="Transacciones">{c.n_transacciones}</Dato>
              <Dato label="Descripción">{c.descripcion ? <span className="whitespace-pre-line">{c.descripcion}</span> : <NoDeclaro />}</Dato>
              <Dato label="Documentos">
                {c.documentos.length
                  ? <ul className="space-y-0.5">{c.documentos.map((d, i) => <li key={d}><Enlace href={d}>{t("Documento", "Document")} {i + 1}</Enlace></li>)}</ul>
                  : <NoDeclaro />}
              </Dato>
            </dl>
          </Bloque>
          <div>
            <VerTodo abierto={perfil} onClick={() => setPerfil(!perfil)} etiqueta="Ver perfil completo del agente" />
            {perfil && <div className="mt-2 overflow-hidden rounded-lg border" style={{ borderColor: K.line }}><DatosAgente a={agenteDe(c, { certificado: c.certificado, cert_cuota_pagada_at: c.cert_cuota_pagada_at, cert_plan: c.cert_plan })} sinContacto /></div>}
          </div>
          <QueVerificar items={verificar} />
        </div>
      )}

      {abierta && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            {c.revision_estado !== "aprobado" && <>
              <Btn onClick={() => resolver("revision", "aprobado")} disabled={accion.isPending}>{t("Aprobar trayectoria", "Approve track record")}</Btn>
              <Btn tone="coral" onClick={() => resolver("revision", "no_aprobado")} disabled={accion.isPending}>{t("No aprobar trayectoria", "Reject track record")}</Btn>
            </>}
            {c.examen_estado !== "aprobado" && <>
              <Btn onClick={() => resolver("examen", "aprobado")} disabled={accion.isPending}>{t("Aprobar examen", "Approve exam")}</Btn>
              <Btn tone="coral" onClick={() => resolver("examen", "no_aprobado")} disabled={accion.isPending}>{t("No aprobar examen", "Reject exam")}</Btn>
            </>}
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: K.muted }}>
            Aprobar pide tu contraseña; «No aprobar» pide el motivo. Con la trayectoria y el examen aprobados, y la inscripción pagada, el agente recibe la insignia de certificado.
          </p>
        </div>
      )}
    </div>
  );
}

function Certificaciones() {
  const t = useT();
  const [estado, setEstado] = useState<"abiertas" | "aprobadas" | "no_aprobadas">("abiertas");
  const q = useQuery<Cert[]>({ queryKey: ["admin", "prog-cert", estado], queryFn: () => apiFetch<Cert[]>(API_ENDPOINTS.adminCertificaciones(estado)) });
  return (
    <div>
      <Pills value={estado} onChange={setEstado} options={[["abiertas", t("Por revisar", "To review")], ["aprobadas", t("Aprobadas", "Approved")], ["no_aprobadas", t("No aprobadas", "Rejected")]]} />
      {estado === "abiertas" && (
        <div className="mb-3"><Nota titulo="Qué es esto">
          Agentes activos que piden la insignia de «Agente certificado». Necesitan tres cosas: que apruebes su trayectoria, que apruebes su examen y que paguen la inscripción.
        </Nota></div>
      )}
      {q.isLoading && <p className="text-sm" style={{ color: K.muted }}>{t("Cargando…", "Loading…")}</p>}
      {q.data?.length === 0 && <p className="text-sm" style={{ color: K.muted }}>{t("No hay solicitudes.", "No applications.")}</p>}
      <div className="grid gap-3">
        {q.data?.map((c) => <CertCard key={c.id} c={c} abierta={estado === "abiertas"} inicialAbierto={estado === "abiertas" && q.data!.length === 1} />)}
      </div>
    </div>
  );
}

// ── Vinculación de anuncios ──────────────────────────────────────────────────
export function RepCard({ r, abierta = true }: { r: Rep; abierta?: boolean }) {
  const t = useT();
  const [perfil, setPerfil] = useState(false);
  const accion = useAccion(["admin", "prog-rep"]);
  const { ask, modal } = usePrompt();
  async function rechazar() {
    try {
      const { motivo } = await ask(t(`Rechazar vinculación de ${r.nombre}`, `Reject link for ${r.nombre}`), { motivo: true });
      accion.mutate({ url: API_ENDPOINTS.adminRepresentacionResolver(r.id), body: { decision: "rechazado", motivo } });
    } catch { /* cancelado */ }
  }
  return (
    <div className={card} style={{ borderColor: K.line, background: "#fff" }} data-testid="admin-rep">
      {modal}
      <div className="min-w-0 space-y-1.5">
        <div className="font-semibold" style={{ color: K.ink }}><Name>{r.nombre}</Name></div>
        <div className="text-[11px]" style={{ color: K.muted }}>Pidió representar este anuncio {hace(r.created_at)} ({fmt(r.created_at)})</div>
        <Contacto telefono={r.telefono} email={r.email} />
      </div>
      <dl className="mt-3 space-y-1.5">
        <Dato label="Anuncio"><Enlace href={r.listing_url}>{r.listing_url}</Enlace></Dato>
        <Dato label="Su relación con el inmueble">{r.relacion ?? <NoDeclaro />}</Dato>
        <Dato label="Cobertura">{r.cobertura}</Dato>
        {r.motivo && <Dato label="Motivo">{r.motivo}</Dato>}
      </dl>
      {r.otro_aprobado && <div className="mt-2 rounded-lg p-2 text-xs" style={{ background: K.coralLight, color: K.ink }}>{t("Ya representado por", "Already represented by")}: <b>{r.otro_aprobado}</b>. No se puede aprobar a otro agente para el mismo anuncio.</div>}
      <div className="mt-3">
        <VerTodo abierto={perfil} onClick={() => setPerfil(!perfil)} etiqueta="Ver perfil del agente" />
        {perfil && <div className="mt-2 overflow-hidden rounded-lg border" style={{ borderColor: K.line }}><DatosAgente a={agenteDe(r)} sinContacto /></div>}
      </div>
      {abierta && (
        <div className="mt-3 space-y-2">
          <QueVerificar items={[{ texto: "Confirma con el dueño o con el contrato que este agente de verdad representa el inmueble." }]} />
          <div className="flex gap-2">
            <Btn onClick={() => accion.mutate({ url: API_ENDPOINTS.adminRepresentacionResolver(r.id), body: { decision: "aprobado" } })} disabled={accion.isPending || !!r.otro_aprobado}>{t("Aprobar", "Approve")}</Btn>
            <Btn tone="coral" onClick={rechazar} disabled={accion.isPending}>{t("Rechazar", "Reject")}</Btn>
          </div>
          <p className="text-[11px]" style={{ color: K.muted }}>Aprobar muestra al agente como representante en el anuncio. Rechazar pide motivo.</p>
        </div>
      )}
    </div>
  );
}

function Representaciones() {
  const t = useT();
  const [estado, setEstado] = useState<"solicitado" | "aprobado" | "rechazado">("solicitado");
  const q = useQuery<Rep[]>({ queryKey: ["admin", "prog-rep", estado], queryFn: () => apiFetch<Rep[]>(API_ENDPOINTS.adminRepresentaciones(estado)) });
  return (
    <div>
      <Pills value={estado} onChange={setEstado} options={[["solicitado", t("Por verificar", "To verify")], ["aprobado", t("Aprobadas", "Approved")], ["rechazado", t("Rechazadas", "Rejected")]]} />
      {estado === "solicitado" && (
        <div className="mb-3"><Nota titulo="Qué es esto">
          Un agente pide aparecer como representante de un anuncio. Verifica que de verdad lo represente, para evitar que se adueñen de anuncios ajenos.
        </Nota></div>
      )}
      {q.data?.length === 0 && <p className="text-sm" style={{ color: K.muted }}>{t("No hay vinculaciones.", "No links.")}</p>}
      <div className="grid gap-3">
        {q.data?.map((r) => <RepCard key={r.id} r={r} abierta={estado === "solicitado"} />)}
      </div>
    </div>
  );
}

// ── Reclamos de inmuebles ────────────────────────────────────────────────────
export function ReclamoCard({ r, abierta = true }: { r: Reclamo; abierta?: boolean }) {
  const t = useT();
  const accion = useAccion(["admin", "prog-recl"]);
  const { ask, modal } = usePrompt();
  const nombre = r.nombre_contacto || "esta persona";
  async function rechazar() {
    try {
      const { motivo } = await ask(t(`Rechazar reclamo de ${nombre}`, `Reject claim from ${nombre}`), { motivo: true });
      accion.mutate({ url: API_ENDPOINTS.adminReclamoResolver(r.id), body: { decision: "rechazado", nota: motivo } });
    } catch { /* cancelado */ }
  }
  return (
    <div className={card} style={{ borderColor: K.line, background: "#fff" }}>
      {modal}
      <div className="min-w-0 space-y-1.5">
        <div className="font-semibold" style={{ color: K.ink }}>{r.nombre_contacto ? <Name>{r.nombre_contacto}</Name> : <NoDeclaro />}</div>
        <div className="text-[11px]" style={{ color: K.muted }}>Reclamó este inmueble {hace(r.created_at)} ({fmt(r.created_at)})</div>
        <Contacto telefono={r.telefono} email={r.email_contacto} />
      </div>
      <dl className="mt-3 space-y-1.5">
        <Dato label="Inmueble"><Enlace href={r.listing_url}>{r.listing_url}</Enlace></Dato>
        <Dato label="Fuente">{r.fuente ?? <NoDeclaro />}</Dato>
        <Dato label="Matrícula declarada">{r.matricula_declarada ?? <NoDeclaro />}</Dato>
        <Dato label="Mensaje">{r.mensaje ? <span className="whitespace-pre-line">{r.mensaje}</span> : <NoDeclaro />}</Dato>
        {!abierta && r.nota && <Dato label="Nota del equipo"><span className="whitespace-pre-line">{r.nota}</span></Dato>}
      </dl>
      {abierta && (r.reclamantes ?? 1) > 1 && (
        <p className="mt-2 text-xs font-semibold" style={{ color: K.coral }}>
          {r.reclamantes} personas reclaman este mismo inmueble. Si apruebas a esta, las demás quedan rechazadas.
        </p>
      )}
      {abierta && (
        <div className="mt-3 space-y-2">
          <QueVerificar items={[
            r.matricula_declarada
              ? { texto: "Compara la matrícula declarada con el certificado de tradición del inmueble." }
              : { texto: "No declaró matrícula: pídele una prueba de que es el dueño.", aviso: true },
            { texto: "Llámalo y confirma que es el dueño o su representante." },
          ]} />
          <div className="flex gap-2">
            <Btn onClick={() => accion.mutate({ url: API_ENDPOINTS.adminReclamoResolver(r.id), body: { decision: "aprobado" } })} disabled={accion.isPending}>{t("Aprobar", "Approve")}</Btn>
            <Btn tone="coral" onClick={rechazar} disabled={accion.isPending}>{t("Rechazar", "Reject")}</Btn>
          </div>
          <p className="text-[11px]" style={{ color: K.muted }}>Aprobar lo reconoce como dueño: su inmueble le llega como lead al agente de la zona y los demás reclamos del mismo inmueble se rechazan. Rechazar pide motivo.</p>
        </div>
      )}
    </div>
  );
}

function Reclamos() {
  const t = useT();
  const [estado, setEstado] = useState<"pendiente" | "aprobado" | "rechazado">("pendiente");
  const q = useQuery<Reclamo[]>({ queryKey: ["admin", "prog-recl", estado], queryFn: () => apiFetch<Reclamo[]>(API_ENDPOINTS.adminReclamos(estado)) });
  return (
    <div>
      <Pills value={estado} onChange={setEstado} options={[["pendiente", t("Pendientes", "Pending")], ["aprobado", t("Aprobados", "Approved")], ["rechazado", t("Rechazados", "Rejected")]]} />
      {estado === "pendiente" && (
        <div className="mb-3"><Nota titulo="Qué es esto">
          Alguien dice que un inmueble publicado (de un portal) es suyo. Comprueba que es el dueño antes de aprobarlo.
        </Nota></div>
      )}
      {q.data?.length === 0 && <p className="text-sm" style={{ color: K.muted }}>{t("No hay reclamos.", "No claims.")}</p>}
      <div className="grid gap-3">
        {q.data?.map((r) => <ReclamoCard key={r.id} r={r} abierta={estado === "pendiente"} />)}
      </div>
    </div>
  );
}

function LeadsServicio() {
  const t = useT();
  const q = useQuery<LeadServicio[]>({ queryKey: ["admin", "prog-leads"], queryFn: () => apiFetch<LeadServicio[]>(API_ENDPOINTS.adminLeadsServicio) });
  const accion = useAccion(["admin", "prog-leads"]);
  const TIPO: Record<string, string> = {
    realtor_casa: t("Agente inmobiliario de la casa", "House realtor"), property_manager: "Property manager",
    administracion: t("Administración", "Administration"),
  };
  const ESTADOS: [string, string][] = [["nuevo", t("Nuevo", "New")], ["contactado", t("Contactado", "Contacted")], ["cerrado", t("Cerrado", "Closed")], ["descartado", t("Descartado", "Discarded")]];
  return (
    <div>
      {q.data?.length === 0 && <p className="text-sm" style={{ color: K.muted }}>{t("No hay leads.", "No leads.")}</p>}
      <div className="grid gap-3">
        {q.data?.map((l) => (
          <div key={l.id} className={card} style={{ borderColor: K.line, background: "#fff" }} data-testid="admin-lead-servicio">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="font-semibold" style={{ color: K.ink }}>{l.nombre}
                <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: K.tealLight, color: K.tealDeep }}>{TIPO[l.tipo] ?? l.tipo}</span>
              </div>
              <div className="text-xs" style={{ color: K.muted }}>{fmtFecha(l.created_at)} · {hace(l.created_at)}</div>
            </div>
            <div className="mt-1"><Contacto telefono={l.telefono} email={l.email} /></div>
            {l.barrio && <div className="mt-1 text-xs" style={{ color: K.muted }}>{l.barrio}</div>}
            {l.listing_url && <a href={l.listing_url} target="_blank" rel="noopener noreferrer" className="block break-all text-xs" style={{ color: K.teal }}>{l.listing_url}</a>}
            {l.mensaje && <p className="mt-1 text-xs" style={{ color: K.muted }}>{l.mensaje}</p>}
            <select value={l.estado} onChange={(e) => accion.mutate({ url: API_ENDPOINTS.adminLeadServicio(l.id), body: { estado: e.target.value }, method: "PUT" })}
              className="mt-2 rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line }} aria-label={t("Estado del lead", "Lead status")}>
              {ESTADOS.map(([v, lab]) => <option key={v} value={v}>{lab}</option>)}
            </select>
          </div>
        ))}
      </div>
    </div>
  );
}
