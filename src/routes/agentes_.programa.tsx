// Programa para agentes — Parte dos de docs/Medellin-Social-Programa-Inmobiliario-ES.md.
// Tarifas en USD (PRECIOS_USD). Preferente: precio por zona en /planes/featured-realtor.
import { seo } from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { EscaleraAgente } from "@/components/agentes/EscaleraAgente";
import { useRolCuenta } from "@/hooks/useRolCuenta";
import { ctasAgente } from "@/lib/rolCuenta";

export const Route = createFileRoute("/agentes_/programa")({
  head: () => seo({
    title: "Para profesionales inmobiliarios · Medellín Social",
    description: "Regístrate como agente, certifícate o explora el posicionamiento preferente por barrio y comuna en Medellín Social.",
    path: "/agentes/programa",
  }),
  component: ProgramaAgentesPage,
});

const card: React.CSSProperties = { background: "#fff", border: `1px solid ${K.line}`, borderRadius: 14, padding: 22, scrollMarginTop: 90 };
const h2: React.CSSProperties = { fontFamily: K.serif, fontSize: "1.35rem", fontWeight: 800, color: K.ink, margin: "0 0 14px" };
const txt: React.CSSProperties = { fontSize: 14, color: K.ink, lineHeight: 1.7, margin: "0 0 12px" };
const cta = (primary = true): React.CSSProperties => ({
  display: "inline-block", padding: "12px 22px", borderRadius: 999, fontWeight: 800, fontSize: 14, textDecoration: "none",
  background: primary ? K.teal : "#fff", color: primary ? "#fff" : K.teal, border: `1.5px solid ${K.teal}`,
});

function ProgramaAgentesPage() {
  const t = useT();
  // Quien ya es agente no ve «Registrarme»: ve lo que aún puede comprar (certificarse, ser preferente).
  const rol = useRolCuenta();
  const ctas = ctasAgente(rol, t);
  const BENEFICIOS = [
    t("Preséntate con un perfil que incluya tu información profesional y la agencia a la que perteneces, si corresponde.", "Introduce yourself with a profile that includes your professional information and your agency, if any."),
    t("Vincula tu perfil con los inmuebles que inscribas para figurar como su agente representante.", "Link your profile to the properties you enroll so you appear as their representing agent."),
    t("Muestra tu estado de Agente certificado después de aprobar el examen y la evaluación de tu trayectoria profesional.", "Show your Certified agent status after passing the exam and the review of your professional track record."),
    t("Explora el posicionamiento preferente en un barrio específico o en una comuna.", "Explore preferred placement in a specific neighborhood or commune."),
  ];
  // Quiénes caben aquí (Ken, 15-dic-2026): no solo agentes; también avalúos, crédito,
  // inspección, home staging y administración de propiedades.
  const TIPOS: { icono: string; nombre: string; linea: string; a: string; cta: string }[] = [
    { icono: "📐", nombre: t("Avaluador", "Appraiser"), linea: t("Que te encuentre quien necesita saber cuánto vale su propiedad.", "Be found by people who need to know what their property is worth."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🏦", nombre: t("Asesor de crédito", "Lender"), linea: t("Llega a compradores justo cuando buscan cómo financiar.", "Reach buyers right when they're looking for financing."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🔍", nombre: t("Inspector de vivienda", "Home inspector"), linea: t("Aparece antes de que se firme la compra.", "Show up before the purchase is signed."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🛋️", nombre: t("Home staging", "Home staging"), linea: t("Ayuda a vender más rápido los inmuebles de la zona.", "Help the area's properties sell faster."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🗝️", nombre: t("Administrador de propiedades", "Property manager"), linea: t("Conecta con propietarios que arriendan en tu barrio.", "Connect with owners who rent out in your neighborhood."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
  ];

  return (
    <ComunidadLayout>
      {/* Portada: negra (sin fondo verde), a dos columnas, con lo esencial y dos botones. */}
      <div style={{ background: K.ink }}>
        <div className="ms-pro-hero" style={{ maxWidth: 1180, margin: "0 auto", padding: "56px 22px 52px", display: "grid", gap: 36, alignItems: "center" }}>
          <div>
            <p style={{ color: K.amarillo, fontSize: 12, fontWeight: 800, letterSpacing: "1.6px", textTransform: "uppercase", margin: "0 0 14px" }}>
              {t("Para profesionales inmobiliarios", "For real estate professionals")}
            </p>
            <h1 style={{ fontFamily: K.serif, fontSize: "clamp(2.1rem,5vw,3.4rem)", fontWeight: 900, color: "#fff", margin: "0 0 16px", lineHeight: 1.04, letterSpacing: "-.5px" }}>
              {t("Que tu barrio sepa quién eres", "Let your barrio know who you are")}
            </h1>
            <p style={{ color: "rgba(255,255,255,0.86)", fontSize: 17, maxWidth: 560, margin: "0 0 26px", lineHeight: 1.6 }}>
              {t("Publica tus inmuebles gratis como Agente registrado, certifícate o sé el profesional preferente de tu barrio o comuna.",
                "List your properties for free as a Registered agent, get certified, or become the preferred professional in your barrio or comuna.")}
            </p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              {rol.verRegistroAgente && <>
                <Link to="/agentes/registro" style={{ ...cta(), background: K.amarillo, color: K.ink, border: "none", padding: "14px 26px", fontSize: 15 }}>{t("Registrarme gratis", "Register free")}</Link>
                <Link to="/agentes/certificacion" style={{ ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,0.7)", padding: "14px 26px", fontSize: 15 }}>{t("Quiero certificarme", "I want to get certified")}</Link>
              </>}
              {ctas.map((c, k) => (
                <a key={c.id} href={c.href} data-testid={`programa-${c.id}`}
                  style={k === 0 ? { ...cta(), background: K.amarillo, color: K.ink, border: "none", padding: "14px 26px", fontSize: 15 } : { ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,0.7)", padding: "14px 26px", fontSize: 15 }}>{c.texto}</a>
              ))}
            </div>
          </div>
          <div style={{ background: "rgba(255,255,255,.06)", border: "1px solid rgba(255,255,255,.14)", borderRadius: 18, padding: "22px 22px 8px" }}>
            <p style={{ color: "#fff", fontFamily: K.serif, fontWeight: 800, fontSize: 19, margin: "0 0 12px" }}>{t("Lo que recibes", "What you get")}</p>
            {BENEFICIOS.map((b) => (
              <div key={b} style={{ display: "flex", gap: 12, padding: "0 0 14px" }}>
                <span style={{ flexShrink: 0, width: 22, height: 22, borderRadius: "50%", background: K.amarillo, color: K.ink, fontSize: 11, fontWeight: 900, display: "inline-flex", alignItems: "center", justifyContent: "center", marginTop: 2 }}>✓</span>
                <span style={{ fontSize: 14.5, color: "rgba(255,255,255,.9)", lineHeight: 1.55 }}>{b}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* La escalera completa: es lo que se viene a hacer aquí. */}
      <div style={{ background: K.paper }}>
        <EscaleraAgente origen="programa" titulo={t("Seis pasos, un botón en cada uno", "Six steps, one button each")} />
        <p style={{ maxWidth: 1188, margin: "0 auto", padding: "0 26px 40px", fontSize: 13, color: K.muted, lineHeight: 1.6 }}>
          {t("Certificación: la inscripción se cobra una sola vez y la mensualidad se renueva hasta que canceles. El pago solo no concede la insignia.",
            "Certification: enrollment is charged once and the monthly fee renews until you cancel. Payment alone does not grant the badge.")}
        </p>
      </div>

      {/* Otros oficios: se registran como negocio. */}
      <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "48px 22px" }}>
          <h2 style={{ ...h2, fontSize: "clamp(1.5rem,3vw,2rem)", fontWeight: 900, margin: "0 0 6px" }}>{t("¿Tienes otro oficio inmobiliario?", "Do you work in another real estate trade?")}</h2>
          <p style={{ ...txt, color: K.muted, fontSize: 15, margin: "0 0 24px" }}>{t("Hay un lugar para cada oficio que ayuda a comprar, vender o arrendar.", "There's a place for every trade that helps people buy, sell or rent.")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
            {TIPOS.map((x) => (
              <a key={x.nombre} href={x.a} className="neg-card" style={{ display: "flex", flexDirection: "column", gap: 8, background: K.paper, border: `1px solid ${K.line}`, borderRadius: 16, padding: "20px 20px 18px", textDecoration: "none" }}>
                <span aria-hidden style={{ fontSize: 28, lineHeight: 1 }}>{x.icono}</span>
                <span style={{ fontFamily: K.serif, fontWeight: 800, fontSize: 18, color: K.ink }}>{x.nombre}</span>
                <span style={{ fontSize: 14, color: K.muted, lineHeight: 1.5, flex: 1 }}>{x.linea}</span>
                <span style={{ fontSize: 13.5, fontWeight: 800, color: K.tealDeep }}>{x.cta} →</span>
              </a>
            ))}
          </div>
        </div>
      </div>

      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 780, margin: "0 auto", padding: "34px 16px 72px", display: "grid", gap: 30 }}>
          <section>
            <h2 style={h2}>{t("Antes de registrarte", "Before you register")}</h2>
            <details style={{ borderBottom: `1px solid ${K.line}`, padding: "12px 0" }} open>
              <summary style={{ fontWeight: 700, fontSize: 14, cursor: "pointer", color: K.ink }}>{t("¿Debo pertenecer a una agencia?", "Do I need to belong to an agency?")}</summary>
              <p style={{ fontSize: 13, color: K.muted, lineHeight: 1.7, margin: "8px 0 0" }}>
                {t("Proporciona los datos de tu agencia si perteneces a una. Los agentes independientes pueden presentar su propia información profesional.", "Provide your agency's details if you belong to one. Independent agents can submit their own professional information.")}
              </p>
            </details>
          </section>

          <section style={{ ...card, textAlign: "center", background: K.ink, border: "none" }}>
            <p style={{ fontFamily: K.serif, fontWeight: 800, fontSize: 20, color: "#fff", margin: "0 0 16px" }}>
              {t("Muestra tu perfil junto a los inmuebles que representas.", "Show your profile next to the properties you represent.")}
            </p>
            <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
              {rol.verRegistroAgente && <>
                <Link to="/agentes/registro" style={{ ...cta(), background: K.amarillo, color: K.ink, border: "none" }}>{t("Registrarme como agente", "Register as an agent")}</Link>
                <Link to="/planes/featured-realtor" style={{ ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.7)" }}>{t("Consultar sobre posicionamiento preferente", "Ask about preferred placement")}</Link>
              </>}
              {ctas.map((c, k) => (
                <a key={c.id} href={c.href} style={k === 0 ? { ...cta(), background: K.amarillo, color: K.ink, border: "none" } : { ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.7)" }}>{c.texto}</a>
              ))}
            </div>
            <p style={{ fontSize: 12, color: "rgba(255,255,255,.7)", margin: "14px 0 0" }}>
              <Link to="/agentes/estados" style={{ color: "#fff" }}>{t("Ver la guía de estados de agentes", "See the agent status guide")}</Link>
            </p>
          </section>
        </div>
      </div>
      <style>{`.ms-pro-hero { grid-template-columns: 1.15fr .85fr; } @media (max-width: 860px) { .ms-pro-hero { grid-template-columns: 1fr; padding-top: 40px !important; } }`}</style>
    </ComunidadLayout>
  );
}
