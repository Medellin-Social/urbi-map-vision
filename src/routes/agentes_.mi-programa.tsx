// Panel del agente en el Programa: estado de la cuenta (registro gratis), anuncios
// vinculados (gratis e ilimitado), certificación (único cobro) y zona preferente.
import { EscaleraAgente } from "@/components/agentes/EscaleraAgente";
import { seo } from "@/lib/seo";
import { useState } from "react";
import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { type Representacion } from "@/lib/agentProgram";
import { pBtn, pCard, pH2, pInput, useMiEstado } from "@/components/agentes/ProgramaUI";

export const Route = createFileRoute("/agentes_/mi-programa")({
  validateSearch: (s: Record<string, unknown>): { nuevo?: number; pago?: number } => ({ nuevo: s.nuevo ? 1 : undefined, pago: s.pago ? 1 : undefined }),
  head: () => seo({ title: "Mi programa de agente · Medellín Social", description: "Estado de tu registro, certificación y anuncios.", path: "/agentes/mi-programa" }),
  beforeLoad: ({ search }) => {
    if (typeof window === "undefined") return;
    if (!localStorage.getItem("medellin-social.user")) {
      throw redirect({ to: "/login", search: { redirect: search.pago ? "/agentes/mi-programa?pago=1" : "/agentes/mi-programa" } as never });
    }
  },
  component: MiProgramaPage,
});

function MiProgramaPage() {
  const t = useT();
  const { nuevo, pago } = Route.useSearch();
  const { data: e, isLoading, error } = useMiEstado();

  if (isLoading) return <ComunidadLayout><p style={{ padding: 40, textAlign: "center", color: K.muted }}>{t("Cargando…", "Loading…")}</p></ComunidadLayout>;
  if (error || !e) {
    const noAgente = error instanceof Error && /No eres agente/i.test(error.message);
    // Solicitud rechazada (o cuenta suspendida): puede corregir lo que le pedimos por correo y reenviar.
    const noHabilitada = error instanceof Error && /no está habilitada/i.test(error.message);
    const aRegistro = noAgente || noHabilitada;
    return (
      <ComunidadLayout>
        <div style={{ maxWidth: 560, margin: "48px auto", padding: "0 16px", textAlign: "center" }}>
          <h1 style={{ fontFamily: K.serif, fontSize: 28, color: K.ink }}>{noAgente ? t("Aún no eres agente", "You're not an agent yet") : noHabilitada ? t("Tu cuenta de agente no está habilitada", "Your agent account isn't enabled") : t("No pudimos cargar tu estado", "We couldn't load your status")}</h1>
          <p style={{ color: K.muted, fontSize: 14 }}>{noAgente ? t("Regístrate para aparecer junto a los inmuebles que representas.", "Register to appear next to the properties you represent.") : noHabilitada ? t("Si te pedimos correcciones, las encuentras en tu correo: ajusta tus datos y reenvía tu solicitud para que la revisemos de nuevo.", "If we asked for corrections you'll find them in your email: update your details and resubmit your application so we can review it again.") : (error instanceof Error ? error.message : "")}</p>
          <Link to={aRegistro ? "/agentes/registro" : "/agentes/programa"} style={pBtn()}>{noAgente ? t("Registrarme como agente", "Register as an agent") : noHabilitada ? t("Corregir y reenviar mi solicitud", "Fix and resubmit my application") : t("Ver el programa", "See the program")}</Link>
        </div>
      </ComunidadLayout>
    );
  }

  return (
    <ComunidadLayout>
      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 820, margin: "0 auto", padding: "28px 16px 0" }}>
          {pago && (
            <div role="status" data-testid="pago-recibido" style={{ ...pCard, background: K.tealLight, border: "none", fontSize: 14, color: K.tealDeep }}>
              {t("Gracias por tu compra. Lo que pagaste se activa en unos minutos: recarga esta página para verlo. Si no aparece, escríbenos a hola@medellin.social.",
                 "Thanks for your purchase. What you paid for activates within a few minutes: reload this page to see it. If it doesn't show up, email hola@medellin.social.")}
            </div>
          )}
          {nuevo && (
            <div role="status" style={{ ...pCard, background: K.tealLight, border: "none", fontSize: 14, color: K.tealDeep }}>
              {e.estado === "activo"
                ? t("¡Listo! Tu cuenta ya está activa. Vincula los anuncios que representas — es gratis y sin límite.", "You're all set! Your account is active. Link the listings you represent — it's free and unlimited.")
                : t("Recibimos tu solicitud. Nuestro equipo verifica tus datos y te avisa por correo cuando tu cuenta de agente esté aprobada; desde ahí podrás vincular anuncios y hacer compras.",
                    "We got your application. Our team verifies your details and emails you once your agent account is approved; from then on you can link listings and make purchases.")}
            </div>
          )}
        </div>
        <EscaleraAgente origen="mi-programa" nivel="h1" titulo={t("Mi programa", "My program")} />
        <div style={{ maxWidth: 820, margin: "0 auto", padding: "0 16px 72px" }}>
          <Anuncios e={e} />
        </div>
      </div>
    </ComunidadLayout>
  );
}

function Anuncios({ e }: { e: NonNullable<ReturnType<typeof useMiEstado>["data"]> }) {
  const t = useT();
  const qc = useQueryClient();
  const [url, setUrl] = useState("");
  const [relacion, setRelacion] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const puede = e.estado === "activo";

  async function vincular(ev: React.FormEvent) {
    ev.preventDefault();
    setMsg(null);
    const v = url.trim();
    if (!v || relacion.trim().length < 3) { setMsg({ ok: false, text: t("Pega el enlace del anuncio y explica tu relación con el inmueble.", "Paste the listing link and explain your relationship to the property.") }); return; }
    const mapId = v.match(/[?&]listing=(-?\d+)/)?.[1] ?? (/^-?\d+$/.test(v) ? v : null);
    setBusy(true);
    try {
      await apiFetch(API_ENDPOINTS.agentProgramRepresentacion, {
        method: "POST",
        body: JSON.stringify(mapId ? { listing_id: Number(mapId), relacion: relacion.trim() } : { listing_url: v, relacion: relacion.trim() }),
      });
      setUrl(""); setRelacion("");
      setMsg({ ok: true, text: t("Solicitud enviada. El equipo verifica tu relación con el inmueble antes de mostrarte como representante.", "Request sent. Our team verifies your relationship to the property before showing you as the representative.") });
      await qc.invalidateQueries({ queryKey: ["agent-program"] });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : t("No pudimos vincular el anuncio.", "We couldn't link the listing.") });
    } finally { setBusy(false); }
  }

  async function retirar(id: string) {
    await apiFetch(API_ENDPOINTS.agentProgramRepresentacionItem(id), { method: "DELETE" });
    await qc.invalidateQueries({ queryKey: ["agent-program"] });
  }

  const EST: Record<Representacion["estado"], string> = {
    solicitado: t("En verificación", "Being verified"), aprobado: t("Aprobado", "Approved"), rechazado: t("Rechazado", "Rejected"),
  };

  return (
    <section style={pCard} data-testid="mis-anuncios">
      <h2 style={pH2}>{t("Mis anuncios", "My listings")}</h2>
      <p style={{ fontSize: 13, color: K.muted, margin: "0 0 12px" }}>
        {t("Vincula todos los anuncios que representes — es gratis y sin límite. El equipo verifica tu relación con cada inmueble antes de mostrarte como representante.",
           "Link every listing you represent — it's free and unlimited. Our team verifies your relationship to each property before showing you as the representative.")}
      </p>

      {puede ? (
        <form onSubmit={vincular} style={{ display: "grid", gap: 8, marginBottom: 14 }}>
          <input style={pInput} value={url} onChange={(ev) => setUrl(ev.target.value)} maxLength={1000}
            placeholder={t("Enlace del anuncio (Medellín Social o portal original)", "Listing link (Medellín Social or original portal)")} aria-label={t("Enlace del anuncio", "Listing link")} />
          <input style={pInput} value={relacion} onChange={(ev) => setRelacion(ev.target.value)} maxLength={500}
            placeholder={t("Tu relación con el inmueble (ej. exclusiva de venta firmada)", "Your relationship to the property (e.g. signed exclusive listing)")} aria-label={t("Relación con el inmueble", "Relationship to the property")} />
          <div><button type="submit" disabled={busy} style={pBtn(true, busy)} data-testid="vincular-anuncio">{busy ? t("Enviando…", "Sending…") : t("Solicitar vinculación", "Request link")}</button></div>
          {msg && <p role="status" style={{ fontSize: 12, color: msg.ok ? K.teal : K.rojo, margin: 0 }}>{msg.text}</p>}
        </form>
      ) : (
        <p style={{ fontSize: 13, color: K.ink, background: K.surface, borderRadius: 10, padding: 10 }}>
          {t("Podrás vincular anuncios cuando nuestro equipo apruebe tu cuenta de agente.", "You'll be able to link listings once our team approves your agent account.")}
        </p>
      )}

      {e.representaciones.length === 0 ? (
        <p style={{ fontSize: 13, color: K.muted, margin: 0 }}>{t("Aún no has vinculado anuncios.", "You haven't linked any listings yet.")}</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {e.representaciones.map((r) => (
            <div key={r.id} style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", border: `1px solid ${K.line}`, borderRadius: 10, padding: 10 }}>
              <div style={{ minWidth: 0, flex: "1 1 240px" }}>
                <a href={r.listing_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: K.tealDeep, wordBreak: "break-all" }}>{r.listing_url}</a>
                <div style={{ fontSize: 12, color: K.muted, marginTop: 2 }}>
                  {EST[r.estado]}{r.motivo ? ` · ${r.motivo}` : ""}
                </div>
              </div>
              {r.estado !== "rechazado" && (
                <button type="button" onClick={() => retirar(r.id)} style={{ ...pBtn(false), borderColor: K.line, color: K.muted }}>{t("Retirar", "Remove")}</button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
