// Hot Spots: las categorías de «Lo mejor del barrio». Pocas y fijas. Deben coincidir con Categoria en api/routers/hotspots.py.
import { API_BASE_URL } from "@/config/api";

type T = (es: string, en: string) => string;
export const CATEGORIAS_HOTSPOT = ["happy_hour", "musica_en_vivo", "comida_economica", "cafe_networking"] as const;
export type CategoriaHotspot = (typeof CATEGORIAS_HOTSPOT)[number];
export type HotspotD = { id: number; categoria: CategoriaHotspot; descripcion: string; tienda_id: number; negocio: string; barrio: string | null; foto_url: string | null };

export const categoriasHotspot = (t: T): Record<CategoriaHotspot, { nombre: string; busca: string; ejemplo: string }> => ({
  happy_hour: {
    nombre: t("Happy hour", "Happy hour"), busca: t("Dónde tomar algo a buen precio al salir del trabajo.", "Where to get a well-priced drink after work."),
    ejemplo: t("Cócteles 2x1 de lunes a jueves, de 5 a 7 p. m.", "2-for-1 cocktails, Monday to Thursday, 5 to 7 pm"),
  },
  musica_en_vivo: {
    nombre: t("Música en vivo", "Live music"), busca: t("Dónde escuchar una banda o un DJ. Mira los días.", "Where to hear a band or a DJ. Check the days."),
    ejemplo: t("Salsa en vivo todos los viernes a las 9 p. m.", "Live salsa every Friday at 9 pm"),
  },
  comida_economica: {
    nombre: t("Desayuno o almuerzo económico", "Low-cost breakfast or lunch"), busca: t("Dónde comer bien sin gastar mucho.", "Where to eat well without spending much."),
    ejemplo: t("Menú del día con sopa, plato fuerte y jugo", "Set lunch with soup, main course and juice"),
  },
  cafe_networking: {
    nombre: t("Café para trabajar y conocer gente", "Café for working and networking"), busca: t("Dónde abrir el computador o reunirse con alguien.", "Where to open a laptop or meet someone."),
    ejemplo: t("Mesas amplias, buen wifi y enchufes", "Large tables, good Wi-Fi and outlets"),
  },
});
export const URL_HOTSPOTS = `${API_BASE_URL}/descubre/hotspots`;
