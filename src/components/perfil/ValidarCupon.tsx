// El negocio comprueba un cupón: escanea el QR del cliente con la cámara o escribe el código.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { API_BASE_URL } from "@/config/api";
import { apiFetch } from "@/lib/apiClient";
import { AutoTranslate, Name, useLang, useT } from "@/lib/i18n";
import "./resumen-cuenta.css";

type Cupon = { codigo: string; tipo: string; descripcion: string; condiciones: string | null; tienda_id: number; negocio: string; vigente: boolean; validado_at: string | null };
const limpio = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);

export function ValidarCupon({ inicial = "" }: { inicial?: string }) {
  const t = useT();
  const { lang } = useLang();
  const qc = useQueryClient();
  const [texto, setTexto] = useState(limpio(inicial));
  const [codigo, setCodigo] = useState(limpio(inicial));
  const url = `${API_BASE_URL}/business/cupones/${codigo}`;
  const clave = ["cupon", codigo];
  const q = useQuery<Cupon>({ queryKey: clave, queryFn: () => apiFetch(url), enabled: codigo.length === 8, retry: false, gcTime: 0 });
  const m = useMutation({
    mutationFn: () => apiFetch<Cupon>(`${url}/validar`, { method: "POST" }),
    onSuccess: (c) => { qc.setQueryData(clave, c); void qc.invalidateQueries({ queryKey: ["negocio-ofertas"] }); },
    onError: () => void q.refetch(),
  });
  const c = texto === codigo ? q.data : undefined; // si escribe otro código, el resultado anterior desaparece
  const reciente = m.isSuccess && m.data.codigo === codigo;
  const cuando = c?.validado_at && new Date(c.validado_at).toLocaleString(lang === "en" ? "en-US" : "es-CO", { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  return (
    <div data-testid="validador">
      <form className="pf-validar" onSubmit={(e) => { e.preventDefault(); m.reset(); if (texto === codigo) void q.refetch(); else setCodigo(texto); }}>
        <label className="pf-campo">{t("Código del cupón", "Coupon code")}
          <input className="pf-in" required minLength={8} maxLength={9} autoComplete="off" autoCapitalize="characters" spellCheck={false} value={texto} onChange={(e) => setTexto(limpio(e.target.value))} placeholder="ABCD2345" />
        </label>
        <button className="rc-btn" disabled={texto.length !== 8 || q.isFetching}>{t("Revisar", "Check")}</button>
      </form>
      <div aria-live="polite">
        {q.isError && texto === codigo && <p className="pf-error" style={{ marginTop: 14 }}>{(q.error as Error).message}</p>}
        {c && (
          <div className="pf-resultado" data-estado={reciente ? "listo" : c.validado_at || !c.vigente ? "no" : "si"}>
            <strong>{reciente ? t("Cupón validado", "Coupon validated") : c.validado_at ? t("Este cupón ya se usó", "This coupon was already used") : !c.vigente ? t("Esta oferta ya terminó", "This deal has ended") : t("Cupón válido", "Valid coupon")}</strong>
            <p><AutoTranslate text={c.tipo} /> · <AutoTranslate text={c.descripcion} /></p>
            {c.condiciones && <p><AutoTranslate text={c.condiciones} /></p>}
            <p><Name>{c.negocio}</Name>{cuando && ` · ${cuando}`}</p>
            {!c.validado_at && c.vigente && <button type="button" className="rc-btn" disabled={m.isPending} onClick={() => m.mutate()}>{t("Marcar como usado", "Mark as used")}</button>}
            {m.isError && <p className="pf-error">{(m.error as Error).message}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
