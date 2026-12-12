// Detalle de un inmueble de propietario que pidió realtor (pool).
// Regla: api/services/pool_abierto.py. Les aparece a todos los realtors de la zona; el que
// quiera contacta al propietario y, si le da permiso, lo marca como suyo. Queda UNO solo.
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, CheckCircle, MapPin, MapPinned, Phone, Users } from "@/lib/icons";
import { FichaInmueble } from "@/components/FichaInmueble";
import { useQuedarmeAbierto, useResponderAbierto, useSoltarAbierto } from "@/hooks/useRealtorDashboard";
import type { ItemAbierto, PermisoAbierto } from "@/lib/realtorApi";
import { formatCOP } from "@/lib/format";
import { C } from "./_kit";
import { Pill, Steps, TONE, type Tone } from "./-ui";

const PASOS = ["Contactar", "Permiso", "Es tuyo"];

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
              {d.comision_pct}% de comisión {d.operacion === "venta" ? "del precio" : "del canon"}, si lo cierras
            </span>
          )}
        </div>
      </header>

      <div className="space-y-4 px-5 py-4" style={{ background: C.soft, borderBottom: `1px solid ${C.line}` }}>
        {(contactando || mio) && <Steps steps={PASOS} current={mio ? PASOS.length : et.step} />}

        {(d.mi_estado === null || d.mi_estado === "descartado") && (
          <>
            <div>
              <p className="text-[15px] font-bold" style={{ color: C.ink }}>¿Quieres {d.operacion === "arriendo" ? "arrendar" : "vender"} este inmueble?</p>
              <p className="mt-0.5 max-w-[60ch] text-[13px] leading-relaxed" style={{ color: C.sub }}>
                Llama al propietario y pídele permiso para llevarlo. Si te dice que sí, queda solo a tu nombre. Si no te interesa, no afecta tu puntaje.
              </p>
            </div>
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
          </>
        )}

        {contactando && (
          <fieldset>
            <legend className="text-[15px] font-bold" style={{ color: C.ink }}>Pídele permiso al propietario</legend>
            <p className="mt-0.5 max-w-[60ch] text-[13px] leading-relaxed" style={{ color: C.sub }}>
              Se lo queda el primero que tenga su permiso. Le avisaremos por correo que tú eres su agente inmobiliario.
            </p>
            {d.telefono && (
              <a href={`tel:${d.telefono.replace(/[^\d+]/g, "")}`} className={`${btn} mt-3 w-full sm:w-auto`} style={{ background: C.card, color: TONE.brand.fg, border: `1px solid ${TONE.brand.line}` }} data-testid="pool-llamar">
                <Phone className="h-4 w-4 shrink-0" /> Llamar a {d.nombre_contacto || "propietario"}
              </a>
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

        {!mio && d.mi_estado !== "tomado" && d.n_otros > 0 && (
          <p className="flex items-center gap-1.5 text-[12.5px]" style={{ color: C.sub }}>
            <Users className="h-4 w-4 shrink-0" />
            {d.n_otros === 1 ? "Otro agente inmobiliario también lo está contactando." : `Otros ${d.n_otros} agentes inmobiliarios también lo están contactando.`}
          </p>
        )}
      </div>

      <div className="px-5 py-5"><FichaInmueble data={d} ubicacionAproximada={!mio} /></div>

      {mio && <div className="px-5 pb-5">{documentos}</div>}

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
