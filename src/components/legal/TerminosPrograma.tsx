import { BarrioProvider } from "@/components/comunidad/BarrioContext";
import { ComunidadNavbar } from "@/components/comunidad/ComunidadNavbar";
import { partirEnlaces } from "@/lib/textoConEnlaces";

/**
 * Página pública de los términos de un programa de referidos (afiliados o embajadores).
 * El texto vive en datos (SECCIONES de cada ruta) y se pinta igual que /terminos.
 * Texto legal solo en castellano (Ley 1480): va fuera del pase del diccionario ES→EN.
 * Soporta **negrita** y [texto](/ruta) dentro de párrafos, listas y celdas.
 */
export type Bloque =
  | { tipo: "p"; texto: string }
  | { tipo: "lista"; items: string[] }
  | { tipo: "tabla"; cabecera: string[]; filas: string[][] };
export type Seccion = { titulo: string; bloques: Bloque[] };

const TEXTO = { fontSize: 14, lineHeight: 1.65, color: "#3a3f3c" } as const;

function Inline({ texto }: { texto: string }) {
  return (
    <>
      {partirEnlaces(texto).map((t, i) =>
        t.href ? <a key={i} href={t.href} style={{ color: "#0F8A4F", fontWeight: 700 }}>{t.texto}</a>
          : t.negrita ? <strong key={i}>{t.texto}</strong>
          : <span key={i}>{t.texto}</span>)}
    </>
  );
}

export function TerminosProgramaPagina({ titulo, subtitulo, vigencia, intro, secciones }: {
  titulo: string; subtitulo: string; vigencia: string; intro: string; secciones: Seccion[];
}) {
  return (
    <BarrioProvider initialSlug="todos">
      <div className="paper-theme" data-i18n-skip style={{ minHeight: "100dvh", background: "#FAF8F3" }}>
        <ComunidadNavbar />
        <div style={{ maxWidth: 760, margin: "0 auto", padding: "48px 20px", fontFamily: "'Inter', system-ui, sans-serif", color: "#111418" }}>
          <h1 style={{ fontFamily: "'Fraunces', Georgia, serif", fontSize: "2rem", fontWeight: 900, margin: "0 0 8px" }}>{titulo}</h1>
          <p style={{ color: "#5B5F5C", fontSize: 14, margin: "0 0 4px" }}>{subtitulo}</p>
          <p style={{ color: "#5B5F5C", fontSize: 13, margin: "0 0 20px" }}>{vigencia}</p>
          <p role="note" style={{ background: "#FFF4D6", border: "0.5px solid #E7D9A8", color: "#8A6D1D", fontSize: 13, lineHeight: 1.55, borderRadius: 8, padding: "10px 14px", margin: "0 0 28px" }}>
            <strong>Borrador en revisión legal.</strong> Puede cambiar antes de entrar en vigor.
          </p>
          <p style={{ ...TEXTO, margin: "0 0 26px" }}><Inline texto={intro} /></p>

          {secciones.map((s) => (
            <section key={s.titulo} style={{ marginBottom: 26 }}>
              <h2 style={{ fontSize: "1.05rem", fontWeight: 800, margin: "0 0 8px" }}>{s.titulo}</h2>
              {s.bloques.map((b, i) => {
                if (b.tipo === "p") return <p key={i} style={{ ...TEXTO, margin: "0 0 10px" }}><Inline texto={b.texto} /></p>;
                if (b.tipo === "lista") {
                  return (
                    <ul key={i} style={{ margin: "0 0 10px", paddingLeft: 20 }}>
                      {b.items.map((it, j) => <li key={j} style={{ ...TEXTO, lineHeight: 1.6, marginBottom: 5 }}><Inline texto={it} /></li>)}
                    </ul>
                  );
                }
                return (
                  <div key={i} style={{ overflowX: "auto", margin: "0 0 12px" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14, color: "#3a3f3c" }}>
                      <thead>
                        <tr>{b.cabecera.map((c) => <th key={c} style={{ textAlign: "left", padding: "8px 10px", borderBottom: "1px solid #D9D6CC", fontWeight: 700 }}>{c}</th>)}</tr>
                      </thead>
                      <tbody>
                        {b.filas.map((f, j) => (
                          <tr key={j}>{f.map((c, k) => <td key={k} style={{ padding: "8px 10px", borderBottom: "1px solid #ECE9DF", verticalAlign: "top" }}><Inline texto={c} /></td>)}</tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </BarrioProvider>
  );
}
