# Inventario — Agentes y proyectos locales

> Inventario de los **agentes de IA**, los **subagentes de Claude Code** y los
> **proyectos locales** (en la máquina de desarrollo, fuera o además de los repos
> principales). Generado el **2026-12-17**. No incluye credenciales ni URLs de
> conexión (ver regla de secretos en `CLAUDE.md`).

---

## 1. Agentes de IA (productos)

Sistemas que usan un LLM o varios agentes coordinados para hacer trabajo real.

| Agente | Qué hace | Stack | Dónde vive | Estado |
|---|---|---|---|---|
| **Soci** — asistente del realtor | Bot que responde al realtor dentro del dashboard de Medellín Social: guía de crédito/pagos, acciones sobre leads y listings, verificación. Chatea en lenguaje llano. | LLM **local (Ollama)**, requiere GPU. Python: `api/services/asistente/` (`agente.py`, `acciones.py`, `herramientas.py`, `guia.py`, `llm.py`, `seguridad.py`, `verificador.py`, `registro.py`) + `api/routers/asistente.py` + `src/components/asistente/`. | Rama **`soci-asistente`** de `Medellin-Social/urbi-map-vision` (worktree `~/soci`). | **Solo local.** NO se sube a DEV ni a PROD ni a Railway (no hay GPU en la nube). Decisión de dónde corre el modelo = pendiente del usuario. |
| **PostgreSQL DBA Multi-Agent** | Administración/monitoreo/optimización de Postgres con varios agentes especializados: *Coordinator, Performance, Security, Maintenance, Schema, Synthesis*. Rol de solo-lectura. | Google **ADK** + **MCP Toolbox**. | `~/postgres-agent` → `github.com/EZFRICA/postgres-agent` (fork/base externa). | Funcional con demo en video. Usado como agente DBA RO contra la DB. |
| **realtor-qa** | QA automatizado que actúa como agente(s) inmobiliario(s) y caza huecos en TODO el flujo realtor (signup → registro → listings → visitas → cálculos → comparador). Corre el harness determinista `scripts/qa/run.mjs` y verifica cada hallazgo con evidencia. | Subagente Claude Code + Node (`scripts/qa/`). Si hay `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` engancha browser-use/Hercules para exploración autónoma tipo-humano. | `urbi-map-vision/.claude/agents/realtor-qa.md` + `scripts/qa/`. | Activo. (También listado en §2 porque es un subagente de Claude Code.) |

---

## 2. Subagentes de Claude Code (definiciones `.claude/agents/`)

Agentes propios configurados para este repo. Los `caveman:*`, `ponytail:*`,
`Explore`, `Plan`, `general-purpose`, etc. son de plugins/built-in, **no son
nuestros** y no se listan aquí.

| Subagente | Archivo | Para qué | Tools |
|---|---|---|---|
| **realtor-qa** | `urbi-map-vision/.claude/agents/realtor-qa.md` | Testear el flujo del realtor / "actuar como muchos agentes" / encontrar fallas en el dashboard. Clasifica 🔴 blocker · 🟠 major · 🟡 minor · ⚪ info y agrupa por causa raíz. | Bash, Read, Grep, Glob |

> **Único subagente propio hoy.** No hay agentes personalizados en `~/.claude/agents/` (global).

---

## 3. Proyectos locales (en la máquina de desarrollo)

Proyectos que viven en `/home/edwlearn/` fuera del repo principal. Marco el
remoto de GitHub cuando existe; los marcados **sin remoto** solo están en la
máquina. Excluidos: carpetas de respaldo, entornos (`miniconda3`), clones de
librerías (`langchain`) y `Downloads`.

### 3a. Inmobiliario / Medellín Social (dominio del producto)

| Proyecto | Qué es | Remoto GitHub |
|---|---|---|
| `urbi-map-vision` | App principal Medellín Social (mapa + API FastAPI + dbt). Rama de trabajo `DEV`. | `Medellin-Social/urbi-map-vision` |
| `urbi` (**Urbidata**) | Motor de decisión de inversión inmobiliaria para el Valle de Aburrá (cruza fuentes → recomendaciones para inversor extranjero). Copia **dev** del dbt. | **sin remoto** (git local) |
| `urbi-admin` | Dashboard admin (React + TypeScript + Vite). | **sin remoto** |
| `urbi-panama-mvp` | MVP Panamá (worktree de urbi-map-vision, rama `feat/panama-mvp`; discriminador `ciudad_id`). | `Medellin-Social/urbi-map-vision` (worktree) |
| `wt-featured` | Worktree — feature *listings destacados* (`feat/listings-featured`). | idem (worktree) |
| `wt-ficha-comercial` | Worktree — *ficha comercial* (`feat/ficha-comercial`). | idem (worktree) |
| `soci` | Worktree del asistente Soci (`soci-asistente`). Ver §1. | idem (worktree) |
| `real-estate-forecast-geo-ts` | Pronóstico inmobiliario geo + series de tiempo (notebooks, dashboards, Docker, `Makefile`). | **sin remoto** |

### 3b. Datos / pipelines

| Proyecto | Qué es | Remoto GitHub |
|---|---|---|
| `realTime_Market` | Real-Time Market Data Pipeline (Airflow + dbt + consumer + Great Expectations + dashboard + Docker). | **sin remoto** |
| `ecommerce-data-platform` | Plataforma de datos de e-commerce. | `EdwLearn/ecommerce-DataPlatform` |
| `alertsz` | Sistema de alertas de inversión — motor cuantitativo para mercados China y Dubái (scores razonados, el inversor decide). Airflow + dashboard + Docker. | **sin remoto** |

### 3c. Procesamiento de documentos

| Proyecto | Qué es | Remoto GitHub |
|---|---|---|
| `aws-document-processing` (**Factur-IA**) | Procesamiento de documentos/facturas con IA (FastAPI + tests de seguridad, RBAC, planes). | `EdwLearn/Factur-IA` |
| `document-processing-system` | Backend de procesamiento de documentos (FastAPI + Alembic + `apps/` + `docs/`). | **sin remoto** |
| `docgen` | Generador de documentos (Node). | **sin remoto** |

### 3d. Visión por computador / ML

| Proyecto | Qué es | Remoto GitHub |
|---|---|---|
| `rppg_project` | rPPG — estimación de ritmo cardíaco a partir de video (remote photoplethysmography). Solo entorno local. | **sin remoto** |
| `computer-vision-projects` | Modelos de visión (`models/`). Stub/scratch. | **sin remoto** |
| `dragonVision` | Proyecto de visión. Stub local. | **sin remoto** (git local) |

### 3e. Web / otros

| Proyecto | Qué es | Remoto GitHub |
|---|---|---|
| `meci-engineering-website` | Sitio web MECI Engineering (Next.js, generado con v0). Hay copia `meci-engineering-website (1)`. | **sin remoto** |
| `mecci` | Proyecto MECI (commit inicial). | `EdwLearn/mecci` |
| `goGreen` | Proyecto goGreen. | `EdwLearn/goGreen` |
| `momentum` | Dashboard de gimnasio (v0). | `EdwLearn/v0-dashboard-de-gimnasio` |
| `rafting-colombia` | Sitio rafting Colombia. | `EdwLearn/rafting-colombia` |
| `bot-post` (**job-hunter-bot**) | Bot para buscar y matchear vacantes de trabajo en Colombia. | **sin remoto** |
| `test-neostella` | Prueba técnica Neostella (FastAPI + Alembic). | **sin remoto** |
| `practica` | Carpeta de práctica (`practica_git`). | **sin remoto** (git local) |
| `CLI-Anything` | Herramienta externa clonada (HKUDS). | `HKUDS/CLI-Anything` |

---

## Notas

- **Worktrees de `urbi-map-vision`:** `~/urbi-map-vision` (DEV), `~/soci`
  (soci-asistente), `~/urbi-panama-mvp` (feat/panama-mvp), `~/wt-featured`
  (feat/listings-featured), `~/wt-ficha-comercial` (feat/ficha-comercial). Los
  `/tmp/wt-*` son temporales/prunables.
- **`urbi` vs `urbi-map-vision/dbt`:** hay dos copias del dbt; `~/urbi/dbt` es la
  de desarrollo y `urbi-map-vision/dbt/` la real (ver nota en memoria del proyecto).
- Excluidos del inventario por ser respaldos/artefactos: `backups/`, `db_backups/`,
  `docs_local_respaldo/`, `vehicle-document-system-backup/`, `miniconda3/`,
  `langchain/`, `Downloads/`.
