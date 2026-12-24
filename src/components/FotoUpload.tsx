import { useRef, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { K } from "@/design/tokens";

const MAX_MB = 10;
const TIPOS = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/**
 * Foto para un formulario público (evento, negocio): se elige del computador o del celular,
 * se sube al elegirla y el formulario recibe la URL ya guardada. Quien ya tiene la imagen en
 * internet puede seguir pegando el enlace. `endpoint` responde `{ foto_url }`.
 */
export function FotoUpload({
  endpoint, value, onChange, label, labelStyle, inputStyle,
}: {
  endpoint: string;
  value: string;
  onChange: (url: string) => void;
  label: string;
  labelStyle: React.CSSProperties;
  inputStyle: React.CSSProperties;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const [fotoRota, setFotoRota] = useState(false);

  async function elegir(ev: React.ChangeEvent<HTMLInputElement>) {
    const archivo = ev.target.files?.[0];
    ev.target.value = ""; // permite elegir de nuevo la misma foto
    if (!archivo) return;
    setError("");
    if (!TIPOS.includes(archivo.type)) { setError("Sube una imagen JPG, PNG, WEBP o GIF."); return; }
    if (archivo.size > MAX_MB * 1024 * 1024) { setError(`La foto pesa más de ${MAX_MB} MB. Elige una más liviana.`); return; }
    setSubiendo(true);
    try {
      const fd = new FormData();
      fd.append("foto", archivo);
      const r = await apiFetch<{ foto_url: string }>(endpoint, { method: "POST", body: fd });
      setFotoRota(false);
      onChange(r.foto_url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos subir la foto. Inténtalo de nuevo.");
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <div>
      <label style={labelStyle}>{label}</label>
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={subiendo}
          data-testid="foto-subir"
          style={{
            background: K.ink, color: "#fff", border: "none", borderRadius: 8, padding: "11px 18px", minHeight: 46,
            fontWeight: 700, fontSize: ".9rem", fontFamily: "inherit",
            cursor: subiendo ? "wait" : "pointer", opacity: subiendo ? 0.7 : 1,
          }}
        >
          {subiendo ? "Subiendo…" : value ? "Cambiar foto" : "Subir foto"}
        </button>
        {value && !subiendo && (
          <button
            type="button"
            onClick={() => { onChange(""); setError(""); }}
            style={{ background: "none", border: "none", color: K.muted, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: ".85rem" }}
          >
            Quitar
          </button>
        )}
        <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={elegir} hidden data-testid="foto-input" />
      </div>
      <input
        type="url"
        value={value}
        onChange={(e) => { setFotoRota(false); onChange(e.target.value); }}
        placeholder="o pega un enlace https://…"
        aria-label="Enlace de la foto"
        style={{ ...inputStyle, marginTop: 10 }}
      />
      {error && <p role="alert" style={{ color: K.coral, fontSize: ".8rem", margin: "6px 0 0" }}>{error}</p>}
      {value && !fotoRota && (
        <img
          src={value}
          alt="Vista previa de la foto"
          style={{ marginTop: 10, maxHeight: 160, maxWidth: "100%", objectFit: "cover", borderRadius: 10, border: `1px solid ${K.line}` }}
          onError={() => setFotoRota(true)}
        />
      )}
    </div>
  );
}
