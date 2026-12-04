# Medellín Social: listo para el PRIMER CLIENTE (criterios de salida del loop)

**Definición de "primer cliente":** una inmobiliaria/realtor real que (1) se registra, (2) es aprobada, (3) paga una zona (barrio/comuna) o slot Preferido, (4) recibe leads reales de esa zona, y (5) se le puede dar soporte y facturar. Todo sin intervención manual de código.

Fuente de hallazgos: `docs/audit-2026-12-04/00-CONSOLIDADO.md` y los reportes 01–06. Regla del repo (CLAUDE.md): nada pasa a prod sin verificarse en DEV; todo cambio de datos vive en alembic/cron/dbt.

## Gates (marcar ✔ solo con evidencia verificada)

### G1 — Cobro → activación (bloquea ingresos)
- [ ] Checkout de zona/slot funcional (hoy `/zonas/checkout` = 501) usando los productos de GHL de Ken (Barrio Expert Agent, Comuna Expert Agent) o Stripe; una sola ruta de pago.
- [ ] Webhook de pago idempotente: reenviar el pago NO extiende otros 30 días (`procesar_pago_zona` sin ledger), exigir `pago_ref` real.
- [ ] Agente suspendido que ocupa una posición no rompe el cobro siguiente (`uq_realtor_preferido_pos` → 500 tras cobrar).
- [ ] Precio oficial único (USD vs COP): alinear `realtor_preferido_precio`, `MISION_VISION`, GHL y UI. **Decisión de Israel pendiente.**
- [ ] Pago cobrado sin slot (409/404) deja cola/alerta humana, no solo `logger.error`.
- [ ] `asignar_zona_admin` rechaza `meses`/`precio` ≤ 0 y zonas inexistentes.

### G2 — Leads llegan al cliente (lo que paga)
- [ ] La zona pagada gana sobre el slot gratis de la casa en el asignador (hoy `seed_gratis` llena todos los barrios).
- [ ] "Visita solicitada" realmente crea la visita en listings propios (`ListingDrawer.tsx`, sin POST cuando `listing.url` es null) y valida fecha futura, zona horaria y contacto.
- [ ] El realtor recibe aviso (email/WhatsApp) de lead nuevo en su zona, con recordatorio 12 h y reasignación 24 h.
- [ ] Una agencia no puede cancelar visitas de otra; el `agent_id` del cliente no se honra para cualquier slot.

### G3 — Onboarding del realtor
- [ ] Registro → aprobación admin → dashboard probado de punta a punta con `realtor.dev` / `admin.dev`.
- [ ] `GET /listings/agentes/{id}` deja de dar 500 (`agent.verificado` sin migración).
- [ ] Directorio público no expone el email del agente; zonas con validación.
- [ ] Rechazado/suspendido tienen camino de reactivación; acciones admin de dinero dejan `_audit`.
- [ ] Reporte mensual (un solo cron, sin duplicado 13:00/14:00) y señal para quien no tuvo tráfico.

### G4 — Legal/fiscal mínimo para cobrar
- [ ] Habeas data (Ley 1581): consentimiento en TODOS los formularios y en magic link; newsletter con confirmación y baja. **Texto/datos legales (razón social, NIT, domicilio) los da Israel.**
- [ ] T&C de slots/zonas, política de reembolsos, factura DIAN/IVA y medio de pago en Colombia definidos. **Decisión humana.**
- [ ] Política de contenido scrapeado (resumen + link a fuente) y "avalúo catastral" en todo el sitio.

### G5 — Paridad DEV→PROD y operación
- [ ] `raw.pot_usos_medellin` / `raw.estratos_manzana` y los 11 scripts de carga fuera del cron: llevarlos a alembic/cron/dbt o documentar el job.
- [ ] Healthcheck en `railway.toml`, backup con restauración probada, alerta si un cron no corre.
- [ ] Webhook GHL con HMAC/timestamp; `/track` y `/aplicar` sin envenenamiento (rate limit por IP real).
- [ ] Panel admin mínimo: pendientes, MRR/vencimientos, fallos GHL con reintento.

### G6 — GHL (se entrega como PROMPT para el AI Builder; Claude verifica por API en solo lectura)
- [ ] Prompt aplicado: custom fields, pipeline "Preferred Realtor", calendarios, WF-1..WF-6, Payment Links, limpieza de precios, todo en inglés (`PROMPT_GHL_AI_BUILDER.md`).
- [ ] Verificado por `scratchpad/ghl_read.py` + `ghl_tagtest.py` (contacto de prueba creado y borrado; la autorización de Israel fue para ESA prueba, pedir de nuevo antes de escribir otra cosa).
- [ ] Tags en español renombrados en GHL **solo después** de desplegar el código en inglés.
- [ ] Webhook GHL→sitio (`ghl_webhook.py` NotImplementedError) implementado para `realtor_slot` al menos.

### G7 — Cara pública
- [ ] Cifras inventadas fuera de home/login; /negocios y /local-business sin 404; Comparar/Simular no llevan a /planes para compradores; sitemap con barrios; i18n sin Spanglish en la ficha.

## Protocolo de cada iteración del loop
1. Leer este archivo y `00-CONSOLIDADO.md`; elegir el siguiente ítem sin ✔ de MAYOR impacto en el orden G1→G2→G3→G4→G5→G6→G7.
2. Trabajar en una rama pequeña (`gate/<id>-<tema>`), con test; verificar en el entorno DEV local (ver `~/.claude/estados/auditoria-urbi-2026-12-04.md`); commit; PR contra `feat/realtor-preferido-integrado`.
3. Marcar ✔ aquí con la evidencia (comando, salida, commit).
4. Todo lo de GHL: agregarlo como prompt en `docs/audit-2026-12-04/PROMPTS_GHL_<tema>.md` (en inglés, pegable) y verificar por API de lectura cuando Israel diga que lo aplicó.
5. Todo lo que dependa de una decisión o dato humano va a la sección "Necesita a Israel" abajo; NO bloquear el loop por eso, seguir con el siguiente ítem.
6. Salir del loop cuando todos los gates estén ✔ o solo queden ítems de "Necesita a Israel"; entonces escribir el reporte final "Ready / Not ready" con evidencia.

Límites: no tocar el puerto 8011 ni producción; no escribir en el GHL real sin autorización explícita nueva; no mergear PRs; no leer `.env` salvo el uso de solo-lectura de las dos variables GHL ya autorizado y sin imprimirlas.

## Necesita a Israel
- Precio oficial (USD vs COP; Barrio 375 / Comuna 2.990 o 4.990).
- Razón social, NIT, domicilio y texto legal; reembolsos; facturación DIAN.
- Conectar ClickUp (marcar hechos / crear tareas).
- Pegar los prompts de GHL y avisar.
