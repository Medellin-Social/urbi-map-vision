// Secciones de la consola admin, extraídas para que el shell (/consola) las componga
// junto con la Bandeja, el candado de entrada y Embajadores. Un solo cambio de look:
// el contenido de cada sección es el del panel anterior, verificado y sin tocar su API.
import { esDeConsumo } from "@/lib/descubre";
import { FichaInmueble, type FichaInmuebleData } from "@/components/FichaInmueble";
import { Name } from "@/lib/i18n";
import { formatMoney } from "@/lib/format";
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Users, ShieldCheck, Eye, Heart, Calculator, GitCompare, Check, X, Ban,
  Building2, CreditCard, MapPinned, Plus, Trash2, Lock, KeyRound,
  Activity, Store, Search, ChevronLeft, ChevronRight,
} from "@/lib/icons";
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, LabelList,
} from "recharts";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import { toast } from "sonner";
import { K as TOKENS } from "@/design/tokens";
import {
  usePasswordPrompt, useAgenteAcciones, AgentePendiente, DatosAgente, Contacto, AvisoCorreo, Nota, Dato, Bloque,
  VerTodo, BotonAprobar, BotonRechazar, MotivoRechazo, Enlace, NoDeclaro, QueVerificar, hace, fmtFechaHora,
  type Agente,
} from "./-fichas";

const K = TOKENS;

export function AccessError({ error }: { error: unknown }) {
  const msg = String((error as Error)?.message ?? "");
  if (/403|no autorizado/i.test(msg))
    return <p className="text-sm" style={{ color: K.coral }}>Acceso solo para administradores.</p>;
  return <p className="text-sm" style={{ color: K.coral }}>No se pudo cargar. {msg}</p>;
}

function Kpi({ icon, value, label, accent }: { icon: React.ReactNode; value: number | string; label: string; accent?: string }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <div className="mb-1" style={{ color: accent ?? K.muted }}>{icon}</div>
      <div className="text-2xl font-bold" style={{ color: K.ink, fontFamily: K.serif }}>{value}</div>
      <div className="text-xs" style={{ color: K.muted }}>{label}</div>
    </div>
  );
}

// ── Gráficas — un solo hue por gráfica (job = magnitud/tendencia, no identidad) ─
const chartTick = { fontSize: 11, fill: K.muted };

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <div className="mb-3">
        <div className="text-sm font-semibold" style={{ color: K.ink }}>{title}</div>
        {subtitle && <div className="text-xs" style={{ color: K.muted }}>{subtitle}</div>}
      </div>
      {children}
    </div>
  );
}

function ChartTooltip({ active, payload, label, suffix }: { active?: boolean; payload?: { value: number }[]; label?: string; suffix?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border px-3 py-2 text-xs shadow-sm" style={{ borderColor: K.line, background: "#FFFFFF" }}>
      <div style={{ color: K.muted }}>{label}</div>
      <div className="font-semibold" style={{ color: K.ink }}>{payload[0].value.toLocaleString("es-CO")}{suffix ?? ""}</div>
    </div>
  );
}

function TrendLine({ data, xKey, yKey, suffix }: { data: Record<string, unknown>[]; xKey: string; yKey: string; suffix?: string }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <LineChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid stroke={K.line} vertical={false} />
        <XAxis dataKey={xKey} tick={chartTick} axisLine={{ stroke: K.line }} tickLine={false}
          tickFormatter={(v: string) => v.slice(5)} interval="preserveStartEnd" />
        <YAxis tick={chartTick} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
        <Tooltip content={<ChartTooltip suffix={suffix} />} />
        <Line type="monotone" dataKey={yKey} stroke={K.teal} strokeWidth={2}
          strokeLinecap="round" strokeLinejoin="round" dot={false} activeDot={{ r: 4, fill: K.teal, stroke: "#FFFFFF", strokeWidth: 2 }} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function TrendBars({ data, xKey, yKey, suffix }: { data: Record<string, unknown>[]; xKey: string; yKey: string; suffix?: string }) {
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid stroke={K.line} vertical={false} />
        <XAxis dataKey={xKey} tick={chartTick} axisLine={{ stroke: K.line }} tickLine={false}
          tickFormatter={(v: string) => v.slice(5)} interval="preserveStartEnd" />
        <YAxis tick={chartTick} axisLine={false} tickLine={false} width={36} allowDecimals={false} />
        <Tooltip content={<ChartTooltip suffix={suffix} />} cursor={{ fill: K.surface }} />
        <Bar dataKey={yKey} fill={K.teal} radius={[4, 4, 0, 0]} maxBarSize={22} />
      </BarChart>
    </ResponsiveContainer>
  );
}

function RankBars({ items, height }: { items: { label: string; value: number }[]; height?: number }) {
  return (
    <ResponsiveContainer width="100%" height={height ?? Math.max(120, items.length * 34)}>
      <BarChart data={items} layout="vertical" margin={{ top: 4, right: 28, left: 0, bottom: 4 }}>
        <XAxis type="number" hide />
        <YAxis type="category" dataKey="label" tick={chartTick} axisLine={false} tickLine={false} width={110} />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: K.surface }} />
        <Bar dataKey="value" fill={K.teal} radius={[0, 4, 4, 0]} maxBarSize={18}>
          <LabelList dataKey="value" position="right" style={{ fill: K.muted, fontSize: 11 }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// ── Overview ─────────────────────────────────────────────────────────────────
type Dashboard = {
  negocio: {
    realtors: Record<string, number>;
    listings: Record<string, number>;
    suscripciones: Record<string, number>;
    sponsorships_activos: number;
  };
  usuarios: { total: number; activos_7dias: number; activos_30dias: number; nuevos_hoy: number; nuevos_7dias: number; nuevos_30dias: number };
  perfiles: {
    por_objetivo: Record<string, number>;
    por_riesgo: Record<string, number>;
    por_presupuesto: Record<string, number>;
  };
  comportamiento: { total_simulaciones: number; total_comparaciones: number; total_vistas_barrio: number; total_favoritos: number; barrios_top10: { nombre: string; visitas: number }[]; municipios_top5: { municipio: string; visitas: number }[] };
  registros_por_dia: { fecha: string; count: number }[];
  actividad_por_dia: { fecha: string; acciones: number }[];
};

const LABELS_OBJETIVO: Record<string, string> = {
  airbnb: "Airbnb / renta corta", nomadas: "Nómadas digitales", mediano_plazo: "Mediano plazo",
  largo_plazo: "Largo plazo", mixto: "Mixto",
};
const LABELS_RIESGO: Record<string, string> = { conservador: "Conservador", moderado: "Moderado", agresivo: "Agresivo" };
const LABELS_PRESUPUESTO: Record<string, string> = {
  menos_200M: "< $200M", "200M_500M": "$200M – 500M", "500M_1000M": "$500M – 1.000M", mas_1000M: "> $1.000M",
};
const toRankItems = (rec: Record<string, number>, labels: Record<string, string>) =>
  Object.entries(rec).filter(([, v]) => v > 0).map(([k, v]) => ({ label: labels[k] ?? k, value: v }));

function OverviewTab({ data }: { data?: Dashboard }) {
  if (!data) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  const { usuarios: u, comportamiento: c, negocio: n, perfiles: p, registros_por_dia, actividad_por_dia } = data;
  const subsTotal = Object.values(n.suscripciones).reduce((s, x) => s + x, 0);
  return (
    <div className="space-y-6">
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Negocio</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi icon={<ShieldCheck className="h-4 w-4" />} accent={K.teal} value={n.realtors.activo ?? 0} label={`agentes inmobiliarios activos (${n.realtors.pendiente ?? 0} pend.)`} />
          <Kpi icon={<CreditCard className="h-4 w-4" />} accent={K.fucsia} value={subsTotal} label={`suscripciones (${n.suscripciones.pro ?? 0} pro · ${n.suscripciones.agente ?? 0} agente)`} />
          <Kpi icon={<Building2 className="h-4 w-4" />} value={n.listings.publicado ?? 0} label={`listings publicados (${n.listings.en_revision ?? 0} en revisión)`} />
          <Kpi icon={<MapPinned className="h-4 w-4" />} value={n.sponsorships_activos} label="zonas patrocinadas activas" />
        </div>
      </div>
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Usuarios</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Kpi icon={<Users className="h-4 w-4" />} value={u.total} label="total" />
          <Kpi icon={<Users className="h-4 w-4" />} value={u.activos_7dias} label="activos 7d" />
          <Kpi icon={<Users className="h-4 w-4" />} value={u.activos_30dias} label="activos 30d" />
          <Kpi icon={<Users className="h-4 w-4" />} value={u.nuevos_hoy} label="nuevos hoy" />
          <Kpi icon={<Users className="h-4 w-4" />} value={u.nuevos_7dias} label="nuevos 7d" />
          <Kpi icon={<Users className="h-4 w-4" />} value={u.nuevos_30dias} label="nuevos 30d" />
        </div>
      </div>
      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Actividad</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi icon={<Calculator className="h-4 w-4" />} value={c.total_simulaciones} label="simulaciones" />
          <Kpi icon={<GitCompare className="h-4 w-4" />} value={c.total_comparaciones} label="comparaciones" />
          <Kpi icon={<Eye className="h-4 w-4" />} value={c.total_vistas_barrio} label="vistas barrio" />
          <Kpi icon={<Heart className="h-4 w-4" />} value={c.total_favoritos} label="favoritos" />
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Crecimiento</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <ChartCard title="Registros nuevos" subtitle="Últimos 30 días">
            {registros_por_dia?.length ? <TrendLine data={registros_por_dia} xKey="fecha" yKey="count" suffix=" registros" />
              : <p className="text-xs" style={{ color: K.muted }}>Sin registros en el rango.</p>}
          </ChartCard>
          <ChartCard title="Acciones de usuarios" subtitle="Últimos 14 días · simulaciones + comparaciones + vistas">
            {actividad_por_dia?.length ? <TrendBars data={actividad_por_dia} xKey="fecha" yKey="acciones" suffix=" acciones" />
              : <p className="text-xs" style={{ color: K.muted }}>Sin actividad en el rango.</p>}
          </ChartCard>
        </div>
      </div>

      <div>
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Perfiles de inversión</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <ChartCard title="Objetivo">
            {toRankItems(p.por_objetivo, LABELS_OBJETIVO).length
              ? <RankBars items={toRankItems(p.por_objetivo, LABELS_OBJETIVO)} />
              : <p className="text-xs" style={{ color: K.muted }}>Sin datos.</p>}
          </ChartCard>
          <ChartCard title="Perfil de riesgo">
            {toRankItems(p.por_riesgo, LABELS_RIESGO).length
              ? <RankBars items={toRankItems(p.por_riesgo, LABELS_RIESGO)} />
              : <p className="text-xs" style={{ color: K.muted }}>Sin datos.</p>}
          </ChartCard>
          <ChartCard title="Presupuesto">
            {toRankItems(p.por_presupuesto, LABELS_PRESUPUESTO).length
              ? <RankBars items={toRankItems(p.por_presupuesto, LABELS_PRESUPUESTO)} />
              : <p className="text-xs" style={{ color: K.muted }}>Sin datos.</p>}
          </ChartCard>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {c.barrios_top10?.length > 0 && (
          <div>
            <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Barrios más vistos</h2>
            <div className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
              {c.barrios_top10.slice(0, 8).map((b, i) => (
                <div key={i} className="flex items-center justify-between border-b px-4 py-2 text-sm last:border-0" style={{ borderColor: K.line }}>
                  <span style={{ color: K.ink }}>{i + 1}. <Name>{b.nombre}</Name></span>
                  <span style={{ color: K.muted }}>{b.visitas} vistas</span>
                </div>
              ))}
            </div>
          </div>
        )}
        {c.municipios_top5?.length > 0 && (
          <ChartCard title="Municipios más vistos">
            <RankBars items={c.municipios_top5.map((m) => ({ label: m.municipio, value: m.visitas }))} />
          </ChartCard>
        )}
      </div>
    </div>
  );
}

// ── Listings de propietarios ──────────────────────────────────────────────────
export type ListingRevision = {
  id: string;
  tipo_operacion: string;
  tipo_inmueble: string;
  precio_cop: number;
  barrio: string | null;
  municipio: string | null;
  nombre_contacto: string | null;
  telefono: string | null;
  email_contacto: string | null;
  created_at: string;
  duplicados: { fuente: string; precio_cop: number; area_m2: number; map_id: number }[] | null;
  // De dónde llegó y quién es el dueño: lo que el equipo necesita para decidir.
  directo_dueno?: boolean;
  origen?: "directo" | "pool_sin_agente" | "zona_sin_agentes";
  email_cuenta?: string | null;
  otros_publicados?: number;
} & FichaInmuebleData;

type ListingEnManos = {
  id: string; tipo_operacion: string; tipo_inmueble: string; precio_cop: number; barrio: string | null; municipio: string | null;
  titulo: string | null; nombre_contacto: string | null; telefono: string | null; email_contacto: string | null; created_at: string;
  agente_id: string | null; agente_nombre: string | null; agente_email: string | null; agente_telefono: string | null;
  agentes_interesados: number; horas_esperando: number; horas_para_revision: number | null; foto: string | null;
};

const primeraMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const fmtCOP = (n: number) =>
  formatMoney(n, "COP", "es", { suffix: false });

const ORIGEN: Record<NonNullable<ListingRevision["origen"]>, { etiqueta: string; porque: string }> = {
  directo: {
    etiqueta: "Dueño directo",
    porque: "El dueño eligió vender sin agente. Ningún agente lo revisa: solo sale en el mapa si tú lo apruebas.",
  },
  zona_sin_agentes: {
    etiqueta: "Zona sin agentes",
    porque: "En su zona no hay agentes que lo tomen, por eso llegó a ti.",
  },
  pool_sin_agente: {
    etiqueta: "Ningún agente lo tomó",
    porque: "Pidió agente, pero pasó el plazo sin que alguno se lo quedara. Si apruebas, sale sin agente; si un agente se lo queda antes, sale con él.",
  },
};

export function ListingRevisionCard({ l, inicialAbierto = false }: { l: ListingRevision; inicialAbierto?: boolean }) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState(inicialAbierto);
  const [rechazando, setRechazando] = useState(false);
  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["admin", "listings-revision"] });
    qc.invalidateQueries({ queryKey: ["pend", "listings"] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
  };
  const aprobar = useMutation({
    mutationFn: () => apiFetch<void>(API_ENDPOINTS.adminListingAprobar(l.id), { method: "POST" }),
    onSuccess: () => { refrescar(); toast.success("Listing publicado en el mapa"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo aprobar"),
  });
  const rechazar = useMutation({
    mutationFn: (motivo: string) =>
      apiFetch<void>(API_ENDPOINTS.adminListingRechazar(l.id), { method: "POST", body: JSON.stringify({ motivo }) }),
    onSuccess: () => { refrescar(); setRechazando(false); toast.success("Listing rechazado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo rechazar"),
  });
  const origen = l.origen ? ORIGEN[l.origen] : null;
  const ocupado = aprobar.isPending || rechazar.isPending;
  const verificar = [
    { texto: "Llama al teléfono de contacto y confirma que es el dueño del inmueble." },
    l.matricula_inmobiliaria
      ? { texto: `Matrícula ${l.matricula_inmobiliaria}: compárala con el certificado de tradición.` }
      : { texto: "No declaró matrícula inmobiliaria: pídela si quieres dar fe del inmueble.", aviso: true as const },
    (l.fotos?.length ?? 0) >= 3
      ? { texto: "Las fotos corresponden al inmueble y a la zona." }
      : { texto: "Tiene pocas fotos: considera pedir más antes de publicar.", aviso: true as const },
  ];

  return (
    <div className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="listing-revision">
      {!!l.duplicados?.length && (
        <div role="alert" className="m-3 mb-0 rounded-lg p-3 text-[13px] leading-relaxed" style={{ background: K.coralLight, color: K.ink }}>
          <strong>Puede estar repetido.</strong> Hay {l.duplicados.length === 1 ? "un inmueble parecido" : `${l.duplicados.length} inmuebles parecidos`} a menos de 100 m:{" "}
          {l.duplicados.map((d, i) => (
            <span key={d.map_id}>{i > 0 && ", "}
              <a href={`/map?listing=${d.map_id}`} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{fmtCOP(d.precio_cop)} · {d.area_m2} m² ({d.fuente})</a>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold" style={{ color: K.ink }}>{primeraMayuscula(`${l.tipo_inmueble} en ${l.tipo_operacion}`)} · {fmtCOP(l.precio_cop)}</span>
            {origen && <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: K.tealLight, color: K.tealDeep }}>{origen.etiqueta}</span>}
          </div>
          <div className="text-[11px]" style={{ color: K.muted }}>
            {[l.barrio, l.municipio].filter(Boolean).join(", ") || "Sin barrio"} · enviado {hace(l.created_at)}
          </div>
          <div className="text-xs" style={{ color: K.ink }}>{l.nombre_contacto ?? "Sin nombre de contacto"}</div>
          <Contacto telefono={l.telefono} email={l.email_contacto} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <VerTodo abierto={abierto} onClick={() => setAbierto(!abierto)} etiqueta="Ver toda la información" />
          <BotonAprobar onClick={() => aprobar.mutate()} disabled={ocupado}>Aprobar y publicar</BotonAprobar>
          <BotonRechazar onClick={() => setRechazando(!rechazando)} disabled={ocupado}>Rechazar</BotonRechazar>
        </div>
      </div>
      {abierto && (
        <div className="space-y-4 border-t px-3 py-3" style={{ borderColor: K.line, background: K.surface }}>
          {origen && <Nota titulo={`Por qué está aquí: ${origen.etiqueta.toLowerCase()}`}>{origen.porque}</Nota>}
          <Bloque titulo="Quién lo envió">
            <dl className="space-y-1.5">
              <Dato label="Contacto">{l.nombre_contacto ?? <NoDeclaro />}</Dato>
              <Dato label="Cuenta">{l.email_cuenta ?? "Sin cuenta vinculada"}</Dato>
              <Dato label="Otros publicados">{l.otros_publicados ? `${l.otros_publicados} publicado${l.otros_publicados > 1 ? "s" : ""} antes` : "Es su primer listing"}</Dato>
              {l.horario_contacto && <Dato label="Horario">{l.horario_contacto}</Dato>}
            </dl>
          </Bloque>
          <Bloque titulo="El inmueble"><div className="max-w-3xl"><FichaInmueble data={l} /></div></Bloque>
          <QueVerificar items={verificar} />
          <Nota titulo="Qué pasa con cada botón">
            <b>Aprobar y publicar</b>: sale en el mapa al instante con el sello «Verificada» (das fe de él) y se le avisa al dueño.{" "}
            <b>Rechazar</b>: no sale; el dueño recibe tu motivo y puede corregirlo.
          </Nota>
        </div>
      )}
      {rechazando && (
        <MotivoRechazo ayuda="¿Por qué no se publica? Este texto se le dice al dueño."
          pendiente={ocupado} onCancelar={() => setRechazando(false)} onEnviar={(m) => rechazar.mutate(m)} />
      )}
    </div>
  );
}

function ListingsEnManos() {
  const { data, isLoading, error } = useQuery<ListingEnManos[]>({
    queryKey: ["admin", "listings-en-manos"],
    queryFn: () => apiFetch<ListingEnManos[]>(API_ENDPOINTS.adminListingsEnManosDeAgente),
  });
  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error) return <AccessError error={error} />;
  return (
    <div className="space-y-3">
      <Nota titulo="Qué es esto">
        Propietarios que pidieron un agente. Los agentes de su zona los ven y uno se lo queda cuando el dueño le da permiso: ese
        agente lo publica. Tú no tienes que aprobar nada aquí, solo vigilar. Si en 24 horas ningún agente se lo queda, pasa solo a
        «En revisión».
      </Nota>
      {!data?.length && <p className="text-sm" style={{ color: K.muted }}>No hay listings esperando a un agente. ✓</p>}
      {data?.map((l) => (
        <div key={l.id} className="rounded-xl border p-3" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="listing-en-manos">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1.5">
              <div className="font-semibold" style={{ color: K.ink }}>{primeraMayuscula(`${l.tipo_inmueble} en ${l.tipo_operacion}`)} · {fmtCOP(l.precio_cop)}</div>
              <div className="text-[11px]" style={{ color: K.muted }}>
                {[l.barrio, l.municipio].filter(Boolean).join(", ") || "Sin barrio"} · llegó {hace(l.created_at)}
              </div>
              <div className="text-xs" style={{ color: K.ink }}>Dueño: {l.nombre_contacto ?? "sin nombre"}</div>
              <Contacto telefono={l.telefono} email={l.email_contacto} />
            </div>
            <div className="max-w-[260px] space-y-1 rounded-lg p-2.5 text-xs" style={{ background: K.surface, color: K.ink }}>
              {l.agente_id ? (
                <>
                  <div className="font-semibold">En manos de {l.agente_nombre}</div>
                  <Contacto telefono={l.agente_telefono} email={l.agente_email} />
                </>
              ) : (
                <>
                  <div className="font-semibold">Ningún agente lo ha tomado</div>
                  <div style={{ color: K.muted }}>
                    {l.agentes_interesados > 0 ? `${l.agentes_interesados} agente${l.agentes_interesados > 1 ? "s" : ""} interesado${l.agentes_interesados > 1 ? "s" : ""}. ` : "Nadie interesado todavía. "}
                    {l.horas_para_revision != null && (l.horas_para_revision > 0 ? `Pasa a «En revisión» en ${Math.ceil(l.horas_para_revision)} h.` : "Pasa a «En revisión» en el próximo barrido.")}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function ListingsTab() {
  const [sub, setSub] = useState<"revision" | "manos">("revision");
  const { data, isLoading, error } = useQuery<ListingRevision[]>({
    queryKey: ["admin", "listings-revision"],
    queryFn: () => apiFetch<ListingRevision[]>(API_ENDPOINTS.adminListingsEnRevision),
  });
  const manos = useQuery<ListingEnManos[]>({
    queryKey: ["admin", "listings-en-manos"],
    queryFn: () => apiFetch<ListingEnManos[]>(API_ENDPOINTS.adminListingsEnManosDeAgente),
  });
  const SUBS = [
    ["revision", "En revisión", data?.length ?? 0],
    ["manos", "En manos de un agente", manos.data?.length ?? 0],
  ] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {SUBS.map(([id, label, n]) => (
          <button key={id} onClick={() => setSub(id)}
            className="rounded-full border px-3 py-1 text-xs font-medium transition"
            style={sub === id ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            {label} <span className="font-bold">{n}</span>
          </button>
        ))}
      </div>
      {sub === "manos" ? <ListingsEnManos /> : (
        <div className="space-y-3">
          <Nota titulo="Qué es esto">
            Listings de propietarios (no de agentes) que esperan tu decisión: los de «dueño directo» y los de zonas donde no hay
            agentes o ninguno se los quedó. Abre «Ver toda la información», llama al dueño y decide.
          </Nota>
          <AvisoCorreo />
          {isLoading && <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>}
          {error && <AccessError error={error} />}
          {data && !data.length && <p className="text-sm" style={{ color: K.muted }}>Sin listings pendientes de revisión. ✓</p>}
          {data?.map((l) => <ListingRevisionCard key={l.id} l={l} inicialAbierto={data.length === 1} />)}
        </div>
      )}
    </div>
  );
}

// ── Agentes inmobiliarios ────────────────────────────────────────────────────
const ESTADOS = [
  { id: "pendiente", label: "Por revisar",
    ayuda: "Se registraron como agentes y esperan tu decisión. Revisa lo que declararon, contáctalos con los botones y aprueba o rechaza (al rechazar dices qué corregir)." },
  { id: "activo", label: "Activos",
    ayuda: "Ya son agentes: pueden publicar listings, comprar zonas y pedir la certificación. Si hace falta, puedes suspenderlos." },
  { id: "rechazado", label: "Rechazados",
    ayuda: "Les dijiste qué corregir. Si corrigen y reenvían, vuelven solos a «Por revisar». También puedes devolverlos tú." },
  { id: "inactivo", label: "Suspendidos",
    ayuda: "Perdieron su acceso pagado. Puedes reactivarlos." },
];

function RealtorsTab() {
  const [estado, setEstado] = useState("pendiente");
  const [zonasDe, setZonasDe] = useState<string | null>(null);
  const [verDatos, setVerDatos] = useState<string | null>(null);
  const acciones = useAgenteAcciones();
  const { data, isLoading, error } = useQuery<Agente[]>({
    queryKey: ["admin", "agentes", estado],
    queryFn: () => apiFetch<Agente[]>(`${API_ENDPOINTS.adminAgentes}?estado=${estado}`),
  });
  const actual = ESTADOS.find((e) => e.id === estado)!;

  return (
    <div className="space-y-4">
      {acciones.modal}
      <div className="flex flex-wrap gap-1.5">
        {ESTADOS.map((e) => (
          <button key={e.id} onClick={() => setEstado(e.id)}
            className="rounded-full border px-3 py-1 text-xs font-medium transition"
            style={estado === e.id ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            {e.label}
          </button>
        ))}
      </div>
      <p className="text-xs leading-relaxed" style={{ color: K.muted }}>{actual.ayuda}</p>
      {estado === "pendiente" && <AvisoCorreo />}
      {isLoading && <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>}
      {error && <AccessError error={error} />}
      {data && data.length === 0 && (
        <p className="rounded-xl border px-4 py-5 text-sm" style={{ borderColor: K.line, color: K.muted, background: "#FFFFFF" }}>
          {estado === "pendiente"
            ? "No hay agentes esperando. Cuando alguien se registre como agente aparece aquí, con todo lo que envió."
            : `No hay agentes ${actual.label.toLowerCase()}.`}
        </p>
      )}
      <div className="space-y-2">
        {data?.map((a) => estado === "pendiente" ? (
          <AgentePendiente key={a.id} a={a} inicialAbierto acciones={acciones} />
        ) : (
          <div key={a.id} className="rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <div className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 space-y-1.5">
                <div className="font-medium" style={{ color: K.ink }}><Name>{a.nombre}</Name></div>
                <Contacto telefono={a.telefono} email={a.email} />
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setVerDatos(verDatos === a.id ? null : a.id)}
                  className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.tealDeep }}>
                  <Eye className="h-3.5 w-3.5" /> Datos
                </button>
                <button onClick={() => setZonasDe(zonasDe === a.id ? null : a.id)}
                  className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.line, color: K.tealDeep }}>
                  <MapPinned className="h-3.5 w-3.5" /> Zonas
                </button>
                {estado === "activo" && (
                  <button onClick={() => acciones.suspender(a)}
                    className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold" style={{ borderColor: K.amber, color: K.amber }}>
                    <Ban className="h-3.5 w-3.5" /> Suspender
                  </button>
                )}
                {(estado === "rechazado" || estado === "inactivo") && (
                  <button onClick={() => acciones.reactivar(a, estado)} disabled={acciones.pendiente}
                    className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" style={{ background: K.teal }}>
                    <Check className="h-3.5 w-3.5" /> {estado === "rechazado" ? "Volver a revisar" : "Reactivar"}
                  </button>
                )}
              </div>
            </div>
            {verDatos === a.id && <DatosAgente a={a} sinContacto />}
            {zonasDe === a.id && <ZonasManager agentId={a.id} />}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Gestor de zonas de un realtor (asignar/quitar comuna o barrio) ─────────────
type Zona = { id: string; zona_nivel: string; zona_codigo: string; nombre: string; estado: string; precio_mensual: number; fecha_fin: string };
type Catalogo = { comunas: { cd_comuna: number; nombre: string }[]; barrios: { id: number; nombre: string; cd_comuna: number }[] };

function ZonasManager({ agentId }: { agentId: string }) {
  const qc = useQueryClient();
  const [nivel, setNivel] = useState<"comuna" | "barrio">("comuna");
  const [comunaSel, setComunaSel] = useState("");
  const [barrioSel, setBarrioSel] = useState("");

  const zonas = useQuery<Zona[]>({
    queryKey: ["admin", "zonas", agentId],
    queryFn: () => apiFetch<Zona[]>(API_ENDPOINTS.adminAgenteZonas(agentId)),
  });
  const catalogo = useQuery<Catalogo>({
    queryKey: ["admin", "catalogo"],
    queryFn: () => apiFetch<Catalogo>(API_ENDPOINTS.adminZonasCatalogo),
    staleTime: 10 * 60 * 1000,
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["admin", "zonas", agentId] });
    qc.invalidateQueries({ queryKey: ["admin", "dashboard"] });
  };
  const agregar = useMutation({
    mutationFn: (body: { zona_nivel: string; zona_codigo: string }) =>
      apiFetch<void>(API_ENDPOINTS.adminAgenteZonas(agentId), { method: "POST", body: JSON.stringify(body) }),
    onSuccess: () => { invalidate(); toast.success("Zona asignada"); setComunaSel(""); setBarrioSel(""); },
    onError: (e) => toast.error(/409/.test(String((e as Error).message)) ? "Esa zona ya está asignada" : "No se pudo asignar"),
  });
  const quitar = useMutation({
    mutationFn: (id: string) => apiFetch<void>(API_ENDPOINTS.adminSponsorshipDelete(id), { method: "DELETE" }),
    onSuccess: () => { invalidate(); toast.success("Zona quitada"); },
    onError: () => toast.error("No se pudo quitar"),
  });

  const barriosDeComuna = (catalogo.data?.barrios ?? []).filter((b) => String(b.cd_comuna) === comunaSel);
  const puedeAgregar = nivel === "comuna" ? !!comunaSel : !!barrioSel;
  const onAgregar = () => {
    if (nivel === "comuna") agregar.mutate({ zona_nivel: "comuna", zona_codigo: comunaSel });
    else agregar.mutate({ zona_nivel: "barrio", zona_codigo: barrioSel });
  };

  return (
    <div className="border-t px-3 py-3" style={{ borderColor: K.line, background: K.surface }}>
      <div className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: K.muted }}>Zonas asignadas</div>
      {zonas.isLoading ? (
        <p className="text-xs" style={{ color: K.muted }}>Cargando…</p>
      ) : (zonas.data?.length ?? 0) === 0 ? (
        <p className="text-xs" style={{ color: K.muted }}>Sin zonas. Asigna una abajo.</p>
      ) : (
        <div className="mb-3 flex flex-wrap gap-2">
          {zonas.data!.map((z) => (
            <span key={z.id} className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs"
              style={{ borderColor: K.line, background: "#FFF", color: K.ink }}>
              <MapPinned className="h-3 w-3" style={{ color: z.zona_nivel === "comuna" ? K.teal : K.amber }} />
              {z.nombre ?? z.zona_codigo} <span style={{ color: K.muted }}>({z.zona_nivel})</span>
              <button onClick={() => quitar.mutate(z.id)} disabled={quitar.isPending} title="Quitar" className="ml-0.5 disabled:opacity-50" style={{ color: K.coral }}>
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <select value={nivel} onChange={(e) => { setNivel(e.target.value as "comuna" | "barrio"); setBarrioSel(""); }}
          className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}>
          <option value="comuna">Comuna</option>
          <option value="barrio">Barrio</option>
        </select>
        <select value={comunaSel} onChange={(e) => { setComunaSel(e.target.value); setBarrioSel(""); }}
          className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}>
          <option value="">{nivel === "comuna" ? "Elegir comuna…" : "Filtrar por comuna…"}</option>
          {catalogo.data?.comunas.map((c) => <option data-i18n-skip key={c.cd_comuna} value={String(c.cd_comuna)}>{c.nombre}</option>)}
        </select>
        {nivel === "barrio" && (
          <select value={barrioSel} onChange={(e) => setBarrioSel(e.target.value)} disabled={!comunaSel}
            className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}>
            <option value="">Elegir barrio…</option>
            {barriosDeComuna.map((b) => <option data-i18n-skip key={b.id} value={String(b.id)}>{b.nombre}</option>)}
          </select>
        )}
        <button onClick={onAgregar} disabled={!puedeAgregar || agregar.isPending}
          className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50" style={{ background: K.teal }}>
          <Plus className="h-3.5 w-3.5" /> Asignar
        </button>
      </div>
      <p className="mt-1.5 text-[11px]" style={{ color: K.muted }}>Comuna ~$1.000.000/mes · Barrio ~$200.000/mes · vigencia 12 meses.</p>
    </div>
  );
}

// ── Destacado con alcance (barrio propio / comuna propia / toda la ciudad) ────
// Compartido por Eventos y Negocios — el backend resuelve la zona (barrio_id o
// cd_comuna) desde la ubicación real del item; el admin solo elige el nivel.
type NivelDestacado = "off" | "barrio" | "comuna" | "ciudad";
const nivelActual = (destacado: boolean, nivel: string | null): NivelDestacado =>
  !destacado ? "off" : ((nivel as NivelDestacado) || "ciudad");

type DestacadoBody = { destacado: boolean; destacado_nivel?: NivelDestacado; destacado_zona_codigo?: string };
type DestacadosCatalogo = { comunas: { codigo: string; nombre: string }[]; barrios: { id: number; nombre: string; municipio: string }[] };

function useDestacadosCatalogo() {
  return useQuery<DestacadosCatalogo>({
    queryKey: ["admin", "destacados-catalogo"],
    queryFn: () => apiFetch<DestacadosCatalogo>(API_ENDPOINTS.adminDestacadosCatalogo),
    staleTime: 10 * 60 * 1000,
  });
}

// Nivel + LA zona concreta (qué comuna, qué barrio) — el admin elige ambos.
// Cambiar a Barrio/Comuna no guarda hasta que se elige una zona del combo.
function DestacadoScope({ destacado, nivel, zonaCodigo, onSave, disabled }: {
  destacado: boolean; nivel: string | null; zonaCodigo: string | null;
  onSave: (body: DestacadoBody) => void; disabled?: boolean;
}) {
  const serverNivel = nivelActual(destacado, nivel);
  const [localNivel, setLocalNivel] = useState<NivelDestacado>(serverNivel);
  const [localZona, setLocalZona] = useState(zonaCodigo ?? "");
  useEffect(() => { setLocalNivel(serverNivel); setLocalZona(zonaCodigo ?? ""); }, [serverNivel, zonaCodigo]);
  const catalogo = useDestacadosCatalogo();

  const handleNivel = (v: NivelDestacado) => {
    setLocalNivel(v);
    if (v === "off") onSave({ destacado: false });
    else if (v === "ciudad") onSave({ destacado: true, destacado_nivel: "ciudad" });
    // barrio/comuna: espera a que elijan la zona en el segundo combo antes de guardar
  };
  const handleZona = (codigo: string) => {
    setLocalZona(codigo);
    if (codigo) onSave({ destacado: true, destacado_nivel: localNivel, destacado_zona_codigo: codigo });
  };

  const activo = localNivel !== "off";
  const barriosPorMunicipio = catalogo.data?.barrios.reduce<Record<string, typeof catalogo.data.barrios>>((acc, b) => {
    (acc[b.municipio] ??= []).push(b);
    return acc;
  }, {});

  return (
    <div className="flex items-center justify-end gap-1.5">
      <select
        value={localNivel}
        onChange={(e) => handleNivel(e.target.value as NivelDestacado)}
        disabled={disabled}
        title="Alcance del destacado"
        className="rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
        style={activo ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, background: K.surface, color: K.muted }}
      >
        <option value="off">☆ Sin destacar</option>
        <option value="barrio">★ Barrio</option>
        <option value="comuna">★ Comuna</option>
        <option value="ciudad">★ Ciudad</option>
      </select>
      {localNivel === "comuna" && (
        <select value={localZona} onChange={(e) => handleZona(e.target.value)} disabled={disabled || catalogo.isLoading}
          className="rounded-md border px-2 py-1 text-[11px]" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}>
          <option value="">{catalogo.isLoading ? "Cargando…" : "Elegir comuna…"}</option>
          {catalogo.data?.comunas.map((c) => <option data-i18n-skip key={c.codigo} value={c.codigo}>{c.nombre}</option>)}
        </select>
      )}
      {localNivel === "barrio" && (
        <select value={localZona} onChange={(e) => handleZona(e.target.value)} disabled={disabled || catalogo.isLoading}
          className="rounded-md border px-2 py-1 text-[11px]" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}>
          <option value="">{catalogo.isLoading ? "Cargando…" : "Elegir barrio…"}</option>
          {Object.entries(barriosPorMunicipio ?? {}).map(([municipio, barrios]) => (
            <optgroup key={municipio} label={municipio}>
              {barrios.map((b) => <option data-i18n-skip key={b.id} value={String(b.id)}>{b.nombre}</option>)}
            </optgroup>
          ))}
        </select>
      )}
    </div>
  );
}

// ── Eventos y negocios: encender, apagar y destacar ───────────────────────────
// «Encendido» = el público lo ve. «Apagado» = el equipo lo bajó: no se borra y se puede volver a encender.
// El destacado (barrio / comuna / ciudad) es aparte: lo hace salir arriba, pero no lo enciende ni lo apaga.
type Estado = "activos" | "apagados";

function EstadoPills({ estado, onChange, conteo }: { estado: Estado; onChange: (e: Estado) => void; conteo?: Partial<Record<Estado, number>> }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {([["activos", "Encendidos"], ["apagados", "Apagados"]] as const).map(([id, label]) => (
        <button key={id} onClick={() => onChange(id)}
          className="rounded-full border px-3 py-1 text-xs font-medium transition"
          style={estado === id ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
          {label}{conteo?.[id] != null ? <> <span className="font-bold">{conteo[id]}</span></> : null}
        </button>
      ))}
    </div>
  );
}

/** Interruptor encendido/apagado. Apagar pide confirmación porque el item deja de verse en el sitio. */
function Interruptor({ activo, nombre, destacado, onApagar, onEncender, disabled }: {
  activo: boolean; nombre: string; destacado?: boolean; onApagar: () => void; onEncender: () => void; disabled?: boolean;
}) {
  const [confirmando, setConfirmando] = useState(false);
  if (confirmando) {
    return (
      <div className="max-w-[240px] space-y-1.5 rounded-lg border p-2 text-[11px]" style={{ borderColor: K.coral, color: K.ink }} role="alertdialog">
        <div>¿Apagar «{nombre}»? Deja de verse en el sitio{destacado ? " (y también como destacado)" : ""}. Puedes volver a encenderlo.</div>
        <div className="flex gap-1.5">
          <button onClick={() => { setConfirmando(false); onApagar(); }} disabled={disabled}
            className="rounded-md px-2.5 py-1 font-semibold text-white disabled:opacity-50" style={{ background: K.coral }}>Sí, apagar</button>
          <button onClick={() => setConfirmando(false)} className="rounded-md border px-2.5 py-1 font-semibold" style={{ borderColor: K.line, color: K.muted }}>Cancelar</button>
        </div>
      </div>
    );
  }
  return (
    <button role="switch" aria-checked={activo} aria-label={`${activo ? "Apagar" : "Encender"} ${nombre}`} disabled={disabled}
      onClick={() => (activo ? setConfirmando(true) : onEncender())}
      className="inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
      style={activo ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, background: K.surface, color: K.muted }}>
      <span aria-hidden className="relative inline-block h-3.5 w-6 rounded-full" style={{ background: activo ? K.teal : "#C9C4B8" }}>
        <span className="absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all" style={{ left: activo ? 12 : 2 }} />
      </span>
      {activo ? "Encendido" : "Apagado"}
    </button>
  );
}

function Miniatura({ url, alt }: { url?: string | null; alt: string }) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  return <img src={url} alt={alt} loading="lazy" referrerPolicy="no-referrer" className="h-14 w-14 shrink-0 rounded-lg border object-cover" style={{ borderColor: K.line }} />;
}

function useEncendido(tipo: "eventos" | "tiendas") {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, encender }: { id: number; encender: boolean }) => {
      const url = tipo === "eventos"
        ? (encender ? API_ENDPOINTS.adminEventoEncender(id) : API_ENDPOINTS.adminEventoApagar(id))
        : (encender ? API_ENDPOINTS.adminTiendaEncender(id) : API_ENDPOINTS.adminTiendaApagar(id));
      return apiFetch<void>(url, { method: "POST" });
    },
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ["admin", tipo] });
      toast.success(v.encender ? "Encendido: ya se ve en el sitio" : "Apagado: ya no se ve en el sitio");
    },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
}

// ── Eventos ──────────────────────────────────────────────────────────────────
type EventoRow = {
  id: number; titulo: string; categoria: string | null; fecha_inicio: string;
  destacado: boolean; destacado_nivel: string | null; destacado_zona_codigo: string | null; barrio_id: number | null;
  gratuito: boolean; barrio: string | null; organizador?: string | null; url_externo?: string | null; foto_url?: string | null;
  activo?: boolean; apagado_at?: string | null; subido_por_usuario?: boolean; subido_por_email?: string | null;
};

function EventosTab() {
  const qc = useQueryClient();
  const [estado, setEstado] = useState<Estado>("activos");
  const { data, isLoading, error } = useQuery<{ eventos: EventoRow[] }>({
    queryKey: ["admin", "eventos", estado],
    queryFn: () => apiFetch<{ eventos: EventoRow[] }>(`${API_ENDPOINTS.adminEventos}?estado=${estado}`),
  });
  const editar = useMutation({
    mutationFn: ({ id, body }: { id: number; body: DestacadoBody }) =>
      apiFetch<void>(API_ENDPOINTS.adminEventoEditar(id), { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "eventos"] }); toast.success("Evento actualizado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const encendido = useEncendido("eventos");
  const destacados = data?.eventos.filter((e) => e.destacado).length ?? 0;
  return (
    <div className="space-y-3">
      <EstadoPills estado={estado} onChange={setEstado} />
      <Nota titulo="Cómo funciona">
        {estado === "activos"
          ? "Estos eventos próximos se ven hoy en el sitio. Apaga uno para bajarlo sin borrarlo. «Destacar» es aparte: lo pone arriba en su barrio, su comuna o toda la ciudad."
          : "Eventos que el equipo bajó. No se ven en el sitio; enciéndelos para publicarlos otra vez."}
      </Nota>
      {isLoading && <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>}
      {(error || (!isLoading && !data)) && <AccessError error={error} />}
      {data && (
        <p className="text-sm" style={{ color: K.muted }}>
          {data.eventos.length} evento{data.eventos.length !== 1 ? "s" : ""}{estado === "activos" ? ` próximos · ${destacados} destacado${destacados !== 1 ? "s" : ""}` : " apagados"}
        </p>
      )}
      {data && !data.eventos.length && <p className="text-sm" style={{ color: K.muted }}>{estado === "activos" ? "No hay eventos próximos encendidos." : "No hay eventos apagados."}</p>}
      <div className="space-y-2">
        {data?.eventos.map((e) => (
          <div key={e.id} className="rounded-xl border p-3" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="evento-fila">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <Miniatura url={e.foto_url} alt={e.titulo} />
                <div className="min-w-0">
                  <div className="font-medium" style={{ color: K.ink }}>{e.titulo}</div>
                  <div className="text-xs capitalize" style={{ color: K.muted }}>
                    {[e.categoria, e.barrio, e.gratuito ? "gratis" : "de pago"].filter(Boolean).join(" · ")}
                  </div>
                  <div className="text-xs" style={{ color: K.muted }}>
                    {e.fecha_inicio ? fmtFechaHora(e.fecha_inicio) : "Sin fecha"}
                    {e.apagado_at ? ` · apagado ${hace(e.apagado_at)}` : ""}
                  </div>
                  <div className="mt-0.5 text-[11px]" style={{ color: K.muted }}>
                    {e.subido_por_usuario ? `Lo subió ${e.subido_por_email ?? "un usuario"}` : "Importado automáticamente"}
                    {e.organizador ? ` · organiza ${e.organizador}` : ""}
                    {e.url_externo && /^https?:\/\//i.test(e.url_externo) && <> · <Enlace href={e.url_externo}>enlace</Enlace></>}
                  </div>
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Interruptor activo={estado === "activos"} nombre={e.titulo} destacado={e.destacado} disabled={encendido.isPending}
                  onApagar={() => encendido.mutate({ id: e.id, encender: false })} onEncender={() => encendido.mutate({ id: e.id, encender: true })} />
                {estado === "activos" && (
                  <DestacadoScope destacado={e.destacado} nivel={e.destacado_nivel} zonaCodigo={e.destacado_zona_codigo}
                    disabled={editar.isPending} onSave={(body) => editar.mutate({ id: e.id, body })} />
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Negocios locales (tiendas) — mismo encendido y destacado ──────────────────
type TiendaRow = {
  id: number; nombre: string; categoria: string | null;
  destacado: boolean; destacado_nivel: string | null; destacado_zona_codigo: string | null;
  barrio_id: number | null; barrio: string | null; municipio: string | null;
  direccion?: string | null; telefono?: string | null; whatsapp?: string | null; instagram?: string | null; website?: string | null;
  foto_url?: string | null; activo?: boolean; apagado_at?: string | null; subido_por_usuario?: boolean; subido_por_email?: string | null;
  en_descubre?: boolean;
};
type TiendasAdminResp = { total: number; page: number; pages: number; tiendas: TiendaRow[] };

function NegociosTab() {
  const qc = useQueryClient();
  const [estado, setEstado] = useState<Estado>("activos");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const { data, isLoading, error } = useQuery<TiendasAdminResp>({
    queryKey: ["admin", "tiendas", estado, page, search],
    queryFn: () => apiFetch<TiendasAdminResp>(
      `${API_ENDPOINTS.adminTiendas}?estado=${estado}&page=${page}&limit=20${search ? `&search=${encodeURIComponent(search)}` : ""}`
    ),
  });
  const editar = useMutation({
    mutationFn: ({ id, body }: { id: number; body: DestacadoBody }) =>
      apiFetch<void>(API_ENDPOINTS.adminTiendaEditar(id), { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "tiendas"] }); toast.success("Negocio actualizado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const descubre = useMutation({
    mutationFn: ({ id, mostrar }: { id: number; mostrar: boolean }) =>
      apiFetch<{ cambiados: number }>(API_ENDPOINTS.adminDescubreNegocios, { method: "POST", body: JSON.stringify({ ids: [id], mostrar }) }),
    onSuccess: (_d, v) => { qc.invalidateQueries({ queryKey: ["admin", "tiendas"] }); toast.success(v.mostrar ? "Ya se muestra en Descubre" : "Ya no se muestra en Descubre"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });
  const encendido = useEncendido("tiendas");
  const buscar = (e: React.FormEvent) => { e.preventDefault(); setPage(1); setSearch(searchInput.trim()); };

  return (
    <div className="space-y-3">
      <EstadoPills estado={estado} onChange={(e) => { setEstado(e); setPage(1); }} />
      <Nota titulo="Cómo funciona">
        {estado === "activos"
          ? "Estos negocios se ven hoy en el sitio. Apaga uno para bajarlo sin borrarlo. «Destacar» es aparte: lo pone arriba en su barrio, su comuna o toda la ciudad (necesita tener barrio)."
          : "Negocios que el equipo bajó. No se ven en el sitio; enciéndelos para publicarlos otra vez."}
      </Nota>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" style={{ color: K.muted }}>{data ? `${data.total.toLocaleString("es-CO")} negocios` : "Cargando…"}</p>
        <form onSubmit={buscar} className="flex items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2" style={{ color: K.muted }} />
            <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Buscar por nombre…"
              className="rounded-md border py-1.5 pl-7 pr-2 text-xs" style={{ borderColor: K.line, color: K.ink }} />
          </div>
          <button type="submit" className="rounded-md px-3 py-1.5 text-xs font-semibold text-white" style={{ background: K.tealDeep }}>Buscar</button>
        </form>
      </div>

      {isLoading && <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>}
      {error && <AccessError error={error} />}
      {data && data.tiendas.length === 0 && <p className="text-sm" style={{ color: K.muted }}>{estado === "apagados" ? "No hay negocios apagados." : "Sin resultados."}</p>}

      <div className="space-y-2">
        {data?.tiendas.map((t) => (
          <div key={t.id} className="rounded-xl border p-3" style={{ borderColor: K.line, background: "#FFFFFF" }} data-testid="negocio-fila">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <Miniatura url={t.foto_url} alt={t.nombre} />
                <div className="min-w-0 space-y-1">
                  <div className="font-medium" style={{ color: K.ink }}><Name>{t.nombre}</Name></div>
                  <div className="text-xs capitalize" style={{ color: K.muted }}>
                    {[t.categoria, [t.barrio, t.municipio].filter(Boolean).join(", ") || null].filter(Boolean).join(" · ") || "—"}
                    {t.apagado_at ? ` · apagado ${hace(t.apagado_at)}` : ""}
                  </div>
                  {t.direccion && <div className="text-xs" style={{ color: K.muted }}>{t.direccion}</div>}
                  <Contacto telefono={t.telefono ?? t.whatsapp} vacio="Sin teléfono" />
                  <div className="text-[11px]" style={{ color: K.muted }}>
                    {t.subido_por_usuario ? `Lo subió ${t.subido_por_email ?? "su dueño"}` : "Importado automáticamente"}
                    {t.website && /^https?:\/\//i.test(t.website) && <> · <Enlace href={t.website}>sitio web</Enlace></>}
                  </div>
                </div>
              </div>
              <div className="flex flex-col items-end gap-2">
                <Interruptor activo={estado === "activos"} nombre={t.nombre} destacado={t.destacado} disabled={encendido.isPending}
                  onApagar={() => encendido.mutate({ id: t.id, encender: false })} onEncender={() => encendido.mutate({ id: t.id, encender: true })} />
                {estado === "activos" && (
                  <DestacadoScope destacado={t.destacado} nivel={t.destacado_nivel} zonaCodigo={t.destacado_zona_codigo}
                    disabled={editar.isPending || !t.barrio_id} onSave={(body) => editar.mutate({ id: t.id, body })} />
                )}
                {estado === "activos" && esDeConsumo(t.categoria) && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs" style={{ color: K.ink }}>
                    <input type="checkbox" checked={!!t.en_descubre} disabled={descubre.isPending} onChange={(e) => descubre.mutate({ id: t.id, mostrar: e.target.checked })} />
                    Mostrar en Descubre
                  </label>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {data && data.pages > 1 && (
        <div className="flex items-center justify-between text-xs" style={{ color: K.muted }}>
          <span>Página {data.page} de {data.pages}</span>
          <div className="flex gap-1.5">
            <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40" style={{ borderColor: K.line }}>
              <ChevronLeft className="h-3.5 w-3.5" /> Anterior
            </button>
            <button onClick={() => setPage((p) => Math.min(data.pages, p + 1))} disabled={page >= data.pages}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40" style={{ borderColor: K.line }}>
              Siguiente <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Leads (usuarios que pidieron agente / cotización) ──────────────────────────
type LeadRow = {
  lead_id: number; estado: string; asignado_a: string | null; notas: string | null; registrado: string;
  usuario: { id: number; nombre: string; email: string };
  perfil: { presupuesto: string | null; objetivo: string | null; perfil_riesgo: string | null; wants_agent: boolean | null };
};
const LEAD_ESTADOS = [
  { id: "nuevo", label: "Nuevo" },
  { id: "contactado", label: "Contactado" },
  { id: "calificado", label: "Calificado" },
  { id: "cerrado", label: "Cerrado" },
  { id: "descartado", label: "Descartado" },
];

function LeadsTab() {
  const qc = useQueryClient();
  const [filtro, setFiltro] = useState<string>("todos");
  const [notasAbierto, setNotasAbierto] = useState<number | null>(null);
  const [notas, setNotas] = useState("");
  const { data, isLoading, error } = useQuery<{ leads: LeadRow[]; total: number }>({
    queryKey: ["admin", "leads"],
    queryFn: () => apiFetch<{ leads: LeadRow[]; total: number }>(API_ENDPOINTS.adminLeads),
  });
  const editar = useMutation({
    mutationFn: ({ id, body }: { id: number; body: { estado?: string; notas?: string } }) =>
      apiFetch<void>(API_ENDPOINTS.adminLead(id), { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "leads"] }); toast.success("Lead actualizado"); },
    onError: () => toast.error("No se pudo actualizar"),
  });

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  const leads = filtro === "todos" ? data.leads : data.leads.filter((l) => l.estado === filtro);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm" style={{ color: K.muted }}>{data.total} leads · piden conexión con un agente</p>
        <div className="flex flex-wrap gap-1.5">
          <button onClick={() => setFiltro("todos")}
            className="rounded-full border px-3 py-1 text-xs font-medium transition"
            style={filtro === "todos" ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
            Todos
          </button>
          {LEAD_ESTADOS.map((e) => (
            <button key={e.id} onClick={() => setFiltro(e.id)}
              className="rounded-full border px-3 py-1 text-xs font-medium transition"
              style={filtro === e.id ? { borderColor: K.teal, background: "#E7F4EC", color: K.tealDeep } : { borderColor: K.line, color: K.muted }}>
              {e.label}
            </button>
          ))}
        </div>
      </div>
      {leads.length === 0 && <p className="text-sm" style={{ color: K.muted }}>Sin leads en este filtro.</p>}
      <div className="space-y-2">
        {leads.map((l) => (
          <div key={l.lead_id} className="rounded-xl border p-3" style={{ borderColor: K.line, background: "#FFFFFF" }}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="font-medium" style={{ color: K.ink }}>{l.usuario.nombre || l.usuario.email}</div>
                <div className="text-xs" style={{ color: K.muted }}>{l.usuario.email} · {l.registrado}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {l.perfil.objetivo && <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: K.surface, color: K.muted }}>{l.perfil.objetivo}</span>}
                  {l.perfil.perfil_riesgo && <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: K.surface, color: K.muted }}>{l.perfil.perfil_riesgo}</span>}
                  {l.perfil.presupuesto && <span className="rounded-full px-2 py-0.5 text-[11px]" style={{ background: K.surface, color: K.muted }}>{l.perfil.presupuesto}</span>}
                </div>
              </div>
              <select
                value={l.estado}
                onChange={(e) => editar.mutate({ id: l.lead_id, body: { estado: e.target.value } })}
                className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}
              >
                {LEAD_ESTADOS.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
              </select>
            </div>
            {notasAbierto === l.lead_id ? (
              <div className="mt-2 flex flex-col gap-1.5">
                <textarea value={notas} onChange={(ev) => setNotas(ev.target.value)} rows={2}
                  placeholder="Notas de seguimiento…" className="rounded-md border px-2 py-1.5 text-xs" style={{ borderColor: K.line, color: K.ink, resize: "none" }} />
                <div className="flex gap-1.5">
                  <button onClick={() => { editar.mutate({ id: l.lead_id, body: { notas } }); setNotasAbierto(null); }}
                    className="rounded-lg px-3 py-1 text-xs font-semibold text-white" style={{ background: K.tealDeep }}>Guardar</button>
                  <button onClick={() => setNotasAbierto(null)} className="text-xs" style={{ color: K.muted }}>Cancelar</button>
                </div>
              </div>
            ) : (
              <button onClick={() => { setNotasAbierto(l.lead_id); setNotas(l.notas ?? ""); }}
                className="mt-2 text-xs underline" style={{ color: K.muted }}>
                {l.notas ? `Notas: ${l.notas}` : "Agregar nota"}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Seguridad: audit log inmutable (capa 2) + explicación de las 3 capas ──────
type AuditEntry = { id: number; admin_email: string; accion: string; entidad: string; entidad_id: string | null; detalle: Record<string, unknown> | null; ip: string | null; created_at: string; hace_cuanto: string };

function SeguridadTab() {
  const { data, isLoading, error } = useQuery<{ entradas: AuditEntry[] }>({
    queryKey: ["admin", "audit-log"],
    queryFn: () => apiFetch<{ entradas: AuditEntry[] }>(API_ENDPOINTS.adminAuditLog),
    refetchInterval: 30_000,
  });
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <div className="mb-1 flex items-center gap-1.5" style={{ color: K.teal }}><ShieldCheck className="h-4 w-4" /><span className="text-xs font-semibold">Capa 1 · Acceso</span></div>
          <p className="text-xs" style={{ color: K.muted }}>Solo el email admin, autenticado con JWT y correo verificado, llega aquí. Todo lo demás recibe 403. Opcional por entorno: lista de IPs permitidas y rol admin en la base de datos.</p>
        </div>
        <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <div className="mb-1 flex items-center gap-1.5" style={{ color: K.teal }}><Lock className="h-4 w-4" /><span className="text-xs font-semibold">Capa 2 · Candado de entrada</span></div>
          <p className="text-xs" style={{ color: K.muted }}>Al entrar, la consola pide tu contraseña y una frase de acceso aparte. Se verifica en el servidor, con límite de 5 intentos/min, y se vuelve a bloquear tras 20 minutos sin actividad.</p>
        </div>
        <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <div className="mb-1 flex items-center gap-1.5" style={{ color: K.teal }}><Activity className="h-4 w-4" /><span className="text-xs font-semibold">Capa 3 · Registro inmutable</span></div>
          <p className="text-xs" style={{ color: K.muted }}>Cada desbloqueo y cada acción que otorga o revoca acceso queda registrada abajo, sin ruta de borrado.</p>
        </div>
        <div className="rounded-xl border p-4" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <div className="mb-1 flex items-center gap-1.5" style={{ color: K.teal }}><KeyRound className="h-4 w-4" /><span className="text-xs font-semibold">Capa 4 · Confirmación por acción</span></div>
          <p className="text-xs" style={{ color: K.muted }}>Cambiar un plan, activar o desactivar una cuenta, o aprobar y suspender agentes pide tu contraseña otra vez. Además, límite de 30 acciones/min en toda mutación.</p>
        </div>
      </div>

      {isLoading && <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>}
      {error && <AccessError error={error} />}
      {data && (
        <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
          <table className="w-full min-w-[680px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
                <th className="px-4 py-3 font-medium">Cuándo</th>
                <th className="px-4 py-3 font-medium">Admin</th>
                <th className="px-4 py-3 font-medium">Acción</th>
                <th className="px-4 py-3 font-medium">Sobre</th>
                <th className="px-4 py-3 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {data.entradas.map((e) => (
                <tr key={e.id} className="border-b last:border-0" style={{ borderColor: K.line }}>
                  <td className="px-4 py-3 text-xs" style={{ color: K.muted }}>{e.hace_cuanto}</td>
                  <td className="px-4 py-3 text-xs" style={{ color: K.ink }}>{e.admin_email}</td>
                  <td className="px-4 py-3 text-xs font-medium" style={{ color: K.tealDeep }}>{e.accion}</td>
                  <td className="px-4 py-3 text-xs" style={{ color: K.muted }}>{e.entidad}{e.entidad_id ? ` #${e.entidad_id}` : ""}</td>
                  <td className="px-4 py-3 text-xs" style={{ color: K.muted }}>{e.ip ?? "—"}</td>
                </tr>
              ))}
              {data.entradas.length === 0 && (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-xs" style={{ color: K.muted }}>Sin actividad registrada aún.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── Usuarios (editable: plan + activo) ─────────────────────────────────────────
type UsuarioRow = {
  id: number; nombre: string | null; email: string; created_at: string | null;
  plan?: string | null; activo?: boolean;
  perfil: { presupuesto: string | null; objetivo: string | null; perfil_riesgo: string | null };
  stats: { barrios_visitados: number; simulaciones: number; comparaciones: number; favoritos: number };
};
type UsuariosResp = { usuarios: UsuarioRow[]; total: number; page: number; pages: number };
const actividadTotal = (u: UsuarioRow) => u.stats.barrios_visitados + u.stats.simulaciones + u.stats.comparaciones + u.stats.favoritos;

function UsuariosTab() {
  const qc = useQueryClient();
  const { ask, modal } = usePasswordPrompt();
  const { data, isLoading, error } = useQuery<UsuariosResp>({
    queryKey: ["admin", "usuarios"],
    queryFn: () => apiFetch<UsuariosResp>(API_ENDPOINTS.adminUsuarios),
  });
  const editar = useMutation({
    mutationFn: ({ id, body }: { id: number; body: { plan?: string; activo?: boolean; password?: string } }) =>
      apiFetch<void>(API_ENDPOINTS.adminUsuarioEditar(id), { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["admin", "usuarios"] }); qc.invalidateQueries({ queryKey: ["admin", "dashboard"] }); toast.success("Usuario actualizado"); },
    onError: (e) => toast.error((e as Error).message || "No se pudo actualizar"),
  });

  const cambiarPlan = async (u: UsuarioRow, plan: string) => {
    try {
      const password = await ask(`Dar plan "${plan}" a ${u.email}.`);
      editar.mutate({ id: u.id, body: { plan, password } });
    } catch { /* cancelado */ }
  };
  const toggleActivo = async (u: UsuarioRow) => {
    try {
      const password = await ask(`${(u.activo ?? true) ? "Desactivar" : "Activar"} la cuenta de ${u.email}.`);
      editar.mutate({ id: u.id, body: { activo: !(u.activo ?? true), password } });
    } catch { /* cancelado */ }
  };

  if (isLoading) return <p className="text-sm" style={{ color: K.muted }}>Cargando…</p>;
  if (error || !data) return <AccessError error={error} />;
  return (
    <div className="space-y-3">
      {modal}
      <p className="text-sm" style={{ color: K.muted }}>{data.total} usuarios · edita plan (acceso Pro/Agente) o desactiva cuenta</p>
      <div className="overflow-x-auto rounded-xl border" style={{ borderColor: K.line, background: "#FFFFFF" }}>
        <table className="w-full min-w-[680px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs" style={{ borderColor: K.line, color: K.muted }}>
              <th className="px-4 py-3 font-medium">Usuario</th>
              <th className="px-4 py-3 font-medium">Objetivo</th>
              <th className="px-4 py-3 text-right font-medium">Actividad</th>
              <th className="px-4 py-3 font-medium">Plan (acceso)</th>
              <th className="px-4 py-3 text-center font-medium">Activo</th>
            </tr>
          </thead>
          <tbody>
            {data.usuarios.map((u) => (
              <tr key={u.id} className="border-b last:border-0" style={{ borderColor: K.line }}>
                <td className="px-4 py-3">
                  <div className="font-medium" style={{ color: K.ink }}>{u.nombre ?? "—"}</div>
                  <div className="text-xs" style={{ color: K.muted }}>{u.email}</div>
                </td>
                <td className="px-4 py-3 capitalize" style={{ color: K.muted }}>{u.perfil?.objetivo ?? "—"}</td>
                <td className="px-4 py-3 text-right" style={{ color: K.ink }}>{actividadTotal(u)}</td>
                <td className="px-4 py-3">
                  <select
                    value={u.plan ?? "free"}
                    onChange={(e) => cambiarPlan(u, e.target.value)}
                    className="rounded-md border px-2 py-1 text-xs" style={{ borderColor: K.line, color: K.ink, background: "#FFF" }}
                  >
                    <option value="free">Free</option>
                    <option value="pro">Pro</option>
                    <option value="agente">Agente</option>
                  </select>
                </td>
                <td className="px-4 py-3 text-center">
                  <button
                    onClick={() => toggleActivo(u)}
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    style={(u.activo ?? true)
                      ? { background: "#E7F4EC", color: K.tealDeep }
                      : { background: "#FDECEA", color: K.coral }}
                    title="Click para alternar"
                  >
                    {(u.activo ?? true) ? "Activo" : "Inactivo"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.pages > 1 && <p className="text-xs" style={{ color: K.muted }}>Página 1 de {data.pages}. (Paginación + búsqueda en fase siguiente.)</p>}
    </div>
  );
}

// Compuesto por el shell /consola (index.tsx) y la Bandeja.
export {
  OverviewTab, ListingsTab, RealtorsTab, EventosTab, NegociosTab,
  LeadsTab, SeguridadTab, UsuariosTab, usePasswordPrompt,
};
export type { Dashboard };
