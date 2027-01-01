import { ComoFunciona } from "@/components/ComoFunciona";
import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Check, MapPin } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL, API_ENDPOINTS } from "@/config/api";
import { enlaceReferido } from "@/lib/referido";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import {
  Aviso, Card, Chip, EmptyGuide, Funnel, LinkCard, MonthBars, PanelBody, PanelHeader, PanelTabs, PrimaryLink,
  ReferidosList, SectionHead, Skeleton, StatGrid, VentaCard, slugDeBarrio, titleCase, usePanelTab,
  type Esquema, type Ganancias, type Mes, type PagoHecho, type Referido, type Venta,
} from "@/components/panel/PanelKit";
import { PersonaSwitcher } from "@/components/perfil/PersonaSwitcher";
import { DatosFiscalesCard, GananciasCard, PerfilCard } from "@/components/panel/ComisionKit";
import { bajadaEn, bajadaEs, pagosHechos } from "@/lib/comisionesPrograma";
import { Materiales, PublicarArticulo } from "@/components/panel/ContenidoKit";
import { MisVideos, Prospectos } from "@/components/panel/Crecer";

export const Route = createFileRoute("/embajador_/panel")({
  component: PanelEmbajador,
  head: () => seo({ title: "Mi panel de Embajador · Medellín Social", description: "Tu barrio, tu enlace y tus comisiones.", path: "/embajador/panel" }),
});

const TABS = ["barrio", "invitar", "publicar", "materiales", "referidos", "ganancias", "perfil"] as const;

type Requisito = { requisito: string; label: string; estado: string };
type Assessment = {
  roles: string[];
  roles_label: string[];
  qualification_score: number | null;
  banda: { rating: string; label: string; action: string };
  clearance_status: string;
  lifecycle_stage: string;
  mandatory: { total: number; aceptados: number; pct: number; lista: Requisito[] };
  nota: string | null;
} | null;
type Panel = {
  codigo: string;
  barrio_id: number | null;
  barrio_nombre: string | null;
  esquema: Esquema;
  ganancias: Ganancias;
  activo: boolean;
  directos: { total: number; pendientes: number; pagados: number; pagos?: number; conversion_pct?: number | null; por_mes?: Mes[]; lista: Referido[] };
  override: { total: number; por_mes?: Mes[]; lista: Venta[] };
  assessment?: Assessment;
  /** Pagos que ya le hicimos a la persona, el más reciente primero (la API puede llamarlos `pagos` o `pagos_hechos`). */
  pagos?: PagoHecho[];
  pagos_hechos?: PagoHecho[];
};

function PanelEmbajador() {
  const t = useT();
  const [data, setData] = useState<Panel | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "no-embajador" | "error">("cargando");
  // Motivo por el que no hay panel (la API distingue «en revisión», «no aprobada» y «nunca aplicó»).
  const [aviso, setAviso] = useState("");
  const [tab, setTab] = usePanelTab(TABS);

  useEffect(() => {
    apiFetch<Panel>(`${API_BASE_URL}/embajadores/panel`)
      .then((d) => { setData(d); setEstado("ok"); })
      .catch((e: Error) => {
        setAviso(e.message || "");
        setEstado(/404|no eres embajador|revisi[oó]n|no fue aprobada/i.test(e.message) ? "no-embajador" : "error");
      });
  }, []);
  const enRevision = /revisi[oó]n/i.test(aviso);
  const rechazada = /no fue aprobada/i.test(aviso);

  const refLink = data && typeof window !== "undefined" ? enlaceReferido(data.codigo) : "";
  const barrio = titleCase(data?.barrio_nombre);
  const barrioSlug = slugDeBarrio(data?.barrio_id);
  const d = data?.directos;
  const conversion = d?.conversion_pct ?? (d && d.total ? Math.round((100 * d.pagados) / d.total) : 0);

  return (
    <ComunidadLayout>
      {/* Bilingüe con t(es, en): fuera del pase del diccionario ES→EN */}
      <div data-i18n-skip>
        <PanelHeader
          tone="green"
          eyebrow={t("Programa de embajadores", "Ambassador program")}
          title={t("Mi panel de Embajador", "My Ambassador dashboard")}
          aside={estado === "ok" && barrio ? (
            <a href={barrioSlug ? `/barrio/${barrioSlug}` : undefined} className="pn-btn" aria-disabled={!barrioSlug}
              style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "10px 16px", border: "1px solid rgba(255,255,255,0.55)", borderRadius: 6, color: "#fff", textDecoration: "none", fontSize: 14, fontWeight: 600, pointerEvents: barrioSlug ? "auto" : "none" }}>
              <MapPin size={16} aria-hidden />{t("Embajador de", "Ambassador of")} {barrio}{barrioSlug ? ` · ${t("Ver mi barrio", "View my neighborhood")}` : ""}
            </a>
          ) : undefined}
        >
          {t("Eres la cara de tu barrio. Aquí ves a quién trajiste, lo que contrataron y las ventas que se cierran en tu zona.",
             "You're the face of your neighborhood. Here you see who you brought in, what they bought and the sales closed in your area.")}
        </PanelHeader>

        <PanelBody>
          <PersonaSwitcher actual="embajador" />
          {estado === "cargando" && <Skeleton />}

          {estado === "no-embajador" && (
            <Card style={{ maxWidth: 560 }}>
              <div style={{ padding: 28, display: "grid", gap: 16 }}>
                {enRevision ? (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Tu solicitud está en revisión", "Your application is under review")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>
                      {t("Nuestro equipo revisa cada solicitud personalmente. Cuando la aprobemos te avisamos por correo y aquí verás tu código y tus referidos.",
                         "Our team reviews every application personally. When we approve it we'll email you, and your code and referrals will show up here.")}
                    </p>
                  </>
                ) : rechazada ? (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Tu solicitud no fue aprobada", "Your application wasn't approved")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>{aviso}</p>
                    <div><PrimaryLink href="/embajador">{t("Volver a aplicar", "Apply again")}</PrimaryLink></div>
                  </>
                ) : (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Todavía no eres embajador", "You're not an ambassador yet")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>
                      {t("Representa a tu barrio en Medellín Social y gana por lo que se contrate en él.", "Represent your neighborhood on Medellín Social and earn from what gets bought there.")}
                    </p>
                    <div><PrimaryLink href="/embajador">{t("Aplicar como Embajador", "Apply as an Ambassador")}</PrimaryLink></div>
                  </>
                )}
              </div>
            </Card>
          )}

          {estado === "error" && (
            <Aviso tone="error">
              {t("Uy, no pudimos cargar tu panel.", "Oops, we couldn't load your dashboard.")}{" "}
              <button type="button" onClick={() => window.location.reload()} style={{ border: "none", background: "none", padding: 0, color: K.azul, fontWeight: 600, textDecoration: "underline", cursor: "pointer", font: "inherit" }}>{t("Recargar", "Reload")}</button>{" "}
              {t("o vuelve a iniciar sesión.", "or sign in again.")}
            </Aviso>
          )}

          {estado === "ok" && data && d && (
            <>
              <PanelTabs label={t("Perfil de embajador", "Ambassador profile")} value={tab} onChange={setTab} options={[
                { v: "barrio", label: t("Mi barrio", "My neighborhood"), n: data.override.total },
                { v: "invitar", label: t("Invitar", "Invite") },
                { v: "publicar", label: t("Publicar", "Publish") },
                { v: "materiales", label: t("Materiales", "Materials") },
                { v: "referidos", label: t("Mis referidos", "My referrals"), n: d.total },
                { v: "ganancias", label: t("Ganancias", "Earnings") },
                { v: "perfil", label: t("Mi perfil", "My profile") },
              ]} />

              {tab === "barrio" && (
                <>
              <LinkCard
                label={t("Tu enlace de embajador", "Your ambassador link")} link={refLink} codigo={data.codigo} esquema={data.esquema} activo={data.activo}
                nota={t(`Quien se registre desde este enlace queda como tu referido directo. Además ganas ${data.esquema.override_pct ?? 5}% de lo que se venda en tu barrio, lo hayas traído tú o no.`,
                        `Anyone who signs up from this link becomes your direct referral. You also earn ${data.esquema.override_pct ?? 5}% of what is sold in your neighborhood, whether you brought it in or not.`)}
              />

              <StatGrid stats={[
                { label: t("Referidos directos", "Direct referrals"), value: d.total, hint: t(`${d.pendientes} aún sin pagar`, `${d.pendientes} not paid yet`), color: K.azul },
                { label: t("Ya pagando", "Already paying"), value: d.pagados, hint: t(`${d.pagos ?? d.pagados} pagos en total`, `${d.pagos ?? d.pagados} payments in total`), color: K.teal },
                { label: t("Ventas en tu barrio", "Sales in your area"), value: data.override.total, hint: barrio ? t(`cerradas en ${barrio}`, `closed in ${barrio}`) : t("residual territorial", "territorial residual"), color: K.amarillo },
                { label: t("Conversión", "Conversion"), value: `${conversion}%`, hint: t("de registrados a pagando", "from sign-up to paying"), color: K.rojo },
              ]} />

                  <div className="pn-cols">
                    <section>
                      <SectionHead kicker={barrio || undefined} title={t("Ventas en mi barrio", "Sales in my area")} />
                      {data.override.lista.length === 0 ? (
                    <EmptyGuide
                      titulo={t("Aún no hay ventas cerradas en tu barrio", "No sales closed in your area yet")}
                      pasos={[
                        t("Cada negocio, evento o agente preferente que se contrate en tu barrio te paga residual.", "Every business, event or preferred agent bought in your neighborhood pays you a residual."),
                        t("Cuantos más vecinos conozcan la plataforma, más ventas se cierran.", "The more neighbors know the platform, the more sales close."),
                      ]}
                    />
                      ) : (
                    <div style={{ display: "grid", gap: 14 }}>
                      <p style={{ margin: 0, fontSize: 13.5, color: K.muted }}>{t("Cada venta cerrada en tu barrio te paga residual, la hayas traído tú o no.", "Every sale closed in your neighborhood pays you a residual, whether you brought it in or not.")}</p>
                      {data.override.lista.map((v, i) => <VentaCard key={`${v.ref}-${v.fecha}-${i}`} v={v} />)}
                    </div>
                      )}
                    </section>
                    <aside className="pn-side" style={{ display: "grid", gap: 16 }}>
                  {(data.override.por_mes ?? []).some((m) => m.pagos) && (
                    <MonthBars
                      una titulo={t("Ventas en tu barrio", "Sales in your area")} leyendas={[t("Ventas", "Sales")]}
                      data={(data.override.por_mes ?? []).map((m) => ({ ...m, registros: m.pagos, pagos: 0 }))}
                    />
                  )}
                    </aside>
                  </div>
                </>
              )}

              {tab === "invitar" && <div><ComoFunciona video="embajador" /><Prospectos link={refLink} barrio={data.barrio_nombre} /></div>}
              {tab === "publicar" && (
                <div style={{ display: "grid", gap: 40 }}>
                  <section><SectionHead title={t("Muestra tu barrio en video", "Show your neighborhood on video")} /><MisVideos barrioId={data.barrio_id} elegirBarrio /></section>
                  <PublicarArticulo barrioId={data.barrio_id} barrio={data.barrio_nombre} />
                </div>
              )}
              {tab === "materiales" && <Materiales link={refLink} />}
              {tab === "referidos" && (
                <div className="pn-cols">
                  <section>
                    <ReferidosList
                      items={d.lista}
                      vacio={
                        <EmptyGuide
                          titulo={t("Aún nadie se ha registrado con tu enlace", "Nobody has signed up with your link yet")}
                          pasos={[
                            t("Copia tu enlace o mándalo por WhatsApp.", "Copy your link or send it over WhatsApp."),
                            barrio ? t(`Compártelo con agentes y negocios de ${barrio}.`, `Share it with agents and businesses in ${barrio}.`) : t("Compártelo con agentes y negocios de tu barrio.", "Share it with agents and businesses in your neighborhood."),
                            t("Cuando se registren y paguen, los verás aquí con su perfil.", "When they sign up and pay, you'll see them here with their profile."),
                          ]}
                        />
                      }
                    />
                  </section>
                  <aside className="pn-side" style={{ display: "grid", gap: 16 }}>
                    <Funnel total={d.total} pagando={d.pagados} />
                    <MonthBars data={d.por_mes ?? []} titulo={t("Referidos directos", "Direct referrals")} />
                  </aside>
                </div>
              )}

              {tab === "ganancias" && (
              <GananciasCard
                g={data.ganancias}
                pagos={pagosHechos(data)}
                esquema={t(`${data.esquema.primero_pct}% del primer pago · ${data.esquema.recurrente_pct}% de los siguientes${bajadaEs(data.esquema, "recurrente")} · ${data.esquema.override_pct ?? 5}% de las ventas de tu barrio${bajadaEs(data.esquema, "override")}`,
                           `${data.esquema.primero_pct}% of the first payment · ${data.esquema.recurrente_pct}% of the following ones${bajadaEn(data.esquema, "recurrente")} · ${data.esquema.override_pct ?? 5}% of sales in your area${bajadaEn(data.esquema, "override")}`)}
              />
              )}

              {/* Siempre montado: cambiar de pestaña no borra lo que se está escribiendo. */}
              <div hidden={tab !== "perfil"}>
                <div className={data.assessment ? "pn-cols" : undefined}>
                  <div style={{ display: "grid", gap: 32, alignContent: "start" }}>
                    <PerfilCard endpoint={API_ENDPOINTS.embajadoresPerfil} embajador />
                    <DatosFiscalesCard />
                  </div>
                  {data.assessment && <aside className="pn-side"><Calificacion a={data.assessment} /></aside>}
                </div>
              </div>
            </>
          )}
        </PanelBody>
      </div>
    </ComunidadLayout>
  );
}

function Calificacion({ a }: { a: NonNullable<Assessment> }) {
  const t = useT();
  const cleared = a.clearance_status === "cleared";
  const pct = Math.round(a.mandatory.pct ?? (a.mandatory.total ? (100 * a.mandatory.aceptados) / a.mandatory.total : 0));
  return (
    <Card accent={K.azul}>
      <div style={{ padding: 20, display: "grid", gap: 14 }}>
        <div>
          <p style={{ margin: "0 0 4px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.muted }}>{t("Tu calificación", "Your rating")}</p>
          <p style={{ margin: 0, fontSize: 13, color: K.muted, lineHeight: 1.5 }}>
            {t("Lo que el equipo revisa de cada embajador.", "What the team reviews for each ambassador.")}
          </p>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {(a.roles_label.length ? a.roles_label : [t("Sin rol", "No role")]).map((r) => <Chip key={r} tone="blue">{r}</Chip>)}
          <Chip tone={cleared ? "green" : "gray"}>{cleared ? t("Autorizado (prueba)", "Cleared (trial)") : a.clearance_status}</Chip>
        </div>
        <div style={{ fontSize: 13.5, color: K.ink }}>
          {t("Puntaje:", "Score:")} <strong>{a.qualification_score == null ? t("pendiente", "pending") : `${a.qualification_score} · ${a.banda.label}`}</strong>
        </div>
        <div>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: K.muted, marginBottom: 6 }}>
            <span>{t("Requisitos obligatorios", "Mandatory requirements")}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{a.mandatory.aceptados}/{a.mandatory.total}</span>
          </div>
          <div role="img" aria-label={t(`${a.mandatory.aceptados} de ${a.mandatory.total} requisitos aceptados`, `${a.mandatory.aceptados} of ${a.mandatory.total} requirements accepted`)} style={{ height: 8, borderRadius: 3, background: K.surface, overflow: "hidden" }}>
            <div style={{ width: `${pct}%`, height: "100%", background: K.teal }} />
          </div>
        </div>
        <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
          {a.mandatory.lista.map((r) => {
            const ok = r.estado === "accepted";
            return (
              <li key={r.requisito} style={{ display: "flex", gap: 10, alignItems: "center", justifyContent: "space-between", padding: "9px 0", borderTop: `1px solid ${K.line}`, fontSize: 13.5, color: K.ink }}>
                <span>{r.label}</span>
                {ok
                  ? <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: K.tealDeep, fontWeight: 600, fontSize: 12.5 }}><Check size={14} aria-hidden />{t("aceptado", "accepted")}</span>
                  : <Chip tone="yellow">{r.estado === "not_submitted" ? t("pendiente", "pending") : r.estado}</Chip>}
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
