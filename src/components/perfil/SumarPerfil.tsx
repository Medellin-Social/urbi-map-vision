// En la pantalla personal: qué más puede ser esta cuenta. Solo lo que aún no es, y en qué va su solicitud.
import { useT } from "@/lib/i18n";
import { personasDe, type Persona } from "@/lib/personas";
import type { ResumenData } from "./ResumenCuenta";
import "./resumen-cuenta.css";

export function SumarPerfil({ data }: { data: ResumenData }) {
  const t = useT();
  const ya = personasDe(data);
  const revision = (p?: { estado: string } | null) => p?.estado === "en_revision";
  const opciones: { id: Persona; texto: string; href: string; espera?: boolean }[] = [
    { id: "propietario", texto: t("Tengo un inmueble para vender o arrendar", "I have a property to sell or rent out"), href: "/para/propietarios" },
    { id: "negocio", texto: t("Tengo un negocio", "I own a business"), href: "/para/negocios" },
    { id: "agente", texto: t("Soy agente inmobiliario", "I'm a real estate agent"), href: "/para/agentes" },
    { id: "embajador", texto: t("Quiero representar a mi barrio", "I want to represent my neighborhood"), href: "/para/embajadores", espera: revision(data.embajador) },
    { id: "afiliado", texto: t("Quiero ganar por recomendar", "I want to earn by referring"), href: "/para/afiliados", espera: revision(data.afiliado) },
  ];
  const faltan = opciones.filter((o) => !ya.includes(o.id));
  if (!faltan.length) return null;
  return (
    <section className="rc" style={{ marginTop: 36, gap: 0 }} aria-labelledby="sumar-perfil" data-testid="sumar-perfil" data-i18n-skip>
      <h2 id="sumar-perfil" className="rc-h2">{t("¿Qué más haces?", "What else do you do?")}</h2>
      <p className="rc-nota">{t("Mira qué puedes hacer en cada caso y cuánto cuesta.", "See what you can do in each case and what it costs.")}</p>
      <ul>
        {faltan.map((o) => (
          <li key={o.id} style={{ borderTop: "1px solid #E5E0D5" }}>
            {o.espera ? (
              <p style={{ padding: "14px 0", fontSize: 15, color: "#5B5F5C" }}>{o.texto}. <strong>{t("Tu solicitud está en revisión.", "Your application is under review.")}</strong></p>
            ) : (
              <a href={o.href} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "14px 0", fontSize: 15, fontWeight: 600, color: "#0A5C36", textDecoration: "none" }}>
                {o.texto}<span aria-hidden="true">→</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
