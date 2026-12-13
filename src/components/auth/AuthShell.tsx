// Marco y controles compartidos de las pantallas de acceso (login, registro, recuperar clave).
// Sale de routes/login.tsx (dic 2026): los exports de un archivo de ruta quedan en el bundle de entrada.
import { AlertCircle } from "@/lib/icons";
import { useT } from "@/lib/i18n";
import { useCiudadStats } from "@/hooks/useBarrios";
import { BarrioProvider } from "@/components/comunidad/BarrioContext";
import { ComunidadNavbar } from "@/components/comunidad/ComunidadNavbar";
import { K as TOKENS } from "@/design/tokens";

const K = TOKENS;

export function AuthShell({
  title,
  subtitle,
  editorial,
  children,
}: {
  title: string;
  subtitle: string;
  editorial?: string;
  children: React.ReactNode;
}) {
  const t = useT();
  const { data: ciudad } = useCiudadStats();
  return (
    <BarrioProvider initialSlug="todos">
      <style>{`
        .auth-input:focus {
          border-color: #0F8A4F !important;
          box-shadow: 0 0 0 3px rgba(29,158,117,0.12) !important;
          outline: none;
        }
        .auth-btn:hover:not(:disabled) {
          background: #0A5C36 !important;
        }
        .auth-input::placeholder {
          color: #9aada6;
          font-weight: 400;
        }
        /* Móvil: alto natural, scroll normal de página. */
        .auth-shell { display: flex; flex-direction: column; min-height: 100dvh; }
        .auth-row { display: flex; flex: 1; min-height: 0; }
        .auth-form-col { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 20px 24px; position: relative; }
        /* margin:auto centra vertical cuando sobra espacio; si el form es más alto
           que el área, en vez de centrar-y-recortar, fluye desde arriba y scrollea. */
        .auth-form-wrap { width: 100%; max-width: 400px; margin: auto 0; }
        /* Desktop: encaja a pantalla, nunca scrollea la página; si un form no cabe
           (pantallas bajas), scrollea SOLO su columna. */
        @media (min-width: 1024px) {
          .auth-shell { height: 100dvh; min-height: 0; overflow: hidden; }
          .auth-form-col { overflow-y: auto; }
        }
      `}</style>
      {/* Mismo navbar que el home (ComunidadLayout sin compact): masthead + barra
          + ticker + tricolor. Da camino de vuelta al mapa/comunidad + ES/EN. */}
      <div className="auth-shell" style={{ background: K.paper, fontFamily: K.manrope }}>
        <ComunidadNavbar />
        <div className="auth-row">
        {/* Left editorial column — desktop only */}
        <div
          className="hidden lg:flex"
          style={{
            width: "48%",
            position: "relative",
            flexDirection: "column",
            justifyContent: "flex-end",
            padding: "56px 52px",
            overflow: "hidden",
          }}
        >
          {/* Photo */}
          <img
            src="https://images.unsplash.com/photo-1697082390861-9f5186b44431?auto=format&fit=crop&w=1200&q=80"
            alt="Medellín"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", zIndex: 0 }}
          />
          {/* Gradient overlay */}
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(to top, rgba(8,30,22,.92) 0%, rgba(8,30,22,.55) 55%, rgba(20,32,29,.2) 100%)", zIndex: 1 }} />

          {/* Content */}
          <div style={{ position: "relative", zIndex: 2, maxWidth: 400 }}>
            <div style={{ fontFamily: K.manrope, fontSize: ".62rem", fontWeight: 800, color: "rgba(255,255,255,.5)", textTransform: "uppercase", letterSpacing: "1.8px", marginBottom: 20 }}>
              Medellín Social
            </div>
            {editorial && (
              <p style={{
                fontFamily: K.serif,
                fontSize: "clamp(1.6rem, 2.8vw, 2.2rem)",
                fontWeight: 900,
                color: "#fff",
                lineHeight: 1.15,
                letterSpacing: "-0.5px",
                marginBottom: 32,
                whiteSpace: "pre-line",
              }}>
                {editorial}
              </p>
            )}
            {/* Stats pills */}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {(ciudad && ciudad.barrios_analizados > 0 ? [`${ciudad.barrios_analizados} ${t("barrios analizados", "neighborhoods analyzed")}`] : []).map(s => (
                <span key={s} style={{ fontFamily: K.manrope, fontSize: ".68rem", fontWeight: 600, color: "rgba(255,255,255,.7)", background: "rgba(255,255,255,.1)", border: "1px solid rgba(255,255,255,.16)", padding: "4px 11px", borderRadius: 999 }}>
                  {s}
                </span>
              ))}
            </div>
            <p style={{ fontFamily: K.manrope, fontSize: ".75rem", fontWeight: 600, color: "rgba(255,255,255,.72)", margin: "14px 0 0", letterSpacing: ".2px" }}>
              Datos para tomar mejores decisiones
            </p>
          </div>
        </div>

        {/* Right form column */}
        <div className="auth-form-col" style={{ background: K.paper }}>
          {/* Form area — no white card, form sits on paper */}
          <div className="auth-form-wrap">
            <h1 style={{
              fontFamily: K.serif,
              fontSize: "clamp(1.7rem, 3.5vw, 2rem)",
              fontWeight: 900,
              color: K.ink,
              margin: "0 0 8px 0",
              lineHeight: 1.1,
              letterSpacing: "-.5px",
            }}>
              {title}
            </h1>
            <p style={{ fontFamily: K.manrope, fontSize: 14, color: K.muted, margin: "0 0 22px 0", lineHeight: 1.55 }}>
              {subtitle}
            </p>
            {children}
          </div>
        </div>
        </div>
      </div>
    </BarrioProvider>
  );
}

export const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#fff",
  border: "1px solid #E5E0D5",
  borderRadius: 10,
  padding: "11px 16px",
  color: "#111418",
  fontFamily: "'Inter', system-ui, sans-serif",
  fontSize: 14,
  fontWeight: 500,
  outline: "none",
  boxSizing: "border-box",
  transition: "border-color 0.15s, box-shadow 0.15s",
};

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div
        style={{
          fontFamily: "'Inter', system-ui, sans-serif",
          fontSize: 11,
          fontWeight: 700,
          color: "#5B5F5C",
          textTransform: "uppercase",
          letterSpacing: "0.09em",
          marginBottom: 7,
        }}
      >
        {label}
      </div>
      {children}
    </div>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        background: "#FCE8EA",
        border: "1px solid #CE1126",
        borderRadius: 8,
        padding: "10px 14px",
        fontFamily: "'Inter', system-ui, sans-serif",
        fontSize: 13,
        color: "#8B2A10",
      }}
    >
      <AlertCircle style={{ width: 14, height: 14, flexShrink: 0, color: "#CE1126" }} />
      {message}
    </div>
  );
}

export function AuthButton({
  children,
  disabled,
}: {
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={disabled}
      className="auth-btn"
      style={{
        width: "100%",
        background: "#0F8A4F",
        color: "#fff",
        fontFamily: "'Inter', system-ui, sans-serif",
        fontSize: 14,
        fontWeight: 800,
        letterSpacing: ".2px",
        border: "none",
        borderRadius: 999,
        padding: "14px",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.65 : 1,
        transition: "background 0.15s",
        boxShadow: "0 4px 16px rgba(29,158,117,.25)",
      }}
    >
      {children}
    </button>
  );
}
