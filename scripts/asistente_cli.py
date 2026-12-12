"""Chatea con el asistente del realtor desde la terminal (prueba local, sin frontend).

Requiere Ollama corriendo con el modelo (ollama pull qwen3:8b) y la DB local (.env).

  python3 scripts/asistente_cli.py --agente "QA Realtor"            # chat interactivo
  python3 scripts/asistente_cli.py --agente "QA Realtor" --avisos   # solo los avisos
  python3 scripts/asistente_cli.py --agente "QA Realtor" -p "¿qué tengo hoy?"
  ASISTENTE_MODELO=qwen2.5:7b python3 scripts/asistente_cli.py ... # comparar modelos

--agente acepta el uuid, el email o el nombre (parcial) del agente.
"""
from __future__ import annotations

import argparse
import asyncio
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from api import db  # noqa: E402
from api.services.asistente import agente, llm  # noqa: E402
from api.services.asistente.herramientas import Realtor, avisos  # noqa: E402


async def _buscar_realtor(pool, q: str) -> Realtor:
    row = await pool.fetchrow(
        """SELECT id, usuario_id, nombre FROM agent
           WHERE id::text = $1 OR lower(email) = lower($1) OR nombre ILIKE '%' || $1 || '%'
           ORDER BY (estado = 'activo') DESC, created_at LIMIT 1""",
        q,
    )
    if not row:
        sys.exit(f"No encontré un agente con «{q}»")
    return Realtor(agent_id=row["id"], usuario_id=row["usuario_id"], nombre=row["nombre"] or "")


async def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--agente", required=True)
    ap.add_argument("--avisos", action="store_true", help="solo imprime los avisos y sale")
    ap.add_argument("-p", "--pregunta", action="append", help="pregunta(s) sin modo interactivo")
    args = ap.parse_args()

    await db.create_pool()
    pool = db.get_pool()
    r = await _buscar_realtor(pool, args.agente)
    print(f"Realtor: {r.nombre} ({r.agent_id}) · modelo: {llm.MODELO}\n")

    if args.avisos:
        for a in await avisos(pool, r):
            print(f"[{a['prioridad']:>5}] {a['texto']}  → {a['donde']}")
        await db.close_pool()
        return

    historial: list[dict] = []

    async def turno(pregunta: str) -> None:
        historial.append({"role": "user", "content": pregunta})
        t0 = time.perf_counter()
        res = await agente.responder(pool, r, historial)
        historial.append({"role": "assistant", "content": res["respuesta"]})
        tools = ", ".join(res["herramientas"]) or "ninguna"
        print(f"\nSoci: {res['respuesta']}\n   ↳ {time.perf_counter() - t0:.1f}s · estado: {res['estado']}"
              f" · herramientas: {tools} · registro #{res['id']}\n")

    try:
        if args.pregunta:
            for p in args.pregunta:
                print(f"Tú: {p}")
                await turno(p)
        else:
            print("Escribe tu pregunta (Ctrl+C o 'salir' para terminar).")
            while True:
                p = input("Tú: ").strip()
                if p.lower() in ("salir", "exit", "q"):
                    break
                if p:
                    await turno(p)
    except (KeyboardInterrupt, EOFError):
        pass
    except llm.LLMNoDisponible as e:
        print(f"\n⚠ {e}")
    finally:
        await db.close_pool()


if __name__ == "__main__":
    asyncio.run(main())
