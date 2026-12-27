import { useState } from "react";
import { apiFetch, getToken } from "@/lib/apiClient";
import { API_BASE_URL } from "@/config/api";
import { K } from "@/design/tokens";
import { guardarReferido } from "@/lib/referido";

/**
 * Campo "¿Tienes código de referido?" para los formularios de pago. El código NO da
 * descuento (decisión 2026-11-28): solo atribuye la venta al afiliado para su comisión.
 *
 * Logueado → POST /afiliados/atribuir (manual:true, sin guarda de cuenta reciente).
 * Deslogueado → guarda en la cookie ms_ref; se atribuye al crear cuenta / loguear
 * (mismo mecanismo que el enlace medellinsocial.com/<codigo>, ver __root.tsx y src/lib/referido.ts).
 */
const MENSAJES: Record<string, string> = {
  ok: "✓ Código aplicado",
  ya_atribuido: "Ya tenías un código aplicado",
  auto_referido: "Ese es tu propio código",
  codigo_invalido: "Código no válido",
};

export function ReferralCodeField({ titulo = "¿Tienes un código de referido?" }: { titulo?: string }) {
  const [codigo, setCodigo] = useState("");
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const aplicar = async () => {
    const c = codigo.trim().toLowerCase();
    if (c.length < 3) return;
    setLoading(true);
    setStatus(null);
    if (!getToken()) {
      guardarReferido(c, { via: "codigo_manual", landing: window.location.pathname });
      setStatus({ ok: true, msg: "✓ Lo aplicaremos al crear tu cuenta" });
      setLoading(false);
      return;
    }
    try {
      const r = await apiFetch<{ attributed: boolean; reason: string }>(
        `${API_BASE_URL}/afiliados/atribuir`,
        { method: "POST", body: JSON.stringify({ codigo: c, manual: true, meta: { via: "codigo_manual", landing: window.location.pathname } }) },
      );
      setStatus({
        ok: r.attributed || r.reason === "ya_atribuido",
        msg: MENSAJES[r.reason] ?? (r.attributed ? "✓ Código aplicado" : "No se pudo aplicar"),
      });
    } catch {
      setStatus({ ok: false, msg: "No se pudo aplicar" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ margin: "4px 0" }}>
      <label style={{ display: "block", fontSize: ".75rem", fontWeight: 700, color: K.ink, marginBottom: 6, textTransform: "uppercase", letterSpacing: ".4px" }}>
        {titulo}
      </label>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input
          value={codigo}
          onChange={(e) => { setCodigo(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "")); setStatus(null); }}
          placeholder="código del afiliado (opcional)"
          maxLength={30}
          style={{ flex: "1 1 140px", minWidth: 0, padding: "10px 12px", border: `1px solid ${K.line}`, borderRadius: 8, fontSize: ".9rem", color: K.ink, background: "#fff", outline: "none", boxSizing: "border-box" }}
        />
        <button
          type="button" onClick={aplicar} disabled={loading || codigo.trim().length < 3}
          style={{ background: codigo.trim().length < 3 ? K.muted : K.teal, color: "#fff", border: "none", fontWeight: 700, padding: "10px 18px", borderRadius: 8, cursor: loading || codigo.trim().length < 3 ? "not-allowed" : "pointer", fontSize: ".9rem" }}
        >
          {loading ? "…" : "Aplicar"}
        </button>
      </div>
      {status && (
        <p style={{ fontSize: ".8rem", margin: "6px 0 0", color: status.ok ? K.teal : K.coral }}>{status.msg}</p>
      )}
    </div>
  );
}
