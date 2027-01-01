// Environment-aware API base — zero manual switching between local and prod:
//   - `npm run dev`   → import.meta.env.DEV → local API
//   - `npm run build` → prod bundle         → Railway API
//   - VITE_API_URL (en .env.local o build ARG de Railway) overridea ambos.
// Prod has no baked-in host: a build without VITE_API_URL (the Docker build already
// refuses that) must not silently point some other environment at production.
const API_BASE_URL =
  (import.meta.env.VITE_API_URL as string | undefined) ||
  (import.meta.env.DEV
    ? "http://localhost:8011/api/v1"   // API local corre en 8011 (8001 lo secuestra Cursor)
    : (console.error("VITE_API_URL no definido en el build — usando /api/v1 del mismo origen"), "/api/v1"));

export const API_ENDPOINTS = {
  // Auth
  register: `${API_BASE_URL}/auth/register`,
  login: `${API_BASE_URL}/auth/login`,
  resendVerification: `${API_BASE_URL}/auth/resend-verification`,
  googleLogin: `${API_BASE_URL}/auth/google`,
  me: `${API_BASE_URL}/auth/me`,
  logout: `${API_BASE_URL}/auth/logout`,
  refreshToken: `${API_BASE_URL}/auth/refresh`,
  forgotPassword: `${API_BASE_URL}/auth/forgot-password`,
  resetPassword: `${API_BASE_URL}/auth/reset-password`,
  magicLink: `${API_BASE_URL}/auth/magic-link`,
  magicLinkVerify: `${API_BASE_URL}/auth/magic-link/verificar`,

  // Barrios
  barrios: `${API_BASE_URL}/barrios`,
  barrio: (id: number) => `${API_BASE_URL}/barrios/${id}`,
  barrioEstimador: (id: number, qs: string) => `${API_BASE_URL}/barrios/${id}/estimador?${qs}`,
  barrioMercadoSerie: (id: number) => `${API_BASE_URL}/barrios/${id}/mercado-serie`,
  barrioInfo: (id: number) => `${API_BASE_URL}/barrios/${id}/info`,
  comparar: `${API_BASE_URL}/barrios/comparar`,
  barrioAliases: `${API_BASE_URL}/barrios/aliases`,
  barrioBuscar: (q: string) => `${API_BASE_URL}/barrios/buscar?q=${encodeURIComponent(q)}`,
  listings: (id: number) => `${API_BASE_URL}/barrios/${id}/listings`,
  allListings: `${API_BASE_URL}/listings`,
  listingsPrecioRango: `${API_BASE_URL}/listings/precio-rango`,
  trm: `${API_BASE_URL}/trm`,
  listing: (id: number) => `${API_BASE_URL}/listings/${id}`,
  listingVista: (id: number) => `${API_BASE_URL}/listings/${id}/vista`,
  listingActividad: (id: number) => `${API_BASE_URL}/listings/${id}/actividad`,
  listingReportBrokenLink: (id: number) => `${API_BASE_URL}/listings/${id}/report-broken-link`,
  listingReclamar: (id: number) => `${API_BASE_URL}/listings/${id}/reclamar`,
  listingSimilares: (id: number) => `${API_BASE_URL}/listings/${id}/similares`,
  listingEntorno: (id: number) => `${API_BASE_URL}/listings/${id}/entorno`,
  listingAgente: (id: number) => `${API_BASE_URL}/listings/${id}/agente`,
  agentesDirectorio: `${API_BASE_URL}/listings/agentes`,
  agentesBuscar: (qs: string) => `${API_BASE_URL}/listings/agentes/buscar${qs ? `?${qs}` : ""}`,
  agentePerfil: (id: string) => `${API_BASE_URL}/listings/agentes/${id}`,
  agenteResenas: (id: string) => `${API_BASE_URL}/listings/agentes/${id}/resenas`,
  agenteContactar: (id: string) => `${API_BASE_URL}/listings/agentes/${id}/contactar`,
  agenteSimilares: (id: string) => `${API_BASE_URL}/listings/agentes/${id}/similares`,
  realtorPerfil: `${API_BASE_URL}/realtor/me`,
  listingAgenteClick: (id: number) => `${API_BASE_URL}/listings/${id}/agente/click`,
  // agentId = agente elegido a mano en la ficha; sin él, el servidor elige por la regla de zona.
  listingSlots: (id: number, agentId?: string | null) =>
    `${API_BASE_URL}/listings/${id}/slots${agentId ? `?agent_id=${encodeURIComponent(agentId)}` : ""}`,
  visitas: `${API_BASE_URL}/visitas`,
  realtorPreferidoSiguiente: (zonaNivel: string, zonaCodigo: string | number, fallback = true) =>
    `${API_BASE_URL}/realtor-preferido/siguiente?zona_nivel=${zonaNivel}&zona_codigo=${encodeURIComponent(String(zonaCodigo))}${fallback ? "" : "&fallback=false"}`,
  realtorsZona: (zonaNivel: string, zonaCodigo: string | number) =>
    `${API_BASE_URL}/realtor-preferido/zona-realtors?zona_nivel=${zonaNivel}&zona_codigo=${encodeURIComponent(String(zonaCodigo))}`,
  track: `${API_BASE_URL}/track`,
  trackImpressions: `${API_BASE_URL}/track/impressions`,

  // Usuario
  onboarding: `${API_BASE_URL}/usuario/onboarding`,
  perfil: `${API_BASE_URL}/usuario/perfil`,
  authPerfil: `${API_BASE_URL}/auth/perfil`,
  configMapa: `${API_BASE_URL}/usuario/configuracion_mapa`,
  suscribirse: `${API_BASE_URL}/usuario/suscribirse`,

  // Admin
  adminDashboard: `${API_BASE_URL}/admin/dashboard`,
  adminUsuarios: `${API_BASE_URL}/admin/usuarios`,
  adminUsuarioEditar: (id: number) => `${API_BASE_URL}/admin/usuarios/${id}`,
  adminLeads: `${API_BASE_URL}/admin/leads`,
  adminLead: (id: number) => `${API_BASE_URL}/admin/leads/${id}`,
  adminEventos: `${API_BASE_URL}/admin/eventos`,
  adminEventoEditar: (id: number) => `${API_BASE_URL}/admin/eventos/${id}`,
  adminEventoApagar: (id: number) => `${API_BASE_URL}/admin/eventos/${id}/apagar`,
  adminEventoEncender: (id: number) => `${API_BASE_URL}/admin/eventos/${id}/encender`,
  adminEventoRechazar: (id: number) => `${API_BASE_URL}/admin/eventos/${id}/rechazar`,
  adminActividad: `${API_BASE_URL}/admin/actividad`,
  adminAuditLog: `${API_BASE_URL}/admin/audit-log`,
  adminTiendas: `${API_BASE_URL}/admin/tiendas`,
  adminTiendaEditar: (id: number) => `${API_BASE_URL}/admin/tiendas/${id}`,
  adminTiendaApagar: (id: number) => `${API_BASE_URL}/admin/tiendas/${id}/apagar`,
  adminTiendaEncender: (id: number) => `${API_BASE_URL}/admin/tiendas/${id}/encender`,
  adminTiendaRechazar: (id: number) => `${API_BASE_URL}/admin/tiendas/${id}/rechazar`,
  adminDestacadosCatalogo: `${API_BASE_URL}/admin/destacados-catalogo`,

  // Features
  calculadora: `${API_BASE_URL}/calculadora/simular`,
  simuladorListingData: (id: number) => `${API_BASE_URL}/calculadora/listing-simulador-data?listing_id=${id}`,
  simuladorAlternativas: `${API_BASE_URL}/calculadora/alternativas`,
  oportunidades: `${API_BASE_URL}/oportunidades`,
  favoritos: `${API_BASE_URL}/favoritos`,
  historial: `${API_BASE_URL}/historial`,
  ciudadStats: `${API_BASE_URL}/stats/ciudad`,
  scoreThresholds: `${API_BASE_URL}/stats/score-thresholds`,

  // Comunidad
  comunidadEventos: (barrioId: number) => `${API_BASE_URL}/comunidad/${barrioId}/eventos`,
  crearEvento: `${API_BASE_URL}/comunidad/eventos`,
  subirFotoEvento: `${API_BASE_URL}/comunidad/eventos/foto`,
  importarEvento: `${API_BASE_URL}/comunidad/eventos/importar`,
  crearNegocio: `${API_BASE_URL}/business/mi-negocio`,
  subirFotoNegocio: `${API_BASE_URL}/business/mi-negocio/foto`,
  comunidadTiendas: (barrioId: number) => `${API_BASE_URL}/comunidad/${barrioId}/tiendas`,
  ticker: (ciudadId = 1) => `${API_BASE_URL}/comunidad/ticker?ciudad_id=${ciudadId}`,
  todosEventos: `${API_BASE_URL}/comunidad/todos/eventos?limit=20`,
  todosTiendas: `${API_BASE_URL}/comunidad/todos/tiendas?limit=4`,
  comunasTiendasCounts: `${API_BASE_URL}/comunidad/comunas/tiendas-counts`,

  // Comunas (MLS visual layer)
  comunasGeoJSON: `${API_BASE_URL}/comunas/geojson`,
  comunasBarrios: (nombre: string) => `${API_BASE_URL}/comunas/${encodeURIComponent(nombre)}/barrios`,
  comunasBarriosByCd: (cd: number) => `${API_BASE_URL}/comunas/cd/${cd}/barrios`,

  // Verificación de agentes (tabla `agent` UUID, 0045)
  adminAgentes: `${API_BASE_URL}/admin/agentes`,
  adminAgenteAprobar: (id: string) => `${API_BASE_URL}/admin/agentes/${id}/aprobar`,
  adminAgenteRechazar: (id: string) => `${API_BASE_URL}/admin/agentes/${id}/rechazar`,
  adminAgenteSuspender: (id: string) => `${API_BASE_URL}/admin/agentes/${id}/suspender`,
  adminAgenteReactivar: (id: string) => `${API_BASE_URL}/admin/agentes/${id}/reactivar`,
  adminAgenteZonas: (id: string) => `${API_BASE_URL}/admin/agentes/${id}/zonas`,
  adminSponsorshipDelete: (id: string) => `${API_BASE_URL}/admin/sponsorship/${id}`,
  adminZonasCatalogo: `${API_BASE_URL}/admin/zonas-catalogo`,
  adminListingsEnRevision: `${API_BASE_URL}/admin/listings/en-revision`,
  adminListingsEnManosDeAgente: `${API_BASE_URL}/admin/listings/en-manos-de-agente`,
  adminCorreoEstado: `${API_BASE_URL}/admin/correo/estado`,
  adminBandeja: `${API_BASE_URL}/admin/bandeja`,
  adminListingAprobar: (id: string) => `${API_BASE_URL}/admin/listings/${id}/aprobar`,
  adminListingRechazar: (id: string) => `${API_BASE_URL}/admin/listings/${id}/rechazar`,

  // Consola — seguridad de entrada (step-up unlock)
  adminUnlock: `${API_BASE_URL}/admin/unlock`,
  adminUnlockConfig: `${API_BASE_URL}/admin/unlock-config`,

  // Consola — colas de aprobación (bandeja)
  adminPostsPendientes: `${API_BASE_URL}/admin/posts/pendientes`,
  adminPostAprobar: (id: number) => `${API_BASE_URL}/admin/posts/${id}/aprobar`,
  adminPostRechazar: (id: number) => `${API_BASE_URL}/admin/posts/${id}/rechazar`,
  adminEventosPendientes: `${API_BASE_URL}/admin/eventos/pendientes`,
  adminEventoAprobar: (id: number) => `${API_BASE_URL}/admin/eventos/${id}/aprobar`,
  adminTiendasPendientes: `${API_BASE_URL}/admin/tiendas/pendientes`,
  adminOfertas: `${API_BASE_URL}/admin/ofertas`,
  adminReels: `${API_BASE_URL}/admin/reels`,
  adminHotspots: `${API_BASE_URL}/admin/hotspots`,
  adminFichas: `${API_BASE_URL}/admin/fichas`,
  adminDescubreNegocios: `${API_BASE_URL}/admin/descubre/negocios`,
  adminTiendaAprobar: (id: number) => `${API_BASE_URL}/admin/tiendas/${id}/aprobar`,
  adminLinkHealthSummary: `${API_BASE_URL}/admin/link-health/summary`,

  // Consola — embajadores & afiliados (gestión: listar, ver, activar/desactivar)
  adminEmbajadores: `${API_BASE_URL}/admin/embajadores`,
  adminEmbajador: (id: number) => `${API_BASE_URL}/admin/embajadores/${id}`,
  adminEmbajadoresAssurance: `${API_BASE_URL}/admin/embajadores/assurance`,
  adminEmbajadoresComisiones: `${API_BASE_URL}/admin/embajadores/comisiones`,
  adminAfiliados: `${API_BASE_URL}/admin/afiliados`,
  adminAplicaciones: `${API_BASE_URL}/admin/aplicaciones`,
  adminAplicacionAprobar: (id: number) => `${API_BASE_URL}/admin/aplicaciones/referidor/${id}/aprobar`,
  adminAplicacionRechazar: (id: number) => `${API_BASE_URL}/admin/aplicaciones/referidor/${id}/rechazar`,
  adminAfiliado: (id: number) => `${API_BASE_URL}/admin/afiliados/${id}`,
  adminAfiliadosComisiones: `${API_BASE_URL}/admin/afiliados/comisiones`,
  // Consola — libro de comisiones en USD (listar, completar monto, anular/reabrir, registrar pagos, reembolsos)
  adminComisiones: `${API_BASE_URL}/admin/comisiones`,
  adminComision: (fuente: "afiliado" | "embajador", id: number) => `${API_BASE_URL}/admin/comisiones/${fuente}/${id}`,
  adminComisionesLiquidar: `${API_BASE_URL}/admin/comisiones/liquidar`, // registrar un pago a una persona
  adminComisionesLotes: `${API_BASE_URL}/admin/comisiones/lotes`,
  adminComisionesLoteRevertir: (id: number) => `${API_BASE_URL}/admin/comisiones/lotes/${id}/revertir`,
  adminComisionesReembolsos: `${API_BASE_URL}/admin/comisiones/reembolsos`,
  adminComisionesFiscal: (fuente: "afiliado" | "embajador", id: number) => `${API_BASE_URL}/admin/comisiones/persona/${fuente}/${id}/fiscal`,
  adminComisionesFiscalVerificar: (fuente: "afiliado" | "embajador", id: number) => `${API_BASE_URL}/admin/comisiones/persona/${fuente}/${id}/fiscal/verificar`,
  // Datos para pagarle a afiliados y embajadores (los edita la propia persona)
  cuentaDatosFiscales: `${API_BASE_URL}/cuenta/datos-fiscales`,
  // Enlace corto medellinsocial.com/<codigo> y perfil editable de afiliados/embajadores
  afiliadosResolver: (codigo: string) => `${API_BASE_URL}/afiliados/resolver/${encodeURIComponent(codigo)}`,
  afiliadosPerfil: `${API_BASE_URL}/afiliados/panel/perfil`,
  embajadoresPerfil: `${API_BASE_URL}/embajadores/panel/perfil`,
  // Compra de zonas (realtor self-serve)
  zonasDisponibles: `${API_BASE_URL}/zonas/disponibles`,
  zonasCheckout: `${API_BASE_URL}/zonas/checkout`,
  zonasConfirmarSimulado: `${API_BASE_URL}/zonas/confirmar-simulado`,

  // Inmueble destacado (listing featured) — self-serve del realtor
  featuredOpciones: (listingId: string) =>
    `${API_BASE_URL}/listing-featured/opciones?listing_id=${encodeURIComponent(listingId)}`,
  featuredRedeem: `${API_BASE_URL}/listing-featured/redeem`,
  featuredCheckout: `${API_BASE_URL}/listing-featured/checkout`,
  featuredConfirmarSimulado: `${API_BASE_URL}/listing-featured/confirmar-simulado`,
  featuredQuitar: (listingId: string) => `${API_BASE_URL}/listing-featured/${encodeURIComponent(listingId)}`,

  // Vista 3D por inmueble (patrocinio de comuna): 3 incluidas por agencia + adicionales de pago
  tour3dEstado: `${API_BASE_URL}/tour3d/estado`,
  tour3dActivar: `${API_BASE_URL}/tour3d/activar`,
  tour3dCheckout: `${API_BASE_URL}/tour3d/checkout`,
  tour3dConfirmarSimulado: `${API_BASE_URL}/tour3d/confirmar-simulado`,
  tour3dQuitar: `${API_BASE_URL}/tour3d/quitar`,

  // Listings propios
  listingsPropios: `${API_BASE_URL}/listings-propios/`,
  listingsPropiosMe: `${API_BASE_URL}/listings-propios/me`,
  listingsPropiosMis: `${API_BASE_URL}/listings-propios/mis-listings`,
  listingsPropiosById: (id: number) => `${API_BASE_URL}/listings-propios/${id}`,
  listingsPropiosBarriosForm: `${API_BASE_URL}/listings-propios/barrios-form`,
  listingsPropiosOtpEnviar: `${API_BASE_URL}/listings-propios/verificar-telefono/enviar`,
  listingsPropiosOtpConfirmar: `${API_BASE_URL}/listings-propios/verificar-telefono/confirmar`,
  listingsPropiosAgentes: `${API_BASE_URL}/listings-propios/agentes-para-contactar`,
  listingsPropiosSolicitudes: `${API_BASE_URL}/listings-propios/solicitudes`,
  listingsPropiosSolicitudesPendientes: `${API_BASE_URL}/listings-propios/solicitudes/pendientes`,
  listingsPropiosSolicitudById: (id: number) => `${API_BASE_URL}/listings-propios/solicitudes/${id}`,

  // Alertas de precio
  alertasCrear: `${API_BASE_URL}/alertas`,
  alertasMis: `${API_BASE_URL}/alertas/mis`,
  alertaDesactivar: (id: number) => `${API_BASE_URL}/alertas/${id}`,

  // Suscripciones
  suscripcionesPlanes: `${API_BASE_URL}/suscripciones/planes`,
  suscripcionesIniciar: `${API_BASE_URL}/suscripciones/iniciar`,
  suscripcionesMiPlan: `${API_BASE_URL}/suscripciones/mi-plan`,
  suscripcionesCancelar: `${API_BASE_URL}/suscripciones/cancelar`,
  agenteRegistro: `${API_BASE_URL}/suscripciones/agente/registro`,

  // Programa de agentes (registro pagado, certificación, cobertura de anuncios)
  cuentaResumen: `${API_BASE_URL}/cuenta/resumen`,
  agentProgramMiEstado: `${API_BASE_URL}/agent-program/mi-estado`,
  agentProgramCheckout: `${API_BASE_URL}/agent-program/checkout`,
  agentProgramConfirmarSimulado: `${API_BASE_URL}/agent-program/confirmar-simulado`,
  agentProgramCertificacion: `${API_BASE_URL}/agent-program/certificacion`,
  agentProgramEvidenciaExamen: `${API_BASE_URL}/agent-program/certificacion/evidencia-examen`,
  agentProgramRepresentacion: `${API_BASE_URL}/agent-program/representacion`,
  agentProgramRepresentacionItem: (id: string) => `${API_BASE_URL}/agent-program/representacion/${id}`,
  adminCertificaciones: (estado: string) => `${API_BASE_URL}/agent-program/admin/certificaciones?estado=${estado}`,
  adminCertificacionResolver: (id: string) => `${API_BASE_URL}/agent-program/admin/certificaciones/${id}/resolver`,
  adminRepresentaciones: (estado: string) => `${API_BASE_URL}/agent-program/admin/representaciones?estado=${estado}`,
  adminRepresentacionResolver: (id: string) => `${API_BASE_URL}/agent-program/admin/representaciones/${id}/resolver`,
  adminReclamos: (estado: string) => `${API_BASE_URL}/admin/reclamos?estado=${estado}`,
  adminReclamoResolver: (id: string) => `${API_BASE_URL}/admin/reclamos/${id}/resolver`,
  adminLeadsServicio: `${API_BASE_URL}/agent-program/admin/leads-servicio`,
  adminLeadServicio: (id: string) => `${API_BASE_URL}/agent-program/admin/leads-servicio/${id}`,
  leadServicio: `${API_BASE_URL}/leads/servicio`,

  // Comparador
  comparadorHistorial: `${API_BASE_URL}/comparador/historial`,
  comparadorHistorialItem: (id: number) => `${API_BASE_URL}/comparador/historial/${id}`,
  comparadorListings: (ids: string) => `${API_BASE_URL}/comparador/listings?ids=${ids}`,

  // Simulador historial
  simuladorHistorial: `${API_BASE_URL}/calculadora/historial`,
  simuladorHistorialItem: (id: number) => `${API_BASE_URL}/calculadora/historial/${id}`,
} as const;

export { API_BASE_URL };
