import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K as TOKENS } from "@/design/tokens";

export const Route = createFileRoute("/embajador_/panel")({
  component: PanelEmbajador,
  head: () => seo({ title: "Mi panel de Embajador · Medellín Social", description: "Tu barrio, tu enlace y tus comisiones.", path: "/embajador/panel" }),
});

const K = TOKENS;

type Directo = { nombre: string; estado: string; producto: string | null; fecha: string | null };
type Override = { producto: string | null; ref: string | null; fecha: string | null };
type Requisito = { requisito: string; label: string; estado: string };
type Assessment = {
  roles: string[];
  roles_label: string[];
  qualification_score: number | null;
  banda: { rating: string; label: string; action: string };
  clearance_status: string;
  lifecycle_stage: string;
  mandatory: { total: number; aceptados: number; pct: number; lista: Requisito[] };
  nota: string | null;
} | null;
type Panel = {
  codigo: string;
  barrio_id: number | null;
  barrio_nombre: string | null;
  comision_pct: number;
  activo: boolean;
  directos: { total: number; pendientes: number; pagados: number; pagos?: number; lista: Directo[] };
  override: { total: number; lista: Override[] };
  assessment?: Assessment;
};

function PanelEmbajador() {
  const [data, setData] = useState<Panel | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "no-embajador" | "error">("cargando");
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    apiFetch<Panel>(`${API_BASE_URL}/embajadores/panel`)
      .then((d) => { setData(d); setEstado("ok"); })
      .catch((e: Error) => setEstado(/404|no eres embajador/i.test(e.message) ? "no-embajador" : "error"));
  }, []);

  const refLink = data && typeof window !== "undefined" ? `${window.location.origin}/?ref=${data.codigo}` : "";
  const copiar = () => navigator.clipboard?.writeText(refLink).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); });

  return (
    <ComunidadLayout>
      <div style={{ maxWidth: 920, margin: "0 auto", padding: "40px 22px 72px" }}>
        <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "clamp(1.8rem,4vw,2.4rem)", color: K.ink, margin: "0 0 6px" }}>
          Mi panel de Embajador
        </h1>
        {estado === "ok" && data?.barrio_nombre && (
          <p style={{ color: K.muted, margin: "0 0 24px" }}>
            Embajador de <strong style={{ color: K.ink }}>{data.barrio_nombre}</strong>
          </p>
        )}

        {estado === "cargando" && <p style={{ color: K.muted }}>Cargando…</p>}
        {estado === "no-embajador" && (
          <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "28px 24px" }}>
            <p style={{ color: K.ink, margin: "0 0 16px" }}>Todavía no eres embajador.</p>
            <a href="/embajador" style={{ background: K.teal, color: "#fff", fontWeight: 700, padding: "12px 24px", borderRadius: 8, textDecoration: "none" }}>
              Aplicar como Embajador →
            </a>
          </div>
        )}
        {estado === "error" && <p style={{ color: K.coral }}>No pudimos cargar tu panel. Recarga o vuelve a iniciar sesión.</p>}

        {estado === "ok" && data && (
          <>
            {/* Enlace */}
            <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "18px 20px", marginBottom: 20 }}>
              <div style={{ fontSize: ".72rem", fontWeight: 700, color: K.muted, textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 8 }}>
                Tu enlace de embajador
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input readOnly value={refLink} onFocus={(e) => e.currentTarget.select()}
                  style={{ flex: "1 1 240px", padding: "10px 12px", border: `1px solid ${K.line}`, borderRadius: 8, fontSize: ".86rem", color: K.ink, background: K.paper, outline: "none", boxSizing: "border-box" }} />
                <button type="button" onClick={copiar}
                  style={{ background: K.teal, color: "#fff", border: "none", fontWeight: 700, padding: "10px 18px", borderRadius: 8, cursor: "pointer", fontSize: ".86rem" }}>
                  {copiado ? "¡Copiado!" : "Copiar"}
                </button>
              </div>
              <div style={{ fontSize: ".8rem", color: K.muted, marginTop: 10 }}>
                Código: <strong style={{ color: K.ink }}>{data.codigo}</strong> · Comisión {data.comision_pct}%
                {!data.activo && <span style={{ color: K.coral }}> · inactivo</span>}
              </div>
            </div>

            {/* Conteos */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12, marginBottom: 24 }}>
              {[
                { label: "Referidos directos", val: data.directos.total, color: K.ink },
                { label: "Ya pagando", val: data.directos.pagados, color: K.teal },
                { label: "Pagos de tus referidos", val: data.directos.pagos ?? data.directos.pagados, color: K.teal },
                { label: "Ventas en tu barrio", val: data.override.total, color: K.tealDeep },
              ].map((c) => (
                <div key={c.label} style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "18px 16px", textAlign: "center" }}>
                  <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "2rem", color: c.color }}>{c.val}</div>
                  <div style={{ fontSize: ".78rem", color: K.muted, fontWeight: 600 }}>{c.label}</div>
                </div>
              ))}
            </div>

            {/* Directos */}
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.2rem", color: K.ink, margin: "0 0 12px" }}>Tus referidos directos</h2>
            {data.directos.lista.length === 0 ? (
              <p style={{ color: K.muted, marginBottom: 28 }}>Aún nadie se ha registrado con tu enlace.</p>
            ) : (
              <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, overflow: "hidden", marginBottom: 28 }}>
                {data.directos.lista.map((r, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 16px", borderTop: i ? `1px solid ${K.line}` : "none" }}>
                    <div>
                      <div style={{ fontWeight: 600, color: K.ink, fontSize: ".92rem" }}>{r.nombre}</div>
                      <div style={{ fontSize: ".76rem", color: K.muted }}>
                        {r.fecha ? new Date(r.fecha).toLocaleDateString("es-CO") : ""}{r.producto ? ` · ${r.producto}` : ""}
                      </div>
                    </div>
                    <span style={{ fontSize: ".74rem", fontWeight: 700, padding: "4px 10px", borderRadius: 999,
                      background: r.estado === "pagado" ? "rgba(29,158,117,.12)" : K.paper,
                      color: r.estado === "pagado" ? K.teal : K.muted,
                      border: `1px solid ${r.estado === "pagado" ? "rgba(29,158,117,.3)" : K.line}` }}>
                      {r.estado === "pagado" ? "Pagando" : "Registrado"}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* Override territorial */}
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.2rem", color: K.ink, margin: "0 0 4px" }}>Residual de tu barrio</h2>
            <p style={{ fontSize: ".82rem", color: K.muted, margin: "0 0 12px" }}>
              Cada venta cerrada en tu barrio te paga residual, la hayas traído tú o no.
            </p>
            {data.override.lista.length === 0 ? (
              <p style={{ color: K.muted }}>Aún no hay ventas en tu barrio.</p>
            ) : (
              <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, overflow: "hidden" }}>
                {data.override.lista.map((r, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 16px", borderTop: i ? `1px solid ${K.line}` : "none" }}>
                    <div style={{ fontWeight: 600, color: K.ink, fontSize: ".92rem" }}>{r.producto}</div>
                    <div style={{ fontSize: ".76rem", color: K.muted }}>{r.fecha ? new Date(r.fecha).toLocaleDateString("es-CO") : ""}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Assurance / Calificación (modelo del doc Ambassador Assurance) */}
            {data.assessment && (
              <>
                <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.2rem", color: K.ink, margin: "28px 0 4px" }}>Tu calificación</h2>
                <p style={{ fontSize: ".82rem", color: K.muted, margin: "0 0 12px" }}>
                  Programa de aseguramiento de embajadores. Hoy en modo prueba: tu cuenta se activa automáticamente; la evaluación formal (APQ, puntaje y clearance) llega después.
                </p>
                <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "16px 18px" }}>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginBottom: 14 }}>
                    <div><div style={{ fontSize: ".72rem", color: K.muted, fontWeight: 700, textTransform: "uppercase" }}>Rol</div><div style={{ color: K.ink, fontWeight: 600 }}>{data.assessment.roles_label.join(", ") || "—"}</div></div>
                    <div><div style={{ fontSize: ".72rem", color: K.muted, fontWeight: 700, textTransform: "uppercase" }}>Puntaje</div><div style={{ color: K.ink, fontWeight: 600 }}>{data.assessment.qualification_score == null ? "Pendiente" : `${data.assessment.qualification_score} · ${data.assessment.banda.label}`}</div></div>
                    <div><div style={{ fontSize: ".72rem", color: K.muted, fontWeight: 700, textTransform: "uppercase" }}>Clearance</div>
                      <span style={{ fontSize: ".78rem", fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: data.assessment.clearance_status === "cleared" ? "rgba(29,158,117,.12)" : K.paper, color: data.assessment.clearance_status === "cleared" ? K.teal : K.muted, border: `1px solid ${data.assessment.clearance_status === "cleared" ? "rgba(29,158,117,.3)" : K.line}` }}>
                        {data.assessment.clearance_status === "cleared" ? "Autorizado (auto · prueba)" : data.assessment.clearance_status}
                      </span>
                    </div>
                  </div>
                  <div style={{ fontSize: ".78rem", color: K.muted, fontWeight: 700, textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 8 }}>
                    Requisitos obligatorios ({data.assessment.mandatory.aceptados}/{data.assessment.mandatory.total})
                  </div>
                  {data.assessment.mandatory.lista.map((r) => (
                    <div key={r.requisito} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "7px 0", borderTop: `1px solid ${K.line}` }}>
                      <span style={{ fontSize: ".86rem", color: K.ink }}>{r.label}</span>
                      <span style={{ fontSize: ".72rem", fontWeight: 700, color: r.estado === "accepted" ? K.teal : K.muted }}>
                        {r.estado === "accepted" ? "✓ aceptado" : r.estado === "not_submitted" ? "pendiente" : r.estado}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </ComunidadLayout>
  );
}
