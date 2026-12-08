import { createFileRoute, redirect } from "@tanstack/react-router";

// La consola se mudó a /consola (nombre legible; la seguridad nunca fue el nombre
// de la ruta, ver src/routes/consola). Este redirect conserva los enlaces viejos.
export const Route = createFileRoute("/panel-x9k2/")({
  beforeLoad: () => {
    throw redirect({ to: "/consola" });
  },
  component: () => null,
});
