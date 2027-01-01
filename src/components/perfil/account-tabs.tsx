// Tabs compartidas Cuenta + Favoritos. Viven aquí (no en el route /perfil) para
// que el dashboard de realtor las reuse sin arrastrar el side-effect de
// createFileRoute("/perfil"). /perfil (suscriptores) y realtor/dashboard (agentes)
// las importan. Los átomos SectionTitle/Field/titleCaseEs se exportan porque las
// demás tabs de /perfil siguen usándolos.
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { Building2, Camera, Heart, Star, Trash2 } from "@/lib/icons";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { auth, type UrbiUser } from "@/lib/auth";
import { logout } from "@/hooks/useAuth";
import { useT } from "@/lib/i18n";
import { useFavoritos, useToggleFavorito } from "@/hooks/useUser";
import { useFavoritosListings, useFavoritosListingsFull } from "@/hooks/useFavoritosListings";
import { formatCOP } from "@/lib/format";

/* ---------------- Cuenta ---------------- */

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function CuentaTab({ user }: { user: UrbiUser }) {
  const t = useT();
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [avatar, setAvatar] = useState<string | undefined>(user.avatar);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [emailNote, setEmailNote] = useState(false);
  const [reset, setReset] = useState<"idle" | "sending" | "sent">("idle");
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const initials = name.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  const onPickFile = (file: File) => {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = () => setAvatar(String(reader.result));
    reader.readAsDataURL(file);
  };

  // Persiste de verdad en el backend (antes solo tocaba localStorage → "✓ Guardado"
  // mentía). El avatar sigue siendo local al dispositivo (ver nota debajo).
  const save = async () => {
    setErr("");
    const nm = name.trim();
    const em = email.trim().toLowerCase();
    if (!nm) return setErr(t("El nombre no puede estar vacío.", "Name can't be empty."));
    if (!EMAIL_RE.test(em)) return setErr(t("Correo inválido.", "Invalid email."));
    setSaving(true);
    try {
      const res = await apiFetch<{ ok: boolean; email_verificacion_enviada?: boolean }>(
        API_ENDPOINTS.authPerfil,
        { method: "PATCH", body: JSON.stringify({ nombre: nm, email: em }) },
      );
      auth.patch({ name: nm, email: em, avatar });
      setEmailNote(!!res?.email_verificacion_enviada);
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("No se pudo guardar. Intenta de nuevo.", "Couldn't save. Please try again."));
    } finally {
      setSaving(false);
    }
  };

  // Cambio de contraseña = flujo seguro por correo (el mismo /forgot-password).
  // No hay endpoint de cambio-logueado y falsear uno inline sería otra mentira.
  const sendPasswordReset = async () => {
    setReset("sending");
    try {
      await apiFetch(API_ENDPOINTS.forgotPassword, {
        method: "POST",
        body: JSON.stringify({ email: user.email }),
        skipAuth: true,
      });
    } catch { /* forgot-password responde 200 aunque el correo no exista; da igual */ }
    setReset("sent");
  };

  return (
    <div className="space-y-6">
      <SectionTitle title="Cuenta" hint="Foto, nombre, correo y contraseña." />

      <div className="flex flex-col items-start gap-5 sm:flex-row sm:items-center">
        <div className="relative">
          <div className="grid h-24 w-24 place-items-center overflow-hidden rounded-full bg-gradient-to-br from-[#0F8A4F] to-[#0A5C36] text-2xl font-bold text-[#E7F4EC] ring-2 ring-[#0F8A4F]/40">
            {avatar ? <img src={avatar} alt="avatar" className="h-full w-full object-cover" /> : initials || "U"}
          </div>
          <button
            onClick={() => fileRef.current?.click()}
            className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border border-border bg-surface text-primary transition hover:bg-primary hover:text-primary-foreground"
            title="Cambiar foto"
          >
            <Camera className="h-4 w-4" />
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && onPickFile(e.target.files[0])}
          />
        </div>

        <div className="text-xs text-muted-foreground">
          PNG o JPG. La imagen se guarda solo en tu dispositivo.
          {avatar && (
            <button
              onClick={() => setAvatar(undefined)}
              className="ml-3 inline-flex items-center gap-1 text-danger hover:underline"
            >
              <Trash2 className="h-3 w-3" /> Quitar
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Correo">
          <input className={inputCls} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
      </div>

      {err && (
        <div className="rounded-md border border-[#CE1126]/40 bg-[#FCE8EA] px-3 py-2 text-xs text-[#8B2A10]">
          {err}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={save}
          disabled={saving}
          className="rounded-md bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:opacity-90 glow-cyan disabled:opacity-60"
        >
          {saving ? "Guardando…" : "Guardar cambios"}
        </button>
        {saved && (
          <motion.span initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="text-xs text-success">
            ✓ Guardado
          </motion.span>
        )}
      </div>

      {emailNote && (
        <div className="rounded-md border border-[#0F8A4F]/40 bg-[#E7F4EC] px-3 py-2 text-xs text-[#0A5C36]">
          {t(
            `Cambiaste tu correo. Te enviamos un enlace a ${email.trim().toLowerCase()} para confirmarlo. Tu sesión actual sigue activa.`,
            `You changed your email. We sent a confirmation link to ${email.trim().toLowerCase()}. Your current session stays active.`,
          )}
        </div>
      )}

      {/* Contraseña — flujo seguro por correo, no un campo que miente */}
      <div className="rounded-xl border border-[#E5E0D5] bg-[#FDFBF7] p-4">
        <div className="text-sm font-semibold text-[#111418]">{t("Contraseña", "Password")}</div>
        {reset === "sent" ? (
          <p className="mt-1 text-xs text-[#5B5F5C]">
            {t(
              `Te enviamos un enlace a ${user.email} para cambiar tu contraseña. Es válido por 1 hora.`,
              `We sent a link to ${user.email} to change your password. It's valid for 1 hour.`,
            )}
          </p>
        ) : (
          <>
            <p className="mt-1 text-xs text-[#5B5F5C]">
              {t("Por seguridad, la contraseña se cambia con un enlace que te enviamos a tu correo.", "For security, your password is changed through a link we email you.")}
            </p>
            <button
              onClick={sendPasswordReset}
              disabled={reset === "sending"}
              className="mt-3 rounded-md border border-[#0F8A4F] px-4 py-1.5 text-xs font-semibold text-[#0A5C36] transition hover:bg-[#E7F4EC] disabled:opacity-60"
            >
              {reset === "sending" ? t("Enviando…", "Sending…") : t("Enviar enlace para cambiar contraseña", "Send link to change password")}
            </button>
          </>
        )}
      </div>

      <div className="flex justify-end">
        <button
          onClick={() => {
            if (confirm("¿Cerrar sesión?")) {
              logout();
              navigate({ to: "/login" });
            }
          }}
          className="text-xs text-muted-foreground hover:text-danger"
        >
          Cerrar sesión
        </button>
      </div>
    </div>
  );
}

/* ---------------- Favoritos ---------------- */

const TIPO_LABEL: Record<string, string> = { arriendo: "Arriendo", venta: "Venta" };

export function FavoritosTab({ user: _user }: { user: UrbiUser }) {
  const { data: inmuebles = [], isLoading: loadingInm, isError: errorInm } = useFavoritosListingsFull();
  const { toggle } = useFavoritosListings();
  const { data: barrios = [], isLoading: loadingBar } = useFavoritos();
  const { remove } = useToggleFavorito();

  return (
    <div className="space-y-8">
      {/* ── Inmuebles guardados (el corazón ❤ del mapa/drawer) ── */}
      <div className="space-y-4">
        <SectionTitle title="Inmuebles guardados" hint="Las propiedades que marcaste con ❤ en el mapa." />
        {loadingInm ? (
          <div className="py-8 text-center text-sm text-muted-foreground">Cargando inmuebles…</div>
        ) : errorInm ? (
          <div className="rounded-xl border border-danger/40 bg-danger/10 p-4 text-sm text-danger">Error al cargar. Verifica tu conexión.</div>
        ) : inmuebles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#E5E0D5] p-8 text-center text-sm text-[#6E726E]">
            Aún no guardas inmuebles. Toca el <span className="text-[#CE1126]">❤</span> en una propiedad del mapa para guardarla aquí.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {inmuebles.map((f) => (
              <div key={f.url} className="group overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-[#111418]/5">
                <div className="relative h-36 overflow-hidden bg-[#E7F4EC]">
                  {f.foto ? (
                    <img src={f.foto} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="grid h-full w-full place-items-center text-[#0F8A4F]/40"><Building2 className="h-8 w-8" /></div>
                  )}
                  {f.tipo_operacion && (
                    <span className="absolute left-2 top-2 rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
                      style={{ background: f.tipo_operacion === "arriendo" ? "#E7F4EC" : "#FCE8EA", color: f.tipo_operacion === "arriendo" ? "#0F8A4F" : "#CE1126" }}>
                      {TIPO_LABEL[f.tipo_operacion] ?? f.tipo_operacion}
                    </span>
                  )}
                  <button
                    onClick={() => toggle(f.url)}
                    title="Quitar de guardados"
                    className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-full bg-white/95 shadow-sm transition hover:scale-110"
                  >
                    <Heart className="h-[18px] w-[18px]" style={{ color: "#CE1126" }} fill="#CE1126" />
                  </button>
                </div>
                <div className="p-3.5">
                  <div className="font-display text-lg font-bold text-[#111418]">
                    {f.precio_cop != null ? formatCOP(f.precio_cop) : "Precio no disponible"}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#5B5F5C]">
                    {[f.habitaciones != null && `${f.habitaciones} hab`, f.banos != null && `${Math.round(f.banos)} baños`, f.area_m2 != null && `${Math.round(f.area_m2)} m²`].filter(Boolean).join(" · ") || "Sin datos"}
                  </div>
                  {(f.barrio_nombre || f.municipio) && (
                    <div className="mt-1 truncate text-[11px] text-[#6E726E]">
                      {[f.barrio_nombre && titleCaseEs(f.barrio_nombre), f.municipio && titleCaseEs(f.municipio)].filter(Boolean).join(", ")}
                    </div>
                  )}
                  <a href={`/map?listing=${f.listing_id}`}
                    className="mt-3 block rounded-lg border border-[#E5E0D5] py-2 text-center text-[11px] font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]">
                    Ver en el mapa →
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── Barrios guardados (⭐) ── */}
      {(loadingBar || barrios.length > 0) && (
        <div className="space-y-4">
          <SectionTitle title="Barrios guardados" hint="Zonas que marcaste con ⭐ con tu configuración exacta." />
          <div className="grid gap-3.5 sm:grid-cols-2">
            {barrios.map((f) => (
              <div key={f.id} className="overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white transition hover:-translate-y-0.5 hover:shadow-lg hover:shadow-[#111418]/5">
                <div className="p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] uppercase tracking-widest text-[#6E726E]">{f.municipio ?? "Barrio"}</div>
                      <div className="mt-0.5 truncate font-display text-lg font-semibold text-[#111418]">{f.nombre ?? `Barrio ${f.barrio_id}`}</div>
                      {f.comuna && <div className="text-[11px] text-[#5B5F5C]">{f.comuna}</div>}
                    </div>
                    <button onClick={() => remove.mutate(f.barrio_id)} disabled={remove.isPending} title="Quitar de favoritos"
                      className="shrink-0 text-[#CE1126] transition hover:scale-110 disabled:opacity-50">
                      <Star className="h-[18px] w-[18px] fill-current" />
                    </button>
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-[#F3F0E8] px-3 py-2">
                    <span className="text-[11px] font-medium text-[#5B5F5C]">Yield bruto</span>
                    <span className="font-display text-sm font-bold text-[#0F8A4F]">{f.yield_bruto != null ? `${f.yield_bruto.toFixed(1)}%` : "Sin dato"}</span>
                  </div>
                </div>
                <Link to="/map" className="block border-t border-[#E5E0D5] px-4 py-2.5 text-center text-[11px] font-semibold text-[#0F8A4F] transition hover:bg-[#E7F4EC]">
                  Ver en el mapa →
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Átomos compartidos ---------------- */

// Barrio names come ALL CAPS ("EL CHOCHO"); sentence-case for display.
export function titleCaseEs(s: string): string {
  return s.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase());
}

const inputCls =
  "w-full rounded-md border border-[#E5E0D5] bg-[#FAF8F3] px-3 py-2 text-sm text-[#111418] outline-none transition placeholder:text-[#5B5F5C]/60 focus:border-[#0F8A4F] focus:ring-2 focus:ring-[#E7F4EC]";

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-widest text-[#5B5F5C]">{label}</div>
      {children}
    </label>
  );
}

export function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div>
      <h2 className="font-display text-xl font-semibold">{title}</h2>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
