# PLAN DE DEPLOY — rama `integracion/todo-gates` → DEV → PROD

> Estado: **solo plan + evidencia local** (2026-12-08). Nada pusheado, mergeado ni desplegado. No se tocó prod, ni el puerto 8011, ni `.env`.
> Rama: `origin/gate/g7-cara-publica` + `g9-propietario` + `cleanup/codigo-muerto` + fix del mapa (`eba288b`) + arreglos de tests/i18n + **merge de `org/main`** (§0).
> Contiene los 13 gates (g1…g12 + cleanup) y la base `audit/2026-12-04-fixes-y-entorno-dev`. (La rama vieja `origin/gate/g2-leads-llegan-al-cliente` es un nombre anterior de g2; el g2 vigente es `g2-leads-al-cliente`.)
> Regla del repo (CLAUDE.md): DEV primero con efecto real verificado; schema → alembic, compute recurrente → `Dockerfile.cron`, SQL → dbt; nada corrido a mano en prod.

## 0. Colisión de migraciones con `org/main` — RESUELTA en esta rama

`org/main` (remoto `org`, de donde salen DEV/PROD) usa 0136–0151; los gates usaban 0137–0144 con otro contenido. Se mergeó `org/main` (commit `b4aa135`) y las 8 migraciones de los gates se **renumeraron a 0152–0159**, encadenadas tras la 0151. Comparación de contenido: no crean las mismas tablas/columnas que las de `org/main` (0131–0151); además todas son idempotentes (`IF NOT EXISTS`), así que no hubo nada que fusionar. La DB de DEV (hoy en 0145) sube 0145 → 0159 sin cambios manuales (probado en simulación, §2).
Mapeo: 0137→0152 pago_huerfano · 0138→0153 intake_recordatorio · 0139→0154 consentimiento_datos_log · 0140→0155 agent_verificado · 0141→0156 g8_negocio_local · 0142→0157 g9_propietario · 0143→0158 g11_comunidad · 0144→0159 g12_admin_operacion.
**Si algún entorno ya aplicó los gates con los números viejos (0137–0144 de esta rama), hay que hacer `alembic stamp` manual — no creo que exista (los gates nunca se desplegaron), confirmar en DEV.**

### Decisiones de producto tomadas al mergear (revisar con Israel)
- Afiliado/Embajador: se mantuvo el alta inmediata con `codigo` elegido de `org/main` + habeas/consentimiento de los gates. La cola de aprobación manual de g11 para afiliado/embajador ya no aplica a esos dos (sí a pasantías/posts/negocios). Se quitó la deduplicación 24 h de embajadores (devolvía respuesta sin `codigo`).
- `reactivar_agente`: se dejó el comportamiento de los gates (vuelve a *pendiente* y pasa por verificación), no el de `org/main` (directo a activo).
- **Cobro de zona/slot: UNA sola vía = funnels de GHL** (decisión de Israel). Se quitó de `api/routers/zonas.py` la rama propia de g1 (si había `STRIPE_SECRET_KEY` respondía 410 y mandaba a `/realtor-preferido/checkout`). No existía código de "Payment Links" propio en el sitio: todos los checkouts (`/zonas/checkout`, `/realtor-preferido/checkout`, `/listing-featured/checkout`, `/agent-program/checkout`) ya devuelven la URL del funnel GHL por variable de entorno y el botón del front redirige a esa `checkout_url`. Variables: `GHL_ZONA_CHECKOUT_URL` (Barrio/Comuna Expert Agent Checkout; recibe `zona_nivel`, `zona_codigo`, `meses`, `email`), `GHL_SLOT_CHECKOUT_URL` (slot Preferido), `GHL_FEATURED_CHECKOUT_URL`. Sin la URL el endpoint queda en modo "simulado" (solo con `ENABLE_SIMULATED_PAYMENTS`, que debe estar vacía en PROD). La activación sigue por los webhooks GHL→sitio (`realtor_slot`, `sponsorship`), sin cambios. `stripe_client` y `/webhook/stripe` de *suscripciones/planes* NO se tocaron (otro producto, respaldo USD).
- GHL: etiquetas/notas de visita pasaron a inglés ("Visit:", "Business:"); revisar flujos de GHL que filtren por el texto en español.
- `/panel-x9k2` es redirect a `/consola` (org); el tablero de negocio/pipeline/colas de g12 se montó en `/consola` → Métricas.
- Listing: agente del listing con la lógica de `org/main` (dueño directo → representante → rotación); ya no se expone el email del agente.

## 1. Resumen

1. **Head único: `0159`**. Cadena lineal 0001→0159; las de los gates son 0152–0159, con `downgrade`.
2. **Con efecto de datos:** `0133` borra tokens pendientes de verify/reset/magic-link; `0113` recrea sequence en `raw.listings_metrocuadrado`. El resto: tablas/columnas/índices nuevos.
3. **Crons nuevos:** `backup_db` (01:30 diario) y `restore_drill` (día 5, 06:00), más los de la auditoría. `Dockerfile.cron` instala `postgresql-client-16` desde PGDG (el build necesita red) y baja un modelo HuggingFace.
4. **Env obligatorias nuevas para que los tests/seguridad funcionen:** ninguna para arrancar. Ojo `REQUIRE_EMAIL_VERIFICATION` (§4).
5. **Cambio de contrato:** `/auth/register` y `/auth/magic-link` ahora exigen `habeas_data=true` (422 si no). Cualquier cliente externo/formulario GHL que los llame debe enviarlo.

## 2. Evidencia de pruebas (local, 2026-12-08, PostGIS 16 desechable en puerto 5440, DBs vacías)

| Prueba | Resultado |
|---|---|
| `alembic heads` | 1 head: `0159` |
| Schema construido SOLO con la cadena de `org/main` hasta 0145 (simula DEV), luego `alembic upgrade head` con esta rama | OK 0145→0159 |
| `downgrade 0151` + `upgrade head` en esa DB | OK, 0 errores, vuelve a 0159 |
| `alembic upgrade head` desde DB vacía | OK → 0159 |
| `pytest` sin DB (config del repo) | **389 passed, 4 skipped** |
| `pytest -m ""` con DB vacía (`REQUIRE_EMAIL_VERIFICATION=true`) | 490 passed, 31 failed → tras ajustar 3 tests, ~27 failed (ver abajo) |
| `vitest run` | **25 archivos, 289/289** |
| `npm run build` | OK |

**Arreglos de tests/código por el merge:** tests de afiliado ahora mandan `codigo` (contrato de `org/main`) y `habeas_data`; `server.mjs` suma el barrio `la-america` al sitemap; se restauró `ui/switch.tsx` (org lo usa; cleanup lo había borrado); i18n de "¿Qué sigue?".

**Fallos restantes con DB vacía — no afirmo que sean bug ni que estén bien:**
- *Faltan datos* (barrios con geometría, `staging.stg_listings_unificado`, listings, matview `compraventas_municipio_stats`, agencias): `test_intake_*` (6), `test_uso_suelo_pot_estrato` (2), `test_mercado_real_compraventas` (2), `test_listings_allcity_fast` (2), `test_g2_leads` (2), `test_g6_webhook_slot` (2), `test_g8_negocio` (2), `test_g9_propietario` (1), `test_g12_admin` (1), `test_agent_program_http` (1).
- *Tests viejos contra contrato nuevo de `org/main`* (conflicto de producto, §0): `test_g11_comunidad` (2: afiliado ya no queda en cola "nuevo"; embajador exige `barrio_id` real y `codigo`), `test_g4_consentimiento` (embajador sin `barrio_id`/`codigo` → 422). Hay que reescribirlos según lo que decida Israel.
- *No herméticos*: `test_link_review` (2), parte de `test_g4_consentimiento`.
- *Posible config*: `test_g10_comprador::test_500_lleva_cabeceras_cors` (500 sin header CORS).

## 3. Migraciones (0113→0159)

| # | Qué hace |
|---|---|
| 0113 | fix: raw.listings_metrocuadrado.id sin sequence/default en prod -> INSERT falla |
| 0114 | fix: raw.listings_renta_media / listings_premium sin UNIQUE(url) en prod |
| 0115 | feat: fecha_primera_vez en todas las fuentes -> dias_en_mercado universal |
| 0116 | Tiempos de recorrido en hora pico por zona hacia puntos clave (#27). |
| 0117 | alertas_precio.ultima_notificacion — dedup del cron de notificación (#4). |
| 0118 | propiedad_evento.visita_solicitud_id — link lead→venta para conversión real (#23). |
| 0119 | feat: página de barrio (Ken, call 23-oct) — reusa embajadores y el destacado con alcance |
| 0120 | create_user_events_partition() auto-sana huecos (mes anterior+actual+siguiente). |
| 0121 | feat: consentimiento de tratamiento de datos (Ley 1581/2012, Decreto 1377/2013) |
| 0122 | raw.cron_runs — ledger durable de cada corrida de cron (QC fallas silenciosas) |
| 0123 | GHL lead-in: external_id (idempotencia) + email en visita_solicitud |
| 0124 | Más aliases de barrio: nombres comunes/populares + polígonos malformados |
| 0125 | Realtor directory — 20 posiciones por zona con rotación ponderada |
| 0126 | Listing soft-delete — columna deleted_at para "eliminar" desde el dashboard |
| 0127 | Campos de perfil público del agente + consentimiento en el lead |
| 0128 | Listing — columna caracteristicas JSONB (ficha rica de realtor) |
| 0129 | Realtor Preferido: slots por zona (4 por barrio, 8 por comuna) con rotación fija |
| 0130 | agent.tier (member|certified|preferred) + agent.es_realtor_casa (relleno gratis de arranque) |
| 0131 | visita_solicitud: marcas de seguimiento (recordatorio 12 h, reasignación 24 h, escalada). |
| 0132 | agent_reporte_mensual: ledger de reportes mensuales enviados (idempotencia por agente+periodo). |
| 0133 | Tokens de verify/reset/magic-link pasan a guardarse como sha256. |
| 0134 | ghl_push_failures.alerta_agotado_at: marca de fallos agotados ya avisados al admin. |
| 0135 | Realtor Preferido: precio separado arriendo / venta (reunión 21-nov-2026) |
| 0136 | agent_contact_click (clics al botón de contacto del agente) + listing.motivo_cierre |
| 0137 | realtor_pago_huerfano: cola de pagos cobrados que no pudieron activar slot |
| 0138 | intake.recordatorio_at: marca el aviso de las 12 h al realtor que aún no acepta el lead (G2) |
| 0139 | feat(g4): bitácora de consentimientos de habeas data por formulario |
| 0140 | fix(g3): agent.verificado — el perfil público (/listings/agentes/{id}) lo seleccionaba sin existir |
| 0141 | g8: puente lead→tienda, lat/lon desde el barrio, índice de dueño |
| 0142 | g9: reclamos resolubles (nota, resuelto_por, intake_id) e índice de matrícula |
| 0143 | g11: aplicaciones revisables (código, motivo, revisor) y posts con motivo de rechazo |
| 0144 | g12: operación del admin — rechazo de eventos/tiendas, cancelación lógica de zonas, audit log inmutable |

La tabla lista la cadena de la auditoría (números originales de esa rama; `org/main` los renumeró 0134–0138, 0149). Gates: ver mapeo en §0 (0152–0159). Head único comprobado.

## 4. Crons y dbt

- `Dockerfile.cron` diff vs rama integrada: + `backup_db` `30 1 * * *`, + `restore_drill` `0 6 5 * * `, + cliente PG16, + `/var/backups/urbi`. `realtor_reporte_mensual` pasó a `run_reporte_mensual.py` (g3, reporte único).
- Variables de backup: `BACKUP_DIR`, `BACKUP_RETENTION_DAYS`, `DRILL_DUMP`, `PG_DUMP`, `PG_RESTORE`; bucket opcional `S3_BUCKET`/`S3_ENDPOINT_URL`/`AWS_*`. **No probado:** el backup real y el restore_drill (requieren el servicio cron y la DB de DEV).
- dbt: `git diff` de `dbt/` vs integrada = sin cambios nuevos de los gates; los cambios de la auditoría (3 modelos borrados, `embudo_zona` nuevo) siguen vigentes.

## 5. Variables de entorno (solo nombres; no se leyó ningún valor)

| Variable | Default | Acción |
|---|---|---|
| `GHL_WEBHOOK_SECRET` | sin ella el webhook responde 503 | Setear (igual al Custom Value en GHL), distinto en DEV y PROD |
| `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID`, `GHL_BASE_URL` | push saliente = no-op | Setear solo al activar el push |
| `GHL_SLOT_CHECKOUT_URL` | — | URL real del funnel del slot |
| `ENABLE_SIMULATED_PAYMENTS` | off | **Vacía en PROD** |
| `REQUIRE_EMAIL_VERIFICATION` | `false` | **Decisión de Israel.** Con `false` el login de cuentas sin verificar entra; los tests de seguridad (`test_auth`, `test_security_fixes_db`) asumen `true` |
| `ASIGNADO_RECORDATORIO_HORAS` | 12 | Aviso al realtor que no acepta el lead (g2) |
| `API_PUBLIC_URL`, `APP_URL`, `SITE_URL`/`VITE_SITE_URL` | — | Canonical/sitemap/emails; `VITE_*` es de build |
| `JOB_TIMEOUT_S` | default en run_job | Timeout de crons |
| `SENTRY_DSN` (servicio cron) | — | Sin él las fallas de cron no alertan |
| `ANTI_SCRAPE_*` | activo | Probar Googlebot en DEV |
| backup: ver §4 | | |

## 6. Verificación en DEV (gate antes de PROD)

1. En DEV, `alembic current` debe ser ≤ 0159 y existir en esta rama (hoy 0145).
2. Respaldar la DB de DEV (`pg_dump`) y desplegar la rama a DEV; confirmar en logs `alembic upgrade head` sin error y `alembic current` = head.
3. Con datos reales de DEV: `pytest -m ""` completo (cierra los 28 de §2) y `REQUIRE_EMAIL_VERIFICATION` fijado como se decida.
4. Efectos reales (no solo "corrió"): pago de slot por webhook (idempotente: mismo `pago_ref` → 409), visita con fecha pasada → 400, registro sin `habeas_data` → 422, reclamo de propietario → admin resuelve, rechazo de evento/tienda/zona deja fila en audit log, `/stats/ciudad` y sitemap con barrios/eventos, mapa: click en barrio de otra comuna sube a comuna.
5. Cron: ejecutar `backup_db` y `restore_drill` una vez en el servicio cron de DEV y revisar `/var/log/urbi/*.log`.
6. Front en DEV: build con `VITE_SITE_URL` correcto; revisar ES/EN en las páginas de publicar.

## 7. Orden respecto a GHL (fases A–D, ver `PROMPT_GHL_AI_BUILDER.md`)

1. Deploy API+cron a DEV, verificación §6. 2. Setear `GHL_WEBHOOK_SECRET` en DEV y probar el webhook `realtor_slot` de punta a punta (g6). 3. Recién entonces PROD: deploy → secreto → URL de prod en GHL → fase A (solo lectura) → B–D. **No activar el push saliente** (`GHL_PRIVATE_TOKEN`) hasta tener el webhook verificado en PROD.
4. Verificación post-deploy de solo lectura: `GET /health`, `alembic current`, conteo de filas en `consentimiento_datos` tras un registro de prueba, `/api/v1/stats/ciudad`.

## 8. No se pudo probar sin DEV/PROD

- Que la DB real de DEV/PROD acepte el upgrade (probado solo en simulación con schema construido desde `org/main`; DEV real puede tener drift).
- Los 28 tests con datos (§2); pagos/webhooks reales de GHL; envío de emails; backup/restore; build de la imagen cron (red a PGDG/HuggingFace); comportamiento de Googlebot con anti-scrape.
- Los conflictos del merge con `org/main` se resolvieron leyendo ambos lados, pero no hay prueba de integración end-to-end con datos reales.

## 9. Pendientes de Israel

1. Confirmar las decisiones de producto de §0. 2. `REQUIRE_EMAIL_VERIFICATION` en PROD. 3. URL del webhook de PROD y secreto como Custom Value en GHL.
