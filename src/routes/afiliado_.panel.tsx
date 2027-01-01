import { ComoFunciona } from "@/components/ComoFunciona";
import { seo } from "@/lib/seo";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/apiClient";
import { API_BASE_URL, API_ENDPOINTS } from "@/config/api";
import { enlaceReferido } from "@/lib/referido";
import { useT } from "@/lib/i18n";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import { K } from "@/design/tokens";
import {
  Aviso, Card, EmptyGuide, Funnel, LinkCard, MonthBars, PanelBody, PanelHeader, PanelTabs, PrimaryLink,
  ReferidosList, Skeleton, StatGrid, useFmt, usePanelTab, type Esquema, type Ganancias, type Mes, type PagoHecho, type Referido,
} from "@/components/panel/PanelKit";
import { PersonaSwitcher } from "@/components/perfil/PersonaSwitcher";
import { DatosFiscalesCard, GananciasCard, PerfilCard } from "@/components/panel/ComisionKit";
import { pagosHechos } from "@/lib/comisionesPrograma";
import { Materiales } from "@/components/panel/ContenidoKit";

export const Route = createFileRoute("/afiliado_/panel")({
  component: PanelAfiliado,
  head: () => seo({ title: "Mi panel de Afiliado · Medellín Social", description: "Tu enlace de referido y tus referidos.", path: "/afiliado/panel" }),
});

const TABS = ["enlace", "materiales", "referidos", "ganancias", "perfil"] as const;

type Panel = {
  codigo: string;
  esquema: Esquema;
  ganancias: Ganancias;
  activo: boolean;
  afiliado_desde?: string | null;
  total: number;
  pendientes: number;
  pagados: number;
  /** Cantidad de pagos de los referidos (un número). La lista de pagos que ya hicimos viene en pagos_hechos. */
  pagos?: number;
  /** Pagos que ya le hicimos a la persona, el más reciente primero. */
  pagos_hechos?: PagoHecho[];
  conversion_pct?: number | null;
  por_mes?: Mes[];
  referidos: Referido[];
};

function PanelAfiliado() {
  const t = useT();
  const { fecha } = useFmt();
  const [data, setData] = useState<Panel | null>(null);
  const [estado, setEstado] = useState<"cargando" | "ok" | "no-afiliado" | "error">("cargando");
  // Motivo por el que no hay panel (la API distingue «en revisión», «no aprobada» y «nunca aplicó»).
  const [aviso, setAviso] = useState("");
  const [tab, setTab] = usePanelTab(TABS);

  useEffect(() => {
    apiFetch<Panel>(`${API_BASE_URL}/afiliados/panel`)
      .then((d) => { setData(d); setEstado("ok"); })
      .catch((e: Error) => {
        setAviso(e.message || "");
        setEstado(/404|no eres afiliado|revisi[oó]n|no fue aprobada/i.test(e.message) ? "no-afiliado" : "error");
      });
  }, []);
  const enRevision = /revisi[oó]n/i.test(aviso);
  const rechazada = /no fue aprobada/i.test(aviso);

  const refLink = data && typeof window !== "undefined" ? enlaceReferido(data.codigo) : "";
  const pagos = data?.pagos ?? data?.pagados ?? 0;
  const conversion = data?.conversion_pct ?? (data && data.total ? Math.round((100 * data.pagados) / data.total) : 0);

  return (
    <ComunidadLayout>
      {/* Bilingüe con t(es, en): fuera del pase del diccionario ES→EN */}
      <div data-i18n-skip>
        <PanelHeader
          tone="blue"
          eyebrow={t("Programa de afiliados", "Affiliate program")}
          title={t("Mi panel de Afiliado", "My Affiliate dashboard")}
          aside={estado === "ok" && data?.afiliado_desde ? (
            <span style={{ fontSize: 13, color: "rgba(255,255,255,0.8)" }}>{t("Afiliado desde", "Affiliate since")} {fecha(data.afiliado_desde)}</span>
          ) : undefined}
        >
          {t("Comparte tu enlace. Cada registro que llegue por él queda atribuido a ti, y ves quién es y qué pagó.",
             "Share your link. Every sign-up that comes through it is credited to you, and you see who they are and what they paid for.")}
        </PanelHeader>

        <PanelBody>
          <PersonaSwitcher actual="afiliado" />
          {estado === "cargando" && <Skeleton />}

          {estado === "no-afiliado" && (
            <Card style={{ maxWidth: 560 }}>
              <div style={{ padding: 28, display: "grid", gap: 16 }}>
                {enRevision ? (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Tu solicitud está en revisión", "Your application is under review")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>
                      {t("Nuestro equipo revisa cada solicitud personalmente. Cuando la aprobemos te avisamos por correo y aquí verás tu enlace, tu código y tus referidos.",
                         "Our team reviews every application personally. When we approve it we'll email you, and your link, code and referrals will show up here.")}
                    </p>
                  </>
                ) : rechazada ? (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Tu solicitud no fue aprobada", "Your application wasn't approved")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>{aviso}</p>
                    <div><PrimaryLink href="/afiliado">{t("Volver a aplicar", "Apply again")}</PrimaryLink></div>
                  </>
                ) : (
                  <>
                    <h2 style={{ margin: 0, fontFamily: K.serif, fontSize: "1.4rem", fontWeight: 600, color: K.ink }}>{t("Todavía no eres afiliado", "You're not an affiliate yet")}</h2>
                    <p style={{ margin: 0, color: K.muted, fontSize: 15, lineHeight: 1.55 }}>
                      {t("Aplica al programa y recibe tu enlace personal para ganar una comisión por cada persona que pague.", "Apply to the program and get your personal link to earn a commission on every person who pays.")}
                    </p>
                    <div><PrimaryLink href="/afiliado">{t("Aplicar como Afiliado", "Apply as an Affiliate")}</PrimaryLink></div>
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

          {estado === "ok" && data && (
            <>
              <PanelTabs label={t("Perfil de afiliado", "Affiliate profile")} value={tab} onChange={setTab} options={[
                { v: "enlace", label: t("Mi enlace", "My link") },
                { v: "materiales", label: t("Materiales", "Materials") },
                { v: "referidos", label: t("Mis referidos", "My referrals"), n: data.total },
                { v: "ganancias", label: t("Ganancias", "Earnings") },
                { v: "perfil", label: t("Mis datos y pagos", "My details and payouts") },
              ]} />

              {tab === "enlace" && (
                <>
              <ComoFunciona video="afiliado" />
              <LinkCard
                label={t("Tu enlace de referido", "Your referral link")} link={refLink} codigo={data.codigo} esquema={data.esquema} activo={data.activo}
                nota={t("Cualquier persona que se registre desde este enlace queda como tu referido. También puede escribir tu código al pagar.",
                        "Anyone who signs up from this link becomes your referral. They can also enter your code at checkout.")}
              />

              <StatGrid stats={[
                { label: t("Referidos", "Referrals"), value: data.total, hint: t(`${data.pendientes} aún sin pagar`, `${data.pendientes} not paid yet`), color: K.azul },
                { label: t("Ya pagando", "Already paying"), value: data.pagados, hint: t("personas que han pagado", "people who have paid"), color: K.teal },
                { label: t("Pagos recibidos", "Payments received"), value: pagos, hint: t("incluye renovaciones", "includes renewals"), color: K.amarillo },
                { label: t("Conversión", "Conversion"), value: `${conversion}%`, hint: t("de registrados a pagando", "from sign-up to paying"), color: K.rojo },
              ]} />

                </>
              )}

              {tab === "materiales" && <Materiales link={refLink} />}
              {tab === "referidos" && (
                <div className="pn-cols">
                  <section>
                  <ReferidosList
                    items={data.referidos}
                    vacio={
                      <EmptyGuide
                        titulo={t("Aún nadie se ha registrado con tu enlace", "Nobody has signed up with your link yet")}
                        pasos={[
                          t("Copia tu enlace de arriba o mándalo directo por WhatsApp.", "Copy your link above or send it straight over WhatsApp."),
                          t("Compártelo con agentes, dueños de negocios y propietarios que conozcas.", "Share it with agents, business owners and property owners you know."),
                          t("Cuando se registren y paguen, los verás aquí con su perfil y lo que contrataron.", "When they sign up and pay, you'll see them here with their profile and what they bought."),
                        ]}
                      />
                    }
                  />
                  </section>
                  <aside className="pn-side" style={{ display: "grid", gap: 16 }}>
                    <Funnel total={data.total} pagando={data.pagados} />
                    <MonthBars data={data.por_mes ?? []} />
                  </aside>
                </div>
              )}

              {tab === "ganancias" && (
                <>
              <GananciasCard
                g={data.ganancias}
                pagos={pagosHechos(data)}
                esquema={t(`${data.esquema.primero_pct}% del primer pago · ${data.esquema.recurrente_pct}% de los siguientes`,
                           `${data.esquema.primero_pct}% of the first payment · ${data.esquema.recurrente_pct}% of the following ones`)}
              />

                  <Card accent={K.amarillo}>
                    <div style={{ padding: 20 }}>
                      <p style={{ margin: "0 0 10px", fontSize: 11, fontWeight: 600, letterSpacing: "0.14em", textTransform: "uppercase", color: K.muted }}>{t("Cómo se cuenta", "How it's counted")}</p>
                      <ul style={{ margin: 0, paddingLeft: 18, listStyle: "disc", display: "grid", gap: 8, fontSize: 13.5, color: K.ink, lineHeight: 1.5 }}>
                        <li>{t(`Ganas ${data.esquema.primero_pct}% del primer pago de cada referido y ${data.esquema.recurrente_pct}% de cada pago siguiente.`, `You earn ${data.esquema.primero_pct}% of each referral's first payment and ${data.esquema.recurrente_pct}% of every payment after that.`)}</li>
                        <li>{t("Cada persona se atribuye una sola vez, al primer enlace o código que use.", "Each person is credited once, to the first link or code they use.")}</li>
                        <li>{t("Las renovaciones y compras nuevas también cuentan como pago.", "Renewals and new purchases count as payments too.")}</li>
                      </ul>
                    </div>
                  </Card>
                </>
              )}

              {/* Siempre montado: cambiar de pestaña no borra lo que se está escribiendo. */}
              <div hidden={tab !== "perfil"}>
                <PerfilCard endpoint={API_ENDPOINTS.afiliadosPerfil} />
                <DatosFiscalesCard />
              </div>
            </>
          )}
        </PanelBody>
      </div>
    </ComunidadLayout>
  );
}
