import { whatsappEquipo } from "@/lib/whatsapp";
import { seo } from "@/lib/seo";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { apiFetch, getToken } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { validateGhlUrl } from "@/config/ghl";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { ReferralCodeField } from "@/components/ReferralCodeField";
import { K } from "@/design/tokens";
import { ArrowRight } from "lucide-react";
import { CheckIcon, PK_MAX, PlanHero, PlanStyles, TriBar } from "@/components/planes/PlanKit";
import { VideoPlan } from "@/components/planes/VideoPlan";
import { ZonaPicker, money, type Nivel, type ZonasOut } from "@/components/planes/ZonaPicker";

type CheckoutOut = { modo: "ghl_stripe" | "simulado"; checkout_url?: string; mensaje?: string; total: number };

type Search = { zona_nivel?: Nivel; zona_codigo?: string };

export const Route = createFileRoute("/planes_/featured-realtor")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    zona_nivel: s.zona_nivel === "barrio" || s.zona_nivel === "comuna" ? s.zona_nivel : undefined,
    // El router convierte "?zona_codigo=14" en número: se acepta y se normaliza a texto.
    zona_codigo: typeof s.zona_codigo === "string" || typeof s.zona_codigo === "number"
      ? String(s.zona_codigo).slice(0, 40) : undefined,
  }),
  head: () => seo({
    title: "Agente Inmobiliario Preferente · Medellín Social",
    description: "Sé el agente inmobiliario preferente de tu barrio o comuna: los compradores y vendedores de tu zona te ven primero.",
    path: "/planes/featured-realtor",
  }),
  component: RealtorPreferidoPage,
});

function RealtorPreferidoPage() {
  const t = useT();
  const search = Route.useSearch();
  const [nivel, setNivel] = useState<Nivel>(search.zona_nivel ?? "barrio");
  const [sel, setSel] = useState<string | null>(search.zona_codigo ?? null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [sinPerfil, setSinPerfil] = useState(false);
  const volverAqui = (z: { zona_nivel: string; zona_codigo: string }) =>
    `/planes/featured-realtor?zona_nivel=${z.zona_nivel}&zona_codigo=${encodeURIComponent(z.zona_codigo)}`;

  const { data, isLoading, isError } = useQuery({
    queryKey: ["rp-zonas"],
    queryFn: () => apiFetch<ZonasOut>(`${API_BASE_URL}/realtor-preferido/zonas`, { skipAuth: true }),
    staleTime: 60_000,
  });

  const zona = useMemo(
    () => ((nivel === "barrio" ? data?.barrios : data?.comunas) ?? []).find((z) => z.zona_codigo === sel) ?? null,
    [data, nivel, sel],
  );

  async function comprar() {
    if (!zona) return;
    // Sin sesión: el registro de agente crea cuenta y perfil en un formulario y vuelve a ESTA zona.
    if (!getToken()) { window.location.href = `/agentes/registro?volver=${encodeURIComponent(volverAqui(zona))}`; return; }
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<CheckoutOut>(`${API_BASE_URL}/realtor-preferido/checkout`, {
        method: "POST",
        body: JSON.stringify({ zona_nivel: zona.zona_nivel, zona_codigo: zona.zona_codigo, meses: 1 }),
      });
      if (r.modo === "ghl_stripe") {
        const url = validateGhlUrl(r.checkout_url);
        if (!url) throw new Error(t("El enlace de pago no funciona. Escríbenos por WhatsApp al +57 312 250 2394.", "The payment link is not working. Message us on WhatsApp at +57 312 250 2394."));
        window.location.href = url;
        return;
      }
      setMsg({ ok: true, text: t("El pago online abre muy pronto. Te avisamos por correo apenas esté listo.", "Online payment opens very soon. We'll email you as soon as it's ready.") });
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      if (/No eres agente/i.test(m)) {
        setSinPerfil(true);
        setMsg({ ok: false, text: t("Te falta el perfil de agente (es gratis y es un solo formulario). Créalo y vuelves a esta zona para pagar.", "You still need an agent profile (free, one form). Create it and you come back to this zone to pay.") });
      } else {
        setMsg({ ok: false, text: m || t("No pudimos iniciar el pago.", "We couldn't start the payment.") });
      }
    } finally { setBusy(false); }
  }

  const card: React.CSSProperties = { background: "#fff", border: `1px solid ${K.line}`, borderRadius: 6, padding: 24 };
  const h2: React.CSSProperties = { fontFamily: K.serif, fontSize: "1.45rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink, margin: "0 0 16px" };

  const BULLETS = [
    t("Apareces en la página de tu barrio y comuna, arriba de todo", "You appear on your neighborhood and commune page, at the very top"),
    t("Rotación justa y fija: todos los preferentes de la zona rotan por igual", "Fair, fixed rotation: every preferred realtor in the zone rotates equally"),
    t("Los contactos de compradores y vendedores de tu zona llegan a ti", "Buyer and seller contacts from your zone come to you"),
    t("Distinción «Agente preferente» con tu zona en tu perfil y en el directorio", "“Preferred agent” distinction with your zone on your profile and in the directory"),
    t("Cupos limitados: 2 por barrio y 4 por comuna", "Limited spots: 2 per neighborhood and 4 per commune"),
  ];

  // Programa de agentes (USD): registrarse y vincular anuncios es gratis; la certificación
  // es el único cobro ($99 de inscripción + $9/mes); preferente se paga por zona y NO exige certificación.
  const TIERS = [
    { n: t("Agente registrado", "Registered agent"), p: t("Gratis", "Free"), f: [t("Perfil en el directorio", "Directory profile"), t("Tu nombre en los anuncios que inscribes", "Your name on the listings you enroll"), t("Vinculas los anuncios que representas; nuestro equipo verifica tu relación con cada inmueble", "You link the listings you represent; our team verifies your relationship to each property")], hi: false },
    { n: t("Agente certificado", "Certified agent"), p: t("$99 USD de inscripción (una vez) + $9 USD/mes", "$99 USD enrollment (once) + $9 USD/mo"), f: [
      t("Examen EASE y revisión de tu trayectoria por nuestro equipo", "EASE exam and a review of your track record by our team"),
      t("Insignia «Agente certificado» cuando todo está aprobado (el pago solo no la concede)", "“Certified agent” badge once everything is approved (payment alone doesn't grant it)"),
    ], hi: false },
    { n: t("Agente preferente", "Preferred agent"), p: t("Por zona: mensual + activación única", "Per zone: monthly + one-time activation"), f: [
      t("Apareces arriba de todo en la página de tu barrio o comuna, junto a eventos, negocios e historias", "You appear at the very top of your neighborhood or commune page, next to events, businesses and stories"),
      t("Tu tarjeta sale junto a los inmuebles sin agente de tu zona, en rotación fija y equitativa", "Your card shows next to the listings without an agent in your zone, in a fixed, equal rotation"),
      t("Los contactos de compradores y vendedores de tu zona llegan a ti", "Buyer and seller contacts from your zone come to you"),
      t("Propietarios de tu zona que piden un agente: pides permiso y quedas como su único agente", "Owners in your zone asking for a realtor: you ask permission and become their only realtor"),
      t("1 inmueble destacado gratis en venta y 1 en arriendo por cada zona que tengas", "1 free featured listing for sale and 1 for rent in every zone you hold"),
      t("Distinción «Agente preferente» con tu zona, en tu perfil y en el directorio", "“Preferred agent” distinction with your zone, on your profile and in the directory"),
      t("Leads y resultados de la zona que pagas, sin inflar, para saber si rinde", "Leads and results for the zone you pay for, no padding, to see if it pays off"),
      t("No exige certificación. Cupos limitados: 2 por barrio y 4 por comuna", "No certification required. Limited spots: 2 per neighborhood and 4 per commune"),
    ], hi: true },
  ];

  const COMP: [string, string, string][] = [
    [t("Leads de tu zona", "Leads from your zone"), t("El contacto pasa primero por el portal", "Contacts go through the portal first"), t("Compradores y vendedores de tu barrio o comuna llegan a ti", "Buyers and sellers from your neighborhood or commune come to you")],
    [t("Propietarios que piden un agente inmobiliario", "Owners asking for a realtor"), t("No incluido", "Not included"), t("Te aparecen los de tu zona; pides permiso y quedas como su único agente inmobiliario", "Owners in your zone show up for you; you ask permission and become their only realtor")],
    [t("¿Tu zona rinde?", "Is your zone paying off?"), t("Vistas y clics del aviso", "Listing views and clicks"), t("Leads y resultados de la zona que pagas, sin inflar", "Leads and results for the zone you pay for, no padding")],
    [t("Herramientas para cerrar", "Tools to close"), t("Precios de oferta", "Asking prices"), t("Comparador de barrios y simulador de inversión (Airbnb, renta larga, compra) para mostrarle números a tu cliente", "Neighborhood comparison and investment simulator (Airbnb, long-term rental, purchase) to show your client the numbers")],
    [t("Dónde te ven", "Where you're seen"), t("Avisos individuales entre miles", "Single listings among thousands"), t("Página de tu barrio y comuna, en la cima, junto a eventos, negocios e historias", "Your neighborhood and commune page, on top, next to events, businesses and stories")],
    [t("Competencia en tu zona", "Competition in your zone"), t("Ilimitada", "Unlimited"), t("Máximo 2 por barrio / 4 por comuna", "At most 2 per neighborhood / 4 per commune")],
    [t("Exposición", "Exposure"), t("Sin posicionamiento destacado", "No featured placement"), t("Rotación fija y equitativa", "Fixed, equal rotation")],
  ];
  const WA = whatsappEquipo(t("Hola, quiero ser Agente Inmobiliario Preferente de mi zona.", "Hi, I want to be the Preferred Realtor of my zone."));

  const FAQ = [
    [t("¿Cómo funciona la rotación?", "How does the rotation work?"), t("Los preferentes de tu zona se muestran en orden fijo y repetitivo. Nadie tiene prioridad sobre otro.", "Preferred realtors in your zone are shown in a fixed, repeating order. Nobody gets priority over another.")],
    [t("¿Por qué el precio cambia según la zona?", "Why does the price depend on the zone?"), t("Cada comuna tiene una categoría (A, B o C) y sus barrios usan la misma. Además del pago mensual hay una activación única, igual a un mes. Ves el total antes de pagar.", "Each comuna has a category (A, B or C) and its barrios share it. On top of the monthly fee there is a one-time activation fee equal to one month. You see the total before paying.")],
    [t("¿Qué pasa si la zona se llena?", "What if the zone is full?"), t("Verás 0 cupos y no se cobra. Escríbenos por WhatsApp y te avisamos cuando se libere uno.", "You'll see 0 spots and nothing is charged. Message us on WhatsApp and we'll tell you when one opens.")],
    [t("¿Cobran si el dueño vende sin agente?", "Do you charge if an owner sells without an agent?"), t("No. Solo se paga el lugar preferente, nunca comisión por ventas sin agente.", "No. You only pay for the preferred spot, never a commission on agent-free sales.")],
    [t("¿Cómo pago?", "How do I pay?"), t("Con tarjeta, de forma segura, a través de Stripe. Recibes confirmación por correo.", "By card, securely, via Stripe. You get an email confirmation.")],
  ];

  return (
    <ComunidadLayout>
      <PlanStyles />
      <PlanHero
        foto="/hero/centro-coltejer.jpg"
        tone="ink"
        eyebrow={t("Agente Preferente · Para agentes inmobiliarios", "Preferred Realtor · For real estate agents")}
        title={t("¿Qué te hace destacar entre los agentes?", "What makes you stand out from other agents?")}
        lede={t("Sé el Agente Preferente de tu zona: quien busca vivir, comprar o vender en tu barrio te ve primero.", "Be your zone's Preferred Realtor: people looking to live, buy or sell in your neighborhood see you first.")}
      >
        <a href="#zona" className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 28, background: K.amarillo, color: K.ink, fontWeight: 700, padding: "0 24px", minHeight: 46, borderRadius: 6, textDecoration: "none", fontSize: 15 }}>
          {t("Elegir mi zona", "Choose my zone")} <ArrowRight size={16} aria-hidden />
        </a>
      </PlanHero>

      {/* Llegó con la zona ya elegida (desde la página de su barrio): compra aquí arriba, en un clic. */}
      {zona && (
        <div style={{ background: K.tealLight, borderBottom: `1px solid ${K.line}` }} data-testid="compra-rapida">
          <div style={{ maxWidth: PK_MAX, margin: "0 auto", padding: "18px 16px", display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: K.tealDeep }}>{t("Tu zona", "Your zone")}</div>
              <div style={{ fontFamily: K.serif, fontSize: "1.3rem", fontWeight: 600, color: K.ink }}>
                {zona.nombre} · {money(zona.precio_mensual, zona.moneda)}{t("/mes", "/mo")}
              </div>
              {!!zona.cuota_activacion && !!zona.primer_pago && (
                <div style={{ fontSize: 13, color: K.ink }}>
                  {t(`Más ${money(zona.cuota_activacion, zona.moneda)} de activación, una sola vez. Hoy pagas ${money(zona.primer_pago, zona.moneda)}.`,
                     `Plus a one-time ${money(zona.cuota_activacion, zona.moneda)} activation fee. You pay ${money(zona.primer_pago, zona.moneda)} today.`)}
                </div>
              )}
              <div style={{ fontSize: 13, color: K.muted }}>
                {zona.cupos > 0 ? t(`Quedan ${zona.cupos} cupos`, `${zona.cupos} spots left`) : t("Sin cupos por ahora", "No spots right now")}
                {" · "}<a href="#zona" style={{ color: K.tealDeep, fontWeight: 600 }}>{t("Cambiar zona", "Change zone")}</a>
              </div>
            </div>
            <div style={{ display: "grid", gap: 6, justifyItems: "end" }}>
              {sinPerfil ? (
                <a href={`/agentes/registro?volver=${encodeURIComponent(volverAqui(zona))}`} className="pk-btn" data-testid="crear-perfil-zona"
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, background: K.teal, color: "#fff", fontWeight: 700, padding: "0 22px", minHeight: 46, borderRadius: 4, textDecoration: "none" }}>
                  {t("Crear mi perfil de agente", "Create my agent profile")} <ArrowRight size={16} aria-hidden />
                </a>
              ) : (
                <button type="button" onClick={comprar} disabled={busy || zona.cupos <= 0} className="pk-btn" data-testid="comprar-zona-rapido"
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, background: K.teal, color: "#fff", fontWeight: 700, padding: "0 22px", minHeight: 46, borderRadius: 4, border: "none", cursor: busy ? "wait" : "pointer", opacity: zona.cupos <= 0 ? 0.5 : 1, fontFamily: "inherit", fontSize: 15 }}>
                  {busy ? t("Un momento…", "One moment…") : t("Reservar este cupo", "Reserve this spot")} <ArrowRight size={16} aria-hidden />
                </button>
              )}
              {msg && <span role="status" style={{ fontSize: 12, color: msg.ok ? K.tealDeep : K.rojo, maxWidth: 340, textAlign: "right" }}>{msg.text}</span>}
            </div>
          </div>
        </div>
      )}

      <div style={{ background: K.paper }}>
        <style>{`
          .rp-wrap{max-width:${PK_MAX}px;margin:0 auto;padding:40px 16px 72px;display:grid;grid-template-columns:minmax(0,1fr);gap:48px}
          .rp-intro{display:grid;grid-template-columns:minmax(0,1fr);gap:28px;align-items:start}
          @media(min-width:640px){.rp-wrap{padding:48px 24px 88px;gap:64px}}
          @media(min-width:700px){.rp-intro{grid-template-columns:300px minmax(0,1fr);gap:40px}}
        `}</style>
        <div className="rp-wrap">

          <div className="rp-intro">
            <VideoPlan video="realtor" />

            <section>
              <h2 style={h2}>{t("Qué recibes", "What you get")}</h2>
              <div style={{ ...card, padding: "8px 20px" }}>
                {BULLETS.map((b, i) => (
                  <div key={i} style={{ display: "flex", gap: 12, padding: "12px 0", borderBottom: i < BULLETS.length - 1 ? `1px solid ${K.line}` : "none" }}>
                    <CheckIcon />
                    <span style={{ fontSize: 14.5, color: K.ink, lineHeight: 1.45 }}>{b}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section data-testid="confianza">
            <h2 style={h2}>{t("Demuestra que eres un profesional", "Show that you're a professional")}</h2>
            <p style={{ margin: "0 0 12px", maxWidth: "64ch", fontSize: 16, lineHeight: 1.6, color: K.ink }}>
              {t("Cualquiera puede decir que es agente, y quien compra o vende no tiene cómo saberlo. La certificación de Medellín Social responde esa duda: un examen y una revisión de tu trayectoria hecha por nuestro equipo.",
                 "Anyone can say they're an agent, and buyers and sellers have no way to know. Medellín Social certification answers that doubt: an exam and a review of your track record by our team.")}
            </p>
            <p style={{ margin: 0, maxWidth: "64ch", fontSize: 16, lineHeight: 1.6, color: K.ink }}>
              {t("Es aparte del lugar preferente y no es obligatoria. Juntas dicen dos cosas: quién eres y dónde trabajas.",
                 "It's separate from the preferred spot and isn't required. Together they say two things: who you are and where you work.")}{" "}
              <a href="/agentes/certificacion" style={{ color: K.azul, fontWeight: 600 }}>{t("Ver la certificación", "See the certification")}</a>
            </p>
          </section>

          <section>
            <h2 style={h2}>{t("Frente a un portal de avisos", "Versus a listings portal")}</h2>
            <style>{`
              .cmp{width:100%;border-collapse:collapse;font-size:14px}
              .cmp th,.cmp td{padding:14px 16px;text-align:left;vertical-align:top;line-height:1.45}
              @media(max-width:639px){
                .cmp thead{display:none}
                .cmp tr{display:block;padding:14px 16px;border-top:1px solid ${K.line}}
                .cmp tr:first-child{border-top:none}
                .cmp td,.cmp th{display:block;padding:3px 0}
                .cmp td::before{content:attr(data-label);display:block;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:${K.tertiary}}
                .cmp td.ms{background:${K.tealLight};padding:8px 10px;margin-top:6px;border-radius:4px}
                .cmp td.ms::before{color:${K.tealDeep}}
              }
            `}</style>
            <div style={{ ...card, padding: 0, overflow: "hidden" }}>
              <table className="cmp">
                <thead>
                  <tr style={{ borderBottom: `1px solid ${K.line}` }}>
                    <th scope="col" style={{ width: "24%" }}><span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>{t("Aspecto", "Aspect")}</span></th>
                    <th scope="col" style={{ width: "30%", fontSize: 12, fontWeight: 600, letterSpacing: "0.08em", textTransform: "uppercase", color: K.muted }}>{t("Portal de avisos", "Listings portal")}</th>
                    <th scope="col" style={{ background: K.tealDeep, fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: "#fff" }}>Medellín Social</th>
                  </tr>
                </thead>
                <tbody>
                  {COMP.map(([a, b, c]) => (
                    <tr key={a} style={{ borderTop: `1px solid ${K.line}` }}>
                      <th scope="row" style={{ fontWeight: 700, color: K.ink }}>{a}</th>
                      <td data-label={t("Portal de avisos", "Listings portal")} style={{ color: K.muted }}>{b}</td>
                      <td className="ms" data-label="Medellín Social" style={{ color: K.ink, fontWeight: 600, background: K.tealLight }}>{c}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
              <a href="#zona" className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, background: K.teal, color: "#fff", fontWeight: 600, padding: "0 22px", minHeight: 46, borderRadius: 6, textDecoration: "none", fontSize: 15 }}>
                {t("Ver cupos de mi zona", "See spots in my zone")} <ArrowRight size={16} aria-hidden />
              </a>
              <a href={WA} target="_blank" rel="noopener noreferrer" className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#fff", color: K.azul, border: `1px solid ${K.azul}`, fontWeight: 600, padding: "0 22px", minHeight: 46, borderRadius: 6, textDecoration: "none", fontSize: 15 }}>
                {t("Hablar por WhatsApp", "Chat on WhatsApp")}
              </a>
            </div>
          </section>

          <section>
            <h2 style={h2}>{t("Estados de agente", "Agent statuses")}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
              {TIERS.map((x) => (
                <div key={x.n} style={{ ...card, position: "relative", overflow: "hidden", paddingTop: 27, border: x.hi ? `1px solid ${K.ink}` : card.border }}>
                  <div style={{ position: "absolute", top: 0, left: 0, right: 0 }}>{x.hi ? <TriBar /> : <div aria-hidden style={{ height: 3, background: K.line }} />}</div>
                  <p style={{ fontFamily: K.serif, fontWeight: 600, fontSize: 19, margin: "0 0 2px", color: K.ink }}>{x.n}</p>
                  <p style={{ fontSize: 12.5, color: K.muted, margin: "0 0 14px", paddingBottom: 14, borderBottom: `1px solid ${K.line}` }}>{x.p}</p>
                  {x.f.map((f) => <p key={f} style={{ display: "flex", gap: 8, fontSize: 13.5, margin: "8px 0", color: K.ink, lineHeight: 1.4 }}><CheckIcon />{f}</p>)}
                </div>
              ))}
            </div>
          </section>

          <ZonaPicker
            data={data} isLoading={isLoading} isError={isError}
            nivel={nivel} onNivel={(n) => { setNivel(n); setSel(null); }}
            sel={sel} onSel={setSel}
            onBuy={comprar} busy={busy} msg={msg}
            loggedIn={!!getToken()}
            referral={<ReferralCodeField />}
          />

          <section style={{ width: "100%", maxWidth: 760, margin: "0 auto" }}>
            <h2 style={h2}>{t("Preguntas frecuentes", "FAQ")}</h2>
            {FAQ.map(([a, b]) => (
              <details key={a} style={{ borderBottom: `1px solid ${K.line}`, padding: "12px 0" }}>
                <summary style={{ fontWeight: 700, fontSize: 14, cursor: "pointer", color: K.ink }}>{a}</summary>
                <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.7, margin: "8px 0 0" }}>{b}</p>
              </details>
            ))}
            <p style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: K.muted }}>
              {t("¿Te quedó alguna duda?", "Still have questions?")} <a href={whatsappEquipo(t("Hola, tengo una pregunta sobre los planes de Medellín Social.", "Hi, I have a question about the Medellín Social plans."))} target="_blank" rel="noopener noreferrer" style={{ color: K.teal }}>{t("Escríbenos por WhatsApp", "Message us on WhatsApp")}</a>
            </p>
          </section>
        </div>
      </div>
    </ComunidadLayout>
  );
}
