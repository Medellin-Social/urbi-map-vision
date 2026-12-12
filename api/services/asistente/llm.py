"""Cliente mínimo de Ollama (/api/chat) con tool calling.

Config por env (todo local, nada sale a la nube):
  ASISTENTE_OLLAMA_URL   default http://localhost:11434
  ASISTENTE_MODELO       default qwen3:4b-instruct-2507-q4_K_M
                         (medido en RTX 3060 Ti 8 GB: cabe 100% en GPU → ~2-3 s por respuesta.
                          qwen3:8b no cabe junto a Windows → mitad CPU → 35-130 s. La variante
                          "qwen3:4b" a secas razona en voz alta: miles de tokens de más.)
  ASISTENTE_PENSAR       "1" activa el modo razonamiento de qwen3 (más lento, a veces mejor)
  ASISTENTE_CTX          ventana de contexto en tokens (default 8192)
"""
from __future__ import annotations

import os

import httpx

OLLAMA_URL = os.getenv("ASISTENTE_OLLAMA_URL", "http://localhost:11434").rstrip("/")
MODELO = os.getenv("ASISTENTE_MODELO", "qwen3:4b-instruct-2507-q4_K_M")
PENSAR = os.getenv("ASISTENTE_PENSAR", "0") == "1"
CTX = int(os.getenv("ASISTENTE_CTX", "8192"))
MAX_TOKENS = int(os.getenv("ASISTENTE_MAX_TOKENS", "600"))


class LLMNoDisponible(RuntimeError):
    """Ollama no responde o el modelo no está descargado."""


async def chat(mensajes: list[dict], herramientas: list[dict] | None = None,
               modelo: str | None = None) -> dict:
    """Una vuelta de chat. Devuelve el `message` de Ollama:
    {"role": "assistant", "content": str, "tool_calls": [...]?}"""
    payload = {
        "model": modelo or MODELO,
        "messages": mensajes,
        "stream": False,
        "think": PENSAR,
        "keep_alive": "30m",  # deja el modelo cargado en la GPU entre preguntas
        # num_predict: tope de tokens por respuesta. Una respuesta de celular cabe en
        # ~200 palabras; sin tope un modelo que divaga escribe miles (y tarda minutos).
        "options": {"temperature": 0.3, "num_ctx": CTX, "num_predict": MAX_TOKENS},
    }
    if herramientas:
        payload["tools"] = herramientas
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as c:
            resp = await c.post(f"{OLLAMA_URL}/api/chat", json=payload)
    except httpx.HTTPError as e:
        raise LLMNoDisponible(f"No pude hablar con Ollama en {OLLAMA_URL}: {type(e).__name__}") from e
    if resp.status_code == 404:
        raise LLMNoDisponible(f"El modelo {payload['model']} no está descargado (ollama pull {payload['model']})")
    if resp.status_code >= 400:
        raise LLMNoDisponible(f"Ollama respondió {resp.status_code}: {resp.text[:200]}")
    return resp.json().get("message") or {}
