export const SCORE_OPACITY = {
  con_datos: 0.7,
  sin_datos: 0.35,
} as const;

export const OPP_COLORS = {
  "PRECIO BAJO MERCADO": "#7B2FBE",
  "ALTO RENDIMIENTO":    "#0F8A4F",
  "INVERSIÓN SEGURA":    "#0A5C36",
} as const;

// ── Score palettes ─────────────────────────────────────────────────────────────

export type ScorePaletteId = "urbi" | "suave" | "tropical" | "nocturna" | "contraste";

export type ScorePalette = {
  label: string;
  alto: string;          // score >= 70
  medio: string;         // score >= 50
  bajo: string;          // score >= 30
  muy_bajo: string;      // score < 30
  sin_datos: string;
  sin_datos_opacity: number;
  swatch: [string, string, string, string]; // alto → muy_bajo
};

export const SCORE_PALETTES: Record<ScorePaletteId, ScorePalette> = {
  urbi: {
    label: "Urbi (predeterminado)",
    alto:      "#0F8A4F",
    medio:     "#0F8A4F",
    bajo:      "#F2B807",
    muy_bajo:  "#CE1126",
    sin_datos: "#1F5BC6",
    sin_datos_opacity: 0.2,
    swatch: ["#0F8A4F", "#0F8A4F", "#F2B807", "#CE1126"],
  },
  suave: {
    label: "Suave",
    alto:      "#99CDD8",
    medio:     "#DAEBE3",
    bajo:      "#FFF6D6",
    muy_bajo:  "#657166",
    sin_datos: "#CFD6C4",
    sin_datos_opacity: 0.3,
    swatch: ["#99CDD8", "#DAEBE3", "#FFF6D6", "#657166"],
  },
  tropical: {
    label: "Tropical",
    alto:      "#0F8A4F",
    medio:     "#93D3AE",
    bajo:      "#F2B807",
    muy_bajo:  "#CE1126",
    sin_datos: "#FAECB6",
    sin_datos_opacity: 0.3,
    swatch: ["#0F8A4F", "#93D3AE", "#F2B807", "#CE1126"],
  },
  nocturna: {
    label: "Nocturna",
    alto:      "#26425A",
    medio:     "#86A8CF",
    bajo:      "#C38EB4",
    muy_bajo:  "#E1CBD7",
    sin_datos: "#C38EB4",
    sin_datos_opacity: 0.2,
    swatch: ["#26425A", "#86A8CF", "#C38EB4", "#E1CBD7"],
  },
  contraste: {
    label: "Contraste",
    alto:      "#262F45",
    medio:     "#5196CE",
    bajo:      "#FE8492",
    muy_bajo:  "#A42527",
    sin_datos: "#45141B",
    sin_datos_opacity: 0.2,
    swatch: ["#262F45", "#5196CE", "#FE8492", "#A42527"],
  },
};

export const PALETTE_STORAGE_KEY = "medellin-social.score_palette";
export const PALETTE_EVENT = "medellin-social:palette";

const RISK_DEFAULT_PALETTE: Record<string, ScorePaletteId> = {
  conservador: "suave",
  moderado:    "urbi",
  agresivo:    "contraste",
};

// Explicit per-risk thresholds [alto, medio, bajo] — replaces offset approach.
// 2026-12: subidos al recalibrar los puntajes (yields corregidos subieron el puntaje
// típico). "moderado" = mismos cortes que categoria_largo en dbt (85/70/50), para que
// el mapa y la ficha digan lo mismo; conservador más estricto, agresivo más laxo.
const RISK_THRESHOLDS: Record<string, [number, number, number]> = {
  conservador: [90, 75, 55],
  moderado:    [85, 70, 50],
  agresivo:    [75, 60, 40],
};
const _defaultRiskThreshold: [number, number, number] = [85, 70, 50];

export function getActivePaletteId(risk?: string): ScorePaletteId {
  if (typeof window === "undefined") {
    return (RISK_DEFAULT_PALETTE[risk ?? "moderado"] ?? "urbi") as ScorePaletteId;
  }
  const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
  if (raw && raw in SCORE_PALETTES) return raw as ScorePaletteId;
  return (RISK_DEFAULT_PALETTE[risk ?? "moderado"] ?? "urbi") as ScorePaletteId;
}

export function setActivePalette(id: ScorePaletteId): void {
  localStorage.setItem(PALETTE_STORAGE_KEY, id);
  window.dispatchEvent(new CustomEvent(PALETTE_EVENT));
}

export const THRESHOLDS_EVENT = "medellin-social:thresholds";

// Kept for backward compat — no longer affects score coloring.
let _thresholds: Record<string, [number, number, number]> = {};

export function setScoreThresholds(t: Record<string, [number, number, number]>): void {
  _thresholds = t;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(THRESHOLDS_EVENT));
  }
}

export function getScoreColor(score: number | null, paletteId?: ScorePaletteId, _perfil?: string, risk?: string): string {
  const p = SCORE_PALETTES[paletteId ?? getActivePaletteId(risk)];
  if (score === null) return p.sin_datos;
  const [tAlto, tMedio, tBajo] = RISK_THRESHOLDS[risk ?? "moderado"] ?? _defaultRiskThreshold;
  if (score >= tAlto) return p.alto;
  if (score >= tMedio) return p.medio;
  if (score >= tBajo) return p.bajo;
  return p.muy_bajo;
}

export function getScoreLabel(score: number | null, _perfil?: string, risk?: string): string {
  if (score === null) return "Sin datos";
  const [tAlto, tMedio, tBajo] = RISK_THRESHOLDS[risk ?? "moderado"] ?? _defaultRiskThreshold;
  if (score >= tAlto) return "Excelente";
  if (score >= tMedio) return "Bueno";
  if (score >= tBajo) return "Moderado";
  return "Bajo";
}

export function getScoreFillOpacity(score: number | null, excluir: boolean, paletteId?: ScorePaletteId): number {
  if (excluir || score === null) {
    return SCORE_PALETTES[paletteId ?? getActivePaletteId()].sin_datos_opacity;
  }
  return SCORE_OPACITY.con_datos;
}
