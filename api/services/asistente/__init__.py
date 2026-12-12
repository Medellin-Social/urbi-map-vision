"""Asistente del realtor: agente con modelo open source local (Ollama).

- herramientas.py: consultas SOLO LECTURA, siempre filtradas por el realtor de la sesión.
- avisos (en herramientas.py): recordatorios por reglas fijas, sin LLM (no se inventan).
- llm.py: cliente de Ollama (/api/chat con tool calling).
- agente.py: el ciclo pregunta → herramientas → respuesta.
"""
