import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K as TOKENS } from "@/design/tokens";

export const Route = createFileRoute("/afiliado_/panel")({
  component: PanelAfiliado,
  head: () => seo({ title: "Mi panel de Afiliado · Medellín Social", description: "Tu enlace de referido y tus referidos.", path: "/afiliado/panel" }),
});

const K = TOKENS;

type Referido = { nombre: string; estado: string; producto: string | null; fecha: string | null };
type Panel = {
  codigo: string;
  comision_pct: number;
  activo: boolean;
  total: number;
  pendientes: number;
  pagados: number;
  pagos?: number;
  referidos: Referido[];
};

function PanelAfiliado() {
  const [data, setData] = useState<Panel | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "no-afiliado" | "error">("cargando");
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    apiFetch<Panel>(`${API_BASE_URL}/afiliados/panel`)
      .then((d) => { setData(d); setEstado("ok"); })
      .catch((e: Error) => {
        setEstado(/404|no eres afiliado/i.test(e.message) ? "no-afiliado" : "error");
      });
  }, []);

  const refLink = data && typeof window !== "undefined" ? `${window.location.origin}/?ref=${data.codigo}` : "";

  const copiar = () => {
    navigator.clipboard?.writeText(refLink).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 2000); });
  };

  return (
    <ComunidadLayout>
      <div style={{ maxWidth: 920, margin: "0 auto", padding: "40px 22px 72px" }}>
        <h1 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "clamp(1.8rem,4vw,2.4rem)", color: K.ink, margin: "0 0 6px" }}>
          Mi panel de Afiliado
        </h1>
        <p style={{ color: K.muted, margin: "0 0 28px" }}>Comparte tu enlace. Cada registro a través de él queda atribuido a ti.</p>

        {estado === "cargando" && <p style={{ color: K.muted }}>Cargando…</p>}

        {estado === "no-afiliado" && (
          <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "28px 24px" }}>
            <p style={{ color: K.ink, margin: "0 0 16px" }}>Todavía no eres afiliado.</p>
            <a href="/afiliado" style={{ background: K.teal, color: "#fff", fontWeight: 700, padding: "12px 24px", borderRadius: 8, textDecoration: "none" }}>
              Aplicar como Afiliado →
            </a>
          </div>
        )}

        {estado === "error" && (
          <p style={{ color: K.coral }}>No pudimos cargar tu panel. Recarga la página o vuelve a iniciar sesión.</p>
        )}

        {estado === "ok" && data && (
          <>
            {/* Enlace de referido */}
            <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "18px 20px", marginBottom: 20 }}>
              <div style={{ fontSize: ".72rem", fontWeight: 700, color: K.muted, textTransform: "uppercase", letterSpacing: ".4px", marginBottom: 8 }}>
                Tu enlace de referido
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input
                  readOnly value={refLink} onFocus={(e) => e.currentTarget.select()}
                  style={{ flex: "1 1 240px", padding: "10px 12px", border: `1px solid ${K.line}`, borderRadius: 8, fontSize: ".86rem", color: K.ink, background: K.paper, outline: "none", boxSizing: "border-box" }}
                />
                <button type="button" onClick={copiar}
                  style={{ background: K.teal, color: "#fff", border: "none", fontWeight: 700, padding: "10px 18px", borderRadius: 8, cursor: "pointer", fontSize: ".86rem" }}>
                  {copiado ? "¡Copiado!" : "Copiar"}
                </button>
              </div>
              <div style={{ fontSize: ".8rem", color: K.muted, marginTop: 10 }}>
                Código: <strong style={{ color: K.ink }}>{data.codigo}</strong> · Comisión {data.comision_pct}%
                {!data.activo && <span style={{ color: K.coral }}> · cuenta inactiva</span>}
              </div>
            </div>

            {/* Conteos */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(140px,1fr))", gap: 12, marginBottom: 24 }}>
              {[
                { label: "Referidos", val: data.total, color: K.ink },
                { label: "Registrados", val: data.pendientes, color: K.muted },
                { label: "Ya pagando", val: data.pagados, color: K.teal },
                { label: "Pagos de tus referidos", val: data.pagos ?? data.pagados, color: K.teal },
              ].map((c) => (
                <div key={c.label} style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, padding: "18px 16px", textAlign: "center" }}>
                  <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "2rem", color: c.color }}>{c.val}</div>
                  <div style={{ fontSize: ".78rem", color: K.muted, fontWeight: 600 }}>{c.label}</div>
                </div>
              ))}
            </div>

            {/* Lista */}
            <h2 style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.2rem", color: K.ink, margin: "0 0 12px" }}>Tus referidos</h2>
            {data.referidos.length === 0 ? (
              <p style={{ color: K.muted }}>Aún nadie se ha registrado con tu enlace. Compártelo para empezar.</p>
            ) : (
              <div style={{ background: "#fff", border: `1px solid ${K.line}`, borderRadius: 12, overflow: "hidden" }}>
                {data.referidos.map((r, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 16px", borderTop: i ? `1px solid ${K.line}` : "none" }}>
                    <div>
                      <div style={{ fontWeight: 600, color: K.ink, fontSize: ".92rem" }}>{r.nombre}</div>
                      <div style={{ fontSize: ".76rem", color: K.muted }}>
                        {r.fecha ? new Date(r.fecha).toLocaleDateString("es-CO") : ""}
                        {r.producto ? ` · ${r.producto}` : ""}
                      </div>
                    </div>
                    <span style={{
                      fontSize: ".74rem", fontWeight: 700, padding: "4px 10px", borderRadius: 999,
                      background: r.estado === "pagado" ? "rgba(29,158,117,.12)" : K.paper,
                      color: r.estado === "pagado" ? K.teal : K.muted,
                      border: `1px solid ${r.estado === "pagado" ? "rgba(29,158,117,.3)" : K.line}`,
                    }}>
                      {r.estado === "pagado" ? "Pagando" : "Registrado"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </ComunidadLayout>
  );
}
