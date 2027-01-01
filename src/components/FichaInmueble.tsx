import { llamarA } from "@/lib/whatsapp";
// Ficha COMPLETA de un inmueble de propietario, para decidir con toda la información:
// la usan el realtor (pool abierto) y el equipo (cola de revisión de la consola).
import { useState } from "react";
import { KeyRound, Lock, MapPin, Phone, User } from "@/lib/icons";
import { K } from "@/design/tokens";
import { MAPBOX_TOKEN } from "@/lib/mapboxToken";

export type AccesoInmueble = {
  urbanizacion_cerrada: boolean;
  llaves_porteria: boolean;
  contacto_nombre: string | null;
  contacto_telefono: string | null;
  contacto_relacion: string | null;
  horario: string | null;
  indicaciones: string | null;
};

export type FichaInmuebleData = {
  fotos: string[] | null;
  titulo: string | null;
  descripcion: string | null;
  direccion: string | null;
  nombre_edificio: string | null;
  area_m2: number | null;
  area_lote_m2: number | null;
  habitaciones: number | null;
  banos: number | null;
  parqueaderos: number | null;
  estrato: number | null;
  antiguedad_anios: number | null;
  administracion: number | null;
  amoblado: boolean | null;
  mascotas: boolean | null;
  permite_airbnb: boolean | null;
  amenidades: string[] | null;
  caracteristicas: Record<string, unknown> | null;
  declaraciones: Record<string, unknown> | null;
  matricula_inmobiliaria: string | null;
  cedula_catastral: string | null;
  tour_url: string | null;
  video_url: string | null;
  nombre_contacto: string | null;
  telefono: string | null;
  email_contacto: string | null;
  horario_contacto: string | null;
  lat: number | null;
  lon: number | null;
  acceso: AccesoInmueble | null;
};

const CARACS: Record<string, string> = {
  ano_construccion: "Año de construcción", area_privada_m2: "Área privada (m²)", estado: "Estado", piso: "Piso",
  niveles: "Niveles", orientacion: "Orientación", vista: "Vista", closets: "Clósets", parqueadero_cubierto: "Parqueadero cubierto",
  deposito_meses: "Depósito (meses)", estadia_minima_meses: "Estadía mínima (meses)", disponible_desde: "Disponible desde",
  requisitos: "Requisitos", servicios_incluidos: "Servicios incluidos", precio_negociable: "Precio negociable",
  acepta_permuta: "Acepta permuta", acepta_credito: "Acepta crédito", comision_incluida: "Comisión incluida en el precio",
  comision_pct: "Comisión ofrecida (%)",
};
// Valores del formulario de publicar → texto llano.
const AMOBLADO: Record<string, string> = { si: "Amoblado", semi: "Semi-amoblado", no: "Sin amueblar" };
const ANTIGUEDAD: Record<string, string> = { "0-5": "0 a 5 años", "5-10": "5 a 10 años", "10-20": "10 a 20 años", "+20": "Más de 20 años", remodelado: "Remodelado" };

/** Todo lo que declaró el propietario en /publicar, según la operación (para tarjetas resumen). */
export function filasDeclaradas(operacion: string | null | undefined, dec: Record<string, unknown> | null | undefined): [string, boolean | string | null][] {
  const d = dec ?? {};
  const b = (k: string) => (typeof d[k] === "boolean" ? (d[k] as boolean) : null);
  const hip = b("tiene_hipoteca");
  const ph = b("en_propiedad_horizontal");
  const filas: [string, boolean | string | null][] = operacion === "arriendo"
    ? [["Servicios al día", b("servicios_al_dia")]]
    : [
        ["Edificio o conjunto (PH)", ph],
        ...(ph !== false ? [["Administración al día", b("al_dia_administracion")] as [string, boolean | null]] : []),
        ["Predial al día", b("al_dia_predial")],
        ["Sin hipoteca", hip == null ? null : !hip],
        ["Tiene escritura", b("tiene_escritura")],
        ["Servicios al día", b("servicios_al_dia")],
      ];
  if (typeof d.estado_civil === "string" && d.estado_civil) filas.push(["Estado civil del dueño", d.estado_civil]);
  if (b("es_persona_juridica") != null) filas.push(["A nombre de una empresa", b("es_persona_juridica")]);
  return filas;
}
const DECLARA: Record<string, string> = {
  tiene_escritura: "Tiene escritura", al_dia_predial: "Predial al día", al_dia_administracion: "Administración al día",
  tiene_hipoteca: "Tiene hipoteca", servicios_al_dia: "Servicios al día", en_propiedad_horizontal: "Propiedad horizontal",
  es_persona_juridica: "A nombre de una empresa", estado_civil: "Estado civil", notas_owner: "Notas del propietario",
};
const RELACION: Record<string, string> = {
  propietario: "El propietario", familiar: "Un familiar", vecino: "Un vecino", inquilino: "El inquilino", otro: "Otra persona",
};

function valor(v: unknown): string | null {
  if (v === true) return "Sí";
  if (v === false) return "No";
  if (Array.isArray(v)) return v.length ? v.join(", ") : null;
  if (typeof v === "number") return String(v);
  if (typeof v === "string" && v.trim()) return v.replaceAll("_", " ");
  return null;
}

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[13px] font-bold" style={{ color: K.ink }}>{titulo}</h3>
      {children}
    </section>
  );
}

function Datos({ filas }: { filas: [string, string | null][] }) {
  const visibles = filas.filter(([, v]) => v != null);
  if (!visibles.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-3">
      {visibles.map(([k, v]) => (
        <div key={k} className={`min-w-0 ${(v as string).length > 40 ? "col-span-2 sm:col-span-3" : ""}`}>
          <dt className="text-[11.5px]" style={{ color: K.muted }}>{k}</dt>
          <dd className={`break-words text-[13.5px] font-semibold ${(v as string).includes("@") ? "" : "first-letter:uppercase"}`} style={{ color: K.ink }}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Cómo se entra: llaves en portería o quién abre. Sin nombre/teléfono = el inmueble aún no es suyo. */
export function AccesoInfo({ acceso: a, compacto = false }: { acceso: AccesoInmueble | null; compacto?: boolean }) {
  if (!a) return <p className="text-[13px]" style={{ color: K.muted }}>El propietario no indicó cómo se entra. Pregúntaselo al hablar con él.</p>;
  const tel = a.contacto_telefono;
  return (
    <div className={`flex items-start gap-3 rounded-xl ${compacto ? "px-3 py-2" : "p-4"}`} style={{ background: K.surface, border: `1px solid ${K.line}` }} data-testid="acceso-info">
      {a.llaves_porteria
        ? <KeyRound className="mt-0.5 h-5 w-5 shrink-0" style={{ color: K.tealDeep }} />
        : <User className="mt-0.5 h-5 w-5 shrink-0" style={{ color: K.tealDeep }} />}
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed" style={{ color: K.ink }}>
        <p className="font-bold">
          {a.llaves_porteria ? "Las llaves están en la portería" : `${RELACION[a.contacto_relacion ?? ""] ?? "Una persona de contacto"} abre la puerta`}
        </p>
        {!compacto && <p style={{ color: K.muted }}>{a.urbanizacion_cerrada ? "Urbanización cerrada o edificio con portería" : "Sin portería"}</p>}
        {!a.llaves_porteria && (tel ? (
          <p className="flex flex-wrap items-center gap-x-2">
            <span>{a.contacto_nombre}</span>
            <a href={llamarA(tel) ?? undefined} className="inline-flex min-h-[32px] items-center gap-1 font-semibold underline-offset-2 hover:underline" style={{ color: K.tealDeep }}>
              <Phone className="h-3.5 w-3.5" />{tel}
            </a>
          </p>
        ) : (
          <p className="flex items-center gap-1.5" style={{ color: K.muted }}><Lock className="h-3.5 w-3.5 shrink-0" /> Ves quién es cuando el inmueble sea tuyo</p>
        ))}
        {a.horario && <p>Horario para visitas: {a.horario}</p>}
        {a.indicaciones && <p className="break-words">{a.indicaciones}</p>}
      </div>
    </div>
  );
}

function Galeria({ fotos }: { fotos: string[] }) {
  const [i, setI] = useState(0);
  if (!fotos.length) return <div className="grid h-32 place-items-center rounded-xl text-[13px]" style={{ background: K.surface, color: K.muted }}>Sin fotos</div>;
  return (
    <div>
      <a href={fotos[i]} target="_blank" rel="noopener noreferrer" title="Abrir la foto en grande">
        <img src={fotos[i]} alt={`Foto ${i + 1} de ${fotos.length}`} className="aspect-[16/10] w-full rounded-xl object-cover" style={{ background: K.surface }} />
      </a>
      {fotos.length > 1 && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {fotos.map((f, n) => (
            <button key={f + n} type="button" onClick={() => setI(n)} aria-label={`Ver foto ${n + 1}`} aria-current={n === i}
              className="h-14 w-20 shrink-0 overflow-hidden rounded-lg" style={{ outline: n === i ? `2px solid ${K.teal}` : "none", outlineOffset: -2 }}>
              <img src={f} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FichaInmueble({ data: d, ubicacionAproximada = false, sinDeclaraciones = false }: {
  data: FichaInmuebleData; ubicacionAproximada?: boolean;
  /** true si quien la usa ya muestra lo declarado aparte (resumen del pool del realtor). */
  sinDeclaraciones?: boolean;
}) {
  const n = (v: number | null, suf = "") => (v == null ? null : `${v.toLocaleString("es-CO")}${suf}`);
  const caracs = Object.entries(CARACS).map(([k, l]): [string, string | null] => [l, valor(d.caracteristicas?.[k])]);
  const decl = Object.entries(DECLARA).map(([k, l]): [string, string | null] => [l, valor(d.declaraciones?.[k])]);
  const zoom = ubicacionAproximada ? 14 : 16;
  const pin = ubicacionAproximada ? "" : `pin-s+0F8A4F(${d.lon},${d.lat})/`;

  return (
    <div className="grid grid-cols-1 gap-6">
      <Galeria fotos={d.fotos ?? []} />

      <Bloque titulo="Características">
        <Datos filas={[
          ["Área", n(d.area_m2, " m²")], ["Área del lote", n(d.area_lote_m2, " m²")], ["Habitaciones", n(d.habitaciones)],
          ["Baños", n(d.banos)], ["Parqueaderos", n(d.parqueaderos)], ["Estrato", n(d.estrato)],
          ["Antigüedad", ANTIGUEDAD[String(d.caracteristicas?.antiguedad_rango ?? "")] ?? n(d.antiguedad_anios, " años")],
          ["Administración", d.administracion ? `$${d.administracion.toLocaleString("es-CO")}` : null],
          ["Edificio o unidad", d.nombre_edificio],
          ["Amoblado", AMOBLADO[String(d.caracteristicas?.amoblado_tipo ?? "")] ?? valor(d.amoblado)], ["Mascotas", valor(d.mascotas)],
          ["Permite Airbnb", valor(d.permite_airbnb)], ...caracs,
        ]} />
        {!!d.amenidades?.length && <p className="mt-3 text-[13.5px] leading-relaxed" style={{ color: K.ink }}>{d.amenidades.join(" · ")}</p>}
      </Bloque>

      {(d.descripcion || d.titulo) && (
        <Bloque titulo="Descripción del propietario">
          {d.titulo && <p className="mb-1.5 text-[14px] font-semibold" style={{ color: K.ink }}>{d.titulo}</p>}
          {d.descripcion && <p className="max-w-[65ch] whitespace-pre-line break-words text-[13.5px] leading-relaxed" style={{ color: K.ink }}>{d.descripcion}</p>}
        </Bloque>
      )}

      {(d.tour_url || d.video_url) && (
        <p className="flex flex-wrap gap-4 text-[13.5px] font-semibold" style={{ color: K.tealDeep }}>
          {d.tour_url && <a href={d.tour_url} target="_blank" rel="noopener noreferrer" className="underline">Ver recorrido virtual</a>}
          {d.video_url && <a href={d.video_url} target="_blank" rel="noopener noreferrer" className="underline">Ver video</a>}
        </p>
      )}

      <Bloque titulo="Cómo se entra a verlo"><AccesoInfo acceso={d.acceso} /></Bloque>

      <Bloque titulo="Ubicación">
        <p className="mb-2 flex items-start gap-1.5 text-[13.5px]" style={{ color: K.ink }}>
          <MapPin className="mt-0.5 h-4 w-4 shrink-0" style={{ color: K.muted }} />
          {ubicacionAproximada ? "Zona aproximada. Ves la dirección exacta cuando el inmueble sea tuyo." : d.direccion || "Sin dirección escrita"}
        </p>
        {d.lat != null && d.lon != null && MAPBOX_TOKEN && (
          <img loading="lazy" alt="Mapa de la ubicación" className="h-44 w-full rounded-xl object-cover" style={{ background: K.surface }}
            src={`https://api.mapbox.com/styles/v1/mapbox/streets-v12/static/${pin}${d.lon},${d.lat},${zoom}/640x260@2x?access_token=${MAPBOX_TOKEN}`} />
        )}
      </Bloque>

      {!sinDeclaraciones && (
        <Bloque titulo="Lo que declaró el propietario">
          {decl.some(([, v]) => v != null)
            ? <Datos filas={decl} />
            : <p className="text-[13px]" style={{ color: K.muted }}>No respondió preguntas legales (en arriendo son opcionales).</p>}
        </Bloque>
      )}

      {(d.nombre_contacto || d.telefono) && (
        <Bloque titulo="Contacto del propietario">
          <Datos filas={[
            ["Nombre", d.nombre_contacto], ["Teléfono", d.telefono], ["Correo", d.email_contacto], ["Prefiere que lo llamen", d.horario_contacto],
            ["Matrícula inmobiliaria", d.matricula_inmobiliaria], ["Cédula catastral", d.cedula_catastral],
          ]} />
        </Bloque>
      )}
    </div>
  );
}
