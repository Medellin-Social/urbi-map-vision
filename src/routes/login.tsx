import { seo } from "@/lib/seo";
import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useLogin, useMagicLinkRequest } from "@/hooks/useAuth";
import { Mail } from "@/lib/icons";
import { HabeasCheckbox } from "@/components/ConsentFields";
import { GoogleSignInButton } from "@/components/GoogleSignInButton";
import { useT } from "@/lib/i18n";
import { K as TOKENS } from "@/design/tokens";
import { AuthButton, AuthShell, ErrorBanner, Field, inputStyle } from "../components/auth/AuthShell";

// Tras loguear, vuelve a donde el usuario pretendía ir (?redirect=/ruta). Solo
// rutas internas ("/..."): rechaza "//host", "/\host" y URLs absolutas para que
// nadie use ?redirect= como open-redirect fuera del sitio.
export function safeRedirect(fallback = "/map"): string {
  try {
    const r = new URLSearchParams(window.location.search).get("redirect");
    if (r && r.startsWith("/") && !r.startsWith("//") && !r.startsWith("/\\")) return r;
  } catch { /* SSR / no window */ }
  return fallback;
}

export const Route = createFileRoute("/login")({
  head: () => seo({ title: "Ingresar · Medellín Social", description: "Ingresa a tu cuenta de Medellín Social.", path: "/login" }),
  component: LoginPage,
});

const K = TOKENS;

function LoginPage() {
  const t = useT();
  const navigate = useNavigate();
  const login = useLogin();
  const magicLink = useMagicLinkRequest();
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [magicSent, setMagicSent] = useState(false);
  const [habeas, setHabeas] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError("Ingresa tu correo y contraseña.");
      return;
    }
    setError("");
    try {
      await login.mutateAsync({ email, password });
      navigate({ to: safeRedirect() as never });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Credenciales inválidas.");
    }
  };

  const submitMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) {
      setError("Ingresa tu correo.");
      return;
    }
    setError("");
    try {
      await magicLink.mutateAsync({ email, habeas_data: habeas });
      setMagicSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo enviar el link.");
    }
  };

  if (mode === "magic") {
    return (
      <AuthShell
        title="Ingresa sin contraseña"
        subtitle="Te mandamos un link a tu correo — un clic y entras"
        editorial={"Tu ciudad, tus datos,\ntus decisiones."}
      >
        {magicSent ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 16, textAlign: "center" }}>
            <div style={{ display: "flex", justifyContent: "center" }}>
              <div style={{ width: 48, height: 48, borderRadius: "50%", background: "#E7F4EC", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Mail style={{ width: 22, height: 22, color: K.teal }} />
              </div>
            </div>
            <p style={{ fontFamily: K.manrope, fontSize: 14, color: K.ink, margin: 0 }}>
              {t(`Revisa ${email}. El link es válido por 15 minutos y funciona una sola vez.`, `Check ${email}. The link is valid for 15 minutes and works once.`)}
            </p>
            <button
              onClick={() => { setMagicSent(false); setMode("password"); }}
              style={{ background: "none", border: "none", color: K.teal, fontFamily: K.manrope, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              {t("← Volver", "← Back")}
            </button>
          </div>
        ) : (
          <form onSubmit={submitMagicLink} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <Field label="Correo">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="auth-input"
                style={inputStyle}
                placeholder="tu@correo.com"
                autoFocus
              />
            </Field>
            <HabeasCheckbox checked={habeas} onChange={setHabeas} />
            {error && <ErrorBanner message={error} />}
            <AuthButton disabled={magicLink.isPending || !habeas}>
              {magicLink.isPending ? "Enviando…" : "Enviarme el link"}
            </AuthButton>
            <button
              type="button"
              onClick={() => { setError(""); setMode("password"); }}
              style={{ background: "none", border: "none", color: K.muted, fontFamily: K.manrope, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              {t("← Ingresar con contraseña", "← Sign in with password")}
            </button>
          </form>
        )}
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Bienvenido de nuevo"
      subtitle="Ingresa a tu cuenta para continuar"
      editorial={"Tu ciudad, tus datos,\ntus decisiones."}
    >
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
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
        <Field label="Contraseña">
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="auth-input"
            style={inputStyle}
            placeholder="••••••••"
          />
        </Field>
        <div style={{ display: "flex", justifyContent: "space-between" }}>
          <button
            type="button"
            onClick={() => { setError(""); setMode("magic"); }}
            style={{ background: "none", border: "none", padding: 0, color: K.teal, fontSize: 13, fontFamily: K.manrope, fontWeight: 600, cursor: "pointer" }}
          >
            {t("Ingresar sin contraseña", "Sign in without a password")}
          </button>
          <Link
            to="/forgot-password"
            style={{ color: K.teal, fontSize: 13, fontFamily: K.manrope, fontWeight: 600, textDecoration: "none" }}
          >
            ¿Olvidaste tu contraseña?
          </Link>
        </div>
        {error && <ErrorBanner message={error} />}
        <AuthButton disabled={login.isPending}>
          {login.isPending ? t("Entrando…", "Signing in…") : t("Iniciar sesión", "Sign in")}
        </AuthButton>
        <GoogleSignInButton
          onSuccess={() => {
            navigate({ to: safeRedirect() as never });
          }}
          onError={setError}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "4px 0" }}>
          <span style={{ flex: 1, height: 1, background: K.line }} />
          <span style={{ fontSize: 12, fontFamily: K.manrope, color: K.muted }}>{t("¿No tienes cuenta?", "No account yet?")}</span>
          <span style={{ flex: 1, height: 1, background: K.line }} />
        </div>
        <Link
          to="/register"
          onClick={() => localStorage.setItem("registro_origen", "mls")}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: "100%", padding: "13px", borderRadius: 999,
            border: `1.5px solid ${K.teal}`, background: "transparent",
            color: K.tealDeep, fontFamily: "'Inter', system-ui, sans-serif",
            fontSize: 14, fontWeight: 800, textDecoration: "none",
          }}
        >
          {t("Crear cuenta nueva", "Create a new account")}
        </Link>
      </form>
    </AuthShell>
  );
}
