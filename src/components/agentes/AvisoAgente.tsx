// Aviso que se puede cerrar: le muestra al agente su siguiente paso en la escalera.
// Solo en páginas de llegada; nunca encima de un tutorial, la bienvenida o la propia escalera.
import { useEffect, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useT } from "@/lib/i18n";
import { copiaPaso, useEscalera } from "./EscaleraAgente";

const RUTAS = /^\/(real-estate|agentes)?\/?$/;
const CLAVE = "medellin-social.aviso-agente.cerrado";
const DIAS = 14;
const ESPERA_MS = 9000;

const cerradoHacePoco = () => {
  try { return Date.now() - Number(localStorage.getItem(CLAVE) || 0) < DIAS * 86_400_000; } catch { return true; }
};
/** Hay un tutorial o ventana abierta, o la escalera ya se está viendo. */
function estorba(): boolean {
  if (document.querySelector('[class*="z-[9998]"], [class*="z-[9999]"], [aria-modal="true"]')) return true;
  const r = document.querySelector(".esc")?.getBoundingClientRect();
  return !!r && r.top < window.innerHeight && r.bottom > 0;
}

export function AvisoAgente() {
  const ruta = useRouterState({ select: (s) => s.location.pathname });
  return RUTAS.test(ruta) ? <Aviso key={ruta} /> : null;
}

function Aviso() {
  const t = useT();
  const { listo, cuenta, escalera } = useEscalera();
  const [ver, setVer] = useState(false);
  const sig = listo ? escalera?.siguiente ?? null : null;

  useEffect(() => {
    if (!sig || cerradoHacePoco()) return;
    const inicio = Date.now();
    let visto = false;
    const id = window.setInterval(() => {
      if (!visto) {
        if (Date.now() - inicio < ESPERA_MS || estorba()) return;
        visto = true;
        setVer(true);
      } else if (estorba()) {
        // Llegó a la escalera (o se abrió una ventana): el aviso ya no hace falta en esta visita.
        window.clearInterval(id);
        setVer(false);
      }
    }, 700);
    return () => window.clearInterval(id);
  }, [sig]);

  const cerrar = () => {
    try { localStorage.setItem(CLAVE, String(Date.now())); } catch { /* sin almacenamiento */ }
    setVer(false);
  };
  useEffect(() => {
    if (!ver) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") cerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ver]);

  if (!ver || !sig || !escalera) return null;
  const c = copiaPaso(sig, t, escalera);
  const nuevo = sig === "agente";
  return (
    <aside className="avag" data-testid="aviso-agente" data-paso={sig} aria-labelledby="avag-titulo">
      <span className="avag-franja" aria-hidden="true" />
      <button type="button" className="avag-cerrar" onClick={cerrar} aria-label={t("Cerrar", "Close")}>×</button>
      <p id="avag-titulo" className="avag-titulo">{nuevo ? t("¿Eres agente inmobiliario?", "Are you a real estate agent?") : `${t("Tu siguiente paso:", "Your next step:")} ${c.nombre}`}</p>
      <p className="avag-texto">{c.gana} {nuevo ? t("El registro es gratis.", "Registration is free.") : sig === "barrio" || sig === "comuna" ? "" : c.precio + "."}</p>
      <div className="avag-acciones">
        <a className="avag-boton" href={escalera.pasos.find((p) => p.id === sig)!.href} onClick={cerrar}>{c.boton}</a>
        <a className="avag-enlace" href={cuenta && !nuevo ? "/agentes/mi-programa" : "/agentes/programa"} onClick={cerrar}>{t("Ver todos los pasos", "See all the steps")}</a>
      </div>
    </aside>
  );
}
