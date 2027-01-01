import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/apiClient";
import { API_ENDPOINTS } from "@/config/api";
import {
  cuerpoFiscal, debajoDelMinimo, erroresFiscales, fiscalDesdeApi, FISCAL_VACIO, nombreDeCampoFiscal, TIPOS_CUENTA, TIPOS_DOCUMENTO,
  type DatosFiscales, type DatosFiscalesApi,
} from "@/lib/comisionesPrograma";
import { K } from "@/design/tokens";
import { Card, Chip, Eyebrow, SectionHead, useDinero, useFmt, type Ganancias, type PagoHecho } from "@/components/panel/PanelKit";

/**
 * Bloques de dinero y de perfil de los paneles de Afiliado y Embajador:
 *  - GananciasCard: lo ganado en dólares (y su equivalente en pesos), por cobrar y cobrado.
 *  - PerfilCard: el perfil editable y cómo quiere recibir su pago.
 *  - DatosFiscalesCard: documento, dirección y cuenta para que podamos pagarle (los números nunca vuelven completos).
 * Bilingüe con t(es, en); la página que los usa va dentro de data-i18n-skip.
 */
const R = 6;

/* ── Ganancias ── */
export function GananciasCard({ g, esquema, pagos = [] }: { g: Ganancias; esquema: ReactNode; pagos?: PagoHecho[] }) {
  const { t, fecha } = useFmt();
  const { usd, cop } = useDinero();
  const cifras = [
    { k: "por", label: t("Por cobrar", "To collect"), v: g.por_cobrar_usd, color: K.amarillo, hint: t("ventas ya pagadas por tus referidos", "sales your referrals already paid") },
    { k: "cob", label: t("Ya cobrado", "Already collected"), v: g.cobrado_usd, color: K.teal, hint: t("lo que ya te pagamos", "what we've already paid you") },
    { k: "tot", label: t("Total ganado", "Total earned"), v: g.total_usd, color: K.azul, hint: t("por cobrar más cobrado", "to collect plus collected") },
  ];
  return (
    <Card accent={K.teal}>
      <div style={{ padding: 22, display: "grid", gap: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
          <Eyebrow>{t("Tus ganancias", "Your earnings")}</Eyebrow>
          <span style={{ fontSize: 13, color: K.muted }}>{esquema}</span>
        </div>
        <div className="pn-stats" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))" }}>
          {cifras.map((c) => (
            <div key={c.k} style={{ borderLeft: `4px solid ${c.color}`, paddingLeft: 14 }}>
              <div style={{ fontFamily: K.serif, fontSize: "2rem", fontWeight: 600, lineHeight: 1.05, letterSpacing: "-0.02em", color: K.ink, fontVariantNumeric: "tabular-nums" }}>{usd(c.v)}</div>
              <div style={{ fontSize: 12.5, color: K.muted, marginTop: 3, minHeight: 18 }}>{cop(c.v)}</div>
              <div style={{ marginTop: 6, fontSize: 13.5, fontWeight: 600, color: K.ink }}>{c.label}</div>
              <div style={{ fontSize: 12.5, color: K.muted, lineHeight: 1.4 }}>{c.hint}</div>
            </div>
          ))}
        </div>
        {g.ventas === 0 ? (
          <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.55 }}>
            {t("Todavía no hay ventas. Cuando alguien que llegó por tu enlace pague, aquí ves cuánto ganas, en dólares y en pesos.",
               "No sales yet. When someone who came through your link pays, you'll see here what you earn, in dollars and pesos.")}
          </p>
        ) : g.sin_monto > 0 ? (
          <p style={{ margin: 0, fontSize: 13.5, color: K.ink, lineHeight: 1.55, padding: "10px 12px", background: "#FFF6CC", borderRadius: R }}>
            {t(`${g.sin_monto} ${g.sin_monto === 1 ? "venta tiene" : "ventas tienen"} el valor por confirmar. Apenas lo confirmemos se suma a tus ganancias.`,
               `${g.sin_monto} ${g.sin_monto === 1 ? "sale has its" : "sales have their"} value still to be confirmed. As soon as we confirm it, it adds to your earnings.`)}
          </p>
        ) : null}
        {(g.descuentos_usd ?? 0) > 0 && (
          <p role="status" style={{ margin: 0, fontSize: 13.5, color: K.ink, lineHeight: 1.55, padding: "10px 12px", background: K.coralLight, borderRadius: R }}>
            {t(`Tuvimos reembolsos de clientes: te descontamos ${usd(g.descuentos_usd ?? 0)} de próximos pagos.`,
               `We had refunds from customers: we'll deduct ${usd(g.descuentos_usd ?? 0)} from upcoming payments.`)}
          </p>
        )}
        {g.por_cobrar_usd > 0 && debajoDelMinimo(g.por_cobrar_usd, g.minimo_pago_usd) && (
          <p role="status" style={{ margin: 0, fontSize: 13.5, color: K.ink, lineHeight: 1.55, padding: "10px 12px", background: K.surface, borderRadius: R }}>
            {t(`Pagamos desde ${usd(g.minimo_pago_usd ?? 0)}. Lo tuyo se acumula.`, `We pay from ${usd(g.minimo_pago_usd ?? 0)}. What you've earned keeps adding up.`)}
          </p>
        )}
        {pagos.length > 0 && (
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: K.ink }}>{t("Pagos que ya te hicimos", "Payments we've already made to you")}</div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 0 }}>
              {pagos.map((p) => (
                <li key={p.id} style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", alignItems: "baseline", justifyContent: "space-between", padding: "10px 0", borderTop: `1px solid ${K.line}`, fontSize: 13.5, color: K.ink }}>
                  <span style={{ color: K.muted }}>{fecha(p.fecha)}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>
                    <strong>{usd(p.monto_usd)}</strong>
                    {p.neto_cop != null && <span style={{ color: K.muted }}>{` · COP $${Math.round(p.neto_cop).toLocaleString("es-CO")}`}</span>}
                  </span>
                  {p.referencia && <span style={{ color: K.muted, overflowWrap: "anywhere" }}>{t("Referencia: ", "Reference: ")}{p.referencia}</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p style={{ margin: 0, fontSize: 12.5, color: K.muted, lineHeight: 1.5 }}>
          {t("Los valores están en dólares. Los pesos se calculan con la tasa de hoy y pueden cambiar el día del pago. Te pagamos como elijas en ",
             "Amounts are in US dollars. Pesos are calculated at today's rate and may change on payment day. We pay you the way you choose in ")}
          <a href="#perfil" style={{ color: K.azul, fontWeight: 600 }}>{t("Tu perfil", "Your profile")}</a>.
        </p>
      </div>
    </Card>
  );
}

/* ── Perfil editable ── */
type Perfil = {
  nombre: string; telefono: string | null; foto_url: string | null; bio: string | null; instagram: string | null;
  video_url?: string | null; pago_metodo: string | null; pago_detalle: string | null;
};
const VACIO: Perfil = { nombre: "", telefono: "", foto_url: "", bio: "", instagram: "", video_url: "", pago_metodo: "", pago_detalle: "" };

const input: CSSProperties = {
  width: "100%", boxSizing: "border-box", padding: "11px 12px", border: `1px solid ${K.line}`, borderRadius: R,
  fontSize: 16, color: K.ink, background: "#fff", fontFamily: "inherit",
};

function Campo({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label style={{ display: "grid", gap: 5, fontSize: 13.5, fontWeight: 600, color: K.ink }}>
      {label}
      {children}
      {hint && <span style={{ fontSize: 12.5, fontWeight: 400, color: K.muted, lineHeight: 1.4 }}>{hint}</span>}
    </label>
  );
}

export function PerfilCard({ endpoint, embajador = false }: { endpoint: string; embajador?: boolean }) {
  const { t } = useFmt();
  const [p, setP] = useState<Perfil>(VACIO);
  const [estado, setEstado] = useState<"cargando" | "listo" | "guardando" | "guardado" | "error">("cargando");
  const [error, setError] = useState("");

  useEffect(() => {
    apiFetch<Perfil>(endpoint)
      .then((d) => { setP({ ...VACIO, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? ""])) } as Perfil); setEstado("listo"); })
      .catch((e: Error) => { setError(e.message); setEstado("error"); });
  }, [endpoint]);

  const set = (k: keyof Perfil) => (e: { target: { value: string } }) => { setP((x) => ({ ...x, [k]: e.target.value })); if (estado === "guardado") setEstado("listo"); };

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    setEstado("guardando");
    setError("");
    const limpio = Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === "string" && v.trim() === "" && k !== "nombre" ? null : v]));
    if (!embajador) delete (limpio as Partial<Perfil>).video_url;
    try {
      const d = await apiFetch<Perfil>(endpoint, { method: "PUT", body: JSON.stringify(limpio) });
      setP({ ...VACIO, ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v ?? ""])) } as Perfil);
      setEstado("guardado");
    } catch (err) {
      setError((err as Error).message || t("No pudimos guardar. Intenta de nuevo.", "We couldn't save. Please try again."));
      setEstado("error");
    }
  };

  return (
    <section id="perfil" style={{ scrollMarginTop: 90 }}>
      <SectionHead kicker={t("Tu cuenta", "Your account")} title={t("Tu perfil y cómo te pagamos", "Your profile and how we pay you")} />
      <Card accent={K.azul}>
        <form onSubmit={guardar} style={{ padding: 22, display: "grid", gap: 18 }}>
          <p style={{ margin: 0, fontSize: 14, color: K.muted, lineHeight: 1.55 }}>
            {t("Cambia tus datos cuando quieras. Los datos de pago solo los vemos nosotros y los usamos para enviarte tus comisiones.",
               "Change your details whenever you like. Only our team sees your payment details, and we use them only to send you your commissions.")}
            {embajador && " " + t("La foto, la presentación y el video salen en la página pública de tu barrio.", "Your photo, intro and video appear on your neighborhood's public page.")}
          </p>

          {estado === "cargando" ? (
            <div aria-busy="true" style={{ height: 160, background: K.surface, borderRadius: R }} />
          ) : (
            <>
              <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
                <Campo label={t("Tu nombre", "Your name")}>
                  <input value={p.nombre ?? ""} onChange={set("nombre")} required maxLength={120} className="pn-in" style={input} autoComplete="name" />
                </Campo>
                <Campo label={t("WhatsApp o teléfono", "WhatsApp or phone")}>
                  <input value={p.telefono ?? ""} onChange={set("telefono")} maxLength={30} inputMode="tel" className="pn-in" style={input} autoComplete="tel" />
                </Campo>
                <Campo label="Instagram" hint={t("Tu usuario, por ejemplo @tunombre.", "Your handle, for example @yourname.")}>
                  <input value={p.instagram ?? ""} onChange={set("instagram")} maxLength={120} className="pn-in" style={input} autoCapitalize="none" />
                </Campo>
                <Campo label={t("Foto (enlace a la imagen)", "Photo (link to the image)")} hint={t("Pega el enlace de una foto tuya, que empiece por https://", "Paste a link to a photo of you, starting with https://")}>
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    {p.foto_url && <img src={p.foto_url} alt="" width={44} height={44} style={{ width: 44, height: 44, borderRadius: R, objectFit: "cover", flexShrink: 0 }} />}
                    <input value={p.foto_url ?? ""} onChange={set("foto_url")} maxLength={500} inputMode="url" className="pn-in" style={input} placeholder="https://" autoCapitalize="none" />
                  </div>
                </Campo>
                {embajador && (
                  <Campo label={t("Video de presentación (enlace)", "Intro video (link)")} hint={t("YouTube, Instagram o el que prefieras.", "YouTube, Instagram or whichever you prefer.")}>
                    <input value={p.video_url ?? ""} onChange={set("video_url")} maxLength={500} inputMode="url" className="pn-in" style={input} placeholder="https://" autoCapitalize="none" />
                  </Campo>
                )}
              </div>

              <Campo label={t("Presentación corta", "Short intro")} hint={t("Cuéntale a la gente quién eres. Máximo 600 caracteres.", "Tell people who you are. 600 characters max.")}>
                <textarea value={p.bio ?? ""} onChange={set("bio")} maxLength={600} rows={3} className="pn-in" style={{ ...input, resize: "vertical" }} />
              </Campo>

              <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", paddingTop: 16, borderTop: `1px solid ${K.line}` }}>
                <Campo label={t("¿Cómo prefieres que te paguemos?", "How do you prefer to get paid?")}>
                  <select value={p.pago_metodo ?? ""} onChange={set("pago_metodo")} className="pn-in" style={input}>
                    <option value="">{t("Elige una opción", "Choose an option")}</option>
                    <option value="transferencia">{t("Transferencia bancaria", "Bank transfer")}</option>
                    <option value="nequi">Nequi</option>
                    <option value="daviplata">Daviplata</option>
                    <option value="paypal">PayPal</option>
                    <option value="otro">{t("Otra forma", "Other")}</option>
                  </select>
                </Campo>
                <Campo label={t("Datos para el pago", "Payment details")} hint={t("Número de Nequi o Daviplata, cuenta bancaria con el nombre del titular, o correo de PayPal.", "Nequi or Daviplata number, bank account with the holder's name, or PayPal email.")}>
                  <input value={p.pago_detalle ?? ""} onChange={set("pago_detalle")} maxLength={300} className="pn-in" style={input} autoComplete="off" />
                </Campo>
              </div>

              <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                <button type="submit" disabled={estado === "guardando"} className="pn-btn"
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 22px", border: "none", borderRadius: R, background: K.teal, color: "#fff", fontWeight: 600, fontSize: 15, cursor: estado === "guardando" ? "wait" : "pointer", fontFamily: "inherit" }}>
                  <Wallet size={16} aria-hidden />{estado === "guardando" ? t("Guardando…", "Saving…") : t("Guardar cambios", "Save changes")}
                </button>
                {estado === "guardado" && (
                  <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, color: K.tealDeep, fontWeight: 600 }}>
                    <Check size={16} aria-hidden />{t("Listo, guardamos tus cambios.", "Done, your changes are saved.")}
                  </span>
                )}
                {estado === "error" && error && <span role="alert" style={{ fontSize: 14, color: K.rojo }}>{error}</span>}
              </div>
            </>
          )}
        </form>
      </Card>
    </section>
  );
}

/* ── Datos para pagarte (fiscales y bancarios) ── */
type FiscalApi = {
  programa: "afiliado" | "embajador";
  completos: boolean;
  faltan: string[];
  verificado: boolean;
  datos: DatosFiscalesApi | null;
  minimo_pago_usd?: number;
};

const DOCUMENTOS: Record<string, [string, string]> = {
  CC: ["Cédula de ciudadanía", "Colombian ID (cédula)"], CE: ["Cédula de extranjería", "Foreigner ID (cédula de extranjería)"],
  NIT: ["NIT", "NIT (tax ID)"], PASAPORTE: ["Pasaporte", "Passport"], TAX_ID: ["Identificación tributaria de otro país", "Tax ID from another country"], OTRO: ["Otro", "Other"],
};
const CUENTAS: Record<string, [string, string]> = {
  ahorros: ["Cuenta de ahorros", "Savings account"], corriente: ["Cuenta corriente", "Checking account"],
  billetera: ["Billetera (Nequi, Daviplata)", "Wallet (Nequi, Daviplata)"], paypal: ["PayPal", "PayPal"],
};

export function DatosFiscalesCard() {
  const { t, lang } = useFmt();
  const en = lang === "en";
  const qc = useQueryClient();
  const clave = ["cuenta", "datos-fiscales"];
  const { data, isLoading, error } = useQuery<FiscalApi>({ queryKey: clave, queryFn: () => apiFetch<FiscalApi>(API_ENDPOINTS.cuentaDatosFiscales) });
  const [f, setF] = useState<DatosFiscales>(FISCAL_VACIO);
  const [tocado, setTocado] = useState(false);
  const [local, setLocal] = useState<string[]>([]);

  // El formulario parte de lo guardado. Después de guardar se vuelve a llenar, salvo que la persona esté escribiendo.
  useEffect(() => { if (data && !tocado) setF(fiscalDesdeApi(data.datos)); }, [data, tocado]);

  const guardado = { documento: !!data?.datos?.numero_documento_mask, cuenta: !!data?.datos?.numero_cuenta_mask };
  const set = (k: keyof DatosFiscales) => (e: { target: { value: string } }) => { setTocado(true); setLocal([]); setF((x) => ({ ...x, [k]: e.target.value })); };

  const guardar = useMutation({
    mutationFn: () => apiFetch<unknown>(API_ENDPOINTS.cuentaDatosFiscales, { method: "PUT", body: JSON.stringify(cuerpoFiscal(f)) }),
    onSuccess: () => { setTocado(false); void qc.invalidateQueries({ queryKey: clave }); toast.success(t("Guardado", "Saved")); },
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const errores = erroresFiscales(f, guardado);
    setLocal(errores);
    if (errores.length === 0) guardar.mutate();
  };

  const faltan = (data?.faltan ?? []).map((c) => nombreDeCampoFiscal(c, en));
  const marca = (c: string) => (local.includes(c) ? { borderColor: K.rojo } : {});

  return (
    <section id="datos-pago" style={{ scrollMarginTop: 90 }}>
      <SectionHead kicker={t("Para recibir tu dinero", "To receive your money")} title={t("Datos para pagarte", "Details to pay you")} />
      <Card accent={K.teal}>
        <form onSubmit={enviar} style={{ padding: 22, display: "grid", gap: 18 }}>
          {isLoading ? (
            <div aria-busy="true" style={{ height: 160, background: K.surface, borderRadius: R }} />
          ) : error || !data ? (
            <p role="alert" style={{ margin: 0, fontSize: 14, color: K.rojo }}>{(error as Error | null)?.message || t("No pudimos cargar tus datos. Intenta de nuevo.", "We couldn't load your details. Please try again.")}</p>
          ) : (
            <>
              {data.completos ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <Chip tone="green"><Check size={12} aria-hidden />{t("Datos completos", "Details complete")}</Chip>
                  {data.verificado && <Chip tone="blue">{t("Verificados", "Verified")}</Chip>}
                  <span style={{ fontSize: 13.5, color: K.muted }}>{t("Ya podemos pagarte cuando junte lo mínimo.", "We can pay you as soon as you reach the minimum.")}</span>
                </div>
              ) : (
                <div role="status" style={{ padding: "12px 14px", background: "#FFF6CC", borderRadius: R, fontSize: 13.5, color: K.ink, lineHeight: 1.55 }}>
                  <strong>{t("Para que podamos pagarte necesitamos estos datos.", "So that we can pay you, we need these details.")}</strong>{" "}
                  {t("Tus comisiones no se pierden: quedan guardadas hasta que los completes.", "Your commissions aren't lost: they stay saved until you complete them.")}
                  {faltan.length > 0 && <div style={{ marginTop: 6 }}>{t("Falta: ", "Missing: ")}{faltan.join(", ")}.</div>}
                </div>
              )}
              <p style={{ margin: 0, fontSize: 13.5, color: K.muted, lineHeight: 1.55 }}>
                {t("Solo los ve el equipo que hace los pagos. Los números no se vuelven a mostrar completos: si no escribes uno nuevo, dejamos el que ya guardaste.",
                   "Only the team that makes payments sees them. Numbers are never shown in full again: if you don't type a new one, we keep the one you saved.")}
                {data.minimo_pago_usd ? " " + t(`Pagamos desde US$${data.minimo_pago_usd}.`, `We pay from US$${data.minimo_pago_usd}.`) : ""}
              </p>

              <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
                <Campo label={t("Tipo de persona", "Type of person")}>
                  <select value={f.tipo_persona} onChange={set("tipo_persona")} className="pn-in" style={input}>
                    <option value="natural">{t("Persona natural", "Individual")}</option>
                    <option value="juridica">{t("Empresa", "Company")}</option>
                  </select>
                </Campo>
                {f.tipo_persona === "juridica" && (
                  <Campo label={t("Razón social", "Company name")}>
                    <input value={f.razon_social} onChange={set("razon_social")} maxLength={200} className="pn-in" style={{ ...input, ...marca("razon_social") }} autoComplete="organization" />
                  </Campo>
                )}
                <Campo label={t("País", "Country")} hint={t("Dos letras, por ejemplo CO.", "Two letters, for example CO.")}>
                  <input value={f.pais} onChange={set("pais")} maxLength={2} className="pn-in" style={{ ...input, textTransform: "uppercase" }} autoComplete="country" />
                </Campo>
                <Campo label={t("Tipo de documento", "Document type")}>
                  <select value={f.tipo_documento} onChange={set("tipo_documento")} className="pn-in" style={input}>
                    {TIPOS_DOCUMENTO.map((d) => <option key={d} value={d}>{(DOCUMENTOS[d] ?? [d, d])[en ? 1 : 0]}</option>)}
                  </select>
                </Campo>
                <Campo label={t("Número de documento", "Document number")}
                  hint={guardado.documento ? t(`Guardado: ${data.datos?.numero_documento_mask}. Déjalo vacío para conservarlo.`, `Saved: ${data.datos?.numero_documento_mask}. Leave empty to keep it.`) : undefined}>
                  <input value={f.numero_documento} onChange={set("numero_documento")} maxLength={40} inputMode="text" className="pn-in" style={{ ...input, ...marca("numero_documento") }} autoComplete="off"
                    placeholder={guardado.documento ? data.datos?.numero_documento_mask ?? "" : ""} />
                </Campo>
                <Campo label={t("Dirección", "Address")}>
                  <input value={f.direccion} onChange={set("direccion")} maxLength={200} className="pn-in" style={{ ...input, ...marca("direccion") }} autoComplete="street-address" />
                </Campo>
                <Campo label={t("Ciudad", "City")}>
                  <input value={f.ciudad} onChange={set("ciudad")} maxLength={100} className="pn-in" style={{ ...input, ...marca("ciudad") }} autoComplete="address-level2" />
                </Campo>
              </div>

              <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", paddingTop: 16, borderTop: `1px solid ${K.line}` }}>
                <Campo label={t("Banco o billetera", "Bank or wallet")}>
                  <input value={f.banco} onChange={set("banco")} maxLength={100} className="pn-in" style={input} autoComplete="off" />
                </Campo>
                <Campo label={t("Tipo de cuenta", "Account type")}>
                  <select value={f.tipo_cuenta} onChange={set("tipo_cuenta")} className="pn-in" style={input}>
                    <option value="">{t("Elige una opción", "Choose an option")}</option>
                    {TIPOS_CUENTA.map((c) => <option key={c} value={c}>{(CUENTAS[c] ?? [c, c])[en ? 1 : 0]}</option>)}
                  </select>
                </Campo>
                <Campo label={t("Número de cuenta, celular o correo de PayPal", "Account number, phone or PayPal email")}
                  hint={guardado.cuenta ? t(`Guardado: ${data.datos?.numero_cuenta_mask}. Déjalo vacío para conservarlo.`, `Saved: ${data.datos?.numero_cuenta_mask}. Leave empty to keep it.`) : undefined}>
                  <input value={f.numero_cuenta} onChange={set("numero_cuenta")} maxLength={80} className="pn-in" style={input} autoComplete="off"
                    placeholder={guardado.cuenta ? data.datos?.numero_cuenta_mask ?? "" : ""} />
                </Campo>
                <Campo label={t("Titular de la cuenta", "Account holder")} hint={t("Tal como aparece en el banco.", "As it appears at the bank.")}>
                  <input value={f.titular} onChange={set("titular")} maxLength={150} className="pn-in" style={input} autoComplete="off" />
                </Campo>
              </div>

              {local.length > 0 && (
                <p role="alert" style={{ margin: 0, fontSize: 14, color: K.rojo }}>
                  {t("Completa: ", "Please fill in: ")}{local.map((c) => nombreDeCampoFiscal(c, en)).join(", ")}.
                </p>
              )}
              {guardar.isError && <p role="alert" style={{ margin: 0, fontSize: 14, color: K.rojo }}>{(guardar.error as Error).message || t("No pudimos guardar. Intenta de nuevo.", "We couldn't save. Please try again.")}</p>}
              <div>
                <button type="submit" disabled={guardar.isPending} className="pn-btn"
                  style={{ display: "inline-flex", alignItems: "center", gap: 8, minHeight: 46, padding: "0 22px", border: "none", borderRadius: R, background: K.teal, color: "#fff", fontWeight: 600, fontSize: 15, cursor: guardar.isPending ? "wait" : "pointer", fontFamily: "inherit" }}>
                  <Wallet size={16} aria-hidden />{guardar.isPending ? t("Guardando…", "Saving…") : t("Guardar datos", "Save details")}
                </button>
              </div>
            </>
          )}
        </form>
      </Card>
    </section>
  );
}
