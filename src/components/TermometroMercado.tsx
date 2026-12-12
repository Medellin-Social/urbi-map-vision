// Temperatura del mercado — SOLO realtor (el backend nullea mercado_real al resto).
// Un termómetro frío → caliente en vez de una etiqueta suelta: el realtor ve de un
// vistazo hacia dónde se inclina la negociación y qué decirle a su cliente.
// Dato: meses de inventario = avisos en venta del municipio / ventas reales (SNR) por mes.
//   < 3 meses → caliente (mercado de vendedor) · 3–6 → tibio · > 6 → frío (de comprador).

type Clasif = "vendedor" | "balanceado" | "comprador";

const ESTADOS: Record<Clasif, {
  icon: string; nombre: string; color: string; bg: string; resumen: string; dueno: string; comprador: string;
}> = {
  vendedor: {
    icon: "🔥", nombre: "Caliente", color: "#C2410C", bg: "#FFF1E8",
    resumen: "Se vende rápido: hay más compradores que oferta.",
    dueno: "Sostén el precio de salida; no hace falta rebajar.",
    comprador: "Que decida rápido y ofrezca cerca del precio pedido.",
  },
  balanceado: {
    icon: "🌤️", nombre: "Tibio", color: "#8A6A00", bg: "#FFF8E1",
    resumen: "Ritmo normal: oferta y compradores parejos.",
    dueno: "Con un precio en línea con la zona, se vende en tiempo normal.",
    comprador: "Hay algo de margen para negociar, sin exagerar.",
  },
  comprador: {
    icon: "❄️", nombre: "Frío", color: "#1D5FA8", bg: "#EAF2FB",
    resumen: "Hay más oferta que compradores: se vende lento.",
    dueno: "Precio competitivo desde el inicio o tardará en venderse.",
    comprador: "Tiene margen para negociar el precio.",
  },
};

const ESCALA_MESES = 12; // el termómetro va de 0 a 12+ meses de inventario

export function TermometroMercado({
  clasificacion, mesesInventario, varAnualPct, anioDato, zona, tiempoVentaBarrio, barrio,
}: {
  clasificacion: string | null | undefined;
  mesesInventario?: number | null;
  varAnualPct?: number | null;
  anioDato?: number | null;
  zona?: string | null;              // municipio del dato
  tiempoVentaBarrio?: string | null; // liquidez del barrio, si existe
  barrio?: string | null;
}) {
  const e = ESTADOS[clasificacion as Clasif];
  if (!e) return null;
  // Menos meses de inventario = más caliente → más a la derecha.
  const pct = mesesInventario != null
    ? Math.max(4, Math.min(96, (1 - Math.min(mesesInventario, ESCALA_MESES) / ESCALA_MESES) * 100))
    : clasificacion === "vendedor" ? 85 : clasificacion === "balanceado" ? 62 : 25;

  return (
    <div className="rounded-2xl p-3.5 space-y-3" style={{ background: e.bg, border: `0.5px solid ${e.color}33` }}>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[15px] font-bold" style={{ color: e.color }}>
          <span data-i18n-skip="true" aria-hidden>{e.icon}</span><span>{e.nombre}</span>
        </span>
        {varAnualPct != null && (
          <span className="text-[11px] tabular-nums" style={{ color: "#5B5F5C" }}>
            <span>Precios </span>{varAnualPct > 0 ? "+" : ""}{varAnualPct}%<span> en </span>{anioDato ?? ""}
          </span>
        )}
      </div>

      {/* Termómetro frío → caliente con la posición actual */}
      <div>
        <div className="relative h-2.5 rounded-full"
          style={{ background: "linear-gradient(90deg,#9CC3EC 0%,#F5D67A 50%,#F2A06B 75%,#E0603A 100%)" }}>
          <div className="absolute h-[18px] w-[18px] rounded-full border-[3px] border-white"
            style={{ top: -4, left: `calc(${pct}% - 9px)`, background: e.color, boxShadow: "0 1px 4px rgba(0,0,0,0.3)" }} />
        </div>
        <div className="mt-1 flex justify-between text-[10px] font-medium" style={{ color: "#6E726E" }}>
          <span>Frío</span><span>Tibio</span><span>Caliente</span>
        </div>
      </div>

      <p className="text-[12.5px] font-medium leading-snug" style={{ color: "#111418" }}>{e.resumen}</p>

      <div className="space-y-1.5 text-[12px] leading-snug" style={{ color: "#2B2F2C" }}>
        <div className="flex gap-2"><span className="shrink-0 font-semibold" style={{ color: e.color }}>Al dueño:</span><span>{e.dueno}</span></div>
        <div className="flex gap-2"><span className="shrink-0 font-semibold" style={{ color: e.color }}>Al comprador:</span><span>{e.comprador}</span></div>
      </div>

      {(mesesInventario != null || tiempoVentaBarrio) && (
        <div className="space-y-0.5 border-t pt-2 text-[11px]" style={{ color: "#5B5F5C", borderColor: `${e.color}22` }}>
          {mesesInventario != null && (
            <div>
              <span>Al ritmo actual, lo publicado en </span>{zona ?? "la ciudad"}<span> se vendería en </span>
              <strong className="tabular-nums">~{mesesInventario}</strong><span> meses.</span>
            </div>
          )}
          {tiempoVentaBarrio && (
            <div><span>En </span>{barrio ?? "este barrio"}<span>, un inmueble tarda </span><strong>{tiempoVentaBarrio}</strong><span> en venderse.</span></div>
          )}
        </div>
      )}
      <p className="text-[10px]" style={{ color: "#8A8E8A" }}>
        Ventas reales registradas (SNR) frente a avisos publicados, a nivel municipio.
      </p>
    </div>
  );
}
