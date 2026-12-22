"""Fotos y clips subidos por usuarios. El bucket es privado: cada pedido redirige a un
enlace firmado de 24 h, que el navegador descarga directo del bucket (sin pasar por la API)."""
import re

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import RedirectResponse

from api.utils import storage

router = APIRouter()

# Solo las llaves que genera api/utils/storage.py: nada más del bucket es legible.
_KEY_RE = re.compile(r"(listings|agentes|planos|tour3d)/[0-9a-f]{32}\.(jpg|jpeg|png|webp|gif|mp4)")


@router.api_route("/{key:path}", methods=["GET", "HEAD"])
def ver_archivo(key: str, request: Request):
    url = storage.signed_url(key, request.method) if _KEY_RE.fullmatch(key) else None
    if not url:
        raise HTTPException(status_code=404, detail="Archivo no encontrado")
    # Caché más corta que la firma: el navegador nunca reusa un enlace vencido.
    return RedirectResponse(url, status_code=302, headers={"Cache-Control": "public, max-age=3600"})
