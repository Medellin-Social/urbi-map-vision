import os
from pathlib import Path

import asyncpg
from dotenv import load_dotenv

load_dotenv(Path(__file__).parent.parent / ".env")

_pool: asyncpg.Pool | None = None

# Settings de sesión de TODAS las conexiones del pool de la API (ver create_pool).
API_PG_SETTINGS = {
    "statement_timeout": "15000",
    "work_mem": "64MB",
    "max_parallel_workers_per_gather": "0",
}


async def create_pool() -> None:
    global _pool
    _pool = await asyncpg.create_pool(
        dsn=os.getenv("DATABASE_URL"),
        min_size=2,
        max_size=10,
        command_timeout=30,
        timeout=10,
        # Server-side statement timeout (15s) for every pooled connection → covers
        # all endpoints uniformly. Heavy background jobs (cache refresh) raise it
        # per-connection; asyncpg RESET ALL on release reverts to this default.
        # work_mem 64MB: /viewport's cluster-mode GROUP BY (default zoom, first
        # map load) was spilling to disk at the 4MB default (external merge sort,
        # confirmed via EXPLAIN ANALYZE) — ~20% slower and adds disk I/O per request.
        # max_parallel_workers_per_gather 0: las consultas paralelas guardan su estado
        # compartido (p. ej. el hash de un Parallel Hash Join, ∝ work_mem) en /dev/shm, y
        # el contenedor de Postgres en Railway tiene /dev/shm chico → "could not resize
        # shared memory segment … No space left on device" = 500 en /viewport con zoom-out
        # (2026-12: 27/30 consultas del mapa fallaban; 0/30 sin paralelismo, ver
        # API_PG_SETTINGS abajo y tests/test_db_settings.py).
        server_settings=API_PG_SETTINGS,
    )


async def close_pool() -> None:
    global _pool
    if _pool:
        await _pool.close()
        _pool = None


def get_pool() -> asyncpg.Pool:
    if _pool is None:
        raise RuntimeError("DB pool not initialized")
    return _pool
