import { useEffect, useRef, useState } from "react";
import { Bell } from "@/lib/icons";
import { useT } from "@/lib/i18n";
import { K } from "@/design/tokens";
import { haceCuanto, useMarcarLeidas, useNotificaciones, type Notificacion } from "@/hooks/useNotificaciones";

/**
 * Campanita junto al nombre del usuario (navbar global). Badge rojo con las no
 * leídas; al tocarla abre los últimos avisos. Tocar un aviso lo marca leído y lleva
 * a donde se resuelve. Mobile-first: botón de 44 px y panel a lo ancho del celular.
 */
export function NotificacionesBell({ enabled }: { enabled: boolean }) {
  const t = useT();
  const [abierto, setAbierto] = useState(false);
  const raiz = useRef<HTMLDivElement | null>(null);
  const { data, isLoading, isError } = useNotificaciones(enabled);
  const marcar = useMarcarLeidas();

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent | TouchEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAbierto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("touchstart", fuera);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("touchstart", fuera);
      document.removeEventListener("keydown", esc);
    };
  }, [abierto]);

  if (!enabled) return null;

  const items = data?.items ?? [];
  const noLeidas = data?.no_leidas ?? 0;
  const badge = noLeidas > 99 ? "99+" : String(noLeidas);

  const abrirAviso = (n: Notificacion) => {
    if (!n.leida) marcar.mutate([n.id]);
    setAbierto(false);
    // Recarga completa: las secciones del dashboard leen ?section= / ?tab= al montar.
    if (n.url) window.location.assign(n.url);
  };

  return (
    <div ref={raiz} className="notif-bell" style={{ position: "relative", flexShrink: 0 }}>
      <style>{`
        .notif-panel {
          position: absolute; top: calc(100% + 8px); right: 0; width: 360px;
          max-height: min(70vh, 520px);
        }
        @media (max-width: 600px) {
          .notif-panel { position: fixed; top: var(--notif-top, 60px); left: 8px; right: 8px; width: auto;
                         max-height: calc(100vh - var(--notif-top, 60px) - 16px); }
        }
        .notif-item:hover, .notif-item:focus-visible { background: #F4F7F5; }
      `}</style>
      <button
        type="button"
        onClick={() => {
          // En celular el panel es fixed: arranca justo debajo de la campanita (el navbar
          // puede estar bajo el masthead o pegado arriba).
          const r = raiz.current?.getBoundingClientRect();
          if (r && raiz.current) raiz.current.style.setProperty("--notif-top", `${Math.round(r.bottom + 8)}px`);
          setAbierto((v) => !v);
        }}
        aria-label={noLeidas ? t(`Avisos: ${noLeidas} sin leer`, `Notifications: ${noLeidas} unread`) : t("Avisos", "Notifications")}
        aria-expanded={abierto}
        aria-haspopup="dialog"
        data-tour="campanita"
        style={{
          position: "relative", width: 44, height: 44, display: "grid", placeItems: "center",
          background: abierto ? "rgba(255,255,255,0.12)" : "transparent", border: "none",
          borderRadius: 999, color: "#fff", cursor: "pointer", padding: 0,
        }}
      >
        <Bell size={22} />
        {noLeidas > 0 && (
          <span
            aria-hidden="true"
            style={{
              position: "absolute", top: 5, right: 4, minWidth: 18, height: 18, padding: "0 5px",
              borderRadius: 999, background: "#E5484D", color: "#fff", fontSize: 11, fontWeight: 800,
              lineHeight: "18px", textAlign: "center", boxShadow: `0 0 0 2px ${K.ink}`,
            }}
          >
            {badge}
          </span>
        )}
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-label={t("Avisos", "Notifications")}
          className="notif-panel"
          style={{
            zIndex: 60, display: "flex", flexDirection: "column", background: "#fff", color: K.ink,
            borderRadius: 14, boxShadow: "0 12px 32px rgba(16,24,40,0.22)", overflow: "hidden",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, padding: "12px 14px", borderBottom: "1px solid rgba(17,20,24,0.08)" }}>
            <strong style={{ fontSize: 16 }}>{t("Avisos", "Notifications")}</strong>
            {noLeidas > 0 && (
              <button
                type="button"
                onClick={() => marcar.mutate(undefined)}
                style={{ background: "transparent", border: "none", color: K.teal, fontSize: 13, fontWeight: 700, cursor: "pointer", padding: "10px 4px", minHeight: 44 }}
              >
                {t("Marcar todas como leídas", "Mark all as read")}
              </button>
            )}
          </div>

          <div style={{ overflowY: "auto", flex: 1 }}>
            {isLoading && <p style={{ padding: 16, fontSize: 14, color: K.muted }}>{t("Cargando…", "Loading…")}</p>}
            {isError && !data && (
              <p style={{ padding: 16, fontSize: 14, color: K.muted }}>{t("No pudimos cargar tus avisos. Intenta de nuevo en un rato.", "We couldn't load your notifications.")}</p>
            )}
            {!isLoading && data && items.length === 0 && (
              <div style={{ padding: "28px 18px", textAlign: "center" }}>
                <Bell size={28} style={{ color: K.muted }} />
                <p style={{ margin: "8px 0 0", fontSize: 14, fontWeight: 600 }}>{t("Todo al día", "All caught up")}</p>
                <p style={{ margin: "4px 0 0", fontSize: 13, color: K.muted }}>
                  {t("Aquí te contamos cuando pase algo nuevo.", "We'll let you know here when something new happens.")}
                </p>
              </div>
            )}
            {items.map((n) => (
              <button
                key={n.id}
                type="button"
                className="notif-item"
                onClick={() => abrirAviso(n)}
                style={{
                  display: "flex", gap: 10, width: "100%", minHeight: 60, textAlign: "left", cursor: "pointer",
                  padding: "12px 14px", border: "none", borderBottom: "1px solid rgba(17,20,24,0.06)",
                  background: n.leida ? "#fff" : "#EEF7F2", color: K.ink,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{ flexShrink: 0, width: 8, height: 8, marginTop: 6, borderRadius: 999, background: n.leida ? "transparent" : "#E5484D" }}
                />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: n.leida ? 600 : 800, lineHeight: 1.3 }}>{n.titulo}</span>
                  {n.cuerpo && (
                    <span
                      style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", fontSize: 13, color: K.muted, marginTop: 2, lineHeight: 1.35 }}
                    >
                      {n.cuerpo}
                    </span>
                  )}
                  <span style={{ display: "block", fontSize: 12, color: K.muted, marginTop: 4 }}>{haceCuanto(n.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
