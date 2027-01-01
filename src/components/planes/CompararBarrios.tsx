// Comparador público de barrios (/para/vivienda). El de /comparador es solo para agentes.
import { useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { API_ENDPOINTS } from "@/config/api";
import { ComunaBarrioSelect } from "@/components/ComunaBarrioSelect";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { apiFetch } from "@/lib/apiClient";
import { formatPerArea } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { titleCase } from "@/lib/zonas";
import { SectionTitle } from "./PlanKit";

type Estimado = { n: number; nivel: "barrio" | "comuna" | null; p25: number | null; p50: number | null; p75: number | null };
type Ficha = { nombre?: string; mercado?: { precio_m2_cop: number | null } | null };
type Operacion = "arriendo" | "venta";

export function CompararBarrios() {
  const t = useT();
  const { formatPrice, formatPricePerArea, toDisplay, currency, lang, unit } = usePriceFormat();
  // En Medellín se cotiza por m²: en inglés va primero, con los pies cuadrados al lado.
  const porArea = (cop: number) => {
    const m2 = formatPerArea(toDisplay(cop), currency, "m2", lang);
    return unit === "m2" ? m2 : `${m2} (${formatPricePerArea(cop)})`;
  };
  const [ids, setIds] = useState<(number | null)[]>([null, null]);
  const [op, setOp] = useState<Operacion>("arriendo");
  const [hab, setHab] = useState(2);
  const poner = (i: number, id: number | null) => setIds((v) => v.map((x, k) => (k === i ? id : x)));

  const fichas = useQueries({ queries: ids.map((id, i) => ({
    queryKey: ["comparar-ficha", i, id], enabled: id !== null, staleTime: 300_000,
    queryFn: () => apiFetch<Ficha>(API_ENDPOINTS.barrio(id!), { skipAuth: true }),
  })) });
  const precios = useQueries({ queries: ids.map((id, i) => ({
    queryKey: ["comparar-precio", i, id, op, hab], enabled: id !== null, staleTime: 300_000,
    queryFn: () => apiFetch<Estimado>(API_ENDPOINTS.barrioEstimador(id!, `tipo_operacion=${op}&habitaciones=${hab}`), { skipAuth: true }),
  })) });

  const columna = (i: number) => {
    const p = precios[i], f = fichas[i], e = p.data;
    if (p.isLoading || f.isLoading) return <p role="status">{t("Buscando precios…", "Looking up prices…")}</p>;
    if (p.isError) return <p role="alert">{t("No pudimos cargar este barrio. Intenta de nuevo.", "We couldn't load this neighborhood. Try again.")}</p>;
    const m2 = f.data?.mercado?.precio_m2_cop;
    return (
      <>
        {f.data?.nombre && <h3 translate="no">{titleCase(f.data.nombre)}</h3>}
        {e?.p50 ? (
          <>
            <p className="cb-precio"><strong>{formatPrice(e.p50)}</strong> {op === "arriendo" ? t("al mes", "per month") : ""}</p>
            <p>{t(`La mitad pide entre ${formatPrice(e.p25)} y ${formatPrice(e.p75)}.`, `Half ask between ${formatPrice(e.p25)} and ${formatPrice(e.p75)}.`)}</p>
            <p>{e.nivel === "comuna"
              ? t(`${e.n} anuncios de toda la comuna: en el barrio hay muy pocos.`, `${e.n} listings from the whole comuna: the neighborhood has too few.`)
              : t(`${e.n} anuncios en el barrio.`, `${e.n} listings in the neighborhood.`)}</p>
          </>
        ) : <p>{t("Hay muy pocos anuncios así para dar un precio.", "There are too few listings like this to show a price.")}</p>}
        {m2 ? <p>{t("En venta, por área:", "For sale, by area:")} <b>{porArea(m2)}</b></p> : null}
      </>
    );
  };

  return (
    <section className="pp-bloque" id="comparar" data-testid="comparar-barrios">
      <SectionTitle>{t("Compara dos barrios", "Compare two neighborhoods")}</SectionTitle>
      <p className="pp-texto">{t("Elige dos barrios y mira cuánto piden por una vivienda parecida.", "Pick two neighborhoods and see what a similar home is asking.")}</p>
      <div className="cb-filtros">
        <label>{t("Quiero", "I want to")}
          <select value={op} onChange={(e) => setOp(e.target.value as Operacion)}>
            <option value="arriendo">{t("Arrendar", "Rent")}</option>
            <option value="venta">{t("Comprar", "Buy")}</option>
          </select>
        </label>
        <label>{t("Habitaciones", "Bedrooms")}
          <select value={hab} onChange={(e) => setHab(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
      </div>
      <div className="cb-lados">
        {ids.map((id, i) => (
          <div key={i} role="group" aria-label={t(`Barrio ${i + 1}`, `Neighborhood ${i + 1}`)}>
            <ComunaBarrioSelect value={id} onChange={(x) => poner(i, x)} labelStyle={{}} inputStyle={{}} />
            <div className="cb-dato" aria-live="polite">{id !== null && columna(i)}</div>
          </div>
        ))}
      </div>
      <p className="cb-nota">{t("Son precios publicados, no precios de venta final.", "These are asking prices, not final sale prices.")}</p>
    </section>
  );
}
