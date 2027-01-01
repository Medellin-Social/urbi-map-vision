import { llamarA, whatsappDe } from "@/lib/whatsapp";
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { useLang } from "@/lib/i18n";
import { track } from "@/lib/tracking";
import { Stars, iniciales } from "@/components/agentes/agenteShared";
import { K } from "@/design/tokens";
import { ChevronDown, ChevronUp, Phone } from "@/lib/icons";

export type RealtorZona = {
  id: string;
  nombre: string;
  foto_url?: string | null;
  telefono?: string | null;
  certificado?: boolean | null;
  verificado?: boolean | null;
  licencias?: unknown; // [{entidad,numero} | str] — puede llegar como string JSON
  anios_experiencia?: number | null;
  agencia_nombre?: string | null;
  rating_promedio?: number | null;
  n_resenas?: number | null;
};

type Nivel = "barrio" | "comuna";

/** licencias puede venir como array o string JSON del backend → lista de labels. */
function parseLics(lic: unknown): string[] {
  let arr: unknown = lic;
  if (typeof arr === "string") { try { arr = JSON.parse(arr); } catch { return []; } }
  if (!Array.isArray(arr)) return [];
  return arr.map((l) => (typeof l === "string" ? l : [l?.entidad, l?.numero].filter(Boolean).join(" · "))).filter(Boolean);
}

// Oro sobrio sobre fondo claro — distingue la comuna (paga más) sin ser chillón.
const ORO = "#C8972E";
const ORO_RING = "#E6CD93";
const ORO_CHIP = "#FBF3DD";
const ORO_BORDE = "#ECDCB4";
const WA_VERDE = "#25D366"; // verde solo para WhatsApp (feedback agentes)
const SOMBRA = "0 10px 28px rgba(20,32,29,0.16)";

/** WhatsApp del realtor mostrado. Null sin un número que sirva. */
function waHref(tel: string | null | undefined, nombre: string, zona: string | null | undefined, lang: string): string | null {
  const msg = lang === "en"
    ? `Hi ${nombre}, I saw you as a preferred agent${zona ? " in " + zona : ""} on Medellín Social and I'd like your help.`
    : `Hola ${nombre}, te vi como agente preferente${zona ? " de " + zona : ""} en Medellín Social y quiero que me ayudes.`;
  return whatsappDe(tel, msg);
}

function WhatsAppIcon() {
  return (
    <svg viewBox="0 0 24 24" width={15} height={15} fill="currentColor" aria-hidden="true">
      <path d="M.057 24l1.687-6.163A11.86 11.86 0 010 6.19 11.93 11.93 0 0112.05.24c3.18 0 6.17 1.24 8.42 3.49a11.82 11.82 0 013.48 8.41c0 6.56-5.33 11.89-11.89 11.89a11.9 11.9 0 01-5.68-1.45L.057 24zM6.6 20.13c1.68 1 3.28 1.6 5.4 1.6 5.45 0 9.89-4.43 9.89-9.88 0-5.46-4.44-9.89-9.88-9.89C6.56 1.96 2.13 6.39 2.13 11.85c0 2.22.65 3.88 1.75 5.63l-1 3.66 3.72-.98zm11.39-5.56c-.07-.12-.26-.19-.54-.33-.28-.14-1.65-.81-1.9-.9-.26-.1-.44-.14-.63.14-.19.28-.72.9-.88 1.09-.16.19-.32.21-.6.07-.28-.14-1.18-.43-2.24-1.38-.83-.74-1.39-1.65-1.55-1.93-.16-.28-.02-.43.12-.57.13-.13.28-.33.42-.5.14-.17.19-.28.28-.47.09-.19.05-.35-.02-.49-.07-.14-.63-1.51-.86-2.07-.23-.55-.46-.47-.63-.48l-.54-.01c-.19 0-.49.07-.75.35-.26.28-.98.96-.98 2.33 0 1.38 1 2.71 1.14 2.9.14.19 1.97 3.0 4.77 4.21.67.29 1.19.46 1.6.59.67.21 1.28.18 1.76.11.54-.08 1.65-.67 1.88-1.32.23-.65.23-1.21.16-1.33z" />
    </svg>
  );
}

/** UN realtor preferido de UN nivel por CARGA. `/siguiente` avanza el cursor
 *  compartido (realtor_preferido_rotacion) y devuelve el que toca → estático en
 *  esta vista, el siguiente al recargar. Reparte parejo entre los que pagaron.
 *  `fallback=false` en barrio: la comuna se pide aparte (stack comuna + barrio). */
function useRealtorNivel(nivel: Nivel, codigo: number | null | undefined, fallback = true): { realtor: RealtorZona | null; loading: boolean } {
  const key = codigo != null && codigo > 0 ? String(codigo) : null;
  const [state, setState] = useState<{ realtor: RealtorZona | null; loading: boolean }>({ realtor: null, loading: false });

  useEffect(() => {
    let cancel = false;
    if (!key) { setState({ realtor: null, loading: false }); return; }
    setState({ realtor: null, loading: true });
    (async () => {
      try {
        const r = await apiFetch<{ realtor: RealtorZona | null; nivel: Nivel | null }>(
          API_ENDPOINTS.realtorPreferidoSiguiente(nivel, key, fallback),
        );
        // Server viejo (ignora fallback) puede responder la comuna → no duplicar.
        const ok = r.realtor && (r.nivel ?? nivel) === nivel;
        if (!cancel) setState({ realtor: ok ? r.realtor : null, loading: false });
      } catch {
        if (!cancel) setState({ realtor: null, loading: false });
      }
    })();
    return () => { cancel = true; };
  }, [nivel, key, fallback]);

  return state;
}

/** `secundaria`: barrio debajo de la comuna → más chica y discreta (la comuna paga más). */
type Fila = { nivel: Nivel; realtor: RealtorZona; zonaNombre: string | null; secundaria?: boolean };

/** Realtors preferidos de la zona (esquina sup-derecha del mapa).
 *  Comuna seleccionada → su preferido. Barrio seleccionado → el de la COMUNA arriba
 *  (paga más, oro) y el del BARRIO abajo. Cada fila lleva su etiqueta de nivel
 *  siempre visible. Móvil: una sola tarjeta compacta con filas colapsadas (~52px
 *  c/u); tocar una la expande y cierra la otra (acordeón). Escritorio: completas.
 *  Ningún nivel con preferidos → gancho de captación. */
export function RealtorsZonaCarousel({
  barrioId,
  cdComuna,
  zonaNombre,
  comunaNombre,
  isMobile = false,
}: {
  barrioId?: number | null;
  cdComuna?: number | null;
  /** Nombre del nivel más específico seleccionado (barrio, o comuna si no hay barrio). */
  zonaNombre?: string | null;
  /** Nombre de la comuna cuando hay barrio seleccionado. */
  comunaNombre?: string | null;
  isMobile?: boolean;
}) {
  const { lang } = useLang();
  const reduce = useReducedMotion();
  const hayBarrio = barrioId != null && barrioId > 0;
  const comunaQ = useRealtorNivel("comuna", cdComuna);
  const barrioQ = useRealtorNivel("barrio", hayBarrio ? barrioId : null, false);
  // Móvil: qué fila está expandida (acordeón). null = todas colapsadas.
  const [abierta, setAbierta] = useState<Nivel | null>(null);
  useEffect(() => { setAbierta(null); }, [barrioId, cdComuna]);

  const cardW = isMobile ? 260 : 278;
  const loading = comunaQ.loading || barrioQ.loading;
  const zonaSel = hayBarrio || (cdComuna != null && cdComuna > 0);

  const filas: Fila[] = [];
  if (comunaQ.realtor) filas.push({ nivel: "comuna", realtor: comunaQ.realtor, zonaNombre: hayBarrio ? (comunaNombre ?? null) : (zonaNombre ?? null) });
  if (barrioQ.realtor) filas.push({ nivel: "barrio", realtor: barrioQ.realtor, zonaNombre: zonaNombre ?? null, secundaria: !!comunaQ.realtor });

  // Ningún nivel con preferidos (y ya cargó) → gancho de captación.
  if (!loading && filas.length === 0 && zonaSel) {
    const nivelVacio = hayBarrio ? "barrio" : "comuna";
    const codigoVacio = nivelVacio === "barrio" ? barrioId : cdComuna;
    return (
      <a
        href={`/planes/featured-realtor?zona_nivel=${nivelVacio}&zona_codigo=${codigoVacio}`}
        data-testid="realtors-zona-vacia"
        onClick={() => track("realtor_zona_cta_preferente", { metadata: { zona_nivel: nivelVacio, zona: zonaNombre } })}
        style={{
          display: "block", width: cardW, maxWidth: "calc(100vw - 24px)", borderRadius: isMobile ? 14 : 16, padding: isMobile ? "11px 13px" : "14px 15px", textDecoration: "none",
          background: "rgba(255,255,255,0.97)", border: `1px dashed ${ORO_BORDE}`,
          boxShadow: isMobile ? "0 8px 22px rgba(20,32,29,0.14)" : SOMBRA, backdropFilter: "blur(6px)",
        }}
      >
        <span style={{ fontFamily: K.manrope, fontSize: isMobile ? 9 : 9.5, fontWeight: 800, letterSpacing: isMobile ? ".07em" : ".08em", textTransform: "uppercase", color: ORO }}>
          {lang === "en" ? "Are you a realtor?" : "¿Eres agente inmobiliario?"}
        </span>
        <p style={{ fontFamily: K.serif, fontWeight: 800, fontSize: isMobile ? 13.5 : 15, lineHeight: 1.2, color: K.ink, margin: isMobile ? "3px 0 2px" : "4px 0 2px" }}>
          {lang === "en" ? `Be the preferred agent in ${zonaNombre ?? "this area"}` : `Sé el preferente de ${zonaNombre ?? "esta zona"}`}
        </p>
        <span style={{ fontFamily: K.manrope, fontSize: isMobile ? 11 : 12, color: K.muted }}>
          {(lang === "en" ? "Show up first when buyers search here →" : "Aparecé primero cuando busquen acá →")}
        </span>
      </a>
    );
  }

  if (filas.length === 0) return null; // cargando o sin zona → nada

  const hayComuna = filas.some((f) => f.nivel === "comuna");
  const pulso = hayComuna && !reduce
    ? {
        animate: {
          boxShadow: [
            "0 10px 28px rgba(20,32,29,0.14), 0 0 0 0 rgba(200,151,46,0.42)",
            "0 10px 28px rgba(20,32,29,0.14), 0 0 0 9px rgba(200,151,46,0.00)",
          ],
        },
        transition: { duration: 2.2, repeat: Infinity, ease: "easeOut" as const },
      }
    : {};

  // ─── Móvil: UNA tarjeta, filas apiladas (comuna arriba, barrio abajo) ───
  if (isMobile) {
    return (
      <motion.div
        data-testid="realtors-zona-carousel"
        data-niveles={filas.map((f) => f.nivel).join(",")}
        {...pulso}
        style={{
          width: cardW, maxWidth: "calc(100vw - 24px)", borderRadius: 14, overflow: "hidden",
          backdropFilter: "blur(6px)", background: "rgba(255,255,255,0.97)",
          border: `1px solid ${hayComuna ? ORO_BORDE : K.line}`,
          ...(pulso.animate ? {} : { boxShadow: SOMBRA }),
        }}
      >
        {filas.map((f, i) => (
          <div key={f.nivel} style={{ borderTop: i > 0 ? `1px solid ${K.line}` : "none", background: f.secundaria ? K.surface : "transparent" }}>
            <RealtorFila
              fila={f}
              isMobile
              expanded={abierta === f.nivel}
              onToggle={() => setAbierta((a) => (a === f.nivel ? null : f.nivel))}
            />
          </div>
        ))}
      </motion.div>
    );
  }

  // ─── Escritorio: comuna completa; barrio secundario = fila compacta expandible ───
  return (
    <div data-testid="realtors-zona-carousel" data-niveles={filas.map((f) => f.nivel).join(",")} style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
      {filas.map((f) => (
        <motion.div
          key={f.nivel}
          {...(f.nivel === "comuna" ? pulso : {})}
          style={{
            width: f.secundaria ? cardW - 18 : cardW, maxWidth: "calc(100vw - 24px)", borderRadius: f.secundaria ? 12 : 16,
            backdropFilter: "blur(6px)", background: f.secundaria ? "rgba(250,248,243,0.96)" : "rgba(255,255,255,0.97)",
            border: `1px solid ${f.nivel === "comuna" ? ORO_BORDE : K.line}`,
            ...(f.nivel === "comuna" && pulso.animate ? {} : { boxShadow: f.secundaria ? "0 4px 12px rgba(20,32,29,0.10)" : SOMBRA }),
          }}
        >
          <RealtorFila
            fila={f}
            isMobile={false}
            expanded={!f.secundaria || abierta === f.nivel}
            onToggle={() => setAbierta((a) => (a === f.nivel ? null : f.nivel))}
          />
        </motion.div>
      ))}
    </div>
  );
}

/** Etiqueta de nivel: siempre visible (colapsada o no) para no perder el contexto. */
function NivelChip({ nivel, lang, compact }: { nivel: Nivel; lang: string; compact?: boolean }) {
  const comuna = nivel === "comuna";
  return (
    <span style={{
      flexShrink: 0, fontFamily: K.manrope, fontSize: compact ? 8.5 : 9.5, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase",
      color: comuna ? ORO : K.tealDeep, background: comuna ? ORO_CHIP : K.tealLight,
      border: `1px solid ${comuna ? ORO_BORDE : "transparent"}`, borderRadius: 999, padding: compact ? "1px 6px" : "3px 8px", lineHeight: 1.4,
    }}>
      {comuna ? "★ " : ""}{comuna ? (lang === "en" ? "District" : "Comuna") : (lang === "en" ? "Neighborhood" : "Barrio")}
    </span>
  );
}

/** Un realtor de un nivel. Colapsada (móvil): foto + nombre + chip de nivel·zona +
 *  WhatsApp + ⌄. Expandida: detalle con sellos y 2 CTAs. */
function RealtorFila({ fila, isMobile, expanded, onToggle }: { fila: Fila; isMobile: boolean; expanded: boolean; onToggle: () => void }) {
  const { lang } = useLang();
  const { realtor: cur, nivel, zonaNombre } = fila;
  const premium = nivel === "comuna";
  const wa = waHref(cur.telefono, cur.nombre, zonaNombre, lang);
  const tel = wa ? null : llamarA(cur.telefono);
  const contacto = wa ?? tel;
  const meta = [cur.agencia_nombre, cur.anios_experiencia ? `${cur.anios_experiencia} ${lang === "en" ? "yrs" : "años"}` : null].filter(Boolean).join(" · ");
  const lics = parseLics(cur.licencias);

  // Impresión: registra el realtor que se muestra (exposición = valor del cupo pago).
  useEffect(() => {
    track("realtor_zona_impresion", { entity_type: "agent", entity_id: cur.id, metadata: { zona_nivel: nivel, zona: zonaNombre } });
  }, [cur.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const clickTrack = (accion: string) => track("realtor_zona_click", { entity_type: "agent", entity_id: cur.id, metadata: { accion, zona_nivel: nivel } });

  const avatar = (size: number) => (
    <span style={{ position: "relative", flexShrink: 0, width: size, height: size }}>
      {cur.foto_url ? (
        <img src={cur.foto_url} alt={cur.nombre} style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", boxShadow: premium ? `0 0 0 2px ${ORO_RING}` : "none" }} />
      ) : (
        <span style={{ width: size, height: size, borderRadius: "50%", background: premium ? ORO_CHIP : K.tealLight, color: premium ? ORO : K.tealDeep, display: "grid", placeItems: "center", fontFamily: K.manrope, fontWeight: 800, fontSize: Math.round(size * 0.33), boxShadow: premium ? `0 0 0 2px ${ORO_RING}` : "none" }}>
          {iniciales(cur.nombre)}
        </span>
      )}
    </span>
  );

  // ─── Colapsada: una fila de ~52px (secundaria: ~42px, más apagada) ───
  if (!expanded) {
    const sec = !!fila.secundaria;
    return (
      <div data-nivel={nivel} style={{ display: "flex", alignItems: "center", gap: sec ? 7 : 8, padding: sec ? "5px 8px 5px 10px" : "7px 8px 7px 9px" }}>
        <button
          onClick={onToggle}
          aria-expanded={false}
          aria-label={lang === "en" ? "Show agent details" : "Ver detalles del agente"}
          style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: sec ? 7 : 8, background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}
        >
          {avatar(sec ? 26 : 34)}
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: "block", fontFamily: sec ? K.manrope : K.serif, fontWeight: sec ? 700 : 800, fontSize: sec ? 12 : 13.5, color: sec ? K.muted : K.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {cur.nombre}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, marginTop: 1 }}>
              <NivelChip nivel={nivel} lang={lang} compact />
              <span style={{ fontFamily: K.manrope, fontSize: sec ? 10 : 10.5, fontWeight: 700, color: K.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {zonaNombre ?? ""}
              </span>
            </span>
          </span>
          <ChevronDown size={sec ? 13 : 15} style={{ flexShrink: 0, color: K.muted }} />
        </button>
        {contacto && (
          <a
            href={contacto} target={wa ? "_blank" : undefined} rel="noopener noreferrer" data-testid="realtor-contactar"
            onClick={() => clickTrack(wa ? "whatsapp" : "llamar")}
            aria-label={wa ? "WhatsApp" : lang === "en" ? "Call" : "Llamar"}
            // Secundaria: contorno en vez de verde sólido → no compite con la comuna.
            style={sec
              ? { flexShrink: 0, display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: 9, background: "#fff", color: WA_VERDE, border: `1px solid ${K.line}`, textDecoration: "none" }
              : { flexShrink: 0, display: "grid", placeItems: "center", width: 36, height: 36, borderRadius: 10, background: WA_VERDE, color: "#fff", textDecoration: "none" }}
          >
            {wa ? <WhatsAppIcon /> : <Phone size={15} />}
          </a>
        )}
      </div>
    );
  }

  return (
    <div data-nivel={nivel} style={{ padding: isMobile ? 12 : 13 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 9, minWidth: 0 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
          <NivelChip nivel={nivel} lang={lang} />
          <span style={{ fontFamily: K.manrope, fontSize: 11, fontWeight: 700, color: K.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {(premium ? (lang === "en" ? "Preferred · " : "Preferente · ") : "") + (zonaNombre ?? "")}
          </span>
        </span>
        {(isMobile || fila.secundaria) && (
          <button onClick={onToggle} aria-expanded aria-label={lang === "en" ? "Collapse" : "Colapsar"}
            style={{ flexShrink: 0, display: "grid", placeItems: "center", width: 26, height: 26, borderRadius: 8, border: "none", background: "transparent", color: K.muted, cursor: "pointer" }}>
            <ChevronUp size={16} />
          </button>
        )}
      </div>

      <a
        href={`/agentes/${cur.id}`}
        onClick={() => clickTrack("perfil")}
        style={{ display: "flex", alignItems: "center", gap: 11, textDecoration: "none" }}
      >
        {avatar(48)}
        <div style={{ minWidth: 0, flex: 1 }}>
          <p style={{ fontFamily: K.serif, fontWeight: 800, fontSize: 15.5, color: K.ink, margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {cur.nombre}
          </p>
          {meta && (
            <p style={{ fontFamily: K.manrope, fontSize: 12, color: K.muted, margin: "2px 0 0", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {meta}
            </p>
          )}
          {cur.rating_promedio != null && cur.rating_promedio > 0 && (
            <div style={{ marginTop: 3 }}><Stars value={cur.rating_promedio} size={12} /></div>
          )}
        </div>
      </a>

      {/* Sellos: Verificado (si lo es) + los certificados que tiene. */}
      {(cur.verificado || lics.length > 0) && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 9 }}>
          {cur.verificado && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: K.manrope, fontSize: 10, fontWeight: 800, color: K.tealDeep, background: K.tealLight, borderRadius: 999, padding: "3px 8px" }}>
              ✓ {lang === "en" ? "Certified agent" : "Agente certificado"}
            </span>
          )}
          {lics.map((l) => (
            <span key={l} style={{ display: "inline-flex", alignItems: "center", gap: 4, fontFamily: K.manrope, fontSize: 10, fontWeight: 700, color: K.muted, background: K.surface, borderRadius: 999, padding: "3px 8px" }}>
              🎓 {l}
            </span>
          ))}
        </div>
      )}

      {/* 2 CTAs: WhatsApp directo + ver perfil (mensaje directo + todos sus listings). */}
      <div style={{ display: "flex", gap: 7, marginTop: 11 }}>
        {contacto && (
          <a
            href={contacto} target={wa ? "_blank" : undefined} rel="noopener noreferrer"
            data-testid="realtor-contactar"
            onClick={() => clickTrack(wa ? "whatsapp" : "llamar")}
            style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 10px", borderRadius: 10, textDecoration: "none", fontFamily: K.manrope, fontWeight: 800, fontSize: 12.5, background: WA_VERDE, color: "#fff" }}
          >
            {wa ? <><WhatsAppIcon /> WhatsApp</> : <><Phone size={15} /> {lang === "en" ? "Call" : "Llamar"}</>}
          </a>
        )}
        <a
          href={`/agentes/${cur.id}`}
          data-testid="realtor-perfil"
          onClick={() => clickTrack("perfil")}
          style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, padding: "9px 10px", borderRadius: 10, textDecoration: "none", fontFamily: K.manrope, fontWeight: 800, fontSize: 12.5, background: K.ink, color: "#fff" }}
        >
          {lang === "en" ? "View profile" : "Ver perfil"}
        </a>
      </div>
    </div>
  );
}
