// Selector de perfil: solo aparece si la cuenta es más de una cosa. Cada opción abre un espacio aparte.
import { useEffect, useState } from "react";
import { auth, type UrbiUser } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { useCuentaResumen } from "@/hooks/useCuentaResumen";
import { personasDe, RUTA_PERSONA, type Persona } from "@/lib/personas";
import { Building2, Home, MapPin, Store, User, Users } from "@/lib/icons";
import "./persona-switcher.css";

const ICONO: Record<Persona, typeof User> = {
  agente: Building2, embajador: MapPin, afiliado: Users, negocio: Store, propietario: Home, miembro: User,
};

export function usePersonaLabel() {
  const t = useT();
  return (p: Persona) => ({
    agente: t("Agente", "Agent"),
    embajador: t("Embajador", "Ambassador"),
    afiliado: t("Afiliado", "Affiliate"),
    negocio: t("Negocio", "Business"),
    propietario: t("Propietario", "Property owner"),
    miembro: t("Personal", "Personal"),
  })[p];
}

/** Usuario de la sesión, leído después de montar (el servidor no la conoce). */
export function useSesion(): UrbiUser | null {
  const [user, setUser] = useState<UrbiUser | null>(null);
  useEffect(() => {
    const sync = () => setUser(auth.get());
    sync();
    window.addEventListener("medellin-social:user", sync);
    return () => window.removeEventListener("medellin-social:user", sync);
  }, []);
  return user;
}

export function PersonaSwitcher({ actual }: { actual: Persona }) {
  const t = useT();
  const label = usePersonaLabel();
  const user = useSesion();
  const { data } = useCuentaResumen(user?.email);
  const personas = data ? personasDe(data) : [];
  if (personas.length < 2) return null;
  return (
    <nav className="ps" aria-label={t("Tus perfiles", "Your profiles")} data-testid="persona-switcher" data-i18n-skip>
      {personas.map((p) => {
        const Icono = ICONO[p];
        return (
          <a key={p} href={RUTA_PERSONA[p]} aria-current={p === actual ? "page" : undefined}>
            <Icono aria-hidden="true" />{label(p)}
          </a>
        );
      })}
    </nav>
  );
}
