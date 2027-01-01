// «¿Está bien mi precio?» Compara con anuncios publicados, no con precios de cierre, y lo dice.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { API_BASE_URL } from "@/config/api";
import { usePriceFormat } from "@/hooks/usePriceFormat";
import { apiFetch } from "@/lib/apiClient";
import { useT } from "@/lib/i18n";
import "./resumen-cuenta.css";

type Zona = { precio: number; n: number; nivel: string | null; con_banda: boolean; p25: number | null; p50: number; p75: number | null };

export function PrecioZona({ id }: { id: string }) {
  const t = useT();
  const { formatPrice } = usePriceFormat();
  const [abierto, setAbierto] = useState(false);
  const q = useQuery<Zona | null>({ queryKey: ["precio-zona", id], queryFn: () => apiFetch(`${API_BASE_URL}/cuenta/precio-zona/${encodeURIComponent(id)}`), enabled: abierto, staleTime: 600_000 });
  const z = q.data;
  const banda = !!z && z.con_banda && z.p25 != null && z.p75 != null && z.p75 > z.p25;
  const dif = z ? Math.round((z.precio / z.p50 - 1) * 100) : 0;
  // La escala va un poco más allá de lo que se dibuja, para que el punto nunca quede fuera.
  const min = z ? Math.min(z.precio, z.p25 ?? z.p50) * 0.9 : 0;
  const max = z ? Math.max(z.precio, z.p75 ?? z.p50) * 1.1 : 1;
  const pos = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return (
    <details className="pf-precio" data-i18n-skip data-testid="precio-zona" onToggle={(e) => setAbierto(e.currentTarget.open)}>
      <summary>{t("¿Está bien mi precio?", "Is my price right?")}</summary>
      {q.isError ? <p>{t("No pudimos comparar ahora.", "We couldn't compare right now.")} <button type="button" className="pf-link" onClick={() => void q.refetch()}>{t("Reintentar", "Try again")}</button></p>
        : q.isLoading ? <p role="status">{t("Comparando…", "Comparing…")}</p>
        : !z ? <p>{t("Todavía no hay suficientes inmuebles parecidos en tu zona para comparar.", "There aren't enough similar homes in your area to compare yet.")}</p> : (
          <>
            <p className="pf-precio-titulo">{Math.abs(dif) <= 5 ? t("Tu precio es el típico de la zona", "Your price is typical for the area") : dif > 0 ? t(`Pides ${dif}% más que lo típico de la zona`, `You're asking ${dif}% above the area's typical price`) : t(`Pides ${-dif}% menos que lo típico de la zona`, `You're asking ${-dif}% below the area's typical price`)}</p>
            <div className="pf-regla" role="img" aria-label={t(`Tu precio ${formatPrice(z.precio)}, precio típico de la zona ${formatPrice(z.p50)}`, `Your price ${formatPrice(z.precio)}, area typical price ${formatPrice(z.p50)}`)}>
              {banda && <i style={{ left: pos(z.p25!), width: `calc(${pos(z.p75!)} - ${pos(z.p25!)})` }} />}
              <b style={{ left: pos(z.p50) }} /><em style={{ left: pos(z.precio) }} />
            </div>
            <dl>
              <div><dt>{t("Tu precio", "Your price")}</dt><dd>{formatPrice(z.precio)}</dd></div>
              <div><dt>{t("Precio típico de la zona", "Typical price in the area")}</dt><dd>{formatPrice(z.p50)}</dd></div>
              {banda && <div><dt>{t("Lo más común", "Most common")}</dt><dd>{formatPrice(z.p25)} {t("a", "to")} {formatPrice(z.p75)}</dd></div>}
            </dl>
            <p className="pf-fino">{t(`Comparado con ${z.n} anuncios parecidos. Son precios que otros piden, no a los que se cerró.`, `Compared with ${z.n} similar listings. These are asking prices, not closing prices.`)}</p>
          </>
        )}
    </details>
  );
}
