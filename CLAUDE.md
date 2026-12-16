# CLAUDE.md

## Dashboard de realtor: el realtor manda

Cualquier trabajo en `src/routes/realtor/*` → **lee primero
[`src/routes/realtor/AGENTS.md`](src/routes/realtor/AGENTS.md)**. Diseñar siempre
para el realtor (persona objetivo que lo usa): acción antes que métricas,
mobile-first, lenguaje llano, un tap para responder un lead. No para el admin ni
para lucir KPIs.

## Secretos: nunca en archivos trackeados

La contraseña de la DB de prod se filtró en `docs/` y `scripts/` (jul–nov 2026) y hubo
que rotarla. Reglas:

- **Nunca** escribas una URL de conexión, contraseña, token o API key real en un
  archivo trackeado (código, docs, `.example`, SQL, notas de auditoría). Nombra la
  variable (`DATABASE_URL` de Railway) en vez de pegar su valor.
- Credenciales viven solo en Railway (variables) y en `.env` local (gitignored).
  En Railway, `DATABASE_URL` de Social-api es una **referencia** a
  `${{postgis.POSTGRES_PASSWORD}}`: para rotar se cambia solo en postgis + `ALTER ROLE`.
- Gate: `.githooks/pre-commit` (se activa con `npm install`) y el job `secretos` del CI
  (gitleaks + `scripts/check_secrets.py`). No los saltes con `--no-verify`.

## Asistente Soci (bot del realtor): NO va a DEV ni a PROD

El asistente Soci (`api/services/asistente/`, `api/routers/asistente.py`,
`src/components/asistente/`, `src/routes/consola/-asistente.tsx`) **se prueba solo en
local**. No se sube a la rama `DEV` ni a `main`, ni se despliega a Railway, aunque esté
"terminado" — esta regla gana sobre "todo cambio va a DEV".

- Vive en la rama **`soci-asistente`** (respaldo en GitHub; ningún servicio de Railway la
  despliega). Trabajarlo ahí: `git worktree add ../soci soci-asistente`.
- Corre con un LLM local (Ollama) y requiere GPU: Railway no tiene. Antes de desplegarlo
  hay que decidir dónde corre el modelo — decisión del usuario, no de la sesión.
- Solo pasa a DEV cuando el usuario lo pida explícitamente.

## Deploys a Railway: agrupados, no uno por cambio

Railway cobra por contenedor encendido y cada envío levanta uno nuevo. Por eso **no se
hace `git push` a `DEV` ni `railway up` después de cada cambio**:

- Cambio terminado y verificado en local → commit (solo tus archivos) **sin push**; queda
  en cola.
- Cuando el usuario diga «sube / manda a dev» → **un** push a `DEV` con todo lo acumulado
  y **un** `railway up` por servicio, solo si cambió (`api/` → Social-api, `Dockerfile.cron`
  → cron).
- Si cierras la sesión con commits en cola, avísalo; no los subas por tu cuenta.
- PROD (`main`) sigue igual: solo cuando el usuario lo pida.

## Proceso: todo cambio reproducible DEV → PROD

**Regla base:** el código ya se reproduce solo (DEV y PROD corren el mismo commit).
Lo que diverge son los **efectos de scripts manuales sobre la DB**. Un cambio de
datos/schema/compute NO está "listo" hasta vivir en un camino versionado que ambos
envs ejecutan automáticamente — nunca en un script suelto corrido a mano.

### Gate: DEV primero, siempre

Nada pasa a producción hasta estar **funcionando correctamente en DEV**. DEV es el
filtro obligatorio: se prueba ahí, se verifica el efecto real (no solo que el script
corrió), y recién entonces se despliega a prod por el mismo camino versionado.

### Los 3 carriles — un cambio vive en UNO

| Tipo de cambio | Dónde vive | Cómo llega a prod |
|---|---|---|
| Schema + backfill de una vez | **alembic migration** | `alembic upgrade head` en CMD de `Dockerfile.api`, automático en cada deploy |
| Compute/load recurrente | **crontab en `Dockerfile.cron`** | mismo cron en ambos envs al desplegar |
| Transformación SQL | **modelo dbt** (`dbt/models/...`) | corre en cron (`run_dbt_full_refresh.py`) |

### Checklist de "done" (antes de dar un cambio por terminado)

1. ¿Funciona y está verificado **en DEV** (efecto real en la DB/app, no solo "corrió")?
2. ¿Vive en migración, cron o dbt — **committeado**? (`git show HEAD:<archivo>` lo tiene)
3. ¿Se aplica solo al desplegar a prod, sin "acordarse de correr X a mano"?

Si la respuesta a (3) es "hay que correrlo a mano en prod" → **no está listo**.

### Scripts manuales

`scripts/*.py` sirven para explorar y one-shots. En el momento que un script produce
dato que la app sirve, **se gradúa** a migración/cron/dbt. Si no se gradúa, es deuda
que diverge entre DEV y PROD (ej. `barrios_pois_distancia`: `compute_barrios_pois.py`
corría a mano en DEV, nunca en prod → el drawer "Entorno" salía vacío en prod).

GOTCHA: dos scripts escribiendo la misma tabla donde uno hace `TRUNCATE` pisa al otro.
Encadenar con `&&` en una sola línea de cron (orden garantizado), no en jobs separados.
