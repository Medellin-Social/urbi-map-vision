// Botones de compra para negocios, reutilizables en todo el sitio.
// Regla: un clic lleva al pago. El checkout de GHL ya pide nombre, correo, teléfono y
// nombre del negocio, así que aquí NO se pide nada antes: se manda el correo de la
// sesión y el negocio del usuario (si existen) para que el pago se aplique solo.
import { useEffect, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_BASE_URL } from "@/config/api";
import { authCredentials, authHeaders, getToken } from "@/lib/apiClient";
import { auth } from "@/lib/auth";
import { ghlCheckoutHref, PLAN_PRICES, type GhlPlan } from "@/config/ghl";
import { useT } from "@/lib/i18n";
import { K } from "@/design/tokens";

export type PlanNegocio = Extract<GhlPlan, "deal" | "business_pro">;

/** Página de detalle del plan: a donde va el botón si el plan aún no tiene checkout. */
const DETALLE: Record<PlanNegocio, string> = { deal: "/planes/deal", business_pro: "/negocios/unirse" };

type MiNegocio = { id: number; nombre: string; estado: string };

/**
 * Correo de la sesión y negocios del usuario. Se leen después de montar (no rompen la hidratación).
 * La lista se pide con fetch directo: una sesión vencida NO debe mandar al login a quien solo está
 * leyendo una página pública (apiFetch redirige en 401).
 */
export function useCheckoutParams() {
  const [email, setEmail] = useState<string | undefined>(undefined);
  const [logueado, setLogueado] = useState(false);
  useEffect(() => {
    const leer = () => { setEmail(auth.get()?.email || undefined); setLogueado(!!getToken()); };
    leer();
    window.addEventListener("medellin-social:user", leer);
    window.addEventListener("storage", leer);
    return () => { window.removeEventListener("medellin-social:user", leer); window.removeEventListener("storage", leer); };
  }, []);
  const q = useQuery<MiNegocio[]>({
    queryKey: ["mis-negocios", email ?? ""],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/business/mis-negocios`, { headers: authHeaders(), credentials: authCredentials });
      // Sesión vencida: se compra como visitante y el pago se aplica por el correo.
      if (res.status === 401 || res.status === 403) return [];
      if (!res.ok) throw new Error(String(res.status));
      const lista: unknown = await res.json();
      return Array.isArray(lista) ? (lista as MiNegocio[]) : [];
    },
    enabled: logueado,
    staleTime: 5 * 60_000,
    retry: false,
  });
  return {
    email,
    negocios: logueado ? q.data ?? [] : [],
    /** Con sesión y la lista sin llegar (o falló): al hacer clic se vuelve a pedir antes de ir al pago. */
    sinSaber: logueado && !q.isSuccess,
    cargar: () => q.refetch().then((r) => { if (r.isError || !r.data) throw r.error ?? new Error("sin lista"); return r.data; }),
  };
}

/** El menú abre debajo del botón: si queda fuera de la pantalla, se baja hasta él. */
const aLaVista = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });

/**
 * Enlace directo al pago de un plan de negocio (o a su página de detalle si no hay checkout).
 * El pago va al negocio correcto: `tiendaId` si se indica; si el usuario tiene UN negocio, ese;
 * si tiene varios, al hacer clic elige a cuál (nunca se adivina, ni mientras la lista carga).
 */
export function BuyLink({ plan, origen, style, children, testId, tiendaId }: {
  plan: PlanNegocio; origen: string; style?: CSSProperties; children: ReactNode; testId?: string; tiendaId?: number;
}) {
  const t = useT();
  const { email, negocios, sinSaber, cargar } = useCheckoutParams();
  const [abierto, setAbierto] = useState(false);
  const [lista, setLista] = useState<MiNegocio[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const mios = lista ?? negocios;
  const elegir = tiendaId == null && mios.length > 1;
  const unico = tiendaId ?? (mios.length === 1 ? mios[0].id : undefined);
  const destino = (tienda_id?: number) => ghlCheckoutHref(plan, { email, tienda_id, src: origen }) ?? DETALLE[plan];
  const esperar = tiendaId == null && sinSaber && lista == null;
  const alClic = elegir
    ? (ev: MouseEvent) => { ev.preventDefault(); setAbierto((v) => !v); }
    : esperar
      // Clic antes de que llegue la lista de negocios: se espera y recién entonces se va al pago
      // (o se pregunta a cuál, si hay varios).
      ? (ev: MouseEvent) => {
          ev.preventDefault();
          setFallo(false);
          // Si la lista vuelve a fallar no se cobra a ciegas: se avisa y se puede tocar otra vez.
          void cargar().then((ns) => {
            setLista(ns);
            if (ns.length > 1) setAbierto(true);
            else window.location.assign(destino(ns[0]?.id));
          }, () => setFallo(true));
        }
      : undefined;
  // Caso normal (sin negocio, o uno solo): un enlace simple, sin envoltorio que altere el diseño.
  if (!elegir) {
    return (
      <>
        {/* Sin saber el negocio, «abrir en otra pestaña» va al detalle del plan y no al pago. */}
        <a href={esperar ? DETALLE[plan] : destino(unico)} data-testid={testId ?? `buy-${plan}`} data-origen={origen} style={style} onClick={alClic}>{children}</a>
        {fallo && (
          <span role="alert" style={{ display: "block", marginTop: 8, fontSize: 13, fontWeight: 600 }}>
            {t("No pudimos cargar tus negocios. Toca el botón otra vez.", "We couldn't load your businesses. Tap the button again.")}
          </span>
        )}
      </>
    );
  }
  return (
    <span style={{ position: "relative", display: style?.display === "block" ? "block" : "inline-block" }}>
      {/* Sin elegir negocio, «abrir en otra pestaña» va al detalle del plan y no al pago. */}
      <a href={DETALLE[plan]} data-testid={testId ?? `buy-${plan}`} data-origen={origen} style={style}
        aria-haspopup="menu" aria-expanded={abierto} onClick={alClic}>{children}</a>
      {abierto && (
        <span role="menu" data-testid="buy-elegir-negocio" ref={aLaVista} style={{
          position: "absolute", zIndex: 30, left: 0, top: "calc(100% + 6px)", minWidth: 240, background: "#fff",
          border: `1px solid ${K.line}`, borderRadius: 10, boxShadow: "0 12px 30px rgba(0,0,0,.18)", padding: 8, textAlign: "left",
        }}>
          <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: K.muted, padding: "4px 8px 6px" }}>
            {t("¿Para cuál negocio?", "For which business?")}
          </span>
          {mios.map((n) => (
            <a key={n.id} role="menuitem" href={destino(n.id)} data-i18n-skip
              style={{ display: "block", padding: "9px 8px", borderRadius: 6, color: K.ink, fontWeight: 600, fontSize: 14, textDecoration: "none" }}>
              {n.nombre}{n.estado !== "activo" ? ` · ${t("en revisión", "under review")}` : ""}
            </a>
          ))}
        </span>
      )}
    </span>
  );
}

export const precioPlan = (plan: PlanNegocio) => PLAN_PRICES[plan]?.special ?? "";

/**
 * Aviso de venta para negocios.
 *   banda   → franja oscura a todo el ancho de su contenedor
 *   tarjeta → caja clara, para ir dentro de una sección
 *   linea   → una sola línea de texto con los dos enlaces
 */
export function BusinessCta({ variante = "banda", origen, zona, style }: {
  variante?: "banda" | "tarjeta" | "linea";
  /** Dónde está puesto: se manda como ?src= al checkout para saber qué ubicación vende. */
  origen: string;
  /** Nombre del barrio o comuna, si el aviso está en una página de zona. */
  zona?: string;
  style?: CSSProperties;
}) {
  const t = useT();
  const pDeal = precioPlan("deal");
  const pPro = precioPlan("business_pro");
  const mes = t("/mes", "/mo");

  if (variante === "linea") {
    const enlace: CSSProperties = { color: K.rojo, fontWeight: 700, textDecoration: "underline" };
    return (
      <p data-testid="business-cta" data-origen={origen} style={{ fontSize: 13.5, color: K.muted, margin: 0, ...style }}>
        {t("¿Tienes un negocio?", "Have a business?")}{" "}
        <BuyLink plan="deal" origen={origen} style={enlace}>{t(`Publica una oferta · ${pDeal}${mes}`, `Publish a deal · ${pDeal}${mes}`)}</BuyLink>
        {" · "}
        <BuyLink plan="business_pro" origen={origen} style={enlace}>{t(`Destaca tu negocio · ${pPro}${mes}`, `Feature your business · ${pPro}${mes}`)}</BuyLink>
      </p>
    );
  }

  const oscuro = variante === "banda";
  const btn: CSSProperties = {
    background: oscuro ? K.amarillo : K.rojo, color: oscuro ? K.ink : "#fff", border: "none", borderRadius: 999,
    padding: "12px 20px", fontWeight: 800, fontSize: 14, textDecoration: "none", whiteSpace: "nowrap", display: "inline-block",
  };
  const btn2: CSSProperties = {
    ...btn, background: "transparent", color: oscuro ? "#fff" : K.ink,
    boxShadow: `inset 0 0 0 1.5px ${oscuro ? "rgba(255,255,255,.7)" : K.ink}`,
  };
  const menor: CSSProperties = { color: oscuro ? "rgba(255,255,255,.85)" : K.muted, fontSize: 12.5, fontWeight: 600, textDecoration: "underline" };
  return (
    <aside data-testid="business-cta" data-origen={origen}
      aria-label={t("Para negocios locales", "For local businesses")}
      style={{
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 16,
        borderRadius: 16, padding: "18px 22px",
        background: oscuro ? K.ink : "#fff", color: oscuro ? "#fff" : K.ink,
        border: oscuro ? "none" : `1px solid ${K.line}`,
        ...style,
      }}>
      <div style={{ flex: "1 1 300px", minWidth: 0 }}>
        <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: "1.3px", textTransform: "uppercase", color: oscuro ? K.amarillo : K.rojo, marginBottom: 4 }}>
          {t("Para negocios locales", "For local businesses")}
        </div>
        <div style={{ fontFamily: K.serif, fontWeight: 900, fontSize: "1.2rem", lineHeight: 1.25, marginBottom: 4 }}>
          {zona
            ? t(`Pon tu negocio frente a quienes viven en ${zona}`, `Put your business in front of the people who live in ${zona}`)
            : t("Pon tu negocio frente a tus vecinos", "Put your business in front of your neighbors")}
        </div>
        <div style={{ fontSize: 13.5, lineHeight: 1.5, color: oscuro ? "rgba(255,255,255,.9)" : K.muted }}>
          {t("Publica una oferta especial o destaca tu negocio en la página de tu barrio. Pago seguro con tarjeta, sin llamadas previas.",
             "Publish a special offer or feature your business on your neighborhood page. Secure card payment, no call needed first.")}
        </div>
      </div>
      <div style={{ display: "grid", gap: 8, justifyItems: "start" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <BuyLink plan="deal" origen={origen} style={btn}>{t(`Publicar una oferta · ${pDeal}${mes}`, `Publish a deal · ${pDeal}${mes}`)} →</BuyLink>
          <BuyLink plan="business_pro" origen={origen} style={btn2}>{t(`Destacar mi negocio · ${pPro}${mes}`, `Feature my business · ${pPro}${mes}`)}</BuyLink>
        </div>
        <a href="/negocios/crear" style={menor}>{t("O agrega tu negocio gratis", "Or add your business for free")}</a>
      </div>
    </aside>
  );
}
