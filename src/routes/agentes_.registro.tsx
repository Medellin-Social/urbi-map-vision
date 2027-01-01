// Registro de agente — perfil profesional + agencia. El registro es GRATIS. NO exige
// tener cuenta previa: quien no está logueado crea su cuenta (correo + contraseña) en
// el mismo formulario. La solicitud de agente queda PENDIENTE: el equipo verifica los datos a
// mano y la aprueba (consola → Agentes). Hasta entonces no publica ni paga.
// Luego, en /agentes/mi-programa, el agente aprobado vincula sus anuncios (gratis e ilimitado)
// y, si quiere, solicita la certificación.
import { rutaInterna } from "@/lib/rutaInterna";
import { seo } from "@/lib/seo";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useT } from "@/lib/i18n";
import { useLogin, useRegister } from "@/hooks/useAuth";
import { auth } from "@/lib/auth";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { RegistroTourModal } from "@/components/RegistroTourModal";
import { ReferralCodeField } from "@/components/ReferralCodeField";
import { K } from "@/design/tokens";

export const Route = createFileRoute("/agentes_/registro")({
  head: () => seo({ title: "Registro de agentes · Medellín Social", description: "Regístrate como agente inmobiliario en Medellín Social.", path: "/agentes/registro" }),
  // Página pública. No exige sesión previa: si no hay cuenta, se crea al enviar (ver enviar()).
  component: AgenteRegistroPage,
});

type AgenteRegistroOut = { id: string; estado: "pendiente" | "activo" | "rechazado" | "inactivo" };

/** ?volver=/ruta — a dónde seguir al terminar (p. ej. el pago de la certificación o de una zona).
 *  Solo rutas internas, igual que ?redirect= en /login. */
function leerVolver(): string {
  try {
    return rutaInterna(new URLSearchParams(window.location.search).get("volver")) ?? "";
  } catch { /* SSR */ }
  return "";
}

const input: React.CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "11px 12px", border: `1px solid ${K.line}`, borderRadius: 10,
  fontSize: 14, fontFamily: "inherit", background: "#fff", color: K.ink,
};
const label: React.CSSProperties = { display: "grid", gap: 6, fontSize: 13, fontWeight: 700, color: K.ink };

// Mismos valores que filtra el directorio (/agentes) y etiqueta el perfil (/agentes/$id).
const IDIOMAS = ["Español", "Inglés", "Portugués", "Francés"];
const ESPECIALIDADES: [string, string][] = [
  ["compra", "Compra"], ["venta", "Venta"], ["arriendo", "Arriendo"],
  ["inversion", "Inversión"], ["extranjeros", "Compradores extranjeros"], ["airbnb", "Airbnb / renta corta"],
];

function AgenteRegistroPage() {
  const t = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const register = useRegister();
  const login = useLogin();
  // Logueado se sabe solo en cliente; parte en false (= render SSR/primer paint) y se
  // corrige al montar → evita mismatch de hidratación y muestra los campos de cuenta
  // por defecto (caso común: visitante sin sesión).
  const [loggedIn, setLoggedIn] = useState(false);
  const [volver, setVolver] = useState("");
  useEffect(() => {
    setVolver(leerVolver());
    const u = auth.get();
    setLoggedIn(!!u);
    if (u?.email) setEmail(u.email);  // logueado: muestra su correo de cuenta (solo lectura)
  }, []);
  const [paso, setPaso] = useState(0);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [habeas, setHabeas] = useState(false);
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [titulo, setTitulo] = useState("");
  const [fotoUrl, setFotoUrl] = useState("");
  const [bio, setBio] = useState("");
  const [anios, setAnios] = useState("");
  const [zonas, setZonas] = useState("");
  const [idiomas, setIdiomas] = useState<string[]>([]);
  const [especialidades, setEspecialidades] = useState<string[]>([]);
  const [licencias, setLicencias] = useState("");
  const [agenciaTipo, setAgenciaTipo] = useState<"independiente" | "agencia">("independiente");
  const [agenciaNombre, setAgenciaNombre] = useState("");
  const [agenciaNit, setAgenciaNit] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const PASOS = [t("Perfil", "Profile"), t("Agencia", "Agency"), t("Confirmar", "Confirm")];

  const toggle = (arr: string[], v: string) => arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v];

  /** Valida el paso 1 (cuenta + nombre y teléfono). Devuelve false y deja el error si falta algo. */
  function validarPerfil(): boolean {
    {
      if (!loggedIn) {
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) { setError(t("Ingresa un correo válido.", "Enter a valid email.")); return false; }
        if (password.length < 8) { setError(t("La contraseña debe tener al menos 8 caracteres.", "Password must be at least 8 characters.")); return false; }
        if (password !== password2) { setError(t("Las contraseñas no coinciden.", "Passwords don't match.")); return false; }
        if (!habeas) { setError(t("Debes aceptar el tratamiento de datos para crear tu cuenta.", "You must accept the data policy to create your account.")); return false; }
      }
      if (!nombre.trim() || !telefono.trim()) { setError(t("Nombre y teléfono son obligatorios.", "Name and phone are required.")); return false; }
      if (anios && (Number(anios) < 0 || Number(anios) > 80)) { setError(t("Años de experiencia inválidos.", "Invalid years of experience.")); return false; }
      if (fotoUrl.trim() && !/^https:\/\//i.test(fotoUrl.trim())) { setError(t("La foto debe ser un enlace https://", "The photo must be an https:// link.")); return false; }
    }
    return true;
  }

  function siguiente() {
    setError("");
    if (paso === 0 && !validarPerfil()) return;
    if (paso === 1 && agenciaTipo === "agencia" && !agenciaNombre.trim()) {
      setError(t("Indica el nombre de tu agencia.", "Enter your agency's name.")); return;
    }
    setPaso((p) => p + 1);
  }

  async function enviar() {
    setError(""); setLoading(true);
    try {
      // Sin sesión: crear cuenta (correo+contraseña) e iniciar sesión en el acto, acá
      // mismo — no se exige registrarse antes. register es no-op si el correo ya existe
      // (anti-oracle); el login siguiente valida la contraseña. Con la sesión lista,
      // sigue el alta del agente con el token recién emitido.
      if (!loggedIn) {
        await register.mutateAsync({
          email: email.trim(), password, nombre: nombre.trim(), telefono: telefono.trim(),
          origen: "agente", habeas_data: habeas,
        });
        try {
          await login.mutateAsync({ email: email.trim(), password });
        } catch {
          setError(t("Ese correo ya tiene una cuenta. Inicia sesión o usa otro correo.",
                     "That email already has an account. Sign in or use another email."));
          setLoading(false);
          return;
        }
      }
      const out = await apiFetch<AgenteRegistroOut>(API_ENDPOINTS.agenteRegistro, {
        method: "POST",
        body: JSON.stringify({
          nombre: nombre.trim(), telefono: telefono.trim(), bio: bio.trim() || null,
          titulo: titulo.trim() || null, foto_url: fotoUrl.trim() || null,
          anios_experiencia: anios ? Number(anios) : null,
          zonas_servicio: zonas.split(",").map((z) => z.trim()).filter(Boolean).slice(0, 20),
          idiomas, especialidades,
          licencias: licencias.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 20),
          agencia_tipo: agenciaTipo,
          agencia_nombre: agenciaTipo === "agencia" ? agenciaNombre.trim() : null,
          agencia_nit: agenciaTipo === "agencia" ? agenciaNit.trim() || null : null,
        }),
      });
      // El aviso de venta guarda en caché "no es agente": se refresca al registrarse.
      await qc.invalidateQueries({ queryKey: ["agent-program"] });
      qc.removeQueries({ queryKey: ["cuenta-resumen"] });
      // Vino a comprar (certificación o zona): solo un agente ya aprobado puede pagar. Quien queda
      // en revisión va al panel, donde ve el estado de su solicitud; vuelve a comprar cuando lo aprueben.
      // Navegación interna (sin recargar): `volver` ya pasó por rutaInterna, es una ruta de este sitio.
      if (volver && out.estado === "activo") { void navigate({ href: volver }); return; }
      navigate({ to: "/agentes/mi-programa", search: { nuevo: 1 } as never });
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("Algo salió mal. Intenta de nuevo.", "Something went wrong. Please try again."));
    } finally { setLoading(false); }
  }

  return (
    <ComunidadLayout>
      <RegistroTourModal />
      <div style={{ background: K.paper, minHeight: "70vh" }}>
        <div style={{ maxWidth: 620, margin: "0 auto", padding: "36px 16px 72px" }}>
          <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: "1.5px", textTransform: "uppercase", color: K.teal, margin: "0 0 8px" }}>
            {t("Programa de agentes", "Agent program")}
          </p>
          <h1 style={{ fontFamily: K.serif, fontSize: "clamp(1.7rem,4vw,2.3rem)", fontWeight: 900, color: K.ink, margin: "0 0 6px" }}>
            {t("Regístrate como agente", "Register as an agent")}
          </h1>
          <p style={{ fontSize: 14, color: K.muted, margin: "0 0 20px" }}>
            {t("Registrarte es gratis. Nuestro equipo revisa tus datos y te avisa por correo cuando tu cuenta de agente esté aprobada. Después vinculas tus anuncios sin límite y sin costo.",
               "Registering is free. Our team reviews your details and emails you once your agent account is approved; then you link your listings with no limit and no cost.")}
          </p>

          <ol data-tour="registro-pasos" aria-label={t("Pasos", "Steps")} style={{ display: "flex", gap: 8, listStyle: "none", padding: 0, margin: "0 0 20px" }}>
            {PASOS.map((s, i) => (
              <li key={s} aria-current={i === paso ? "step" : undefined}
                style={{ flex: 1, textAlign: "center", fontSize: 12, fontWeight: 700, padding: "8px 4px", borderRadius: 999,
                  background: i <= paso ? K.teal : "#fff", color: i <= paso ? "#fff" : K.muted, border: `1px solid ${i <= paso ? K.teal : K.line}` }}>
                {i + 1}. {s}
              </li>
            ))}
          </ol>

          <div data-tour="registro-form" style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 14, padding: 20, display: "grid", gap: 14 }}>
            {paso === 0 && (
              <>
                <div style={{ display: "grid", gap: 14, paddingBottom: 14, borderBottom: `1px solid ${K.line}` }}>
                  <div>
                    <p style={{ fontWeight: 800, color: K.ink, fontSize: 14, margin: "0 0 2px" }}>{loggedIn ? t("Tu cuenta", "Your account") : t("Crea tu cuenta", "Create your account")}</p>
                    <p style={{ fontSize: 12, color: K.muted, margin: 0 }}>
                      {loggedIn
                        ? t("Tu perfil de agente quedará vinculado a esta cuenta.", "Your agent profile will be linked to this account.")
                        : <>{t("No necesitas registrarte antes: tu cuenta se crea aquí mismo.", "No need to sign up first: your account is created right here.")}{" "}
                            <Link to="/login" search={{ redirect: volver || "/agentes/registro" } as never} style={{ color: K.teal, fontWeight: 700 }}>{t("¿Ya tienes cuenta? Inicia sesión", "Already have an account? Sign in")}</Link></>}
                    </p>
                  </div>
                  <label style={label}>{t("Correo", "Email")}
                    <input style={{ ...input, ...(loggedIn ? { background: K.surface, color: K.muted } : {}) }} type="email" value={email}
                      onChange={(e) => setEmail(e.target.value)} readOnly={loggedIn} autoComplete="email" maxLength={200} />
                  </label>
                  {!loggedIn && (
                    <>
                      <label style={label}>{t("Contraseña (mín. 8 caracteres)", "Password (min. 8 characters)")}
                        <input style={input} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" maxLength={200} />
                      </label>
                      <label style={label}>{t("Confirmar contraseña", "Confirm password")}
                        <input style={input} type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" maxLength={200} />
                      </label>
                      <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13, color: K.ink, fontWeight: 500,
                        border: `1px solid ${habeas ? K.teal : K.line}`, background: habeas ? K.tealLight : "#fff", borderRadius: 10, padding: "12px 14px", cursor: "pointer" }}>
                        <input type="checkbox" checked={habeas} onChange={(e) => setHabeas(e.target.checked)} style={{ accentColor: K.teal, marginTop: 1, width: 18, height: 18, flexShrink: 0 }} />
                        <span>{t("Acepto el tratamiento de mis datos personales según la política de privacidad.", "I accept the processing of my personal data per the privacy policy.")}</span>
                      </label>
                    </>
                  )}
                </div>
                <label style={label}>{t("Nombre completo", "Full name")}
                  <input style={input} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" maxLength={120} />
                </label>
                <label style={label}>{t("Teléfono (WhatsApp)", "Phone (WhatsApp)")}
                  <input style={input} type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} autoComplete="tel" maxLength={40} />
                </label>
                <label style={label}>{t("Título profesional (opcional)", "Professional title (optional)")}
                  <input style={input} value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160}
                    placeholder={t("Ej. Agente senior · El Poblado", "e.g. Senior agent · El Poblado")} />
                </label>
                <label style={label}>{t("Foto de perfil (enlace, opcional)", "Profile photo (link, optional)")}
                  <input style={input} type="url" value={fotoUrl} onChange={(e) => setFotoUrl(e.target.value)} maxLength={1000}
                    placeholder="https://…" />
                  <span style={{ fontSize: 12, fontWeight: 400, color: K.muted }}>{t("Pega el enlace a tu foto (https://). La subida de archivo llega pronto.", "Paste a link to your photo (https://). File upload coming soon.")}</span>
                </label>
                <label style={label}>{t("Años de experiencia (opcional)", "Years of experience (optional)")}
                  <input style={input} type="number" min={0} max={80} value={anios} onChange={(e) => setAnios(e.target.value)} />
                </label>
                <label style={label}>{t("Zonas donde trabajas (separadas por coma)", "Areas where you work (comma-separated)")}
                  <input style={input} value={zonas} onChange={(e) => setZonas(e.target.value)} maxLength={600} />
                </label>
                <fieldset style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                  <legend style={{ ...label, marginBottom: 2 }}>{t("Idiomas", "Languages")}</legend>
                  <div data-tour="registro-idiomas" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {IDIOMAS.map((v) => {
                      const on = idiomas.includes(v);
                      return (
                        <button key={v} type="button" onClick={() => setIdiomas((a) => toggle(a, v))}
                          style={{ padding: "7px 13px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                            background: on ? K.teal : "#fff", color: on ? "#fff" : K.ink, border: `1px solid ${on ? K.teal : K.line}` }}>{v}</button>
                      );
                    })}
                  </div>
                </fieldset>
                <fieldset style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                  <legend style={{ ...label, marginBottom: 2 }}>{t("Especialidades", "Specialties")}</legend>
                  <div data-tour="registro-especialidades" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                    {ESPECIALIDADES.map(([v, lab]) => {
                      const on = especialidades.includes(v);
                      return (
                        <button key={v} type="button" onClick={() => setEspecialidades((a) => toggle(a, v))}
                          style={{ padding: "7px 13px", borderRadius: 999, fontSize: 13, fontWeight: 700, cursor: "pointer", fontFamily: "inherit",
                            background: on ? K.teal : "#fff", color: on ? "#fff" : K.ink, border: `1px solid ${on ? K.teal : K.line}` }}>{lab}</button>
                      );
                    })}
                  </div>
                </fieldset>
                <label style={label}>{t("Certificaciones y licencias (una por línea)", "Certifications and licenses (one per line)")}
                  <textarea style={{ ...input, minHeight: 70, resize: "vertical" }} value={licencias} onChange={(e) => setLicencias(e.target.value)} maxLength={2000}
                    placeholder={t("Ej. Lonja de Medellín · Matrícula 12345", "e.g. Medellín Realtors Board · License 12345")} />
                </label>
                <label style={label}>{t("Sobre ti (opcional)", "About you (optional)")}
                  <textarea style={{ ...input, minHeight: 90, resize: "vertical" }} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={2000} />
                </label>
              </>
            )}

            {paso === 1 && (
              <fieldset style={{ border: "none", padding: 0, margin: 0, display: "grid", gap: 10 }}>
                <legend style={{ fontWeight: 800, color: K.ink, fontSize: 14, marginBottom: 6 }}>{t("¿Debo pertenecer a una agencia?", "Do I need to belong to an agency?")}</legend>
                <p style={{ fontSize: 13, color: K.muted, margin: 0 }}>
                  {t("Cuéntanos los datos de tu agencia si perteneces a una. Si eres independiente, puedes presentar tu propia información profesional.",
                     "Provide your agency's details if you belong to one. Independent agents can submit their own professional information.")}
                </p>
                {(["independiente", "agencia"] as const).map((v) => (
                  <label key={v} style={{ display: "flex", gap: 10, alignItems: "center", padding: 12, borderRadius: 10, cursor: "pointer",
                    border: `${agenciaTipo === v ? 2 : 1}px solid ${agenciaTipo === v ? K.teal : K.line}` }}>
                    <input type="radio" name="agencia" checked={agenciaTipo === v} onChange={() => setAgenciaTipo(v)} style={{ accentColor: K.teal }} />
                    <span style={{ fontSize: 14, fontWeight: 700, color: K.ink }}>
                      {v === "independiente" ? t("Soy agente independiente", "I'm an independent agent") : t("Pertenezco a una agencia", "I belong to an agency")}
                    </span>
                  </label>
                ))}
                {agenciaTipo === "agencia" && (
                  <>
                    <label style={label}>{t("Nombre de la agencia", "Agency name")}
                      <input style={input} value={agenciaNombre} onChange={(e) => setAgenciaNombre(e.target.value)} maxLength={160} />
                    </label>
                    <label style={label}>{t("NIT (opcional)", "Tax ID / NIT (optional)")}
                      <input style={input} value={agenciaNit} onChange={(e) => setAgenciaNit(e.target.value)} maxLength={40} />
                    </label>
                    <p style={{ fontSize: 12, color: K.muted, margin: 0 }}>{t("El equipo verifica la agencia antes de mostrarla como verificada.", "Our team verifies the agency before showing it as verified.")}</p>
                  </>
                )}
              </fieldset>
            )}

            {paso === 2 && (
              <div style={{ display: "grid", gap: 10, fontSize: 14, color: K.ink }}>
                <p style={{ margin: 0 }}><strong>{nombre}</strong> · {telefono}</p>
                {anios && <p style={{ margin: 0 }}>{t("Experiencia", "Experience")}: {anios} {t("años", "years")}</p>}
                {zonas && <p style={{ margin: 0 }}>{t("Zonas", "Areas")}: {zonas}</p>}
                <p style={{ margin: 0 }}>{agenciaTipo === "agencia" ? `${t("Agencia", "Agency")}: ${agenciaNombre}` : t("Agente independiente", "Independent agent")}</p>
                <div style={{ background: K.tealLight, borderRadius: 10, padding: 12, fontSize: 13, lineHeight: 1.6 }}>
                  <strong>{t("Tu registro es gratis", "Your registration is free")}</strong><br />
                  {t("Al enviar este perfil, nuestro equipo verifica tus datos (licencias, experiencia y agencia) y te avisa por correo cuando esté aprobado. Después vinculas tus anuncios sin límite ni costo.",
                     "When you submit this profile our team verifies your details (licenses, experience and agency) and emails you once it's approved. Then you link your listings with no limit and no cost.")}<br />
                  <span style={{ color: K.muted }}>{t("La certificación (opcional) es el único cobro del programa.", "Certification (optional) is the program's only fee.")}</span>
                </div>
                <ReferralCodeField />
              </div>
            )}

            {error && <p role="alert" style={{ color: K.rojo, fontSize: 13, margin: 0 }}>{error}</p>}

            <div style={{ display: "flex", gap: 10, justifyContent: "space-between", flexWrap: "wrap" }}>
              {paso > 0 ? (
                <button type="button" onClick={() => setPaso((p) => p - 1)} style={{ background: "#fff", color: K.ink, border: `1px solid ${K.line}`, borderRadius: 999, padding: "12px 20px", fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>
                  {t("Atrás", "Back")}
                </button>
              ) : <span />}
              {volver && paso === 0 && (
                <button type="button" onClick={() => { setError(""); if (validarPerfil()) void enviar(); }} disabled={loading} data-testid="registro-rapido"
                  style={{ background: K.dorado, color: K.ink, border: "none", borderRadius: 999, padding: "12px 24px", fontWeight: 800, cursor: loading ? "wait" : "pointer", fontFamily: "inherit" }}>
                  {loading ? t("Enviando…", "Sending…") : t("Enviar mi solicitud", "Send my application")}
                </button>
              )}
              <button type="button" onClick={paso < 2 ? siguiente : enviar} disabled={loading} data-testid="registro-siguiente"
                style={{ background: K.teal, color: "#fff", border: "none", borderRadius: 999, padding: "12px 24px", fontWeight: 800, cursor: loading ? "wait" : "pointer", fontFamily: "inherit" }}>
                {loading ? t("Enviando…", "Sending…") : paso < 2 ? (volver && paso === 0 ? t("Agregar más detalles primero", "Add more details first") : t("Continuar", "Continue")) : t("Enviar mi solicitud de agente", "Send my agent application")}
              </button>
            </div>
          </div>
          <p style={{ fontSize: 12, color: K.muted, marginTop: 14, textAlign: "center" }}>
            <Link to="/agentes/programa" style={{ color: K.teal }}>{t("Ver el programa de agentes y tarifas", "See the agent program and fees")}</Link>
          </p>
        </div>
      </div>
    </ComunidadLayout>
  );
}
