# PLAN DE DEPLOY — rama `integracion/todo-gates` → DEV → PROD

> Estado: **solo plan + evidencia local** (2026-12-08). Nada pusheado, mergeado ni desplegado. No se tocó prod, ni el puerto 8011, ni `.env`.
> Rama: sale de `origin/gate/g7-cara-publica` + merge de `g9-propietario` + merge de `cleanup/codigo-muerto` + cherry-pick del fix del mapa (`eba288b`) + 2 commits de arreglos de tests/i18n (§2).
> Contiene los 13 gates (g1…g12 + cleanup) y la base `audit/2026-12-04-fixes-y-entorno-dev`. (La rama vieja `origin/gate/g2-leads-llegan-al-cliente` es un nombre anterior de g2; el g2 vigente es `g2-leads-al-cliente`.)
> Regla del repo (CLAUDE.md): DEV primero con efecto real verificado; schema → alembic, compute recurrente → `Dockerfile.cron`, SQL → dbt; nada corrido a mano en prod.

## 0. BLOQUEANTE antes de cualquier deploy — numeración de migraciones vs `org/main`

El remoto **`org`** (Medellin-Social/urbi-map-vision, de donde sale DEV/PROD) **no es ancestro** de esta rama: `org/main` tiene 111 commits que esta rama no tiene, y esta rama tiene 59 que `org/main` no tiene (merge-base `bd8f467`).
Las cadenas de alembic **colisionan**: `org/main` usa 0136–0148 con otro contenido (`0136_tokens_hash`, `0137_ghl_fallos_alerta`, …, `0145_embajador_comision`, `0148_perfil_inversor_presupuesto_cols`), mientras esta rama usa los mismos números para otras migraciones (`0136_contact_click_motivo_cierre` … `0144_g12_admin_operacion`).
Evidencia: la DB Postgres local de DEV (`social-postgres`, puerto 5433, solo lectura de `alembic_version`) está en **`0145`**; esta rama tiene head **`0144`** → `alembic upgrade head` contra esa DB fallaría con "Can't locate revision 0145".
**Consecuencia: esta rama NO se puede desplegar tal cual a un DEV/PROD que corra `org/main`.** Hay que decidir (Israel): (a) rebasar/mergear `org/main` en esta rama y **renumerar** las migraciones propias (0136→0144 pasan a 0149+) y resolver conflictos de código; o (b) llevar los gates al repo `org` por PR contra `org/main`. Sin esto, todo lo de abajo solo vale para una DB que siga la cadena de esta rama (la de `origin/main`, que llega a 0124).

## 1. Resumen

1. **Head único: `0144`** (`alembic heads` = 1 head). Migraciones nuevas respecto de `origin/main` (0124): 0125→0144 (20), lineales, con `downgrade`.
2. **Con efecto de datos:** `0133` borra tokens pendientes de verify/reset/magic-link; `0113` recrea sequence en `raw.listings_metrocuadrado`. El resto: tablas/columnas/índices nuevos.
3. **Crons nuevos:** `backup_db` (01:30 diario) y `restore_drill` (día 5, 06:00), más los de la auditoría. `Dockerfile.cron` instala `postgresql-client-16` desde PGDG (el build necesita red) y baja un modelo HuggingFace.
4. **Env obligatorias nuevas para que los tests/seguridad funcionen:** ninguna para arrancar. Ojo `REQUIRE_EMAIL_VERIFICATION` (§4).
5. **Cambio de contrato:** `/auth/register` y `/auth/magic-link` ahora exigen `habeas_data=true` (422 si no). Cualquier cliente externo/formulario GHL que los llame debe enviarlo.

## 2. Evidencia de pruebas (local, 2026-12-08, Postgres/PostGIS 16 desechable en puerto 5440, DB vacía)

| Prueba | Resultado |
|---|---|
| `alembic heads` | 1 head: `0144` |
| `alembic upgrade head` desde DB vacía | OK (0001→0144), dos veces (DB `test` y `fresh`) |
| `alembic downgrade 0136` (8 pasos) y `upgrade head` otra vez | OK, termina en 0144 |
| `pytest` sin DB (`-m "not require_db"`, config del repo) | **341 passed, 4 skipped** |
| `pytest -m ""` (con DB, `REQUIRE_EMAIL_VERIFICATION=true`) | **431 passed, 28 failed, 8 skipped** (ver abajo) |
| `vitest run` | **17 archivos, 224/224 passed** |
| `npm run build` | OK (client + server) |

**Arreglos hechos en esta rama (fallos reales):**
- i18n: frase `¿Qué sigue?` (publicar.tsx, g9) sin traducción → fallaba `i18n.scan.test`. Agregada en `src/lib/i18n-phrases.ts`.
- Tests de DB viejos no mandaban `habeas_data` (g4 lo exige): 40+ fallaban con 422 en register/magic-link. Corregidos 8 archivos de test.

**28 fallos restantes con DB vacía — NO afirmo que sean bug ni que estén bien; hay que correrlos en DEV con datos:**
- *Faltan datos* (barrios con geometría, `staging.stg_listings_unificado`, listings, matview `compraventas_municipio_stats` sin REFRESH, agencias): `test_intake_*` (6), `test_uso_suelo_pot_estrato` (2), `test_mercado_real_compraventas` (2), `test_listings_allcity_fast` (2), `test_g2_leads` (2), `test_g6_webhook_slot` (2: "El barrio no existe"), `test_g8_negocio` (2), `test_g9_propietario` (1), `test_g12_admin` (1: sponsorship sin agencia).
- *No hermético* (cuentan filas que dejan corridas previas / otros tests): `test_g4_consentimiento` (5), `test_link_review` (2).
- *Posible env*: `test_g10_comprador::test_500_lleva_cabeceras_cors` (header CORS ausente; probablemente `CORS_ORIGINS`/origen del test).
Los tests con `-m "not require_db"` (el CI por defecto del repo) pasan completos.

## 3. Migraciones (0113→0144; `origin/main` llega a 0124)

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

Nuevas de los gates vs la rama integrada: 0137 pago_huerfano (g1), 0138 intake.recordatorio_at (g2), 0139 consentimiento_datos_log (g4), 0140 agent.verificado (g3), 0141 g8 negocio local, 0142 g9 reclamos, 0143 g11 comunidad, 0144 g12 audit log inmutable. **No hay migraciones duplicadas ni ramas** entre gates (head único comprobado).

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

1. Resolver §0 primero (cadena de migraciones). En DEV: `alembic current` debe ser una revisión que exista en esta rama.
2. Respaldar la DB de DEV (`pg_dump`) y desplegar la rama a DEV; confirmar en logs `alembic upgrade head` sin error y `alembic current` = head.
3. Con datos reales de DEV: `pytest -m ""` completo (cierra los 28 de §2) y `REQUIRE_EMAIL_VERIFICATION` fijado como se decida.
4. Efectos reales (no solo "corrió"): pago de slot por webhook (idempotente: mismo `pago_ref` → 409), visita con fecha pasada → 400, registro sin `habeas_data` → 422, reclamo de propietario → admin resuelve, rechazo de evento/tienda/zona deja fila en audit log, `/stats/ciudad` y sitemap con barrios/eventos, mapa: click en barrio de otra comuna sube a comuna.
5. Cron: ejecutar `backup_db` y `restore_drill` una vez en el servicio cron de DEV y revisar `/var/log/urbi/*.log`.
6. Front en DEV: build con `VITE_SITE_URL` correcto; revisar ES/EN en las páginas de publicar.

## 7. Orden respecto a GHL (fases A–D, ver `PROMPT_GHL_AI_BUILDER.md`)

1. Deploy API+cron a DEV, verificación §6. 2. Setear `GHL_WEBHOOK_SECRET` en DEV y probar el webhook `realtor_slot` de punta a punta (g6). 3. Recién entonces PROD: deploy → secreto → URL de prod en GHL → fase A (solo lectura) → B–D. **No activar el push saliente** (`GHL_PRIVATE_TOKEN`) hasta tener el webhook verificado en PROD.
4. Verificación post-deploy de solo lectura: `GET /health`, `alembic current`, conteo de filas en `consentimiento_datos` tras un registro de prueba, `/api/v1/stats/ciudad`.

## 8. No se pudo probar sin DEV/PROD

- Que la DB real de DEV/PROD acepte el upgrade (§0: hoy NO lo haría con `org/main`).
- Los 28 tests con datos (§2); pagos/webhooks reales de GHL; envío de emails; backup/restore; build de la imagen cron (red a PGDG/HuggingFace); comportamiento de Googlebot con anti-scrape.
- Merge con `org/main` (111 commits distintos): no ensayado.

## 9. Pendientes de Israel

1. Decidir §0 (a o b). 2. `REQUIRE_EMAIL_VERIFICATION` en PROD. 3. URL del webhook de PROD y secreto como Custom Value en GHL.
