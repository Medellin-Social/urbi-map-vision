import { seo } from "@/lib/seo";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { auth } from "@/lib/auth";
import { SiteNavbar } from "@/components/SiteNavbar";
import { PropiedadesPanel } from "@/components/perfil/PropiedadesPanel";
import { K } from "@/design/tokens";

export const Route = createFileRoute("/mis-propiedades")({
  head: () => seo({ title: "Mis propiedades · Medellín Social", description: "Gestiona tus inmuebles publicados.", noindex: true }),
  component: MisPropiedades,
});

function MisPropiedades() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!auth.get()) navigate({ to: "/login" });
  }, [navigate]);

  return (
    <div style={{ background: K.paper, minHeight: "100dvh" }}>
      <SiteNavbar />
      {/* pt-24 despeja el SiteNavbar fijo */}
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-24">
        <PropiedadesPanel />
      </div>
    </div>
  );
}
