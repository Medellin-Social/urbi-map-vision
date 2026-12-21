// Programa para agentes — Parte dos de docs/Medellin-Social-Programa-Inmobiliario-ES.md.
// Tarifas en USD (PRECIOS_USD). Preferente: precio por zona en /planes/featured-realtor.
import { seo } from "@/lib/seo";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import { PRECIOS_USD as P, usd } from "@/lib/agentProgram";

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
  const BENEFICIOS = [
    t("Preséntate con un perfil que incluya tu información profesional y la agencia a la que perteneces, si corresponde.", "Introduce yourself with a profile that includes your professional information and your agency, if any."),
    t("Vincula tu perfil con los inmuebles que inscribas para figurar como su agente representante.", "Link your profile to the properties you enroll so you appear as their representing agent."),
    t("Muestra tu estado de Agente certificado después de aprobar el examen y la evaluación de tu trayectoria profesional.", "Show your Certified agent status after passing the exam and the review of your professional track record."),
    t("Explora el posicionamiento preferente en un barrio específico o en una comuna.", "Explore preferred placement in a specific neighborhood or commune."),
  ];
  const PASOS = [
    [t("Crea tu cuenta.", "Create your account."), t("Proporciona tu nombre, datos de contacto, perfil profesional y datos de la agencia a la que perteneces, si corresponde.", "Provide your name, contact details, professional profile and your agency's details, if any.")],
    [t("Elige cómo quieres aparecer.", "Choose how you want to appear."), t("Comienza con el registro, solicita la certificación o pide información sobre una zona preferente.", "Start with registration, apply for certification or ask about a preferred area.")],
    [t("Añade o identifica tus anuncios.", "Add or identify your listings."), t("Envía los inmuebles que representas o identifica los anuncios existentes que deben vincularse a tu perfil.", "Submit the properties you represent or identify existing listings that should be linked to your profile.")],
    [t("Completa los requisitos.", "Complete the requirements."), t("Revisa los cargos aplicables y realiza el pago. Para la certificación, presenta tu trayectoria profesional y aprueba el examen; nuestro equipo también debe aprobar la evaluación de tu trayectoria.", "Review the applicable fees and pay. For certification, submit your track record and pass the exam; our team must also approve the review of your track record.")],
    [t("Activa tu presencia.", "Go live."), t("Una vez cumplidos los requisitos aplicables, tu perfil y los anuncios habilitados mostrarán el estado correspondiente. El posicionamiento preferente se activa después de confirmar la zona elegida y las condiciones del programa.", "Once the applicable requirements are met, your profile and enabled listings will show the corresponding status. Preferred placement is activated after the chosen area and program terms are confirmed.")],
  ];

  // Quiénes caben aquí (Ken, 15-dic-2026): no solo agentes; también avalúos, crédito,
  // inspección, home staging y administración de propiedades.
  const TIPOS: { icono: string; nombre: string; linea: string; a: string; cta: string }[] = [
    { icono: "🏡", nombre: t("Agente inmobiliario", "Real estate agent"), linea: t("Publica gratis tus inmuebles y aparece como su agente.", "List your properties for free and appear as their agent."), a: "/agentes/registro", cta: t("Registrarme gratis", "Register free") },
    { icono: "📐", nombre: t("Avaluador", "Appraiser"), linea: t("Que te encuentre quien necesita saber cuánto vale su propiedad.", "Be found by people who need to know what their property is worth."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🏦", nombre: t("Asesor de crédito", "Lender"), linea: t("Llega a compradores justo cuando buscan cómo financiar.", "Reach buyers right when they're looking for financing."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🔍", nombre: t("Inspector de vivienda", "Home inspector"), linea: t("Aparece antes de que se firme la compra.", "Show up before the purchase is signed."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🛋️", nombre: t("Home staging", "Home staging"), linea: t("Ayuda a vender más rápido los inmuebles de la zona.", "Help the area's properties sell faster."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
    { icono: "🗝️", nombre: t("Administrador de propiedades", "Property manager"), linea: t("Conecta con propietarios que arriendan en tu barrio.", "Connect with owners who rent out in your neighborhood."), a: "/negocios/crear", cta: t("Registrar mi servicio", "List my service") },
  ];
  const NIVELES: { id: string; nombre: string; precio: string; linea: string; to: string; search?: { zona_nivel: "barrio" | "comuna" }; cta: string; fuerte?: boolean }[] = [
    { id: "registrado", nombre: t("Agente registrado", "Registered agent"), precio: t("Gratis", "Free"), linea: t("Tu perfil y tus anuncios, gratis e ilimitados.", "Your profile and your listings, free and unlimited."), to: "/agentes/registro", cta: t("Iniciar registro", "Start registration"), fuerte: true },
    { id: "certificado", nombre: t("Agente certificado", "Certified agent"), precio: `${usd(P.cert_cuota)} + ${usd(P.cert_mensual)}${t("/mes", "/mo")}`, linea: t("Examen y revisión de trayectoria. El pago solo no concede la certificación.", "Exam and track-record review. Payment alone does not grant certification."), to: "/agentes/certificacion", cta: t("Solicitar certificación", "Apply for certification") },
    { id: "preferente", nombre: t("Preferente de barrio", "Barrio Preferred"), precio: t("Según el barrio", "Varies by barrio"), linea: t("Quien busca en tu barrio te ve primero. Pocos cupos.", "People searching your barrio see you first. Few spots."), to: "/planes/featured-realtor", search: { zona_nivel: "barrio" }, cta: t("Ver mi barrio", "See my barrio") },
    { id: "preferente-comuna", nombre: t("Preferente de comuna", "Comuna Preferred"), precio: t("Según la comuna", "Varies by comuna"), linea: t("Tu presencia en toda una comuna, con sus barrios.", "Your presence across a whole comuna and its barrios."), to: "/planes/featured-realtor", search: { zona_nivel: "comuna" }, cta: t("Ver mi comuna", "See my comuna") },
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
              <Link to="/agentes/registro" style={{ ...cta(), background: K.amarillo, color: K.ink, border: "none", padding: "14px 26px", fontSize: 15 }}>{t("Registrarme gratis", "Register free")}</Link>
              <Link to="/agentes/certificacion" style={{ ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,0.7)", padding: "14px 26px", fontSize: 15 }}>{t("Quiero certificarme", "I want to get certified")}</Link>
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

      {/* ¿Qué tipo de profesional eres? */}
      <div style={{ background: "#fff", borderBottom: `1px solid ${K.line}` }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "48px 22px" }}>
          <h2 style={{ ...h2, fontSize: "clamp(1.5rem,3vw,2rem)", fontWeight: 900, margin: "0 0 6px" }}>{t("¿Qué tipo de profesional eres?", "What kind of professional are you?")}</h2>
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

      {/* Los cuatro niveles, en una sola fila. */}
      <div style={{ background: K.paper }}>
        <div style={{ maxWidth: 1180, margin: "0 auto", padding: "48px 22px 8px" }}>
          <h2 style={{ ...h2, fontSize: "clamp(1.5rem,3vw,2rem)", fontWeight: 900, margin: "0 0 6px" }}>{t("Elige cómo aparecer", "Choose how you appear")}</h2>
          <p style={{ ...txt, color: K.muted, fontSize: 15, margin: "0 0 24px" }}>{t("Empieza gratis. Sube de nivel cuando quieras.", "Start free. Move up whenever you want.")}</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
            {NIVELES.map((n, i) => (
              <div key={n.id} id={n.id} style={{ ...card, display: "flex", flexDirection: "column", gap: 8, borderRadius: 16, borderColor: n.fuerte ? K.ink : K.line, borderWidth: n.fuerte ? 2 : 1 }}>
                <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "1.2px", textTransform: "uppercase", color: K.muted }}>{t("Nivel", "Level")} {i + 1}</span>
                <span style={{ fontFamily: K.serif, fontWeight: 900, fontSize: 20, color: K.ink, lineHeight: 1.15 }}>{n.nombre}</span>
                <span style={{ fontWeight: 800, fontSize: 15, color: K.tealDeep }}>{n.precio}</span>
                <span style={{ fontSize: 14, color: K.muted, lineHeight: 1.5, flex: 1 }}>{n.linea}</span>
                <Link to={n.to} search={n.search} style={{ ...cta(!!n.fuerte), textAlign: "center", marginTop: 6, ...(n.fuerte ? { background: K.ink, borderColor: K.ink } : { color: K.ink, borderColor: K.ink }) }}>{n.cta}</Link>
              </div>
            ))}
          </div>
          <p style={{ fontSize: 12.5, color: K.muted, margin: "14px 0 0", lineHeight: 1.6 }}>
            {t("Certificación: la inscripción se cobra una sola vez y la mensualidad se renueva hasta que canceles. El precio preferente depende de la zona.",
              "Certification: enrollment is charged once and the monthly fee renews until you cancel. Preferred pricing depends on the area.")}
          </p>
        </div>
        <div style={{ maxWidth: 780, margin: "0 auto", padding: "34px 16px 72px", display: "grid", gap: 30 }}>
          <section style={card}>
            <h2 style={h2}>{t("Si aún no estás registrado", "If you're not registered yet")}</h2>
            <p style={txt}>
              {t("Tus inmuebles pueden estar ya en nuestra base de datos, enlazados a su anuncio original. Hasta que te registres no muestran tu perfil.",
                "Your properties may already be in our database, linked to their original listing. Until you register they don't show your profile.")}
            </p>
            <Link to="/agentes/registro" style={{ ...cta(), background: K.ink, borderColor: K.ink }}>{t("Registrarme como agente", "Register as an agent")}</Link>
          </section>

          <section>
            <h2 style={h2}>{t("Cómo inscribirte", "How to enroll")}</h2>
            <ol style={{ ...card, margin: 0, paddingLeft: 40, display: "grid", gap: 10 }}>
              {PASOS.map(([a, b]) => (
                <li key={a} style={{ fontSize: 14, color: K.ink, lineHeight: 1.6 }}><strong>{a}</strong> {b}</li>
              ))}
            </ol>
          </section>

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
              <Link to="/agentes/registro" style={{ ...cta(), background: K.amarillo, color: K.ink, border: "none" }}>{t("Registrarme como agente", "Register as an agent")}</Link>
              <Link to="/planes/featured-realtor" style={{ ...cta(false), background: "transparent", color: "#fff", borderColor: "rgba(255,255,255,.7)" }}>{t("Consultar sobre posicionamiento preferente", "Ask about preferred placement")}</Link>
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
