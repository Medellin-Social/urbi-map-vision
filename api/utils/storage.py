"""S3 / Cloudflare R2 upload helper.

Env vars:
  AWS_ACCESS_KEY_ID
  AWS_SECRET_ACCESS_KEY
  AWS_REGION          — default: us-east-1 (R2 ignora la región, usa "auto")
  S3_BUCKET           — bucket name
  S3_ENDPOINT_URL     — endpoint S3-compat. Para R2:
                        https://<account_id>.r2.cloudflarestorage.com
                        Vacío → AWS S3 normal.
  S3_PUBLIC_URL       — base URL pública/CDN (e.g. https://cdn.medellin.social
                        o https://<hash>.r2.dev). Falls back a
                        https://{bucket}.s3.amazonaws.com

R2 no soporta ACL por objeto (el acceso público se configura a nivel bucket),
por eso NO se envía ACL="public-read"; en S3 el acceso se da con bucket policy.

Railway Buckets son PRIVADOS: S3_PUBLIC_URL apunta a nuestra propia ruta
(https://<api>/api/v1/media), que redirige a un enlace firmado temporal
(api/routers/media.py). S3_ADDRESSING_STYLE=virtual para Railway.

Sin S3_BUCKET las subidas de usuarios fallan con 503: antes se descartaba la foto
y se guardaba una URL falsa, así que el usuario creía que había subido.
"""
from __future__ import annotations

import asyncio
import logging
import os
import uuid
from functools import lru_cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

logger = logging.getLogger(__name__)

# Acepta los nombres S3_* (originales) y los AWS_* que usa el .env de R2.
_BUCKET       = os.getenv("S3_BUCKET")       or os.getenv("AWS_BUCKET", "")
_REGION       = os.getenv("AWS_REGION")      or os.getenv("AWS_DEFAULT_REGION", "auto")
_ENDPOINT_URL = os.getenv("S3_ENDPOINT_URL") or os.getenv("AWS_ENDPOINT", "")
_PUBLIC_URL   = os.getenv("S3_PUBLIC_URL")   or os.getenv("AWS_URL", "")
_PUBLIC_URL   = _PUBLIC_URL.rstrip("/")


# URLs falsas que se guardaban cuando no había bucket (hasta dic-2026).
FOTO_PERDIDA_LIKE = "https://placeholder.s3.amazonaws.com/%"


@lru_cache(maxsize=1)   # crear el cliente cuesta ~10 ms; es seguro entre hilos
def _client():
    return boto3.client(
        "s3",
        region_name=_REGION,
        endpoint_url=_ENDPOINT_URL or None,   # R2 usa endpoint propio; S3 = None
        config=Config(signature_version="s3v4",
                      s3={"addressing_style": os.getenv("S3_ADDRESSING_STYLE", "auto")}),
    )


SIGNED_URL_SECONDS = 24 * 3600


def signed_url(key: str, method: str = "GET") -> str | None:
    """Enlace temporal de lectura. Firmar es local (sin red). None = no hay bucket."""
    if not _BUCKET:
        return None
    return _client().generate_presigned_url(
        "head_object" if method == "HEAD" else "get_object", Params={"Bucket": _BUCKET, "Key": key}, ExpiresIn=SIGNED_URL_SECONDS)


def _public_url(key: str) -> str:
    base = _PUBLIC_URL or f"https://{_BUCKET}.s3.amazonaws.com"
    return f"{base}/{key}"


def _upload_sync(file_bytes: bytes, key: str, content_type: str) -> str:
    if not _BUCKET:
        print(f"[S3 STUB] would upload {key} ({len(file_bytes)} bytes)")
        return f"https://placeholder.s3.amazonaws.com/{key}"

    c = _client()
    c.put_object(
        Bucket=_BUCKET,
        Key=key,
        Body=file_bytes,
        ContentType=content_type,
    )
    return _public_url(key)


MAX_UPLOAD_BYTES = 10 * 1024 * 1024
_IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
                ".webp": "image/webp", ".gif": "image/gif"}


def _sniff_image_ext(b: bytes) -> str | None:
    """Real type from magic bytes (the client-supplied filename/content-type is untrusted)."""
    if b[:3] == b"\xff\xd8\xff":
        return ".jpg"
    if b[:8] == b"\x89PNG\r\n\x1a\n":
        return ".png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return ".webp"
    if b[:6] in (b"GIF87a", b"GIF89a"):
        return ".gif"
    return None


async def read_upload_bounded(upload, limit: int = MAX_UPLOAD_BYTES) -> bytes:
    """Read an UploadFile in chunks, aborting with 413 as soon as `limit` is
    exceeded (never buffers an oversized body in full)."""
    from fastapi import HTTPException
    declared = getattr(upload, "size", None)
    if declared is not None and declared > limit:
        raise HTTPException(status_code=413, detail="archivo demasiado grande (max 10 MB)")
    buf = bytearray()
    while True:
        chunk = await upload.read(64 * 1024)
        if not chunk:
            break
        buf += chunk
        if len(buf) > limit:
            raise HTTPException(status_code=413, detail="archivo demasiado grande (max 10 MB)")
    return bytes(buf)


def validate_image_upload(file_bytes: bytes) -> str:
    """Return the sniffed extension or raise HTTP 413/415. Rejects SVG/HTML/exe
    masquerading as images (stored XSS on the public bucket)."""
    from fastapi import HTTPException
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="archivo demasiado grande (max 10 MB)")
    ext = _sniff_image_ext(file_bytes)
    if ext is None:
        raise HTTPException(status_code=415, detail="solo imágenes JPG, PNG, WEBP o GIF")
    return ext


async def upload_file(
    file_bytes: bytes,
    filename: str,
    folder: str = "agentes",
) -> str:
    ext = validate_image_upload(file_bytes)
    content_type = _IMAGE_TYPES[ext]
    key = f"{folder}/{uuid.uuid4().hex}{ext}"
    from fastapi import HTTPException
    error = HTTPException(status_code=503, detail="No pudimos guardar la foto. Intenta de nuevo en unos minutos.")
    # Con endpoint propio (R2/Railway) y sin URL pública se guardaría un enlace muerto.
    if not _BUCKET or (_ENDPOINT_URL and not _PUBLIC_URL):
        logger.error("subida rechazada: falta S3_BUCKET o S3_PUBLIC_URL")
        raise error
    loop = asyncio.get_event_loop()
    try:
        return await loop.run_in_executor(None, _upload_sync, file_bytes, key, content_type)
    except (BotoCoreError, ClientError):
        logger.exception("falló la subida de %s", key)
        raise error


MAX_CLIP_BYTES = 40 * 1024 * 1024


async def upload_clip_mp4(file_bytes: bytes, folder: str = "tour3d") -> str:
    """Sube un clip .mp4 generado por el sistema (vista 3D). No es para archivos de usuarios:
    solo verifica que sea un contenedor MP4 (caja ftyp) y el tamaño."""
    if len(file_bytes) > MAX_CLIP_BYTES or file_bytes[4:8] != b"ftyp":
        raise ValueError("clip inválido: se esperaba un MP4 de hasta 40 MB")
    if not _BUCKET:   # el stub devolvería una URL falsa y el clip (que costó plata) se perdería
        raise RuntimeError("no hay bucket configurado: no se sube el clip")
    key = f"{folder}/{uuid.uuid4().hex}.mp4"
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(None, _upload_sync, file_bytes, key, "video/mp4")


def _exists(key: str) -> bool:
    """True si el objeto ya está en el bucket. R2/S3 HeadObject → 404 si no."""
    if not _BUCKET:
        return False
    try:
        _client().head_object(Bucket=_BUCKET, Key=key)
        return True
    except ClientError as e:
        if e.response.get("Error", {}).get("Code") in ("404", "NoSuchKey", "NotFound"):
            return False
        raise


def upload_if_absent(file_bytes: bytes, key: str, content_type: str = "image/webp") -> str:
    """Sube solo si la key no existe (dedup content-addressable).

    Uso: key = f"listings/{media_uid}/{sha256}.webp". Misma foto = mismo hash =
    misma key → HeadObject dice que ya está → no re-sube. Devuelve la URL pública
    igual exista o no. Síncrono: pensado para el script/DAG de espejo, no FastAPI.
    """
    if not _BUCKET:
        print(f"[S3 STUB] would upload {key} ({len(file_bytes)} bytes)")
        return _public_url(key)
    if not _exists(key):
        _client().put_object(
            Bucket=_BUCKET, Key=key, Body=file_bytes, ContentType=content_type,
        )
    return _public_url(key)
