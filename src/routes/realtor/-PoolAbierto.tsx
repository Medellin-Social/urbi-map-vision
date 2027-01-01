import { Enlace } from "@/components/Enlace";
// Detalle de un inmueble de propietario que pidió realtor (pool).
// Regla: api/services/pool_abierto.py. Les aparece a todos los realtors de la zona; el que
// quiera contacta al propietario y, si le da permiso, lo marca como suyo. Queda UNO solo.
import { llamarA, whatsappDe } from "@/lib/whatsapp";
import { useT } from "@/lib/i18n";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Bath, Bed, Car, Check, CheckCircle, MapPin, MapPinned, Maximize2, Phone, Users, XCircle } from "@/lib/icons";
import { FichaInmueble, filasDeclaradas } from "@/components/FichaInmueble";
import { useQuedarmeAbierto, useResponderAbierto, useSoltarAbierto } from "@/hooks/useRealtorDashboard";
import type { ItemAbierto, PermisoAbierto } from "@/lib/realtorApi";
import { formatCOP } from "@/lib/format";
import { C } from "./_kit";
import { Pill, Steps, TONE, type Tone } from "./-ui";

const PASOS = ["Contactar", "Permiso", "Es tuyo"];

const TIPO_EN: Record<ItemAbierto["tipo_inmueble"], string> = { apartamento: "apartment", casa: "house", local: "shop", oficina: "office", lote: "lot", finca: "farm" };
/** "apartamento en venta" / "apartment for sale". */
export function tituloInmueble(t: (es: string, en: string) => string, d: Pick<ItemAbierto, "tipo_inmueble" | "operacion">): string {
  return t(`${d.tipo_inmueble} en ${d.operacion}`, `${TIPO_EN[d.tipo_inmueble]} for ${d.operacion === "venta" ? "sale" : "rent"}`);
}

export function etapaAbierto(d: ItemAbierto): { step: number; tone: Tone; txt: string } {
  switch (d.mi_estado) {
    case "mio": return d.listing_estado === "pausado" ? { step: 2, tone: "neutral", txt: "Pausado por el dueño" } : { step: 2, tone: "brand", txt: "Es tuyo" };
    case "contactando": return { step: 1, tone: "warn", txt: "Falta el permiso" };
    case "tomado": return { step: 0, tone: "neutral", txt: "Lo lleva otro agente inmobiliario" };
    case "descartado": return { step: 0, tone: "neutral", txt: "No me interesa" };
    default: return { step: 0, tone: "brand", txt: "Busca agente inmobiliario" };
  }
}

const PUNTOS: { k: keyof PermisoAbierto; txt: string }[] = [
  { k: "permiso_propietario", txt: "Hablé con el propietario y me dio permiso para llevar su inmueble" },
  { k: "datos_correctos", txt: "Revisé con el propietario el precio, las fotos y los datos" },
];

const btn = "inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-5 text-[14px] font-bold transition hover:opacity-90 disabled:opacity-50";

export function PoolAbiertoDetail({ item: d, onBack, onEditar, onVendido, documentos }: {
  item: ItemAbierto; onBack: () => void; onEditar: () => void; onVendido: () => void;
  /** Checklist de documentos; solo cuando el inmueble ya es suyo. */
  documentos: React.ReactNode;
}) {
  const t = useT();
  const responder = useResponderAbierto();
  const quedarme = useQuedarmeAbierto();
  const soltar = useSoltarAbierto();
  const [ok, setOk] = useState<PermisoAbierto>({ permiso_propietario: false, datos_correctos: false });
  const [confirmaSoltar, setConfirmaSoltar] = useState(false);
  const et = etapaAbierto(d);
  // Celular: el detalle reemplaza a la lista → arranca desde su título, no a media ficha.
  const raiz = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!raiz.current || !window.matchMedia("(max-width: 1023px)").matches) return;
    const top = raiz.current.getBoundingClientRect().top - 72; // 72 = barra superior + aire
    // Según la página hace scroll body o la ventana; al otro no le pasa nada.
    for (const s of [window, document.body]) s.scrollBy({ top, behavior: "instant" });
  }, []);
  const mio = d.mi_estado === "mio";
  const contactando = d.mi_estado === "contactando";
  const decidir = d.mi_estado === null || d.mi_estado === "descartado";
  const decir = (interesa: boolean) => responder.mutate({ id: d.id, interesa }, { onSuccess: () => { if (!interesa) onBack(); } });

  return (
    <article ref={raiz} className="overflow-hidden rounded-2xl" style={{ background: C.card, border: `1px solid ${C.line}` }} data-testid="pool-detalle">
      <header className="px-5 py-4" style={{ borderBottom: `1px solid ${C.line}` }}>
        <div className="flex items-start gap-3">
          <button onClick={onBack} aria-label="Volver a la lista" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl lg:hidden" style={{ border: `1px solid ${C.line}`, color: C.sub }}>
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            <h2 className="text-[17px] font-bold leading-snug" style={{ color: C.ink }}>{d.titulo || "Inmueble de tu zona"}</h2>
            <p className="mt-0.5 flex items-center gap-1 text-[13px]" style={{ color: C.sub }}>
              <MapPin className="h-3.5 w-3.5 shrink-0" />{[d.barrio, d.municipio].filter(Boolean).join(", ")}
            </p>
          </div>
          <span className="hidden shrink-0 sm:block"><Pill tone={et.tone} dot>{et.txt}</Pill></span>
        </div>
        <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <span className="text-[24px] font-bold tabular-nums tracking-tight" style={{ color: C.ink }}>
            {formatCOP(d.precio ?? 0)}{d.operacion === "arriendo" && <span className="text-[14px] font-medium">/mes</span>}
          </span>
          {d.comision_pct != null && (
            <span className="text-[13.5px] font-semibold" style={{ color: TONE.brand.fg }}>
              {t(`${d.comision_pct}% de comisión ${d.operacion === "venta" ? "del precio" : "del canon"}, si lo cierras`, `${d.comision_pct}% commission on the ${d.operacion === "venta" ? "price" : "rent"} if you close it`)}
            </span>
          )}
        </div>
      </header>

      {/* Ya decidió (contactando / suyo / lo lleva otro): su siguiente paso va arriba. */}
      {!decidir && (
      <div className="space-y-4 px-5 py-4" style={{ background: C.soft, borderBottom: `1px solid ${C.line}` }}>
        {(contactando || mio) && <Steps steps={PASOS} current={mio ? PASOS.length : et.step} />}

        {contactando && (
          <fieldset>
            <legend className="text-[15px] font-bold" style={{ color: C.ink }}>Pídele permiso al propietario</legend>
            <p className="mt-0.5 max-w-[60ch] text-[13px] leading-relaxed" style={{ color: C.sub }}>
              Se lo queda el primero que tenga su permiso. Le avisaremos por correo que tú eres su agente inmobiliario.
            </p>
            {d.telefono && (
              <>
                {/* Número VISIBLE: desde desktop/tablet no se puede click-to-call → hay que verlo. */}
                <div className="mt-2 text-[12px] font-semibold uppercase tracking-wide" style={{ color: C.muted }}>{d.nombre_contacto || "Propietario"}</div>
                <a href={llamarA(d.telefono) ?? undefined} className="inline-flex select-text items-center gap-1.5 text-[16px] font-bold tabular-nums hover:underline" style={{ color: TONE.brand.fg }}>
                  <Phone className="h-4 w-4 shrink-0" />{d.telefono}
                </a>
                <Enlace href={llamarA(d.telefono)} className={`${btn} mt-2 w-full sm:w-auto`} style={{ background: C.card, color: TONE.brand.fg, border: `1px solid ${TONE.brand.line}` }} data-testid="pool-llamar">
                  <Phone className="h-4 w-4 shrink-0" /> Llamar
                </Enlace>
              </>
            )}
            <div className="mt-3 grid gap-1">
              {PUNTOS.map((p) => (
                <label key={p.k} className="flex min-h-[44px] cursor-pointer items-center gap-3 text-[13.5px]" style={{ color: C.ink }}>
                  <input type="checkbox" checked={ok[p.k]} onChange={(e) => setOk({ ...ok, [p.k]: e.target.checked })} className="h-5 w-5 shrink-0" style={{ accentColor: C.brand }} />
                  {p.txt}
                </label>
              ))}
            </div>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button onClick={() => quedarme.mutate({ id: d.id, puntos: ok })} disabled={quedarme.isPending || !PUNTOS.every((p) => ok[p.k])}
                className={`${btn} text-white`} style={{ background: C.brand }} data-testid="pool-quedarme">
                <Check className="h-4 w-4" /> {quedarme.isPending ? "Guardando…" : "Ya tengo permiso, es mío"}
              </button>
              <button onClick={() => decir(false)} disabled={responder.isPending} className={btn} style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>
                No se dio
              </button>
            </div>
          </fieldset>
        )}

        {mio && (
          <>
            <p className="flex items-start gap-2 text-[13.5px] leading-relaxed" style={{ color: C.ink }}>
              <CheckCircle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: C.brand }} />
              {d.listing_estado === "pausado"
                ? "El inmueble es tuyo. El propietario lo pausó por ahora."
                : "El inmueble es tuyo y ya está en el mapa. Solo sales tú, y las visitas te llegan a ti."}
            </p>
            {d.telefono && (
              <div className="flex flex-col gap-2">
                {/* Número VISIBLE (desktop/tablet no pueden click-to-call). */}
                <a href={llamarA(d.telefono) ?? undefined} className="inline-flex select-text items-center gap-1.5 text-[16px] font-bold tabular-nums hover:underline" style={{ color: TONE.brand.fg }}>
                  <Phone className="h-4 w-4 shrink-0" />{d.telefono} <span className="text-[12px] font-normal" style={{ color: C.muted }}>· {d.nombre_contacto || "propietario"}</span>
                </a>
                <div className="flex flex-col gap-2 sm:flex-row">
                <Enlace href={llamarA(d.telefono)} className={btn} style={{ background: C.card, color: TONE.brand.fg, border: `1px solid ${TONE.brand.line}` }} data-testid="pool-mio-llamar">
                  <Phone className="h-4 w-4 shrink-0" /> Llamar
                </Enlace>
                <Enlace
                  href={whatsappDe(d.telefono, `Hola${d.nombre_contacto ? ` ${d.nombre_contacto.split(" ")[0]}` : ""}, soy tu agente inmobiliario para "${d.titulo || "tu inmueble"}".`)}
                  target="_blank" rel="noopener noreferrer"
                  className={`${btn} text-white`} style={{ background: C.brand }}>
                  <Phone className="h-4 w-4 shrink-0" /> WhatsApp
                </Enlace>
                </div>
              </div>
            )}
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {d.listing_estado === "publicado" && (
                <a href={`/map?listing=${d.map_id}`} className={btn} style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}><MapPinned className="h-4 w-4" /> Ver en el mapa</a>
              )}
              <button onClick={onEditar} className={btn} style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>Corregir datos</button>
              {d.operacion === "venta" && (
                <button onClick={onVendido} className={btn} style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }}>Marcar vendido</button>
              )}
            </div>
          </>
        )}

        {d.mi_estado === "tomado" && (
          <p className="text-[13.5px] leading-relaxed" style={{ color: C.ink }}>El propietario le dio el permiso a otro agente inmobiliario. No afecta tu puntaje.</p>
        )}

        {contactando && <OtrosContactando n={d.n_otros} />}
      </div>
      )}

      {/* Primero TODA la información (como antes): resumen + ficha completa. */}
      <div className="grid gap-4 px-5 pt-5 md:grid-cols-2">
        <ResumenPropiedad d={d} />
        <ResumenDeclarado d={d} />
      </div>
      <div className="px-5 py-5"><FichaInmueble data={d} ubicacionAproximada={!mio} sinDeclaraciones /></div>

      {mio && <div className="px-5 pb-5">{documentos}</div>}

      {/* …y al final, con todo visto, la decisión. */}
      {decidir && (
        <div className="space-y-3 px-5 py-5" style={{ background: C.soft, borderTop: `1px solid ${C.line}` }} data-testid="pool-decidir">
          <div>
            <p className="text-[15px] font-bold" style={{ color: C.ink }}>¿Quieres {d.operacion === "arriendo" ? "arrendar" : "vender"} este inmueble?</p>
            <p className="mt-0.5 max-w-[60ch] text-[13px] leading-relaxed" style={{ color: C.sub }}>
              Llama al propietario y pídele permiso para llevarlo. Si te dice que sí, queda solo a tu nombre. Si no te interesa, no afecta tu puntaje.
            </p>
          </div>
          <OtrosContactando n={d.n_otros} />
          <div className="flex flex-col gap-2 sm:flex-row">
            <button onClick={() => decir(true)} disabled={responder.isPending} className={`${btn} text-white`} style={{ background: C.brand }} data-testid="pool-contactar">
              <Phone className="h-4 w-4" /> Contactar al propietario
            </button>
            {d.mi_estado === null && (
              <button onClick={() => decir(false)} disabled={responder.isPending} className={btn} style={{ background: C.card, color: C.ink, border: `1px solid ${C.line}` }} data-testid="pool-rechazar">
                No me interesa
              </button>
            )}
          </div>
        </div>
      )}

      {mio && (
        <div className="px-5 py-4" style={{ borderTop: `1px solid ${C.line}` }}>
          {confirmaSoltar ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]" style={{ color: C.ink }}>
              <span>Deja de ser tuyo y vuelve a los demás agentes inmobiliarios de la zona.</span>
              <button onClick={() => soltar.mutate(d.id, { onSuccess: onBack })} disabled={soltar.isPending} className="min-h-[44px] font-bold underline underline-offset-2" data-testid="pool-soltar">Sí, soltarlo</button>
              <button onClick={() => setConfirmaSoltar(false)} className="min-h-[44px] font-semibold" style={{ color: C.sub }}>Cancelar</button>
            </div>
          ) : (
            <button onClick={() => setConfirmaSoltar(true)} className="min-h-[44px] text-[13px] font-semibold underline underline-offset-2" style={{ color: C.sub }}>
              Ya no lo llevo
            </button>
          )}
        </div>
      )}
    </article>
  );
}

function OtrosContactando({ n }: { n: number }) {
  if (n <= 0) return null;
  return (
    <p className="flex items-center gap-1.5 text-[12.5px]" style={{ color: C.sub }}>
      <Users className="h-4 w-4 shrink-0" />
      {n === 1 ? "Otro agente inmobiliario también lo está contactando." : `Otros ${n} agentes inmobiliarios también lo están contactando.`}
    </p>
  );
}

const cardTitulo = "text-[11px] font-bold uppercase tracking-wide";

// Tarjeta «Propiedad» de la versión anterior: lo esencial de un vistazo.
function ResumenPropiedad({ d }: { d: ItemAbierto }) {
  const t = useT();
  const specs = [
    d.area_m2 && { icon: Maximize2, txt: `${d.area_m2.toLocaleString("es-CO")} m²` },
    d.habitaciones != null && { icon: Bed, txt: `${d.habitaciones} hab` },
    d.banos != null && { icon: Bath, txt: `${d.banos} ${d.banos === 1 ? "baño" : "baños"}` },
    d.parqueaderos != null && d.parqueaderos > 0 && { icon: Car, txt: `${d.parqueaderos} parq.` },
  ].filter(Boolean) as { icon: typeof Bed; txt: string }[];
  const extra = [
    d.estrato != null && `Estrato ${d.estrato}`,
    d.administracion ? `Administración ${formatCOP(d.administracion)}` : null,
    d.antiguedad_anios != null && `${d.antiguedad_anios} años`,
  ].filter(Boolean) as string[];
  return (
    <section className="rounded-xl p-4" style={{ background: C.soft }}>
      <h3 className={cardTitulo} style={{ color: C.muted }}>Propiedad</h3>
      <p className="mt-1.5 text-[14px] font-semibold first-letter:uppercase" style={{ color: C.ink }}>
        {tituloInmueble(t, d)}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {specs.length === 0 && <span className="text-[12px]" style={{ color: C.muted }}>Sin medidas declaradas</span>}
        {specs.map(({ icon: Icon, txt }) => (
          <span key={txt} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12.5px] font-medium" style={{ background: C.card, color: C.ink }}>
            <Icon className="h-3.5 w-3.5" style={{ color: C.muted }} />{txt}
          </span>
        ))}
      </div>
      {extra.length > 0 && <p className="mt-2 text-[12.5px]" style={{ color: C.sub }}>{extra.join(" · ")}</p>}
    </section>
  );
}

// Tarjeta «Declarado por el propietario» de la versión anterior, según la operación.
function ResumenDeclarado({ d }: { d: ItemAbierto }) {
  const dec = d.declaraciones ?? {};
  const filas = filasDeclaradas(d.operacion, dec);
  return (
    <section className="rounded-xl p-4" style={{ border: `1px solid ${C.line}` }}>
      <h3 className={cardTitulo} style={{ color: C.muted }}>Declarado por el propietario</h3>
      <ul className="mt-1.5 divide-y" style={{ borderColor: C.line }}>
        {filas.map(([label, v]) => (
          <li key={label} className="flex items-center justify-between gap-2 py-2 text-[13px]" style={{ borderColor: C.line }}>
            <span style={{ color: C.ink }}>{label}</span>
            {typeof v === "string" && <span className="font-semibold" style={{ color: C.ink }}>{v}</span>}
            {v === true && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.brand.fg }}><CheckCircle className="h-4 w-4" /> Sí</span>}
            {v === false && <span className="inline-flex items-center gap-1 font-semibold" style={{ color: TONE.bad.fg }}><XCircle className="h-4 w-4" /> No</span>}
            {v == null && <span style={{ color: C.muted }}>Sin dato</span>}
          </li>
        ))}
      </ul>
      {d.operacion === "arriendo" && (
        <p className="mt-2 text-[12px] leading-snug" style={{ color: C.muted }}>En arriendo el propietario solo declara los servicios. Lo demás lo revisas con los documentos.</p>
      )}
      {typeof dec.notas_owner === "string" && dec.notas_owner.trim() && (
        <p className="mt-2 break-words text-[12.5px] italic" style={{ color: C.sub }}>“{dec.notas_owner}”</p>
      )}
    </section>
  );
}
