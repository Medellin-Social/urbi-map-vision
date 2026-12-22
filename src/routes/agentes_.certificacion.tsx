// Certificación (Programa de agentes). El pago va PRIMERO y en un clic (inscripción $99 + $9/mes);
// después: trayectoria → examen EASE (externo, el agente sube su evidencia) → revisión del equipo.
// La insignia se activa solo con TODO aprobado y pagado; el pago no concede la certificación.
// ?pagar=1 (lo ponen los botones de compra del sitio) lleva directo al checkout.
import { seo } from "@/lib/seo";
import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useLang, useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { PRECIOS_USD as P, pagarProducto, usd, type EstadoEval, type MiEstado } from "@/lib/agentProgram";
import { BotonPago, Paso, fecha, pBtn, pCard, pH2, pInput, useMiEstado } from "@/components/agentes/ProgramaUI";

export const Route = createFileRoute("/agentes_/certificacion")({
  head: () => seo({
    title: "Certificación de agentes · Medellín Social",
    description: "Solicita la certificación de Medellín Social: trayectoria, examen EASE y revisión del equipo.",
    path: "/agentes/certificacion",
  }),
  beforeLoad: () => {
    if (typeof window === "undefined") return;
    if (!localStorage.getItem("medellin-social.user")) {
      // Sin cuenta: el registro de agente crea cuenta y perfil en un solo formulario y vuelve aquí a pagar.
      throw redirect({ to: "/agentes/registro", search: { volver: VOLVER_PAGO } as never });
    }
  },
  component: CertificacionPage,
});

/** A dónde vuelve quien se registra para certificarse: aquí mismo, directo al pago. */
export const VOLVER_PAGO = "/agentes/certificacion?pagar=1";
const quierePagar = () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("pagar") === "1";

const ACUSE = {
  es: "Solicitud recibida. Tu estado de Agente certificado aparecerá después de la aprobación y del cumplimiento de los requisitos aplicables.",
  en: "Application received. Your Certified agent status will appear after approval and once the applicable requirements are met.",
};

function CertificacionPage() {
  const t = useT();
  const { data: e, isLoading, error } = useMiEstado();
  // Sin cuenta, o con cuenta pero sin perfil de agente y viniendo de un botón de compra: directo al
  // registro (un formulario) que vuelve aquí a pagar. beforeLoad no corre en la carga inicial (SSR).
  const sinPerfil = !!error && /No eres agente/i.test(error instanceof Error ? error.message : "");
  useEffect(() => {
    const sinSesion = !localStorage.getItem("medellin-social.user");
    if (sinSesion || (sinPerfil && quierePagar())) {
      window.location.replace(`/agentes/registro?volver=${encodeURIComponent(VOLVER_PAGO)}`);
    }
  }, [sinPerfil]);
  // ?pagar=1: va directo al checkout una sola vez, si el agente está activo y aún no pagó.
  const arrancado = useRef(false);
  const [auto, setAuto] = useState<"" | "yendo" | "fallo">("");
  const [autoMsg, setAutoMsg] = useState("");
  const puedePagar = !!e && e.estado === "activo" && !e.cert_cuota_pagada_at;
  useEffect(() => {
    if (!puedePagar || arrancado.current || !quierePagar()) return;
    arrancado.current = true;
    // Se quita ?pagar=1 del historial: volver atrás desde el pago no lo reabre solo.
    window.history.replaceState(window.history.state, "", "/agentes/certificacion");
    setAuto("yendo");
    pagarProducto("cert_cuota")
      .then((r) => { if (r.tipo !== "redirigiendo") setAuto("fallo"); })
      .catch((err: unknown) => { setAuto("fallo"); setAutoMsg(err instanceof Error ? err.message : ""); });
  }, [puedePagar]);
  // Vuelta con "atrás" desde el checkout (página restaurada de caché): fuera el "te llevamos al pago…".
  useEffect(() => {
    const alVolver = (ev: PageTransitionEvent) => { if (ev.persisted) setAuto(""); };
    window.addEventListener("pageshow", alVolver);
    return () => window.removeEventListener("pageshow", alVolver);
  }, []);

  if (isLoading) return <ComunidadLayout><p style={{ padding: 40, textAlign: "center", color: K.muted }}>{t("Cargando…", "Loading…")}</p></ComunidadLayout>;
  // Solo sin datos: si falla una recarga, se conserva la página en vez de ofrecer "crea tu perfil".
  if (!e) {
    return (
      <ComunidadLayout>
        <div style={{ maxWidth: 560, margin: "48px auto", padding: "0 16px", textAlign: "center" }}>
          <h1 style={{ fontFamily: K.serif, fontSize: 28, color: K.ink }}>{t("Crea tu perfil de agente y certifícate", "Create your agent profile and get certified")}</h1>
          <p style={{ color: K.muted, fontSize: 14 }}>
            {t(`Un solo formulario (gratis) y pasas directo al pago: ${usd(P.cert_cuota)} de inscripción + ${usd(P.cert_mensual)} al mes.`,
               `One form (free) and you go straight to payment: ${usd(P.cert_cuota)} enrollment + ${usd(P.cert_mensual)} per month.`)}
          </p>
          <a href={`/agentes/registro?volver=${encodeURIComponent(VOLVER_PAGO)}`} style={pBtn()} data-testid="cert-registrarme">{t("Crear mi perfil y pagar", "Create my profile and pay")}</a>
        </div>
      </ComunidadLayout>
    );
  }

  return (
    <ComunidadLayout>
      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 760, margin: "0 auto", padding: "32px 16px 72px", display: "grid", gap: 18 }}>
          <div>
            <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", color: K.teal, margin: "0 0 6px" }}>{t("Programa de agentes", "Agent program")}</p>
            <h1 style={{ fontFamily: K.serif, fontSize: "clamp(1.6rem,4vw,2.2rem)", fontWeight: 900, color: K.ink, margin: "0 0 6px" }}>{t("Certificación", "Certification")}</h1>
            <p style={{ fontSize: 14, color: K.muted, margin: 0 }}>
              {t(`Inscripción de ${usd(P.cert_cuota)} (una sola vez) más ${usd(P.cert_mensual)} al mes. Es el único cobro del programa de agentes (registrarte y vincular anuncios es gratis).`,
                 `${usd(P.cert_cuota)} enrollment (charged once) plus ${usd(P.cert_mensual)} per month. It's the agent program's only cost (registering and linking listings is free).`)}
            </p>
          </div>
          {e.estado !== "activo" ? (
            <div style={pCard}>
              <p style={{ fontSize: 14, color: K.ink, margin: "0 0 12px" }}>
                {t("Tu cuenta de agente debe estar aprobada antes de solicitar la certificación.", "Your agent account must be approved before applying for certification.")}
              </p>
              <Link to="/agentes/mi-programa" search={{ nuevo: undefined }} style={pBtn()}>{t("Ver mi programa", "View my program")}</Link>
            </div>
          ) : !e.certificacion || e.certificacion.examen_estado === "no_aprobado" || e.certificacion.revision_estado === "no_aprobado" ? (
            <>
              {/* Un paso a la vez: la solicitud (paso 2) solo aparece cuando la inscripción está pagada. */}
              <section style={{ ...pCard, borderColor: e.cert_cuota_pagada_at ? K.line : K.teal }} data-testid="pago-primero">
                <h2 style={pH2}>{t("Paso 1 · Tu inscripción", "Step 1 · Your enrollment")}</h2>
                {e.cert_cuota_pagada_at ? (
                  <p role="status" style={{ fontSize: 14, color: K.tealDeep, margin: 0 }}>✓ {t("Inscripción pagada. Ahora completa el paso 2.", "Enrollment paid. Now complete step 2.")}</p>
                ) : (
                  <>
                    <p style={{ fontSize: 14, color: K.ink, margin: "0 0 12px" }}>
                      {t(`${usd(P.cert_cuota)} de inscripción + ${usd(P.cert_mensual)} al mes, con tarjeta. Después nos envías tu trayectoria y presentas el examen; la insignia se activa cuando aprobamos los dos.`,
                         `${usd(P.cert_cuota)} enrollment + ${usd(P.cert_mensual)} per month, by card. Then you send us your track record and take the exam; the badge activates once we approve both.`)}
                    </p>
                    {auto === "yendo"
                      ? <p role="status" style={{ fontSize: 14, fontWeight: 700, color: K.teal, margin: 0 }}>{t("Te llevamos al pago seguro…", "Taking you to secure checkout…")}</p>
                      : <BotonPago producto="cert_cuota" estado={e} label={t("Ir al pago seguro", "Go to secure checkout")} testId="pagar-cert-primero" />}
                    {auto === "fallo" && (
                      <p role="alert" style={{ fontSize: 12, color: K.rojo, margin: "8px 0 0" }}>
                        {autoMsg || t("No pudimos abrir el pago. Usa el botón o escríbenos a hola@medellin.social.", "We couldn't open the payment. Use the button or email hola@medellin.social.")}
                      </p>
                    )}
                    {auto !== "yendo" && <YaPague />}
                  </>
                )}
              </section>
              {e.certificacion && (
                <div role="alert" style={{ ...pCard, borderColor: K.rojo }}>
                  <p style={{ fontSize: 14, color: K.ink, margin: 0 }}>
                    <strong>{t("Tu solicitud anterior no fue aprobada.", "Your previous application wasn't approved.")}</strong>{" "}
                    {e.certificacion.motivo && <>{t("Motivo", "Reason")}: {e.certificacion.motivo}. </>}
                    {e.cert_cuota_pagada_at
                      ? t("Puedes enviar una nueva.", "You can submit a new one.")
                      : t("Podrás enviar una nueva cuando pagues tu inscripción.", "You can submit a new one once your enrollment is paid.")}
                  </p>
                </div>
              )}
              {e.cert_cuota_pagada_at && <FormSolicitud />}
            </>
          ) : (
            <Avance e={e} />
          )}
        </div>
      </div>
    </ComunidadLayout>
  );
}

/** El pago lo confirma un aviso que puede tardar: quien vuelve antes necesita poder comprobarlo. */
function YaPague() {
  const t = useT();
  const { refetch, isFetching } = useMiEstado();
  const [aviso, setAviso] = useState("");
  async function comprobar() {
    setAviso("");
    const r = await refetch();
    // Si ya figura pagada, esta sección desaparece y se abre el paso 2.
    if (r.isError) setAviso(t("No pudimos comprobarlo. Inténtalo de nuevo.", "We couldn't check. Try again."));
    else if (!r.data?.cert_cuota_pagada_at) {
      setAviso(t("Aún no vemos tu pago. Espera un par de minutos y vuelve a comprobar; si pagaste con otro correo, escríbenos a hola@medellin.social.",
                 "We don't see your payment yet. Wait a couple of minutes and check again; if you paid with a different email, write to hola@medellin.social."));
    }
  }
  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" onClick={comprobar} disabled={isFetching} data-testid="ya-pague"
        style={{ background: "none", border: 0, padding: "12px 0", minHeight: 44, font: "inherit", fontSize: 14, color: K.teal, textDecoration: "underline", cursor: "pointer" }}>
        {isFetching ? t("Comprobando…", "Checking…") : t("Ya pagué, comprobar mi pago", "I already paid, check my payment")}
      </button>
      <p role="status" style={{ fontSize: 13, color: K.ink, margin: 0 }}>{aviso}</p>
    </div>
  );
}

function FormSolicitud() {
  const t = useT();
  const qc = useQueryClient();
  const [anios, setAnios] = useState("");
  const [trans, setTrans] = useState("");
  const [desc, setDesc] = useState("");
  const [docs, setDocs] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function enviar(ev: React.FormEvent) {
    ev.preventDefault();
    setErr("");
    if (anios === "" || trans === "") { setErr(t("Indica tus años de experiencia y el número de transacciones.", "Enter your years of experience and number of transactions.")); return; }
    const documentos = docs.split(/\s+/).map((d) => d.trim()).filter(Boolean);
    if (documentos.some((d) => !/^https?:\/\//i.test(d))) { setErr(t("Los documentos deben ser enlaces (https://…).", "Documents must be links (https://…).")); return; }
    setBusy(true);
    try {
      await apiFetch(API_ENDPOINTS.agentProgramCertificacion, {
        method: "POST",
        body: JSON.stringify({ anios_experiencia: Number(anios), n_transacciones: Number(trans), descripcion: desc.trim() || null, documentos }),
      });
      await qc.invalidateQueries({ queryKey: ["agent-program"] });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : t("No pudimos enviar la solicitud.", "We couldn't submit the application."));
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={enviar} style={{ ...pCard, display: "grid", gap: 12 }} data-testid="form-certificacion">
      <h2 style={pH2}>{t("Paso 2 · Tu trayectoria profesional", "Step 2 · Your professional track record")}</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 12 }}>
        <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: K.ink }}>{t("Años de experiencia inmobiliaria", "Years of real estate experience")}
          <input style={pInput} type="number" min={0} max={80} value={anios} onChange={(ev) => setAnios(ev.target.value)} required />
        </label>
        <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: K.ink }}>{t("Transacciones realizadas", "Transactions closed")}
          <input style={pInput} type="number" min={0} max={100000} value={trans} onChange={(ev) => setTrans(ev.target.value)} required />
        </label>
      </div>
      <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: K.ink }}>{t("Describe tu experiencia (opcional)", "Describe your experience (optional)")}
        <textarea style={{ ...pInput, minHeight: 90, resize: "vertical" }} value={desc} onChange={(ev) => setDesc(ev.target.value)} maxLength={3000} />
      </label>
      <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: K.ink }}>{t("Documentos de respaldo (enlaces, uno por línea)", "Supporting documents (links, one per line)")}
        <textarea style={{ ...pInput, minHeight: 70, resize: "vertical" }} value={docs} onChange={(ev) => setDocs(ev.target.value)} maxLength={6000}
          placeholder="https://drive.google.com/…" />
        <span style={{ fontSize: 12, fontWeight: 400, color: K.muted }}>{t("Comparte enlaces privados (Drive, Dropbox). Solo el equipo revisor los ve; nunca se publican.", "Share private links (Drive, Dropbox). Only the review team sees them; they are never published.")}</span>
      </label>
      {err && <p role="alert" style={{ color: K.rojo, fontSize: 13, margin: 0 }}>{err}</p>}
      <div><button type="submit" disabled={busy} style={pBtn(true, busy)}>{busy ? t("Enviando…", "Sending…") : t("Enviar solicitud de certificación", "Submit certification application")}</button></div>
    </form>
  );
}

function etiquetaEval(s: EstadoEval, t: (es: string, en: string) => string) {
  return { pendiente: t("pendiente", "pending"), enviado: t("enviado, en revisión", "submitted, under review"),
    aprobado: t("aprobado", "approved"), no_aprobado: t("no aprobado", "not approved") }[s];
}

function Avance({ e }: { e: MiEstado }) {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const c = e.certificacion!;
  const [evid, setEvid] = useState(c.examen_evidencia_url ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const aprobada = c.examen_estado === "aprobado" && c.revision_estado === "aprobado";

  async function subirEvidencia(ev: React.FormEvent) {
    ev.preventDefault(); setErr("");
    if (!/^https?:\/\//i.test(evid.trim())) { setErr(t("Pega el enlace a tu resultado (https://…).", "Paste the link to your result (https://…).")); return; }
    setBusy(true);
    try {
      await apiFetch(API_ENDPOINTS.agentProgramEvidenciaExamen, { method: "PATCH", body: JSON.stringify({ examen_evidencia_url: evid.trim() }) });
      await qc.invalidateQueries({ queryKey: ["agent-program"] });
    } catch (e2) { setErr(e2 instanceof Error ? e2.message : ""); } finally { setBusy(false); }
  }

  return (
    <section style={pCard} data-testid="avance-certificacion">
      <h2 style={pH2}>{t("Avance de tu solicitud", "Your application progress")}</h2>
      <p role="status" style={{ fontSize: 13, color: K.tealDeep, background: K.tealLight, borderRadius: 10, padding: 10, margin: "0 0 10px" }}>
        {lang === "en" ? ACUSE.en : ACUSE.es}
      </p>
      <Paso hecho>
        <strong>{t("Solicitud enviada", "Application submitted")}</strong> — {fecha(c.created_at, lang)} · {c.anios_experiencia} {t("años", "years")} · {c.n_transacciones} {t("transacciones", "transactions")}
      </Paso>
      <Paso hecho={c.examen_estado === "aprobado"} actual={c.examen_estado !== "aprobado"}>
        <strong>{t("Examen EASE", "EASE exam")}</strong> — {etiquetaEval(c.examen_estado, t)}
        {(c.examen_estado === "pendiente" || c.examen_estado === "enviado") && (
          <div style={{ marginTop: 8, display: "grid", gap: 8 }}>
            {e.ease_exam_url
              ? <a href={e.ease_exam_url} target="_blank" rel="noopener noreferrer" style={pBtn(false)}>{t("Presentar el examen en EASE ↗", "Take the exam on EASE ↗")}</a>
              : <span style={{ fontSize: 12, color: K.muted }}>{t("El equipo te enviará el enlace al examen EASE por correo.", "Our team will email you the EASE exam link.")}</span>}
            <form onSubmit={subirEvidencia} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input style={{ ...pInput, flex: "1 1 260px" }} value={evid} onChange={(ev) => setEvid(ev.target.value)} maxLength={600}
                placeholder={t("Enlace a tu resultado o certificado del examen", "Link to your exam result or certificate")} aria-label={t("Evidencia del examen", "Exam evidence")} />
              <button type="submit" disabled={busy} style={pBtn(true, busy)}>{c.examen_evidencia_url ? t("Actualizar", "Update") : t("Enviar resultado", "Submit result")}</button>
            </form>
            {err && <span role="alert" style={{ color: K.rojo, fontSize: 12 }}>{err}</span>}
          </div>
        )}
      </Paso>
      <Paso hecho={c.revision_estado === "aprobado"} actual={c.revision_estado !== "aprobado"}>
        <strong>{t("Revisión de trayectoria", "Track-record review")}</strong> — {etiquetaEval(c.revision_estado, t)}
      </Paso>
      <Paso hecho={!!e.cert_cuota_pagada_at} actual={aprobada && !e.cert_cuota_pagada_at}>
        <strong>{t("Tarifa de certificación", "Certification fee")}</strong> — {e.cert_cuota_pagada_at ? t("pagada", "paid") : `${usd(P.cert_cuota)} ${t("de inscripción", "enrollment")} + ${usd(P.cert_mensual)}${t("/mes", "/mo")}`}
        {!e.cert_cuota_pagada_at && (
          <div style={{ marginTop: 8 }}>
            <BotonPago producto="cert_cuota" estado={e} label={t("Ir al pago seguro", "Go to secure checkout")} testId="pagar-cert-cuota" />
          </div>
        )}
      </Paso>
      <Paso hecho={e.certificado}>
        <strong>{t("Insignia de Agente certificado", "Certified agent badge")}</strong> — {e.certificado ? t("activa", "active") : t("se activa al completar todos los pasos", "activates once every step is complete")}
      </Paso>
    </section>
  );
}

