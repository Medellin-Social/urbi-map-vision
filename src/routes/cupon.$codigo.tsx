// A donde lleva el QR de un cupón. Quien lo escanea en el local lo valida con la cuenta del negocio.
import { createFileRoute } from "@tanstack/react-router";
import { ComunidadLayout } from "@/components/comunidad/ComunidadLayout";
import "@/components/descubre/descubre.css";
import { ValidarCupon } from "@/components/perfil/ValidarCupon";
import { useSesion } from "@/components/perfil/PersonaSwitcher";
import { useT } from "@/lib/i18n";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/cupon/$codigo")({
  head: () => seo({ title: "Validar cupón · Medellín Social", description: "Validación de cupones en el local.", noindex: true }),
  component: Pagina,
});

function Pagina() {
  const { codigo } = Route.useParams();
  const t = useT();
  const user = useSesion();
  return (
    <ComunidadLayout initialSlug="todos">
      <div className="ds" data-i18n-skip data-testid="validar-cupon">
        <div className="ds-ancho ds-portada" style={{ maxWidth: 640, minHeight: 420, paddingBottom: 64 }}>
          <h1>{t("Validar cupón", "Validate coupon")}</h1>
          {user ? <ValidarCupon inicial={codigo} /> : (
            <>
              <p>{t("Entra con la cuenta del negocio para validarlo. Si el cupón es tuyo, muéstralo en el local.", "Sign in with the business account to validate it. If it's your coupon, show it at the place.")}</p>
              <p style={{ marginTop: 18 }}><a className="ds-accion" href={`/login?redirect=${encodeURIComponent(`/cupon/${codigo}`)}`}>{t("Entrar como negocio", "Sign in as a business")}</a></p>
            </>
          )}
        </div>
      </div>
    </ComunidadLayout>
  );
}
