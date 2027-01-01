// Cosas que otras personas proponen y esperan tu decisión: eventos, negocios y publicaciones de la
// comunidad. Cada tarjeta muestra TODO lo que mandaron (con quién habló, cómo contactarlo) y deja
// publicar o rechazar —con motivo— sin salir de la pantalla.
import { categoriasHotspot, type CategoriaHotspot } from "@/lib/hotspots";
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Name } from "@/lib/i18n";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { K } from "@/design/tokens";
import { urlReel } from "@/lib/descubre";
import {
  BotonAprobar, BotonRechazar, Bloque, Contacto, Dato, Enlace, MotivoRechazo, NoDeclaro, QueVerificar, VerTodo,
  fmtFecha, fmtFechaHora, hace,
} from "./-fichas";

const soloHttp = (u?: string | null) => (u && /^https?:\/\//i.test(u) ? u : null);

export type Quien = {
  subido_por_nombre?: string | null; subido_por_email?: string | null; subido_por_telefono?: string | null; subido_por_desde?: string | null;
};

export type EventoPend = {
  id: number; titulo: string; categoria: string | null; fecha_inicio: string | null; fecha_fin?: string | null;
  descripcion?: string | null; organizador?: string | null; barrio: string | null; municipio?: string | null;
  url_externo?: string | null; foto_url?: string | null; gratuito?: boolean | null; precio?: number | null;
  max_asistentes?: number | null; created_at?: string | null; version?: string | null;
} & Quien;

export type NegocioPend = {
  id: number; nombre: string; categoria: string | null; descripcion?: string | null; direccion?: string | null;
  telefono?: string | null; whatsapp?: string | null; instagram?: string | null; website?: string | null;
  foto_url?: string | null; barrio: string | null; municipio?: string | null; created_at?: string | null; version?: string | null;
} & Quien;

export type PostPend = {
  id: number; titulo: string; cuerpo?: string | null; autor_nombre: string | null; autor_email: string | null; autor_handle?: string | null;
  imagen_url?: string | null; enlace_url?: string | null; barrio: string | null; municipio: string | null; categoria?: string | null;
  created_at?: string | null;
};

function Quien({ q }: { q: Quien }) {
  if (!q.subido_por_email && !q.subido_por_nombre) return null;
  return (
    <Bloque titulo="Quién lo subió">
      <div className="space-y-1.5 text-xs">
        <div style={{ color: K.ink }}>
          {q.subido_por_nombre ? <b>{q.subido_por_nombre}</b> : <span style={{ color: K.muted }}>Sin nombre en su cuenta</span>}
          {q.subido_por_desde && <span style={{ color: K.muted }}> · cuenta creada {hace(q.subido_por_desde)}</span>}
        </div>
        <Contacto telefono={q.subido_por_telefono} email={q.subido_por_email} />
      </div>
    </Bloque>
  );
}

function Foto({ url, alt }: { url?: string | null; alt: string }) {
  const u = soloHttp(url);
  if (!u) return null;
  return <img src={u} alt={alt} loading="lazy" referrerPolicy="no-referrer" className="max-h-44 w-auto rounded-lg border object-cover" style={{ borderColor: K.line }} />;
}

/** Aprobar / rechazar eventos y negocios. Refresca la bandeja, el contador del menú y las listas de Contenido. */
export function usePendienteAcciones(tipo: "eventos" | "tiendas") {
  const qc = useQueryClient();
  const clave = tipo === "eventos" ? "eventos" : "negocios";
  const run = useMutation({
    mutationFn: ({ id, motivo, version }: { id: number; motivo?: string; version?: string | null; ok: string }) => {
      const url = motivo === undefined
        ? (tipo === "eventos" ? API_ENDPOINTS.adminEventoAprobar(id) : API_ENDPOINTS.adminTiendaAprobar(id))
        : (tipo === "eventos" ? API_ENDPOINTS.adminEventoRechazar(id) : API_ENDPOINTS.adminTiendaRechazar(id));
      return apiFetch<void>(url, { method: "POST", body: JSON.stringify(motivo === undefined ? { version } : { motivo }) });
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["pend", clave] });
      qc.invalidateQueries({ queryKey: ["admin", tipo === "eventos" ? "eventos" : "tiendas"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      toast.success(v.ok);
    },
    // Si quien lo envió lo cambió mientras se revisaba, se recarga la versión nueva.
    onError: (e) => { qc.invalidateQueries({ queryKey: ["pend", clave] }); toast.error((e as Error).message || "No se pudo completar"); },
  });
  const que = tipo === "eventos" ? "Evento" : "Negocio";
  return {
    pendiente: run.isPending,
    publicar: (id: number, version?: string | null) => run.mutate({ id, version, ok: `${que} publicado` }),
    rechazar: (id: number, motivo: string) => run.mutate({ id, motivo, ok: `${que} rechazado` }),
  };
}

function Tarjeta({ titulo, resumen, contacto, abierto, setAbierto, children, publicar, rechazar, pendiente, etiquetaPublicar = "Publicar", ayudaRechazo, testid }: {
  titulo: ReactNode; resumen: ReactNode; contacto?: ReactNode; abierto: boolean; setAbierto: (v: boolean) => void; children: ReactNode;
  publicar?: () => void; rechazar?: (motivo: string) => void; pendiente?: boolean; etiquetaPublicar?: string; ayudaRechazo: string; testid: string;
}) {
  const [rechazando, setRechazando] = useState(false);
  return (
    <div className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid={testid}>
      <div className="flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="min-w-0 space-y-1.5">
          <div className="font-medium" style={{ color: K.ink }}>{titulo}</div>
          <div className="text-[11px]" style={{ color: K.muted }}>{resumen}</div>
          {contacto}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <VerTodo abierto={abierto} onClick={() => setAbierto(!abierto)} etiqueta="Ver todo" />
          {publicar && <BotonAprobar onClick={publicar} disabled={pendiente}>{etiquetaPublicar}</BotonAprobar>}
          {rechazar && <BotonRechazar onClick={() => setRechazando(!rechazando)} disabled={pendiente}>Rechazar</BotonRechazar>}
        </div>
      </div>
      {abierto && <div className="space-y-4 border-t px-3 py-3" style={{ borderColor: K.line, background: K.surface }}>{children}</div>}
      {rechazando && rechazar && (
        <MotivoRechazo ayuda={ayudaRechazo} pendiente={pendiente} onCancelar={() => setRechazando(false)}
          onEnviar={(m) => { rechazar(m); setRechazando(false); }} />
      )}
    </div>
  );
}

export function EventoPendiente({ e, inicialAbierto = false }: { e: EventoPend; inicialAbierto?: boolean }) {
  const [abierto, setAbierto] = useState(inicialAbierto);
  const acc = usePendienteAcciones("eventos");
  const lugar = [e.barrio, e.municipio].filter(Boolean).join(", ");
  const url = soloHttp(e.url_externo);
  return (
    <Tarjeta testid="evento-pendiente" titulo={e.titulo} abierto={abierto} setAbierto={setAbierto}
      resumen={<>{[e.categoria, lugar || null, e.fecha_inicio ? fmtFecha(e.fecha_inicio) : null].filter(Boolean).join(" · ")}{e.created_at ? ` · enviado ${hace(e.created_at)}` : ""}</>}
      contacto={<Contacto telefono={e.subido_por_telefono} email={e.subido_por_email} vacio="Lo subió alguien sin contacto" />}
      pendiente={acc.pendiente} publicar={() => acc.publicar(e.id, e.version)} rechazar={(m) => acc.rechazar(e.id, m)}
      ayudaRechazo="¿Por qué no se publica? Este texto se le dice a quien lo subió (puede corregirlo y reenviarlo).">
      <Foto url={e.foto_url} alt={e.titulo} />
      <Bloque titulo="Lo que mandó">
        <dl className="space-y-1.5">
          <Dato label="Fecha">{e.fecha_inicio ? fmtFechaHora(e.fecha_inicio) : <NoDeclaro />}{e.fecha_fin ? ` → ${fmtFechaHora(e.fecha_fin)}` : ""}</Dato>
          <Dato label="Lugar">{lugar || <NoDeclaro />}</Dato>
          <Dato label="Precio">{e.gratuito === false ? (e.precio ? `$${Number(e.precio).toLocaleString("es-CO")}` : "De pago (sin precio)") : "Gratis"}</Dato>
          <Dato label="Cupo">{e.max_asistentes ?? <NoDeclaro />}</Dato>
          <Dato label="Organiza">{e.organizador || <NoDeclaro />}</Dato>
          <Dato label="Enlace">{url ? <Enlace href={url}>{url}</Enlace> : <NoDeclaro />}</Dato>
          <Dato label="Descripción">{e.descripcion ? <span className="whitespace-pre-line">{e.descripcion}</span> : <NoDeclaro />}</Dato>
        </dl>
      </Bloque>
      <Quien q={e} />
      <QueVerificar items={[
        { texto: "La fecha es futura y tiene sentido." },
        url ? { texto: "El enlace abre y corresponde a este evento." } : { texto: "No trae enlace: no hay dónde comprobar que existe.", aviso: true },
        { texto: "No es publicidad engañosa ni contenido inapropiado." },
      ]} />
    </Tarjeta>
  );
}

const instagramUrl = (h?: string | null) =>
  !h ? null : /^https?:\/\//i.test(h) ? h : `https://instagram.com/${h.replace(/^@/, "").trim()}`;

export function NegocioPendiente({ n, inicialAbierto = false }: { n: NegocioPend; inicialAbierto?: boolean }) {
  const [abierto, setAbierto] = useState(inicialAbierto);
  const acc = usePendienteAcciones("tiendas");
  const lugar = [n.barrio, n.municipio].filter(Boolean).join(", ");
  const web = soloHttp(n.website);
  const ig = instagramUrl(n.instagram);
  return (
    <Tarjeta testid="negocio-pendiente" titulo={<Name>{n.nombre}</Name>} abierto={abierto} setAbierto={setAbierto}
      resumen={<>{[n.categoria, lugar || null].filter(Boolean).join(" · ")}{n.created_at ? ` · enviado ${hace(n.created_at)}` : ""}</>}
      contacto={<Contacto telefono={n.telefono ?? n.whatsapp} email={n.subido_por_email} vacio="Sin teléfono del negocio" />}
      pendiente={acc.pendiente} publicar={() => acc.publicar(n.id, n.version)} rechazar={(m) => acc.rechazar(n.id, m)}
      ayudaRechazo="¿Por qué no se publica? Este texto se le dice al dueño (puede corregirlo y reenviarlo).">
      <Foto url={n.foto_url} alt={n.nombre} />
      <Bloque titulo="Lo que mandó">
        <dl className="space-y-1.5">
          <Dato label="Categoría">{n.categoria || <NoDeclaro />}</Dato>
          <Dato label="Dirección">{n.direccion || <NoDeclaro />}</Dato>
          <Dato label="Barrio">{lugar || <NoDeclaro />}</Dato>
          <Dato label="Teléfono">{n.telefono ? <Contacto telefono={n.telefono} /> : <NoDeclaro />}</Dato>
          {n.whatsapp && n.whatsapp !== n.telefono && <Dato label="WhatsApp"><Contacto telefono={n.whatsapp} /></Dato>}
          <Dato label="Sitio web">{web ? <Enlace href={web}>{web}</Enlace> : <NoDeclaro />}</Dato>
          <Dato label="Instagram">{ig ? <Enlace href={ig}>{n.instagram}</Enlace> : <NoDeclaro />}</Dato>
          <Dato label="Descripción">{n.descripcion ? <span className="whitespace-pre-line">{n.descripcion}</span> : <NoDeclaro />}</Dato>
        </dl>
      </Bloque>
      <Quien q={n} />
      <QueVerificar items={[
        n.telefono || n.whatsapp
          ? { texto: "Llama al teléfono del negocio y confirma que existe y que lo subió su dueño." }
          : { texto: "No dejó teléfono del negocio: no hay cómo confirmar que existe.", aviso: true },
        { texto: "La dirección y el barrio coinciden (el negocio sale en el mapa por su barrio)." },
        web || ig ? { texto: "El sitio web o Instagram abren y son del mismo negocio." } : { texto: "No trae sitio web ni Instagram." },
      ]} />
    </Tarjeta>
  );
}

export function PostPendiente({ p, inicialAbierto = false }: { p: PostPend; inicialAbierto?: boolean }) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(inicialAbierto);
  const [rechazando, setRechazando] = useState(false);
  const run = useMutation({
    mutationFn: ({ id, aprobar, motivo }: { id: number; aprobar: boolean; motivo?: string }) =>
      apiFetch<void>(aprobar ? API_ENDPOINTS.adminPostAprobar(id) : API_ENDPOINTS.adminPostRechazar(id),
        { method: "POST", body: motivo ? JSON.stringify({ motivo }) : undefined }),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["pend", "posts"] });
      qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
      toast.success(v.aprobar ? "Publicación aprobada" : "Publicación rechazada");
    },
    onError: (e) => toast.error((e as Error).message || "No se pudo completar"),
  });
  const lugar = [p.barrio, p.municipio].filter(Boolean).join(", ");
  const enlace = soloHttp(p.enlace_url);
  return (
    <div className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="post-pendiente">
      <div className="flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="min-w-0 space-y-1.5">
          <div className="font-medium" style={{ color: K.ink }}>{p.titulo}</div>
          <div className="text-[11px]" style={{ color: K.muted }}>
            {[p.categoria, lugar || null].filter(Boolean).join(" · ")}{p.created_at ? ` · enviada ${hace(p.created_at)}` : ""}
          </div>
          <Contacto email={p.autor_email} vacio={p.autor_nombre ?? "Autor anónimo"} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <VerTodo abierto={abierto} onClick={() => setAbierto(!abierto)} etiqueta="Leer completa" />
          <BotonAprobar onClick={() => run.mutate({ id: p.id, aprobar: true })} disabled={run.isPending}>Aprobar</BotonAprobar>
          <BotonRechazar onClick={() => setRechazando(!rechazando)} disabled={run.isPending}>Rechazar</BotonRechazar>
        </div>
      </div>
      {abierto && (
        <div className="space-y-3 border-t px-3 py-3" style={{ borderColor: K.line, background: K.surface }}>
          <Foto url={p.imagen_url} alt={p.titulo} />
          <p className="whitespace-pre-line text-xs leading-relaxed" style={{ color: K.ink }}>{p.cuerpo || "Sin texto."}</p>
          <dl className="space-y-1.5">
            <Dato label="Autor">{p.autor_nombre || <NoDeclaro />}{p.autor_handle ? ` (@${p.autor_handle})` : ""}</Dato>
            <Dato label="Enlace">{enlace ? <Enlace href={enlace}>{enlace}</Enlace> : <NoDeclaro />}</Dato>
          </dl>
          <QueVerificar items={[
            { texto: "Habla del barrio o de la ciudad y es útil para los vecinos." },
            { texto: "Sin insultos, datos personales de terceros ni publicidad disfrazada." },
          ]} />
        </div>
      )}
      {rechazando && (
        <MotivoRechazo ayuda="¿Por qué no se publica? Este texto se le dice a quien la escribió." minimo={3}
          pendiente={run.isPending} onCancelar={() => setRechazando(false)}
          onEnviar={(motivo) => { run.mutate({ id: p.id, aprobar: false, motivo }); setRechazando(false); }} />
      )}
    </div>
  );
}

// ── Descubre: ofertas y cambios de ficha ─────────────────────────────────────
export type OfertaPend = {
  id: number; tipo: string; descripcion: string; condiciones: string | null; codigo: string | null; fecha_inicio: string | null; fecha_fin: string | null;
  foto_url: string | null; created_at: string | null; negocio: string; telefono: string | null; email: string | null;
};
export type FichaPend = {
  id: number; negocio: string; email: string | null; created_at: string | null; version: string;
  cambios: { campo: string; antes: string | null; despues: string | null }[];
};

function useDecidir(clave: "ofertas" | "fichas" | "reels" | "hotspots", base: string) {
  const qc = useQueryClient();
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["pend", clave] });
    qc.invalidateQueries({ queryKey: ["admin", "bandeja"] });
    qc.invalidateQueries({ queryKey: ["admin", "tiendas"] });
  };
  return useMutation({
    mutationFn: ({ id, accion, body }: { id: number; accion: "aprobar" | "rechazar"; body?: object }) =>
      apiFetch<void>(`${base}/${id}/${accion}`, { method: "POST", body: body && JSON.stringify(body) }),
    onSuccess: (_d, v) => { refrescar(); toast.success(v.accion === "aprobar" ? "Publicado" : "Rechazado"); },
    // Si el dueño cambió algo mientras se revisaba, se recarga lo último.
    onError: (e) => { refrescar(); toast.error((e as Error).message || "No se pudo completar"); },
  });
}

export function OfertaPendiente({ o }: { o: OfertaPend }) {
  const [abierto, setAbierto] = useState(true);
  const m = useDecidir("ofertas", API_ENDPOINTS.adminOfertas);
  return (
    <Tarjeta testid="oferta-pendiente" titulo={<>{o.tipo} · <Name>{o.negocio}</Name></>} abierto={abierto} setAbierto={setAbierto}
      resumen={o.created_at ? `enviada ${hace(o.created_at)}` : ""} contacto={<Contacto telefono={o.telefono} email={o.email} vacio="Sin contacto" />}
      pendiente={m.isPending} publicar={() => m.mutate({ id: o.id, accion: "aprobar" })} rechazar={(motivo) => m.mutate({ id: o.id, accion: "rechazar", body: { motivo } })}
      ayudaRechazo="¿Por qué no se publica? El dueño lo lee en su perfil y puede enviar otra.">
      <Foto url={o.foto_url} alt={o.tipo} />
      <dl className="space-y-1.5">
        <Dato label="Qué incluye">{o.descripcion}</Dato>
        <Dato label="Condiciones">{o.condiciones || <NoDeclaro />}</Dato>
        <Dato label="Código">{o.codigo || <NoDeclaro />}</Dato>
        <Dato label="Fechas">{o.fecha_inicio ? fmtFecha(o.fecha_inicio) : "Desde que se publique"}{" → "}{o.fecha_fin ? fmtFecha(o.fecha_fin) : "sin fecha de cierre"}</Dato>
      </dl>
      <QueVerificar items={[{ texto: "Se entiende qué recibe la persona y bajo qué condiciones." }, { texto: "No promete algo engañoso ni prohibido." }]} />
    </Tarjeta>
  );
}

export type HotspotPend = { id: number; categoria: CategoriaHotspot; descripcion: string; created_at: string | null; negocio: string; telefono: string | null; foto_url: string | null; email: string | null };

export function HotspotPendiente({ h }: { h: HotspotPend }) {
  const [abierto, setAbierto] = useState(true);
  const m = useDecidir("hotspots", API_ENDPOINTS.adminHotspots);
  const nombre = categoriasHotspot((es) => es)[h.categoria]?.nombre ?? h.categoria;
  return (
    <Tarjeta testid="hotspot-pendiente" titulo={<>{nombre} · <Name>{h.negocio}</Name></>} abierto={abierto} setAbierto={setAbierto}
      resumen={h.created_at ? `enviado ${hace(h.created_at)}` : ""} contacto={<Contacto telefono={h.telefono} email={h.email} vacio="Sin contacto" />}
      pendiente={m.isPending} publicar={() => m.mutate({ id: h.id, accion: "aprobar" })} rechazar={(motivo) => m.mutate({ id: h.id, accion: "rechazar", body: { motivo } })}
      ayudaRechazo="¿Por qué no se publica? El dueño lo lee en su perfil y puede enviar otro.">
      <Foto url={h.foto_url} alt={h.negocio} />
      <dl className="space-y-1.5"><Dato label="Qué ofrece">{h.descripcion}</Dato></dl>
      <QueVerificar items={[{ texto: "El negocio de verdad ofrece lo de esta categoría (llama o mira sus redes)." }, { texto: "Los días, horas y precios que dice son ciertos." }]} />
    </Tarjeta>
  );
}

export type ReelPend = { id: number; plataforma: "tiktok" | "youtube" | "instagram"; video_id: string; titulo: string; barrio: string | null; negocio: string | null; email: string; created_at: string | null };

export function ReelPendiente({ r }: { r: ReelPend }) {
  const [abierto, setAbierto] = useState(true);
  const m = useDecidir("reels", API_ENDPOINTS.adminReels);
  return (
    <Tarjeta testid="reel-pendiente" titulo={r.titulo} abierto={abierto} setAbierto={setAbierto}
      resumen={[r.negocio ?? r.barrio, r.created_at && `enviado ${hace(r.created_at)}`].filter(Boolean).join(" · ")} contacto={<Contacto email={r.email} vacio="Sin contacto" />}
      pendiente={m.isPending} publicar={() => m.mutate({ id: r.id, accion: "aprobar" })} rechazar={(motivo) => m.mutate({ id: r.id, accion: "rechazar", body: { motivo } })}
      ayudaRechazo="¿Por qué no se publica? Quien lo envió lo lee en su perfil.">
      <iframe src={urlReel(r)} title={r.titulo} loading="lazy" allow="autoplay; encrypted-media; fullscreen" className="aspect-[9/16] w-full max-w-[260px] rounded-xl border-0" />
      <QueVerificar items={[{ texto: "Lo que se ve es de Medellín y coincide con el título." }, { texto: "No hay desnudos, violencia, menores expuestos ni datos personales." }, { texto: "Si es de otra persona, tiene permiso para mostrarlo." }]} />
    </Tarjeta>
  );
}

const CAMPO: Record<string, string> = { nombre: "Nombre", descripcion: "Descripción", foto_url: "Foto", instagram: "Instagram", website: "Sitio web" };

export function FichaPendiente({ f }: { f: FichaPend }) {
  const [abierto, setAbierto] = useState(true);
  const m = useDecidir("fichas", API_ENDPOINTS.adminFichas);
  return (
    <Tarjeta testid="ficha-pendiente" titulo={<Name>{f.negocio}</Name>} abierto={abierto} setAbierto={setAbierto} etiquetaPublicar="Aprobar cambios"
      resumen={<>Cambia: {f.cambios.map((c) => CAMPO[c.campo] ?? c.campo).join(", ")}{f.created_at ? ` · enviado ${hace(f.created_at)}` : ""}</>}
      contacto={<Contacto email={f.email} vacio="Sin contacto" />} pendiente={m.isPending}
      publicar={() => m.mutate({ id: f.id, accion: "aprobar", body: { version: f.version } })} rechazar={(motivo) => m.mutate({ id: f.id, accion: "rechazar", body: { motivo, version: f.version } })}
      ayudaRechazo="¿Por qué no se aprueba? La ficha se queda como está hoy.">
      <dl className="space-y-3">
        {f.cambios.map((c) => (
          <Dato key={c.campo} label={CAMPO[c.campo] ?? c.campo}>
            {c.campo === "foto_url" ? <Foto url={c.despues} alt="Foto nueva" /> : (
              <span className="whitespace-pre-line"><s style={{ color: K.muted }}>{c.antes || "vacío"}</s><br /><b>{c.despues || "vacío"}</b></span>
            )}
          </Dato>
        ))}
      </dl>
    </Tarjeta>
  );
}
