// Pantalla del propietario: qué puede hacer con cada inmueble, qué tiene destacado y cómo le va.
import { ComoFunciona } from "@/components/ComoFunciona";
import type { UrbiUser } from "@/lib/auth";
import { useT } from "@/lib/i18n";
import { useCuentaResumen } from "@/hooks/useCuentaResumen";
import { PropiedadesPanel } from "./PropiedadesPanel";
import { FilasDestacados, Resultados } from "./ResumenCuenta";
import "./resumen-cuenta.css";

export function PropietarioPanel({ user }: { user: UrbiUser }) {
  const t = useT();
  const { data } = useCuentaResumen(user.email);
  const propio = data?.propietario;
  return (
    <>
      <ComoFunciona video="propietario" />
      {/* Los que lleva como agente se manejan en su panel de agente, no aquí. */}
      <PropiedadesPanel nivel="h2" sinAgente={data?.agente?.id} />
      {propio && propio.inmuebles.total > 0 && (
        <div className="rc" style={{ marginTop: 36 }}>
          {propio.destacados.length > 0 && (
            <section aria-labelledby="pp-dest">
              <h2 id="pp-dest" className="rc-h2">{t("Tus destacados", "Your featured listings")}</h2>
              <ul className="rc-lista"><FilasDestacados destacados={propio.destacados} /></ul>
            </section>
          )}
          <Resultados inmuebles={propio.inmuebles} />
        </div>
      )}
    </>
  );
}
