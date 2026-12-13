import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { formatMoney, type Currency } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { K } from "@/design/tokens";

/* Los DOS productos de zona para realtors, lado a lado y con su propia moneda.
 * Son productos distintos (no "uno con dos precios"):
 *  - Patrocinio exclusivo de zona: UN solo agente por barrio/comuna. Precio en COP
 *    (zona_sponsor_service). Se compra en el panel del realtor.
 *  - Agente Inmobiliario Preferido: pocos cupos por zona que rotan. Precio de la tabla
 *    realtor_preferido_precio (hoy USD). Se compra en /planes/featured-realtor.
 * Los precios vienen SOLO de GET /zonas/productos; sin dato → "Consúltanos". */

export type RangoPrecio = { desde: number; hasta: number; moneda: string } | null;
type Producto = {
  cupos_por_zona: { barrio: number; comuna: number };
  precio_mensual: { barrio: RangoPrecio; comuna: RangoPrecio };
  /** Zonas a la venta cuyo nivel aún no tiene precio confirmado (solo Preferido). */
  por_confirmar?: { barrio: boolean; comuna: boolean };
};
export type ZonaProductosOut = { patrocinio_exclusivo: Producto; realtor_preferido: Producto };

type T = (es: string, en: string) => string;

export const CONTACTO = "mailto:hola@medellin.social?subject=Precio%20de%20zona";

function money(n: number, moneda: string): string {
  return moneda === "COP" || moneda === "USD" ? formatMoney(n, moneda as Currency) : `$${Math.round(n)} ${moneda}`;
}

/** "$500 USD" o "$500 – $1.500 USD"; null si no hay dato (el que llama muestra "Consúltanos"). */
export function textoRango(r: RangoPrecio): string | null {
  if (!r || !(r.desde > 0)) return null;
  if (r.hasta > r.desde) {
    const hasta = money(r.hasta, r.moneda);
    return `${money(r.desde, r.moneda).replace(` ${r.moneda}`, "")} – ${hasta}`;
  }
  return money(r.desde, r.moneda);
}

/** Moneda del producto (la de sus rangos). null si no hay ningún precio. */
export function monedaProducto(p: Producto | undefined): string | null {
  const r = p?.precio_mensual.barrio ?? p?.precio_mensual.comuna;
  return r?.moneda ?? null;
}

export function etiquetaMoneda(moneda: string | null, t: T): string {
  if (moneda === "COP") return t("Precio en pesos colombianos (COP)", "Price in Colombian pesos (COP)");
  if (moneda === "USD") return t("Precio en dólares (USD)", "Price in US dollars (USD)");
  if (moneda) return t(`Precio en ${moneda}`, `Price in ${moneda}`);
  return t("Precio a consultar", "Price on request");
}

type Cta = { href: string; label: string };

export function ZonaProductos({ ctaExclusivo, ctaPreferido, titulo = true }: {
  ctaExclusivo?: Cta;
  ctaPreferido?: Cta;
  /** false = sin encabezado (cuando la página ya lo pone). */
  titulo?: boolean;
}) {
  const t = useT();
  const { data, isLoading } = useQuery({
    queryKey: ["zonas", "productos"],
    queryFn: () => apiFetch<ZonaProductosOut>(API_ENDPOINTS.zonasProductos, { skipAuth: true }),
    staleTime: 5 * 60_000,
  });

  return (
    <section data-testid="zona-productos" aria-labelledby={titulo ? "zona-productos-h" : undefined}>
      {titulo && (
        <div style={{ marginBottom: 20 }}>
          <h2 id="zona-productos-h" style={{ margin: "0 0 6px", fontFamily: K.serif, fontSize: "1.45rem", fontWeight: 600, color: K.ink }}>
            {t("Dos formas de tener tu zona", "Two ways to own your zone")}
          </h2>
          <p style={{ margin: 0, fontSize: 14.5, color: K.muted, lineHeight: 1.6 }}>
            {t(
              "Son dos productos distintos, cada uno con su precio y su moneda. Puedes tener uno, el otro o los dos.",
              "These are two different products, each with its own price and currency. You can have one, the other, or both.",
            )}
          </p>
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
        <Tarjeta
          testid="producto-exclusivo"
          nombre={t("Patrocinio exclusivo de zona", "Exclusive zone sponsorship")}
          diferencia={t(
            "Un solo agente por zona: eres el único patrocinador del barrio o la comuna y te llegan los propietarios que publican ahí.",
            "One agent per zone: you are the only sponsor of the neighborhood or commune, and owners who list there come to you.",
          )}
          cupos={t("1 cupo por zona", "1 spot per zone")}
          producto={data?.patrocinio_exclusivo}
          isLoading={isLoading}
          acento={K.teal}
          cta={ctaExclusivo}
          t={t}
        />
        <Tarjeta
          testid="producto-preferido"
          nombre={t("Agente Inmobiliario Preferido", "Preferred Realtor")}
          diferencia={t(
            "Compartes la zona con pocos agentes que rotan en orden fijo arriba de la página del barrio o la comuna.",
            "You share the zone with a few agents who rotate in a fixed order at the top of the neighborhood or commune page.",
          )}
          cupos={data
            ? t(`${data.realtor_preferido.cupos_por_zona.barrio} cupos por barrio · ${data.realtor_preferido.cupos_por_zona.comuna} por comuna`,
                `${data.realtor_preferido.cupos_por_zona.barrio} spots per neighborhood · ${data.realtor_preferido.cupos_por_zona.comuna} per commune`)
            : ""}
          producto={data?.realtor_preferido}
          isLoading={isLoading}
          acento={K.azul}
          cta={ctaPreferido}
          t={t}
        />
      </div>
    </section>
  );
}

function Tarjeta({ testid, nombre, diferencia, cupos, producto, isLoading, acento, cta, t }: {
  testid: string; nombre: string; diferencia: string; cupos: string;
  producto: Producto | undefined; isLoading: boolean; acento: string; cta?: Cta; t: T;
}) {
  const moneda = monedaProducto(producto);
  const filas: [string, RangoPrecio | undefined][] = [
    [t("Barrio", "Neighborhood"), producto?.precio_mensual.barrio],
    [t("Comuna", "Commune"), producto?.precio_mensual.comuna],
  ];
  return (
    <article data-testid={testid} style={{ background: "#fff", border: `1px solid ${K.line}`, borderTop: `3px solid ${acento}`, borderRadius: 6, padding: "20px 20px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
      <header>
        <h3 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.2rem", fontWeight: 600, color: K.ink }}>{nombre}</h3>
        <span data-testid={`${testid}-moneda`} style={{ display: "inline-block", marginTop: 6, padding: "3px 8px", borderRadius: 3, background: K.surface, color: K.ink, fontSize: 11.5, fontWeight: 700, letterSpacing: "0.02em" }}>
          {isLoading ? "…" : etiquetaMoneda(moneda, t)}
        </span>
      </header>
      <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.55 }}>{diferencia}</p>
      <dl style={{ margin: 0, display: "grid", gap: 6, fontSize: 14 }}>
        {filas.map(([label, r]) => {
          const txt = textoRango(r ?? null);
          return (
            <div key={label} style={{ display: "flex", justifyContent: "space-between", gap: 12, borderBottom: `1px solid ${K.line}`, paddingBottom: 6 }}>
              <dt style={{ color: K.muted }}>{label}</dt>
              <dd style={{ margin: 0, fontWeight: 600, color: K.ink, fontVariantNumeric: "tabular-nums", textAlign: "right" }}>
                {isLoading ? "…" : txt
                  ? <>{txt}<span style={{ fontWeight: 400, color: K.muted }}> {t("/mes", "/mo")}</span></>
                  : <a href={CONTACTO} style={{ color: acento }}>{t("Consúltanos", "Contact us")}</a>}
              </dd>
            </div>
          );
        })}
      </dl>
      {cupos && <p style={{ margin: 0, fontSize: 12.5, color: K.muted }}>{cupos} · {t("el precio depende de la demanda de la zona y está sujeto a disponibilidad", "price depends on the zone's demand and is subject to availability")}</p>}
      {producto?.por_confirmar && (producto.por_confirmar.barrio || producto.por_confirmar.comuna) && (
        <p data-testid={`${testid}-por-confirmar`} style={{ margin: 0, fontSize: 12.5, color: K.muted }}>
          {t("Algunas zonas aún no tienen precio confirmado:", "Some zones don't have a confirmed price yet:")}{" "}
          <a href={CONTACTO} style={{ color: acento }}>{t("Consúltanos", "Contact us")}</a>
        </p>
      )}
      {cta && (
        <a href={cta.href} className="pk-btn" style={{ marginTop: "auto", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 44, borderRadius: 6, background: acento, color: "#fff", fontWeight: 600, fontSize: 14, textDecoration: "none", padding: "0 16px" }}>
          {cta.label} <ArrowRight size={15} aria-hidden />
        </a>
      )}
    </article>
  );
}
