// Pantalla del negocio: sus negocios, si ya son públicos, qué plan tienen y cuánta gente los toca.
import type { UrbiUser } from "@/lib/auth";
import { useLang, useT } from "@/lib/i18n";
import { Store } from "@/lib/icons";
import { BuyLink } from "@/components/ventas/ProductCta";
import { useCuentaResumen } from "@/hooks/useCuentaResumen";
import { Fila, useFecha } from "./ResumenCuenta";
import "./resumen-cuenta.css";

export function NegocioPanel({ user }: { user: UrbiUser }) {
  const t = useT();
  const fecha = useFecha();
  const { lang } = useLang();
  const num = (n: number) => n.toLocaleString(lang === "en" ? "en-US" : "es-CO");
  const { data } = useCuentaResumen(user.email);
  const negocios = data?.negocios ?? [];
  const apariciones = negocios.reduce((s, n) => s + n.impresiones_30d, 0);
  const clics = negocios.reduce((s, n) => s + n.clics_30d, 0);

  return (
    <div className="rc" data-testid="negocio-panel">
      <section aria-labelledby="ng-result">
        <h2 id="ng-result" className="rc-h2">{t("Tus últimos 30 días", "Your last 30 days")}</h2>
        {apariciones + clics > 0 ? (
          <dl className="rc-cifras">
            <div><dt>{t("veces que apareciste", "times you appeared")}</dt><dd>{num(apariciones)}</dd></div>
            <div><dt>{t("clics en WhatsApp, teléfono, mapa o web", "clicks on WhatsApp, phone, map or website")}</dt><dd>{num(clics)}</dd></div>
          </dl>
        ) : (
          <p className="rc-nota">{t("Todavía no hay actividad. Aquí verás cuántas personas ven tu negocio y te contactan.", "No activity yet. You'll see here how many people view your business and contact you.")}</p>
        )}
      </section>

      <section aria-labelledby="ng-lista">
        <h2 id="ng-lista" className="rc-h2">{negocios.length === 1 ? t("Tu negocio", "Your business") : t("Tus negocios", "Your businesses")}</h2>
        <ul className="rc-lista">
          {negocios.map((n) => {
            const pro = n.planes.some((p) => p.tipo === "featured");
            const planes = n.planes.map((p) => `${p.tipo === "featured" ? "Business Pro" : p.tipo === "hotspot" ? "Hot Spot" : p.cantidad > 1 ? t(`${p.cantidad} cupos de Deal`, `${p.cantidad} Deal slots`) : t("Cupo de Deal", "Deal slot")}${p.fecha_fin ? ` ${t("hasta el", "until")} ${fecha(p.fecha_fin)}` : ""}`).join(", ");
            return (
              <Fila key={n.id} Icono={Store} titulo={n.nombre} tono={n.activo ? "activo" : "espera"}
                estado={[!n.activo && t("En revisión por el equipo", "Under review by the team"), planes || (n.activo && t("Publicado gratis en el directorio", "Listed free in the directory"))].filter(Boolean).join(". ")}
                accion={n.activo && !pro && <BuyLink plan="business_pro" origen="perfil-negocio" tiendaId={n.id}>{t("Destacar mi negocio", "Feature my business")}</BuyLink>}>
                <p>{!n.activo ? t("Se mostrará en el directorio cuando el equipo lo apruebe.", "It will show in the directory once the team approves it.")
                  : pro ? t("Lleva el distintivo de destacado y sale en los servicios destacados.", "Carries the featured badge and appears in featured services.")
                  : t("Los vecinos lo encuentran en el directorio.", "Neighbors find it in the directory.")}</p>
                {n.impresiones_30d + n.clics_30d > 0 && <p><strong>{num(n.impresiones_30d)}</strong> {t("apariciones y", "appearances and")} <strong>{num(n.clics_30d)}</strong> {t("clics en 30 días", "clicks in 30 days")}</p>}
              </Fila>
            );
          })}
        </ul>
        <a className="rc-btn rc-btn-2" href="/negocios/crear" style={{ marginTop: 20 }}>{t("Registrar otro negocio", "Register another business")}</a>
      </section>
    </div>
  );
}
