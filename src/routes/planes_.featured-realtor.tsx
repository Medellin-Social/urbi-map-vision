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
import { CheckIcon, PlanHero, PlanStyles } from "@/components/planes/PlanKit";

type Nivel = "barrio" | "comuna";
type Zona = {
  zona_nivel: Nivel; zona_codigo: string; nombre: string; nivel: string;
  precio_mensual: number; cupos: number; municipio?: string; moneda?: string;
};
type ZonasOut = { barrios: Zona[]; comunas: Zona[]; capacidad: Record<Nivel, number> };
type CheckoutOut = { modo: "ghl_stripe" | "simulado"; checkout_url?: string; mensaje?: string; total: number };

type Search = { zona_nivel?: Nivel; zona_codigo?: string };

export const Route = createFileRoute("/planes_/featured-realtor")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    zona_nivel: s.zona_nivel === "barrio" || s.zona_nivel === "comuna" ? s.zona_nivel : undefined,
    zona_codigo: typeof s.zona_codigo === "string" ? s.zona_codigo.slice(0, 40) : undefined,
  }),
  head: () => seo({
    title: "Agente Inmobiliario Preferido · Medellín Social",
    description: "Sé el agente inmobiliario preferido de tu barrio o comuna: los compradores y vendedores de tu zona te ven primero.",
    path: "/planes/featured-realtor",
  }),
  component: RealtorPreferidoPage,
});

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO") + " COP";
// La tabla de precios mezcla zonas reales (USD) y de ejemplo (COP); formatea por zona.
const money = (n: number, moneda?: string) =>
  moneda === "USD" ? "$" + Math.round(n).toLocaleString("en-US") + " USD" : cop(n);

function RealtorPreferidoPage() {
  const t = useT();
  const search = Route.useSearch();
  const [nivel, setNivel] = useState<Nivel>(search.zona_nivel ?? "barrio");
  const [sel, setSel] = useState<string | null>(search.zona_codigo ?? null);
  const [q, setQ] = useState("");
  const [meses, setMeses] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ["rp-zonas"],
    queryFn: () => apiFetch<ZonasOut>(`${API_BASE_URL}/realtor-preferido/zonas`, { skipAuth: true }),
    staleTime: 60_000,
  });

  const lista = useMemo(() => {
    const base = (nivel === "barrio" ? data?.barrios : data?.comunas) ?? [];
    const f = q.trim().toLowerCase();
    return (f ? base.filter((z) => z.nombre.toLowerCase().includes(f)) : base).slice(0, 60);
  }, [data, nivel, q]);

  const zona = useMemo(
    () => ((nivel === "barrio" ? data?.barrios : data?.comunas) ?? []).find((z) => z.zona_codigo === sel) ?? null,
    [data, nivel, sel],
  );

  async function comprar() {
    if (!zona) return;
    if (!getToken()) { window.location.href = "/login"; return; }
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<CheckoutOut>(`${API_BASE_URL}/realtor-preferido/checkout`, {
        method: "POST",
        body: JSON.stringify({ zona_nivel: zona.zona_nivel, zona_codigo: zona.zona_codigo, meses }),
      });
      if (r.modo === "ghl_stripe") {
        const url = validateGhlUrl(r.checkout_url);
        if (!url) throw new Error(t("Link de pago inválido. Escríbenos a hola@medellin.social.", "Invalid payment link. Email hola@medellin.social."));
        window.location.href = url;
        return;
      }
      setMsg({ ok: true, text: t("El pago online abre muy pronto. Te avisamos por correo apenas esté listo.", "Online payment opens very soon. We'll email you as soon as it's ready.") });
    } catch (e) {
      const m = e instanceof Error ? e.message : "";
      if (/No eres agente/i.test(m)) {
        setMsg({ ok: false, text: t("Necesitas un perfil de agente registrado y aprobado para comprar un lugar.", "You need an approved registered agent profile to buy a spot.") });
      } else {
        setMsg({ ok: false, text: m || t("No pudimos iniciar el pago.", "We couldn't start the payment.") });
      }
    } finally { setBusy(false); }
  }

  const card: React.CSSProperties = { background: "#fff", border: `1px solid ${K.line}`, borderRadius: 6, padding: 24 };
  const h2: React.CSSProperties = { fontFamily: K.serif, fontSize: "1.45rem", fontWeight: 600, letterSpacing: "-0.01em", color: K.ink, margin: "0 0 16px" };

  const BULLETS = [
    t("Apareces en la página de tu barrio y comuna, arriba de todo", "You appear on your neighborhood and commune page, at the very top"),
    t("Rotación justa y fija: todos los preferidos de la zona rotan por igual", "Fair, fixed rotation: every preferred realtor in the zone rotates equally"),
    t("Los contactos de compradores y vendedores de tu zona llegan a ti", "Buyer and seller contacts from your zone come to you"),
    t("Distinción «Agente preferente» con tu zona en tu perfil y en el directorio", "“Preferred agent” distinction with your zone on your profile and in the directory"),
    t("Cupos limitados: 4 por barrio y 8 por comuna", "Limited spots: 4 per neighborhood and 8 per commune"),
  ];

  // Programa de agentes (USD): registrarse y vincular anuncios es gratis; la certificación
  // es el único cobro ($99 único); preferente se paga por zona y NO exige certificación.
  const TIERS = [
    { n: t("Agente registrado", "Registered agent"), p: t("Gratis", "Free"), f: [t("Perfil en el directorio", "Directory profile"), t("Tu nombre en los anuncios que inscribes", "Your name on the listings you enroll"), t("Anuncios gratis e ilimitados", "Free, unlimited listings")], hi: false },
    { n: t("Agente certificado", "Certified agent"), p: t("$99 USD único", "$99 USD one-time"), f: [t("Examen EASE y revisión de trayectoria", "EASE exam and track-record review"), t("Insignia de certificado", "Certified badge")], hi: false },
    { n: t("Agente preferente", "Preferred agent"), p: t("Por zona, mensual", "Per zone, monthly"), f: [t("Requiere registro", "Requires registration"), t("Visibilidad destacada en tu zona", "Featured visibility in your zone"), t("Leads de tu zona", "Leads from your zone")], hi: true },
  ];

  const COMP: [string, string, string][] = [
    [t("Leads de tu zona", "Leads from your zone"), t("El contacto pasa primero por el portal", "Contacts go through the portal first"), t("Compradores y vendedores de tu barrio o comuna llegan a ti", "Buyers and sellers from your neighborhood or commune come to you")],
    [t("Propietarios que piden un agente inmobiliario", "Owners asking for a realtor"), t("No incluido", "Not included"), t("Te aparecen los de tu zona; pides permiso y quedas como su único agente inmobiliario", "Owners in your zone show up for you; you ask permission and become their only realtor")],
    [t("¿Tu zona rinde?", "Is your zone paying off?"), t("Vistas y clics del aviso", "Listing views and clicks"), t("Leads y resultados de la zona que pagas, sin inflar", "Leads and results for the zone you pay for, no padding")],
    [t("Herramientas para cerrar", "Tools to close"), t("Precios de oferta", "Asking prices"), t("Comparador de barrios y simulador de inversión (Airbnb, renta larga, compra) para mostrarle números a tu cliente", "Neighborhood comparison and investment simulator (Airbnb, long-term rental, purchase) to show your client the numbers")],
    [t("Dónde te ven", "Where you're seen"), t("Avisos individuales entre miles", "Single listings among thousands"), t("Página de tu barrio y comuna, en la cima, junto a eventos, negocios e historias", "Your neighborhood and commune page, on top, next to events, businesses and stories")],
    [t("Competencia en tu zona", "Competition in your zone"), t("Ilimitada", "Unlimited"), t("Máximo 4 por barrio / 8 por comuna", "At most 4 per neighborhood / 8 per commune")],
    [t("Exposición", "Exposure"), t("Sin posicionamiento destacado", "No featured placement"), t("Rotación fija y equitativa", "Fixed, equal rotation")],
  ];
  const WA = `https://wa.me/573122502394?text=${encodeURIComponent(t("Hola, quiero ser Agente Inmobiliario Preferido de mi zona.", "Hi, I want to be the Preferred Realtor of my zone."))}`;

  const FAQ = [
    [t("¿Cómo funciona la rotación?", "How does the rotation work?"), t("Los preferidos de tu zona se muestran en orden fijo y repetitivo. Nadie tiene prioridad sobre otro.", "Preferred realtors in your zone are shown in a fixed, repeating order. Nobody gets priority over another.")],
    [t("¿Por qué el precio cambia según la zona?", "Why does the price depend on the zone?"), t("Las zonas con más demanda cuestan más. El nivel (A a D) se calcula con datos del mercado.", "Higher-demand zones cost more. The level (A to D) is computed from market data.")],
    [t("¿Qué pasa si la zona se llena?", "What if the zone is full?"), t("Verás 0 cupos y no se cobra. Escríbenos y te avisamos cuando se libere uno.", "You'll see 0 spots and nothing is charged. Email us and we'll tell you when one opens.")],
    [t("¿Cobran si el dueño vende sin agente?", "Do you charge if an owner sells without an agent?"), t("No. Solo se paga el lugar preferido, nunca comisión por ventas sin agente.", "No. You only pay for the preferred spot, never a commission on agent-free sales.")],
    [t("¿Cómo pago?", "How do I pay?"), t("Con tarjeta, de forma segura, a través de Stripe. Recibes confirmación por correo.", "By card, securely, via Stripe. You get an email confirmation.")],
  ];

  return (
    <ComunidadLayout>
      <PlanStyles />
      <PlanHero
        eyebrow={t("Para agentes inmobiliarios", "For real estate agents")}
        title={t("Sé el Agente Inmobiliario Preferido de tu zona", "Be your zone's Preferred Realtor")}
        lede={t("Quien busca vivir, comprar o vender en tu barrio te ve primero. Pocos cupos por zona.", "People looking to live, buy or sell in your neighborhood see you first. Few spots per zone.")}
      >
        <a href="#zona" className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, marginTop: 28, background: K.amarillo, color: K.ink, fontWeight: 700, padding: "0 24px", minHeight: 46, borderRadius: 6, textDecoration: "none", fontSize: 15 }}>
          {t("Elegir mi zona", "Choose my zone")} <ArrowRight size={16} aria-hidden />
        </a>
      </PlanHero>

      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px 72px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 36 }}>

          {/* Video */}
          <div style={{ ...card, padding: 0, overflow: "hidden", aspectRatio: "16/9", background: K.tealDeep, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff" }} role="img" aria-label={t("Video explicativo próximamente", "Explainer video coming soon")}>
            <span style={{ fontSize: 14, opacity: 0.85 }}>▶ {t("Video: cómo funciona (próximamente)", "Video: how it works (coming soon)")}</span>
          </div>

          <section>
            <h2 style={h2}>{t("Qué recibes", "What you get")}</h2>
            <div style={card}>
              {BULLETS.map((b, i) => (
                <div key={i} style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: i < BULLETS.length - 1 ? `1px solid ${K.line}` : "none" }}>
                  <CheckIcon />
                  <span style={{ fontSize: 14.5, color: K.ink, lineHeight: 1.45 }}>{b}</span>
                </div>
              ))}
            </div>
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
              <a href={WA} target="_blank" rel="noopener noreferrer" className="pk-btn" style={{ display: "inline-flex", alignItems: "center", gap: 8, background: "#fff", color: K.tealDeep, border: `1px solid ${K.tealDeep}`, fontWeight: 600, padding: "0 22px", minHeight: 46, borderRadius: 6, textDecoration: "none", fontSize: 15 }}>
                {t("Hablar por WhatsApp", "Chat on WhatsApp")}
              </a>
            </div>
          </section>

          <section>
            <h2 style={h2}>{t("Estados de agente", "Agent statuses")}</h2>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: 14 }}>
              {TIERS.map((x) => (
                <div key={x.n} style={{ ...card, border: x.hi ? `1px solid ${K.tealDeep}` : card.border, borderTop: `3px solid ${x.hi ? K.teal : K.line}` }}>
                  <p style={{ fontFamily: K.serif, fontWeight: 600, fontSize: 19, margin: "0 0 2px", color: K.ink }}>{x.n}</p>
                  <p style={{ fontSize: 12.5, color: K.muted, margin: "0 0 14px", paddingBottom: 14, borderBottom: `1px solid ${K.line}` }}>{x.p}</p>
                  {x.f.map((f) => <p key={f} style={{ display: "flex", gap: 8, fontSize: 13.5, margin: "8px 0", color: K.ink, lineHeight: 1.4 }}><CheckIcon />{f}</p>)}
                </div>
              ))}
            </div>
          </section>

          {/* Selector de zona */}
          <section id="zona">
            <h2 style={h2}>{t("Elige tu zona", "Choose your zone")}</h2>
            <div style={card}>
              <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                {(["barrio", "comuna"] as Nivel[]).map((n) => (
                  <button key={n} onClick={() => { setNivel(n); setSel(null); setQ(""); }} aria-pressed={nivel === n}
                    style={{ padding: "9px 20px", borderRadius: 6, border: `1px solid ${nivel === n ? K.tealDeep : K.line}`, background: nivel === n ? K.tealDeep : "#fff", color: nivel === n ? "#fff" : K.ink, fontWeight: 600, cursor: "pointer", fontFamily: "inherit" }}>
                    {n === "barrio" ? t("Barrio", "Neighborhood") : t("Comuna", "Commune")}
                  </button>
                ))}
              </div>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Buscar por nombre…", "Search by name…")} aria-label={t("Buscar zona", "Search zone")}
                style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: `1px solid ${K.line}`, borderRadius: 10, fontSize: 14, marginBottom: 10, fontFamily: "inherit" }} />
              <div style={{ maxHeight: 280, overflowY: "auto", border: `1px solid ${K.line}`, borderRadius: 10 }}>
                {isLoading && <p style={{ padding: 14, color: K.muted, fontSize: 13 }}>{t("Cargando zonas…", "Loading zones…")}</p>}
                {isError && <p style={{ padding: 14, color: K.rojo, fontSize: 13 }}>{t("No pudimos cargar las zonas. Recarga la página.", "We couldn't load the zones. Reload the page.")}</p>}
                {!isLoading && !isError && lista.length === 0 && <p style={{ padding: 14, color: K.muted, fontSize: 13 }}>{t("Sin resultados.", "No results.")}</p>}
                {lista.map((z) => {
                  const lleno = z.cupos === 0;
                  const on = z.zona_codigo === sel;
                  return (
                    <button key={z.zona_codigo} disabled={lleno} onClick={() => setSel(z.zona_codigo)} aria-pressed={on}
                      style={{ width: "100%", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "11px 14px", border: "none", borderBottom: `1px solid ${K.line}`, background: on ? K.tealLight : "#fff", cursor: lleno ? "not-allowed" : "pointer", opacity: lleno ? 0.5 : 1, textAlign: "left", fontFamily: "inherit" }}>
                      <span style={{ fontSize: 14, fontWeight: 600, color: K.ink }}>{z.nombre}{z.municipio && z.municipio !== "MEDELLIN" ? ` · ${z.municipio.charAt(0) + z.municipio.slice(1).toLowerCase()}` : ""}</span>
                      <span style={{ fontSize: 12, color: K.muted, whiteSpace: "nowrap" }}>
                        {money(z.precio_mensual, z.moneda)}/{t("mes", "mo")} · {lleno ? t("lleno", "full") : `${z.cupos} ${z.cupos === 1 ? t("cupo", "spot") : t("cupos", "spots")}`}
                      </span>
                    </button>
                  );
                })}
              </div>

              {zona && (
                <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
                  <label style={{ fontSize: 13, color: K.muted }}>
                    {t("Meses", "Months")}{" "}
                    <select value={meses} onChange={(e) => setMeses(Number(e.target.value))} style={{ padding: "6px 8px", marginLeft: 6, borderRadius: 8, border: `1px solid ${K.line}`, fontFamily: "inherit" }}>
                      {[1, 3, 6, 12].map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                  <p style={{ fontSize: 14, color: K.ink, margin: 0 }}>
                    <strong>{zona.nombre}</strong> — {money(zona.precio_mensual * meses, zona.moneda)} {t("en total", "total")}
                  </p>
                  <ReferralCodeField />
                  <button onClick={comprar} disabled={busy}
                    style={{ background: K.teal, color: "#fff", border: "none", borderRadius: 6, minHeight: 46, padding: "0 24px", fontWeight: 600, fontSize: 15, cursor: busy ? "wait" : "pointer", fontFamily: "inherit" }}>
                    {busy ? t("Un momento…", "One moment…") : getToken() ? t("Pagar y activar", "Pay and activate") : t("Inicia sesión para continuar", "Sign in to continue")}
                  </button>
                  {!getToken() && (
                    <p style={{ fontSize: 12, color: K.muted, margin: 0 }}>
                      {t("¿Aún no eres agente?", "Not an agent yet?")} <a href="/agentes/registro" style={{ color: K.teal }}>{t("Regístrate", "Sign up")}</a>
                    </p>
                  )}
                </div>
              )}
              {msg && <p role="status" style={{ marginTop: 12, fontSize: 13, color: msg.ok ? K.teal : K.rojo }}>{msg.text}</p>}
              <p style={{ fontSize: 11, color: K.tertiary, marginTop: 14 }}>
                {t("Pago mensual seguro con Stripe. La moneda se indica junto a cada zona.", "Secure monthly payment via Stripe. The currency is shown next to each zone.")}
              </p>
            </div>
          </section>

          <section>
            <h2 style={h2}>{t("Preguntas frecuentes", "FAQ")}</h2>
            {FAQ.map(([a, b]) => (
              <details key={a} style={{ borderBottom: `1px solid ${K.line}`, padding: "12px 0" }}>
                <summary style={{ fontWeight: 700, fontSize: 14, cursor: "pointer", color: K.ink }}>{a}</summary>
                <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.7, margin: "8px 0 0" }}>{b}</p>
              </details>
            ))}
            <p style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: K.muted }}>
              {t("¿Más preguntas?", "More questions?")} <a href="mailto:hola@medellin.social" style={{ color: K.teal }}>hola@medellin.social</a>
            </p>
          </section>
        </div>
      </div>
    </ComunidadLayout>
  );
}
