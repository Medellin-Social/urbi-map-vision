// Mini formato para los textos legales en datos: **negrita** y [texto](/ruta). Sin HTML: se parte en trozos
// y el componente los pinta como <strong> y <a>. Solo se aceptan enlaces internos (/ruta) y https://.

export type Trozo = { texto: string; negrita?: boolean; href?: string };

const TOKEN = /(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g;
const ENLACE = /^\[([^\]]+)\]\(([^)]+)\)$/;

const hrefSeguro = (h: string) => h.startsWith("/") || h.startsWith("https://");

export function partirEnlaces(texto: string): Trozo[] {
  return texto.split(TOKEN).filter((p) => p !== "").map((p): Trozo => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return { texto: p.slice(2, -2), negrita: true };
    const m = ENLACE.exec(p);
    if (m && hrefSeguro(m[2])) return { texto: m[1], href: m[2] };
    return { texto: p };
  });
}
