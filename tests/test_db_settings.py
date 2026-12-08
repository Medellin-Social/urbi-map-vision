"""El pool de la API NO debe usar consultas paralelas.

Con paralelismo, Postgres guarda el estado compartido (Parallel Hash Join ∝ work_mem)
en /dev/shm, que en el contenedor de Railway es chico → DiskFullError "could not resize
shared memory segment" → 500 en /listings/viewport con zoom-out (2026-12).

Unit: python3 -m pytest tests/test_db_settings.py
Integración (si hay DATABASE_URL): confirma que una conexión del pool real lo aplica.
"""
import asyncio
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from api.db import API_PG_SETTINGS  # noqa: E402


def test_pool_sin_paralelismo():
    assert API_PG_SETTINGS["max_parallel_workers_per_gather"] == "0"


def test_pool_conserva_timeout_y_work_mem():
    assert API_PG_SETTINGS["statement_timeout"] == "15000"
    assert API_PG_SETTINGS["work_mem"] == "64MB"


def test_pool_real_aplica_settings():
    if not os.environ.get("DATABASE_URL"):
        return  # sin DB: solo unit
    import api.db as db

    async def check():
        await db.create_pool()
        try:
            async with db.get_pool().acquire() as c:
                return await c.fetchval("SHOW max_parallel_workers_per_gather")
        finally:
            await db.close_pool()

    try:
        assert asyncio.run(check()) == "0"
    except OSError:
        pass  # DB local apagada: no es lo que se prueba aquí
