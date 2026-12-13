// Tarjetas de contacto del realtor (columna 2 de la ficha). Extraído tal cual de ListingDrawer.tsx (dic 2026).
import { Phone, Shield, User, Calendar, Home, GraduationCap } from "@/lib/icons";
import { AgenteTipoBadges } from "@/components/agentes/agenteShared";
import type { ApiListingAgente, ApiListingAgentes, ApiListingDirecto, ApiListingRepresentante } from "@/lib/adapters";
import { useLang, Name } from "@/lib/i18n";

// ─── Tarjetas de contacto del realtor (columna 2) ───────────────────────────────

export function waLink(agente: ApiListingAgente, listingId: number): string {
  const tel = agente.telefono.replace(/\D/g, "");
  const num = tel.startsWith("57") ? tel : `57${tel}`;
  const link = `${window.location.origin}/map?listing=${listingId}`;
  const text = encodeURIComponent(`Hola ${agente.nombre}, me interesa este inmueble (ID: ${listingId}): ${link}`);
  return `https://wa.me/+${num}?text=${text}`;
}

function licLabel(l: string | { entidad?: string | null; numero?: string | null }): string {
  if (typeof l === "string") return l;
  return [l.entidad, l.numero].filter(Boolean).join(" · ");
}

/** Sellos del agente en los bloques de zona: "Verificado" (si lo es) + los
 *  CERTIFICADOS que tiene (licencias, uno por chip). NO un badge genérico
 *  "Certificado". Se muestra en AMBOS bloques (comuna y barrio). */
/** Badge "Verificado" compacto para ponerlo AL LADO DEL NOMBRE del agente. */
function VerificadoBadge({ compact }: { compact?: boolean }) {
  const sz = compact ? "px-1.5 py-0.5 text-[9.5px]" : "px-2 py-0.5 text-[10px]";
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full font-bold ${sz}`} style={{ background: "#E7F4EC", color: "#0A5C36" }}>
      <Shield className="h-2.5 w-2.5" /> Agente certificado
    </span>
  );
}

// Certificados del agente (licencias, uno por chip). "Verificado" ya va al lado del
// nombre (VerificadoBadge), así que acá solo los certificados. Se muestra en ambos bloques.
function AgenteSellos({ licencias, compact }: { licencias?: ApiListingAgente["licencias"]; compact?: boolean }) {
  const lics = (licencias ?? []).map(licLabel).filter(Boolean);
  if (lics.length === 0) return null;
  const sz = compact ? "px-1.5 py-0.5 text-[9.5px]" : "px-2 py-0.5 text-[10px]";
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {lics.map((l) => (
        <span key={l} className={`inline-flex items-center gap-1 rounded-full font-semibold ${sz}`} style={{ background: "#F3F0E8", color: "#5B5F5C" }}>
          <GraduationCap className="h-2.5 w-2.5" /> {l}
        </span>
      ))}
    </div>
  );
}

/** Href al perfil del agente con el inmueble en contexto (pre-llena el form + link al
 *  inmueble en el mensaje). null si el agente no tiene perfil (fuentes sin registrar).
 *  El perfil resuelve por slug o id. */
function agentePerfilHref(a: { slug?: string | null; id?: string | null }, listingId: number): string | null {
  const key = a.slug || a.id;
  return key ? `/agentes/${key}?listing=${listingId}` : null;
}

/** Envuelve el avatar en un enlace al perfil si lo hay; si no, un div (mismo look). */
function PerfilLinkWrap({ href, nombre, className, style, children }: {
  href: string | null; nombre: string; className: string; style: React.CSSProperties; children: React.ReactNode;
}) {
  return href
    ? <a href={href} aria-label={`Ver perfil de ${nombre}`} className={`${className} transition hover:opacity-90`} style={style}>{children}</a>
    : <div className={className} style={style}>{children}</div>;
}

/** Realtor de comuna — patrocinio principal ($1k), tarjeta prominente. El de
 *  barrio (secundario) aparece discreto como un botón al lado, estilo agendar. */
function RealtorPrimaryCard({
  listingId, agente, onSchedule, onContactWa,
}: { listingId: number; agente: ApiListingAgente; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null) => void }) {
  const esComuna = agente.zona_nivel === "comuna";
  // Agente de zona patrocinada con perfil → foto y nombre llevan a /agentes/<id> con
  // el inmueble en contexto (pre-llena el form + link al inmueble en el mensaje).
  const perfilHref = agentePerfilHref(agente, listingId);
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "1px solid #0F8A4F", background: "#FFFFFF", boxShadow: "0 4px 16px rgba(29,158,117,0.12)" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <PerfilLinkWrap href={perfilHref} nombre={agente.nombre} className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full" style={{ background: "#E7F4EC", border: "2px solid #0F8A4F" }}>
          {agente.foto_url
            ? <img src={agente.foto_url} alt={agente.nombre} className="h-full w-full object-cover" />
            : <User className="h-7 w-7" style={{ color: "#0F8A4F" }} />}
        </PerfilLinkWrap>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {perfilHref
              ? <a href={perfilHref} className="min-w-0 truncate text-base font-bold hover:underline" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></a>
              : <div className="min-w-0 truncate text-base font-bold" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></div>}
            {agente.verificado && <VerificadoBadge />}
          </div>
          <div className="flex items-center gap-1 text-[11px] font-semibold" style={{ color: "#0A5C36" }}>
            <Shield className="h-3 w-3" /> Agente de la {esComuna ? "comuna" : "zona"}
          </div>
          <AgenteSellos licencias={agente.licencias} />
        </div>
      </div>
      <div className="space-y-2 px-4 pb-4">
        <a
          href={waLink(agente, listingId)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onContactWa(agente.zona_nivel as "barrio" | "comuna", agente.id)}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          <Phone className="h-4 w-4" /> Contactar
        </a>
        <button
          onClick={() => onSchedule()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}
        >
          <Calendar className="h-4 w-4" /> Agendar visita
        </button>
      </div>
    </div>
  );
}

/** Fallback sin patrocinio: contacto genérico del equipo. */
function RealtorFallbackCard({ waUrl, onSchedule, onContactWa }: { waUrl: string; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null) => void }) {
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full" style={{ background: "#E7F4EC" }}>
          <User className="h-6 w-6" style={{ color: "#0F8A4F" }} />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-semibold" style={{ color: "#111418" }}>Equipo Medellín Social</div>
          <div className="text-[11px]" style={{ color: "#5B5F5C" }}>Contacto</div>
        </div>
      </div>
      <div className="space-y-2 px-4 pb-4">
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onContactWa()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90"
          style={{ background: "#0F8A4F" }}
        >
          <Phone className="h-4 w-4" /> Contactar
        </a>
        <button
          onClick={() => onSchedule()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}
        >
          <Calendar className="h-4 w-4" /> Agendar visita
        </button>
      </div>
    </div>
  );
}

/** Agente registrado que representa el anuncio (Programa de agentes): perfil, etiquetas
 *  de estado (enlazadas a la guía) y contacto. Reemplaza a los realtors de zona. */
function RepresentanteCard({ listingId, rep, onSchedule, onContactWa }: {
  listingId: number; rep: ApiListingRepresentante; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null) => void;
}) {
  const { lang } = useLang();
  const en = lang === "en";
  const certificado = rep.tipos.includes("certified");
  // Perfil del agente con el inmueble en contexto → el form de contacto se pre-llena
  // y el mensaje trae el link directo a ESTE inmueble. Foto y nombre llevan al perfil.
  const perfilHref = `/agentes/${rep.slug || rep.id}?listing=${listingId}`;
  return (
    <div className="overflow-hidden rounded-2xl" data-testid="agente-representante" style={{ border: "1px solid #0F8A4F", background: "#FFFFFF", boxShadow: "0 4px 16px rgba(29,158,117,0.12)" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-3">
        <a href={perfilHref} aria-label={`Ver perfil de ${rep.nombre}`} className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-full transition hover:opacity-90" style={{ background: "#E7F4EC", border: "2px solid #0F8A4F" }}>
          {rep.foto_url ? <img src={rep.foto_url} alt={rep.nombre} className="h-full w-full object-cover" /> : <User className="h-7 w-7" style={{ color: "#0F8A4F" }} />}
        </a>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <a href={perfilHref} className="min-w-0 truncate text-base font-bold hover:underline" style={{ color: "#111418" }}><Name>{rep.nombre}</Name></a>
            {(rep.verificado || certificado) && <VerificadoBadge />}
          </div>
          {rep.agencia_nombre && <div className="truncate text-[11px]" style={{ color: "#5B5F5C" }}><Name>{rep.agencia_nombre}</Name></div>}
          <div className="text-[11px] font-semibold" style={{ color: "#0A5C36" }}>
            {certificado ? (en ? "Listed by a certified agent" : "Publicado por un agente certificado") : (en ? "Representing agent" : "Agente representante")}
          </div>
          <AgenteSellos licencias={rep.licencias} />
        </div>
      </div>
      <div className="px-4 pb-2"><AgenteTipoBadges tipos={rep.tipos} preferente={rep.preferente} size="xs" linked /></div>
      <div className="space-y-2 px-4 pb-4 pt-1">
        <a href={waLink({ nombre: rep.nombre, telefono: rep.telefono, zona_nivel: "barrio" }, listingId)} target="_blank" rel="noopener noreferrer" onClick={() => onContactWa()}
          className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: "#0F8A4F" }}>
          <Phone className="h-4 w-4" /> {en ? "Contact" : "Contactar"}
        </a>
        <button onClick={() => onSchedule()} className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
          style={{ border: "1px solid #0F8A4F", color: "#0A5C36", background: "#E7F4EC" }}>
          <Calendar className="h-4 w-4" /> {en ? "Schedule a visit" : "Agendar visita"}
        </button>
      </div>
    </div>
  );
}

/** Dueño directo (sin realtor): mensaje fijo (SIN X de cerrar) + contacto del dueño
 *  que capturamos al subir el listing. No participa ningún agente. */
function DirectoDuenoCard({ directo, listingId }: { directo: ApiListingDirecto; listingId: number }) {
  const tel = (directo.telefono ?? "").replace(/\D/g, "");
  const waNum = tel ? (tel.startsWith("57") ? tel : `57${tel}`) : null;
  const waText = encodeURIComponent(`Hola, me interesa este inmueble (ID: ${listingId}).`);
  return (
    <div className="overflow-hidden rounded-2xl" style={{ border: "1px solid #E5E0D5", background: "#FFFFFF" }}>
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center gap-2 text-sm font-bold" style={{ color: "#111418" }}>
          <Home className="h-4 w-4" style={{ color: "#5B5F5C" }} /> Directo con el dueño
        </div>
        <p className="mt-1 text-[12.5px] leading-snug" style={{ color: "#5B5F5C" }}>
          Este inmueble lo vende directamente su propietario, sin agente inmobiliario. Escríbele:
        </p>
      </div>
      <div className="space-y-2 px-4 pb-4">
        {waNum && (
          <a href={`https://wa.me/+${waNum}?text=${waText}`} target="_blank" rel="noopener noreferrer"
            className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-90" style={{ background: "#25D366" }}>
            <Phone className="h-4 w-4" /> WhatsApp{directo.nombre ? <> · <Name>{directo.nombre}</Name></> : ""}
          </a>
        )}
        {directo.telefono && (
          <a href={`tel:${directo.telefono}`} className="flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold transition hover:opacity-90"
            style={{ border: "1px solid #E5E0D5", color: "#111418" }}>
            <Phone className="h-4 w-4" style={{ color: "#5B5F5C" }} /> {directo.telefono}
          </a>
        )}
        {directo.email && (
          <a href={`mailto:${directo.email}`} className="block w-full truncate text-center text-[13px] font-medium transition hover:opacity-80" style={{ color: "#5B5F5C" }}>
            {directo.email}
          </a>
        )}
      </div>
    </div>
  );
}

/** Bloque 2 (barrio): tarjeta más pequeña, debajo de la de comuna. Contactar +
 *  Agendar (botón chico y discreto — secundario frente al de comuna). */
function RealtorSecondaryCard({ listingId, agente, onSchedule, onContactWa }: { listingId: number; agente: ApiListingAgente; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null) => void }) {
  const perfilHref = agentePerfilHref(agente, listingId);
  return (
    <div className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ border: "0.5px solid #E5E0D5", background: "#FFFFFF" }}>
      <PerfilLinkWrap href={perfilHref} nombre={agente.nombre} className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full" style={{ background: "#F3F0E8" }}>
        {agente.foto_url ? <img src={agente.foto_url} alt={agente.nombre} className="h-full w-full object-cover" /> : <User className="h-4 w-4" style={{ color: "#5B5F5C" }} />}
      </PerfilLinkWrap>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          {perfilHref
            ? <a href={perfilHref} className="min-w-0 truncate text-[13px] font-semibold hover:underline" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></a>
            : <div className="min-w-0 truncate text-[13px] font-semibold" style={{ color: "#111418" }}><Name>{agente.nombre}</Name></div>}
          {agente.verificado && <VerificadoBadge compact />}
        </div>
        <div className="text-[11px]" style={{ color: "#6E726E" }}>Agente del barrio</div>
        <AgenteSellos licencias={agente.licencias} compact />
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button type="button" onClick={() => onSchedule(agente)} aria-label={`Agendar visita con ${agente.nombre}`}
          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition hover:bg-black/[0.04]" style={{ border: "0.5px solid #E5E0D5", color: "#5B5F5C" }}>
          <Calendar className="h-3.5 w-3.5" /> Agendar
        </button>
        <a href={waLink(agente, listingId)} target="_blank" rel="noopener noreferrer" onClick={() => onContactWa(agente.zona_nivel as "barrio" | "comuna", agente.id)}
          className="rounded-lg px-3 py-1.5 text-[12px] font-semibold transition hover:opacity-85" style={{ border: "1px solid #0F8A4F", color: "#0A5C36" }}>
          Contactar
        </a>
      </div>
    </div>
  );
}

/** Columna 2 completa. Prioridad: dueño directo → agente representante → 2 bloques de
 *  zona (comuna arriba + barrio abajo más chico) → fallback. Más el aviso "agente no
 *  registrado" en anuncios importados. */
export function RealtorColumn({
  listingId, agentes, waUrl, onSchedule, onContactWa, importado = false, onAgenteInfo,
}: { listingId: number; agentes?: ApiListingAgentes | null; waUrl: string; onSchedule: (a?: ApiListingAgente) => void; onContactWa: (zona?: "barrio" | "comuna", agentId?: string | null) => void;
     importado?: boolean; onAgenteInfo?: () => void }) {
  // 1) Dueño directo (sin realtor) — gana sobre todo, sin X.
  if (agentes?.directo) return <DirectoDuenoCard directo={agentes.directo} listingId={listingId} />;
  // 2) Agente representante del anuncio.
  const rep = agentes?.representante ?? null;
  if (rep) return <RepresentanteCard listingId={listingId} rep={rep} onSchedule={onSchedule} onContactWa={onContactWa} />;
  // 3) Dos bloques: comuna (arriba, principal) + barrio (abajo, más chico).
  const comuna = agentes?.comuna ?? null;
  const barrio = agentes?.barrio ?? null;
  let card: React.ReactNode;
  if (!comuna && !barrio) {
    card = <RealtorFallbackCard waUrl={waUrl} onSchedule={onSchedule} onContactWa={onContactWa} />;
  } else if (comuna) {
    card = (
      <div className="space-y-2">
        <RealtorPrimaryCard listingId={listingId} agente={comuna} onSchedule={onSchedule} onContactWa={onContactWa} />
        {barrio && <RealtorSecondaryCard listingId={listingId} agente={barrio} onSchedule={onSchedule} onContactWa={onContactWa} />}
      </div>
    );
  } else {
    // Solo barrio → sube a principal.
    card = <RealtorPrimaryCard listingId={listingId} agente={barrio!} onSchedule={onSchedule} onContactWa={onContactWa} />;
  }
  // Botón "Información del agente" eliminado por pedido: el card de realtor basta.
  return card;
}
