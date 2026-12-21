import type { CSSProperties } from "react"
// Wordmark "Medellín Social." — el punto de la i de "Social" es un pin de
// mapa diminuto en vez de un punto genérico (producto de mapa, no un blog).
// Tamaño sigue el font-size heredado del contenedor (unidades em), un solo
// componente para los 3 sitios que repetían este wordmark (MapNavbar,
// ComunidadNavbar x2).
// pinTop: offset vertical del pin sobre la "i". El valor visual cambia según el
// contexto (line-height) donde vive el wordmark, por eso el veil de carga lo
// sube por su cuenta (pinTop propio) y los logos usan el default. Van separados.
// "Medellín" va relleno con la bandera de Colombia (amarillo arriba, azul, rojo
// abajo — proporción 2:1:1 sobre la altura de la letra), recortado al texto;
// "Social" queda en el color del texto que lo rodea (pedido de Ken/Talal,
// 2026-12-19: antes la bandera iba en "Social"). flag={false} vuelve al
// "Medellín" liso con "Social" verde plano.
const FLAG_FILL = "linear-gradient(180deg, #E0A800 0 SPLIT1, #003893 SPLIT1 SPLIT2, #CE1126 SPLIT2 100%)"
  .replace(/SPLIT1/g, "49.6%").replace(/SPLIT2/g, "68.8%")

// Sobre fondo oscuro (menú fijo, pie) el azul de la bandera casi no se lee: ahí sube
// de tono. Mismo orden y proporción de franjas.
const FLAG_FILL_OSCURO = FLAG_FILL.replace(/#003893/g, "#3D6FE0").replace("#E0A800", "#F2BC1B").replace("#CE1126", "#E8354A")

function flagText(extra?: CSSProperties, oscuro = false): CSSProperties {
  return {
    backgroundImage: oscuro ? FLAG_FILL_OSCURO : FLAG_FILL,
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    WebkitTextFillColor: "transparent",
    color: "transparent",
    textShadow: "none",
    ...extra,
  }
}

export function Wordmark({ teal = "#0F8A4F", coral = "#CE1126", paper = "#FAF8F3", pinTop = "0.1em", flag = true, oscuro = false }: {
  teal?: string
  coral?: string
  amarillo?: string
  paper?: string
  pinTop?: string
  flag?: boolean
  oscuro?: boolean
}) {
  // "i" normal con su punto RECORTADO (clipPath) — el pin coral es el punto.
  // No usar ı U+0131: en iOS cae al fallback (Georgia) y desentona. El clip es
  // relativo al box propio (lineHeight:1), igual en los 3 contextos.
  const pinDot = (
    <svg
      viewBox="0 0 20 20"
      overflow="visible"
      style={{ width: "0.28em", height: "0.28em", display: "inline-block", position: "absolute", left: "50%", top: pinTop, transform: "translateX(-50%)", fontSize: "inherit" }}
      aria-hidden="true"
    >
      <path
        d="M10 1 C6 1 3.5 3.5 3.5 7 C3.5 11.5 10 18 10 18 C10 18 16.5 11.5 16.5 7 C16.5 3.5 13.5 1 10 1 Z"
        fill={coral}
      />
      <circle cx="10" cy="7" r="2.2" fill={paper} />
    </svg>
  )
  // Cada tramo lleva su propio fondo recortado: la "i" con clipPath no hereda
  // el background-clip:text del padre. Todos con lineHeight 1 → mismas franjas.
  const seg = (txt: string) => (
    <span style={{ display: "inline-block", lineHeight: "1" }}>{txt}</span>
  )
  const i = (
    <span data-i18n-skip style={{ position: "relative", display: "inline-block", lineHeight: "1", overflow: "visible" }}>
      <span style={{ display: "inline-block", clipPath: "inset(0.42em 0 0 0)" }}>i</span>{pinDot}
    </span>
  )
  // Los tramos partidos ("Soc" + "i" + "al") se leerían sueltos en un lector
  // de pantalla: el conjunto se anuncia como un solo nombre.
  return (
    <span data-i18n-skip role="img" aria-label="Medellín Social" style={{ whiteSpace: "nowrap" }}>
      <span aria-hidden="true">
        {flag ? <span className="ms-flag-text" style={flagText({ display: "inline-block", lineHeight: "1" }, oscuro)}>Medellín</span> : "Medellín"}{" "}
        <span style={flag ? undefined : { color: teal }}>
          {seg("Soc")}{i}{seg("al")}
        </span>
      </span>
    </span>
  )
}

// Insignia apilada (logo 05) — plaquita coral con "M" chico en ámbar arriba y
// "S" grande en paper abajo. Un solo componente, tamaño por prop, para que se
// vea igual en el header móvil de /map y en el círculo de cuenta.
export function BrandBadge({ size = 32, coral = "#CE1126", amarillo = "#E0A800", paper = "#FAF8F3" }: {
  size?: number
  coral?: string
  amarillo?: string
  paper?: string
}) {
  return (
    <div
      style={{
        width: size, height: size, borderRadius: size * 0.3, flexShrink: 0,
        background: coral, display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "center", overflow: "hidden",
      }}
    >
      <span style={{ fontSize: size * 0.2, fontWeight: 700, letterSpacing: "0.05em", color: amarillo, lineHeight: 1 }}>
        M
      </span>
      <span style={{ fontFamily: "Georgia, serif", fontSize: size * 0.52, fontWeight: 900, color: paper, lineHeight: 1 }}>
        S
      </span>
    </div>
  )
}
