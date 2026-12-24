import { seo } from "@/lib/seo";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useLogin, useRegister } from "@/hooks/useAuth";
import { AuthShell, Field, ErrorBanner, NoticeBanner, AuthButton, inputStyle, safeRedirect } from "./login";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { ConsentFields } from "@/components/ConsentFields";
import { useT } from "@/lib/i18n";

export const Route = createFileRoute("/register")({
  head: () => seo({ title: "Crear cuenta · Medellín Social", description: "Crea tu cuenta gratis en Medellín Social.", path: "/register" }),
  component: RegisterPage,
});

const MLS_PATHS = ["/map", "/listing", "/vender", "/planes"];

function getOrigenFromReferrer(): "mls" | "comunidad" {
  try {
    const stored = localStorage.getItem("registro_origen");
    if (stored === "mls" || stored === "comunidad") return stored;
    // Fallback: check document.referrer pathname for hard-navigations
    const ref = new URL(document.referrer || location.href).pathname;
    return MLS_PATHS.some((p) => ref.includes(p)) ? "mls" : "comunidad";
  } catch {
    return "comunidad";
  }
}

// Ken 15-dic: el registro pide nombre y apellido por separado, y el país del teléfono.
const PAISES_TEL: { code: string; label: string }[] = [
  { code: "+57", label: "🇨🇴 +57" }, { code: "+1", label: "🇺🇸 🇨🇦 +1" }, { code: "+52", label: "🇲🇽 +52" },
  { code: "+34", label: "🇪🇸 +34" }, { code: "+58", label: "🇻🇪 +58" }, { code: "+54", label: "🇦🇷 +54" },
  { code: "+55", label: "🇧🇷 +55" }, { code: "+56", label: "🇨🇱 +56" }, { code: "+51", label: "🇵🇪 +51" },
  { code: "+593", label: "🇪🇨 +593" }, { code: "+507", label: "🇵🇦 +507" }, { code: "+506", label: "🇨🇷 +506" },
  { code: "+44", label: "🇬🇧 +44" }, { code: "+33", label: "🇫🇷 +33" }, { code: "+49", label: "🇩🇪 +49" },
  { code: "+39", label: "🇮🇹 +39" }, { code: "+31", label: "🇳🇱 +31" }, { code: "+61", label: "🇦🇺 +61" },
];

function RegisterPage() {
  const t = useT();
  const navigate = useNavigate();
  const register = useRegister();
  const login = useLogin();
  const [name, setName] = useState("");
  const [apellido, setApellido] = useState("");
  const [paisTel, setPaisTel] = useState("+57");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [origen, setOrigen] = useState<"mls" | "comunidad">("comunidad");
  const [habeasData, setHabeasData] = useState(false);
  const [consentWhatsapp, setConsentWhatsapp] = useState(false);

  useEffect(() => {
    setOrigen(getOrigenFromReferrer());
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !apellido.trim() || !email || !telefono || !password || !confirmPassword) {
      setError("Completa todos los campos.");
      return;
    }
    if (password !== confirmPassword) {
      setError(t("Las contraseñas no coinciden.", "Passwords don't match."));
      return;
    }
    if (!habeasData) {
      setError("Debes aceptar la política de tratamiento de datos.");
      return;
    }
    const telDigits = telefono.replace(/\D/g, "");
    // Si la persona ya escribió el número completo con "+", se respeta tal cual (sin duplicar el país).
    const telInternacional = telefono.trim().startsWith("+") ? `+${telDigits}` : `${paisTel}${telDigits}`;
    if (telDigits.length < 6) {
      setError(t("Revisa tu número de teléfono.", "Check your phone number."));
      return;
    }
    setError("");
    try {
      await register.mutateAsync({ email, password, nombre: name.trim(), apellido: apellido.trim(), telefono: telInternacional, origen, habeas_data: habeasData, consent_whatsapp: consentWhatsapp });
      // Cuenta activa al instante (sin verificación de correo): entra de una vez, sin volver a
      // escribir correo y contraseña, y sigue a donde iba (?redirect=).
      localStorage.removeItem("registro_origen");
      localStorage.removeItem("onboarding_complete");
      localStorage.setItem("onboarding_origen", origen);
      const destino = safeRedirect(origen === "mls" ? "/map" : "/");
      try {
        await login.mutateAsync({ email, password });
        navigate({ to: destino as never });
      } catch {
        // El correo ya existía con otra contraseña (el registro no lo revela): que ingrese.
        navigate({ to: "/login", search: (destino === "/" || destino === "/map" ? {} : { redirect: destino }) as never });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al crear la cuenta.");
    }
  };

  return (
    <AuthShell
      title="Crea tu cuenta"
      subtitle="Explora el mercado inmobiliario y la comunidad del Valle de Aburrá"
      editorial={"Únete a la comunidad que\nestá construyendo Medellín."}
    >
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <Field label="Nombre">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="auth-input"
              style={inputStyle}
              placeholder="Nombre"
              autoComplete="given-name"
            />
          </Field>
          <Field label="Apellido">
            <input
              value={apellido}
              onChange={(e) => setApellido(e.target.value)}
              className="auth-input"
              style={inputStyle}
              placeholder="Apellido"
              autoComplete="family-name"
            />
          </Field>
        </div>
        <Field label="Correo">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="auth-input"
            style={inputStyle}
            placeholder="tu@correo.com"
          />
        </Field>
        <Field label="Teléfono">
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={paisTel}
              onChange={(e) => setPaisTel(e.target.value)}
              className="auth-input"
              style={{ ...inputStyle, width: "auto", flex: "0 0 auto", paddingRight: 8 }}
              aria-label={t("País del teléfono", "Phone country")}
            >
              {PAISES_TEL.map((p) => <option key={p.code} value={p.code}>{p.label}</option>)}
            </select>
            <input
              type="tel"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              className="auth-input"
              style={{ ...inputStyle, flex: 1, minWidth: 0 }}
              placeholder="300 123 4567"
              autoComplete="tel-national"
            />
          </div>
        </Field>
        <Field label="Contraseña">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="auth-input"
            style={inputStyle}
            placeholder="Mínimo 8 caracteres"
            autoComplete="new-password"
          />
        </Field>
        <Field label={t("Confirmar contraseña", "Confirm password")}>
          <input
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="auth-input"
            style={inputStyle}
            placeholder={t("Repite tu contraseña", "Re-enter your password")}
            autoComplete="new-password"
          />
        </Field>
        <ConsentFields
          habeasData={habeasData}
          setHabeasData={setHabeasData}
          consentWhatsapp={consentWhatsapp}
          setConsentWhatsapp={setConsentWhatsapp}
        />
        {error && <ErrorBanner message={error} />}
        {aviso && <NoticeBanner message={aviso} />}
        <AuthButton disabled={register.isPending || !habeasData}>
          {register.isPending || login.isPending ? "Creando cuenta…" : "Crear cuenta →"}
        </AuthButton>
        <GoogleSignInButton
          enforceConsent
          habeasData={habeasData}
          consentWhatsapp={consentWhatsapp}
          onSuccess={() => {
            localStorage.removeItem("registro_origen");
            localStorage.removeItem("onboarding_complete");
            localStorage.setItem("onboarding_origen", origen);
            window.dispatchEvent(new CustomEvent("show-onboarding", { detail: { origen } }));
            navigate({ to: safeRedirect(origen === "mls" ? "/map" : "/") as never });
          }}
          onError={(m) => { setAviso(""); setError(m); }}
          onNotice={(m) => { setError(""); setAviso(m); }}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0" }}>
          <span style={{ flex: 1, height: 1, background: "#E5E0D5" }} />
          <span style={{ fontSize: 12, fontFamily: "'Inter', system-ui, sans-serif", color: "#5B5F5C" }}>{t("¿Ya tienes cuenta?", "Already have an account?")}</span>
          <span style={{ flex: 1, height: 1, background: "#E5E0D5" }} />
        </div>
        <Link
          to="/login"
          onClick={(ev) => {
            // Conserva a dónde iba (?redirect=) al pasar a "Ingresar".
            const r = safeRedirect("");
            if (r) { ev.preventDefault(); navigate({ to: "/login", search: { redirect: r } as never }); }
          }}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: "100%", padding: "13px", borderRadius: 999,
            border: "1.5px solid #0F8A4F", background: "transparent",
            color: "#0A5C36", fontFamily: "'Inter', system-ui, sans-serif",
            fontSize: 14, fontWeight: 800, textDecoration: "none",
          }}
        >
          {t("Iniciar sesión", "Sign in")}
        </Link>
      </form>
    </AuthShell>
  );
}
