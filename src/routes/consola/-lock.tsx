// Candado de entrada (capa 2). Aunque la sesión esté viva, la consola no se abre
// sin contraseña + frase de acceso, verificadas en el servidor (POST /admin/unlock,
// 5 intentos/min, auditado). El desbloqueo vive en sessionStorage y caduca a los
// 20 min de inactividad — cerrar la pestaña también lo borra.
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Lock, KeyRound, ShieldCheck } from "@/lib/icons";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { K } from "@/design/tokens";

const KEY = "consola.unlock.until";
const TTL_MS = 20 * 60 * 1000;
const readUntil = (): number => {
  if (typeof window === "undefined") return 0;
  const v = sessionStorage.getItem(KEY);
  return v ? Number(v) : 0;
};

export function useConsolaUnlock() {
  // Inicia en 0 (bloqueado) para que SSR y el primer render del cliente coincidan;
  // el valor real de sessionStorage se hidrata en un efecto → sin hydration mismatch.
  const [until, setUntil] = useState<number>(0);
  useEffect(() => { setUntil(readUntil()); }, []);
  const unlocked = until > Date.now();

  const unlock = (ttlSeconds: number) => {
    const u = Date.now() + (ttlSeconds > 0 ? ttlSeconds * 1000 : TTL_MS);
    sessionStorage.setItem(KEY, String(u));
    setUntil(u);
  };
  const lock = () => {
    sessionStorage.removeItem(KEY);
    setUntil(0);
  };

  // Mientras está desbloqueado: la actividad del usuario extiende el plazo (throttle
  // 30s) y un intervalo re-bloquea cuando el plazo vence sin actividad.
  useEffect(() => {
    if (!unlocked) return;
    let last = 0;
    const bump = () => {
      const now = Date.now();
      if (now - last < 30_000) return;
      last = now;
      const u = now + TTL_MS;
      sessionStorage.setItem(KEY, String(u));
      setUntil(u);
    };
    const evs: (keyof WindowEventMap)[] = ["mousedown", "keydown", "touchstart"];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const iv = window.setInterval(() => {
      if (readUntil() <= Date.now()) setUntil(0);
    }, 15_000);
    return () => {
      evs.forEach((e) => window.removeEventListener(e, bump));
      window.clearInterval(iv);
    };
  }, [unlocked]);

  return { unlocked, unlock, lock };
}

function friendlyError(msg: string): string {
  if (/429|too many|demasiad/i.test(msg)) return "Demasiados intentos. Espera un minuto y vuelve a intentar.";
  if (/frase de acceso/i.test(msg)) return "Frase de acceso incorrecta.";
  if (/contrase/i.test(msg)) return "Contraseña incorrecta.";
  if (/sin contrase/i.test(msg)) return msg; // cuenta sin password: el mensaje ya trae el siguiente paso
  return "No se pudo desbloquear. Revisa tus datos e intenta de nuevo.";
}

export function ConsolaLock({ onUnlocked, adminEmail }: { onUnlocked: (ttlSeconds: number) => void; adminEmail?: string }) {
  const [password, setPassword] = useState("");
  const [passphrase, setPassphrase] = useState("");

  const cfg = useQuery({
    queryKey: ["admin", "unlock-config"],
    queryFn: () => apiFetch<{ password_required: boolean; passphrase_required: boolean; ttl_seconds: number }>(API_ENDPOINTS.adminUnlockConfig),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
  const loading = cfg.isLoading;
  const needsPw = cfg.data?.password_required ?? false;
  const needsPass = cfg.data?.passphrase_required ?? false;
  const noFactors = !loading && !needsPw && !needsPass;

  const m = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; ttl_seconds: number }>(API_ENDPOINTS.adminUnlock, {
        method: "POST",
        body: JSON.stringify({ password: password || undefined, passphrase: passphrase || undefined }),
      }),
    onSuccess: (r) => onUnlocked(r.ttl_seconds ?? 0),
  });

  const err = m.error ? friendlyError(String((m.error as Error).message)) : "";
  const canSubmit = !loading && !m.isPending && !(needsPw && !password) && !(needsPass && !passphrase);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    m.mutate();
  };

  return (
    <div className="flex min-h-[100dvh] items-center justify-center px-4 py-10" style={{ background: K.paper }}>
      <div className="w-full max-w-md">
        {/* Marca + sello de área restringida */}
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ background: K.tealDeep, color: "#fff" }}>
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.18em]" style={{ color: K.muted }}>Área restringida</div>
            <div className="text-xl font-bold leading-tight" style={{ color: K.ink, fontFamily: K.serif }}>Consola</div>
          </div>
        </div>

        <div className="rounded-2xl border p-6 shadow-sm" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <h1 className="text-base font-semibold" style={{ color: K.ink }}>Desbloquea la consola</h1>
          <p className="mt-1 text-xs leading-relaxed" style={{ color: K.muted }}>
            {adminEmail ? <>Sesión de <span style={{ color: K.ink }}>{adminEmail}</span>. </> : null}
            {noFactors
              ? "Confirma que eres tú para entrar. Define ADMIN_PANEL_PASSPHRASE para exigir un segundo factor."
              : <>Tu sesión no basta para entrar: confirma {needsPw ? "tu contraseña" : ""}{needsPw && needsPass ? " y " : ""}{needsPass ? "la frase de acceso" : ""}.</>}
          </p>

          <form onSubmit={submit} className="mt-5 space-y-3">
            {needsPw && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium" style={{ color: K.ink }}>Contraseña de admin</span>
                <input
                  type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border px-3 py-2.5 text-sm outline-none focus-visible:ring-2"
                  style={{ borderColor: K.line, color: K.ink }}
                  autoComplete="current-password"
                />
              </label>
            )}
            {needsPass && (
              <label className="block">
                <span className="mb-1 block text-xs font-medium" style={{ color: K.ink }}>Frase de acceso</span>
                <input
                  type="password" autoFocus={!needsPw} value={passphrase} onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="El secreto de tu organización, aparte de tu contraseña"
                  className="w-full rounded-lg border px-3 py-2.5 text-sm outline-none focus-visible:ring-2"
                  style={{ borderColor: K.line, color: K.ink }}
                  autoComplete="off"
                />
              </label>
            )}

            {err && (
              <p role="alert" className="rounded-lg px-3 py-2 text-xs font-medium" style={{ background: K.coralLight, color: K.coral }}>
                {err}
              </p>
            )}

            <button
              type="submit" disabled={!canSubmit}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold text-white transition disabled:opacity-50"
              style={{ background: K.tealDeep }}
            >
              <KeyRound className="h-4 w-4" /> {loading ? "Cargando…" : m.isPending ? "Verificando…" : "Entrar"}
            </button>
          </form>
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px]" style={{ color: K.muted }}>
          <ShieldCheck className="h-3.5 w-3.5" /> Cada intento queda registrado. La consola se re-bloquea sola tras 20 min sin actividad.
        </p>
      </div>
    </div>
  );
}
