"""Publicación directa de listings — owner/agente publica vía tabla `listing`.

Agentes verificados → 'publicado' + verificado=true (salen al mapa de inmediato).
Propietarios (no agentes) → 'en_revision' (requieren aprobación admin antes de
aparecer en el mapa). Las declaraciones legales van en listing.declaraciones.
"""
# Sin `from __future__ import annotations`: con @limiter.limit (slowapi envuelve la
# función) FastAPI resolvía los tipos-string en el módulo de slowapi y
# `Optional[List[UploadFile]]` quedaba sin definir → POST / respondía 500.
import json
import logging
import os
import secrets
import uuid
from datetime import date
from types import SimpleNamespace
from typing import List, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, Request
from api.limiter import limiter
from pydantic import BaseModel, Field, ValidationError

from api.cache import insert_listing_into_cache, remove_listing_from_cache
from api.db import get_pool
from api.dependencies import get_current_user
from api.schemas.intake_cuestionario import DECLARACIONES_KEYS, cuestionario_para
from api.services import pool_abierto
from api.services.due_diligence_service import generar_checklist
from api.services.intake_service import _aplica, get_or_create_owner
from api.services.reclamo_service import normalizar_telefono
from api.services.listing_service import TRANSICIONES_VALIDAS, datos_minimos_completos
from api.services.sponsorship_service import zona_cubierta
from api.services.zona_service import resolver_zona
from api.utils import ghl_client
from api.utils.email import ADMIN_EMAIL, _wrap, esc, send_email
from api.utils.storage import read_upload_bounded, upload_file
from api.utils.pii import mask_email

logger = logging.getLogger(__name__)

from api.services.zona_sponsor_service import get_or_create_agency

router = APIRouter()

_APP_URL = os.getenv("APP_URL", "https://medellin.social")

# Enum listing_operacion solo tiene venta|arriendo.
_OPERACION_MAP = {"venta": "venta", "arriendo": "arriendo"}


def _to_bool(v: Optional[str]) -> Optional[bool]:
    """'si'/'true'→True, 'no'/'false'→False, 'consultar'/'no_se'/None→None."""
    if v in ("si", "true", "True", "1"):
        return True
    if v in ("no", "false", "False", "0"):
        return False
    return None


# El form manda `antiguedad` como BUCKET ('0-5'/'5-10'/'10-20'/'+20'/'remodelado')
# más un `ano_construccion` exacto opcional. La columna antiguedad_anios es SMALLINT
# (edad en años) → pasar el bucket string reventaba el INSERT ("str no es integer" /
# "valor numérico fuera de rango"). Convierte a int: prefiere el año exacto; si no,
# punto medio del bucket; 'remodelado'/vacío/no-numérico → None.
_ANTIGUEDAD_BUCKET_ANIOS = {"0-5": 3, "5-10": 7, "10-20": 15, "+20": 25}


def _antiguedad_anios(antiguedad: Optional[str], ano_construccion=None) -> Optional[int]:
    from datetime import date
    try:
        if ano_construccion is not None:
            y = int(float(ano_construccion))
            if 1850 < y <= date.today().year:
                return date.today().year - y
    except (ValueError, TypeError):
        pass
    if antiguedad:
        a = antiguedad.strip()
        if a in _ANTIGUEDAD_BUCKET_ANIOS:
            return _ANTIGUEDAD_BUCKET_ANIOS[a]
        try:
            return int(float(a))  # tolera un número directo
        except (ValueError, TypeError):
            return None
    return None


# Hosts permitidos para embeber tour 3D/video en iframe. Debe coincidir con la
# whitelist del front (ListingDrawer). Evita embeber URLs arbitrarias (clickjacking).
_ALLOWED_EMBED_HOSTS = (
    "matterport.com", "my.matterport.com", "kuula.co", "cloudpano.com",
    "istaging.com", "ricoh360.com", "insta360.com", "youtube.com",
    "youtu.be", "vimeo.com",
)


def _safe_embed_url(url: Optional[str]) -> Optional[str]:
    """Devuelve la URL si su host (o subdominio) está en la whitelist; si no, None.
    Sanea en el insert para no persistir URLs no embebibles."""
    if not url:
        return None
    from urllib.parse import urlparse
    try:
        host = (urlparse(url.strip()).hostname or "").lower()
    except ValueError:
        return None
    if any(host == h or host.endswith("." + h) for h in _ALLOWED_EMBED_HOSTS):
        return url.strip()
    return None


def _validar_declaraciones(operacion: str, obj: dict) -> None:
    """Exige las declaraciones legales obligatorias del cuestionario (venta/arriendo),
    honrando condicional_si. Espejo de _validar_payload sobre el subconjunto legal."""
    for preg in cuestionario_para(operacion):
        if preg["id"] not in DECLARACIONES_KEYS:
            continue
        if _aplica(preg, obj) and preg.get("obligatoria") and obj.get(preg["id"]) is None:
            raise HTTPException(400, f"Falta declaración legal: {preg['texto']}")


# ── Helpers ────────────────────────────────────────────────────────────────────

async def _get_agente_id(pool, user_id: int) -> Optional[int]:
    row = await pool.fetchrow(
        "SELECT id FROM agentes WHERE usuario_id = $1 AND estado = 'aprobado'",
        user_id,
    )
    return row["id"] if row else None


async def _es_agente_activo(pool, user_id: int) -> bool:
    """True si es agente aprobado en el sistema legacy (`agentes`) o activo en
    el sistema nuevo (`agent`) — dos tablas de agente que no se sincronizan
    entre sí (ver realtor.py/admin_agentes.py para el sistema nuevo)."""
    return await pool.fetchval(
        """SELECT EXISTS(SELECT 1 FROM agentes WHERE usuario_id = $1 AND estado = 'aprobado')
                OR EXISTS(SELECT 1 FROM agent WHERE usuario_id = $1 AND estado = 'activo')""",
        user_id,
    )


# ── GET /barrios-form ──────────────────────────────────────────────────────────

@router.get("/barrios-form")
async def barrios_form():
    """Return lightweight barrios list for cascading dropdowns in the publish form."""
    pool = get_pool()
    rows = await pool.fetch(
        """
        SELECT
            id,
            nombre,
            municipio,
            COALESCE(NULLIF(TRIM(comuna), ''), municipio) AS comuna,
            -- Punto dentro del polígono (no centroide: cae fuera en barrios cóncavos).
            -- El form lo usa como pin inicial cuando la dirección no se geocodifica.
            ROUND(ST_Y(ST_PointOnSurface(geometry))::numeric, 6)::float AS lat,
            ROUND(ST_X(ST_PointOnSurface(geometry))::numeric, 6)::float AS lon
        FROM raw.barrios
        WHERE nombre IS NOT NULL
          AND municipio IS NOT NULL
          AND excluir_inversion IS NOT TRUE
        ORDER BY municipio, COALESCE(NULLIF(TRIM(comuna), ''), municipio), nombre
        """
    )
    return [dict(r) for r in rows]


# ── GET /me ────────────────────────────────────────────────────────────────────

@router.get("/me")
async def my_tipo(current_user: dict = Depends(get_current_user)):
    """Return whether the current user is a verified agente."""
    pool = get_pool()
    agente_id = await _get_agente_id(pool, current_user["id"])
    es_agente = await _es_agente_activo(pool, current_user["id"])
    # Teléfono del perfil de agente → el form lo precarga (no lo vuelve a escribir).
    telefono = await pool.fetchval(
        "SELECT telefono FROM agent WHERE usuario_id = $1 AND telefono IS NOT NULL LIMIT 1",
        current_user["id"]) if es_agente else None
    return {
        "es_agente": es_agente,
        "agente_id": agente_id,
        "nombre": f"{current_user.get('nombre') or ''} {current_user.get('apellido') or ''}".strip(),
        "email": current_user.get("email", ""),
        "telefono": telefono,
    }


# ── Verificación de teléfono (OTP) ─────────────────────────────────────────────

class OtpEnviarRequest(BaseModel):
    telefono: str = Field(min_length=7, max_length=30)


_OTP_MAX_INTENTOS = 5


class OtpConfirmarRequest(BaseModel):
    codigo: str = Field(min_length=4, max_length=10)


@router.post("/verificar-telefono/enviar")
@limiter.limit("3/minute")
async def otp_enviar(request: Request, req: OtpEnviarRequest, current_user: dict = Depends(get_current_user)):
    """Genera y envía el código de verificación del teléfono del owner.

    ponytail: canal email (único proveedor configurado); cambiar a SMS/WhatsApp
    cuando haya proveedor, el resto del flujo no cambia.
    """
    telefono = normalizar_telefono(req.telefono)
    if telefono is None:
        raise HTTPException(422, "Teléfono inválido: usa solo números (7 a 15 dígitos)")
    pool = get_pool()
    owner_id = await get_or_create_owner(current_user, pool)
    codigo = f"{secrets.randbelow(1_000_000):06d}"
    await pool.execute(
        "UPDATE owner SET telefono = $1, otp_codigo = $2, otp_intentos = 0, "
        "otp_expira = NOW() + INTERVAL '10 minutes', telefono_verificado = FALSE "
        "WHERE id = $3::uuid",
        telefono, codigo, owner_id,
    )
    try:
        await send_email(
            current_user["email"],
            "Tu código de verificación — Medellín Social",
            _wrap(f"""
              <h3 style="color:#1D9E75">Verifica tu teléfono</h3>
              <p>Tu código para publicar en Medellín Social:</p>
              <p style="font-size:28px;font-weight:700;letter-spacing:6px">{codigo}</p>
              <p style="font-size:13px;color:#62736d">Vence en 10 minutos. Si no fuiste tú, ignora este correo.</p>
            """),
        )
    except Exception:
        logger.exception("OTP: fallo enviando email a %s", mask_email(current_user["email"]))
    return {"enviado": True, "canal": "email"}


@router.post("/verificar-telefono/confirmar")
@limiter.limit("10/minute")
async def otp_confirmar(request: Request, req: OtpConfirmarRequest, current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    owner_id = await get_or_create_owner(current_user, pool)
    ok = await pool.fetchval(
        "UPDATE owner SET telefono_verificado = TRUE, otp_codigo = NULL, otp_expira = NULL, otp_intentos = 0 "
        "WHERE id = $1::uuid AND otp_codigo = $2 AND otp_expira > NOW() "
        "AND otp_intentos < $3 RETURNING TRUE",
        owner_id, req.codigo, _OTP_MAX_INTENTOS,
    )
    if not ok:
        # Per-account cap (the per-IP limit alone allows a distributed guess of
        # the 6 digits): after N wrong codes the code is burned, ask for a new one.
        await pool.execute(
            "UPDATE owner SET otp_intentos = otp_intentos + 1, "
            "otp_codigo = CASE WHEN otp_intentos + 1 >= $2 THEN NULL ELSE otp_codigo END "
            "WHERE id = $1::uuid AND otp_codigo IS NOT NULL",
            owner_id, _OTP_MAX_INTENTOS,
        )
        raise HTTPException(400, "Código inválido o vencido")
    return {"telefono_verificado": True}


# ── POST / ─────────────────────────────────────────────────────────────────────

@router.post("/", status_code=201)
@limiter.limit("30/hour")
async def crear_listing(
    request: Request,
    # Paso 1
    tipo_operacion:    str            = Form(...),
    tipo_inmueble:     str            = Form(...),
    precio_cop:        float          = Form(...),
    administracion_cop: Optional[float] = Form(None),
    # Paso 2
    area_m2:           Optional[float] = Form(None),
    area_lote_m2:      Optional[float] = Form(None),
    habitaciones:      Optional[int]   = Form(None),
    banos:             Optional[float] = Form(None),
    parqueaderos:      Optional[int]   = Form(None),
    estrato:           Optional[int]   = Form(None),
    piso:              Optional[int]   = Form(None),
    nombre_edificio:   Optional[str]   = Form(None),
    antiguedad:        Optional[str]   = Form(None),
    amoblado:          Optional[bool]  = Form(None),
    amenidades:        Optional[str]   = Form(None),   # JSON array string
    mascotas:          Optional[str]   = Form("consultar"),
    permite_airbnb:    Optional[str]   = Form("no_se"),
    # Paso 3
    barrio_id:         Optional[int]   = Form(None),
    direccion:         Optional[str]   = Form(None),
    matricula_inmobiliaria: Optional[str] = Form(None),  # folio ORIP — llave de registro
    cedula_catastral:  Optional[str]   = Form(None),      # CBML / catastro — llave de parcela
    lat:               Optional[float] = Form(None),
    lon:               Optional[float] = Form(None),
    titulo_custom:     Optional[str]   = Form(None),   # título del aviso (si vacío, se arma solo)
    descripcion:       Optional[str]   = Form(None),
    caracteristicas:   Optional[str]   = Form(None),   # ficha rica JSON (año, área privada, estado, piso, orientación…)
    tour_url:          Optional[str]   = Form(None),   # tour 3D/360 (Matterport, Kuula…)
    video_url:         Optional[str]   = Form(None),   # video (YouTube, Vimeo)
    # Paso 4
    nombre_contacto:   Optional[str]   = Form(None),
    telefono:          Optional[str]   = Form(None),
    email_contacto:    Optional[str]   = Form(None),
    horario_contacto:  Optional[str]   = Form(None),
    # Cuestionario legal (JSON: {en_propiedad_horizontal, al_dia_predial, ...})
    declaraciones:     Optional[str]   = Form(None),
    acepta_terminos:   bool            = Form(...),
    acepta_propietario: bool           = Form(...),
    acepta_comision:   Optional[bool]  = Form(None),
    # Dueño eligió vender SIN realtor ("directo con el dueño"): no entra al pool/bridge
    # y el listing muestra su contacto. Solo aplica a no-agentes (un agente que publica
    # ES el agente del inmueble). Se persiste en listing.directo_dueno.
    directo_dueno:     Optional[bool]  = Form(False),
    # Pidió realtor: cómo se entra a verlo (JSON, ver pool_abierto.Acceso) y autorización
    # para que los realtors de la zona vean su contacto y lo llamen.
    acceso:            Optional[str]   = Form(None),
    acepta_realtores:  Optional[bool]  = Form(None),
    # Files
    fotos: Optional[List[UploadFile]]  = File(None),
    current_user: dict = Depends(get_current_user),
):
    if not acepta_terminos or not acepta_propietario:
        raise HTTPException(400, "Debes aceptar los términos y confirmar propiedad")
    if lat is None or lon is None:
        raise HTTPException(400, "Falta la ubicación (pin en el mapa)")
    if not (direccion or "").strip():
        raise HTTPException(400, "La dirección exacta es obligatoria")
    # Matrícula inmobiliaria (ORIP): OPCIONAL al publicar (venta o arriendo).
    # Sigue siendo obligatoria para el sello Verificada y para reportar el cierre
    # (ver realtor.py: cierre). Se guarda como NULL si no la dan.

    pool = get_pool()
    operacion = _OPERACION_MAP.get(tipo_operacion)
    if operacion is None:
        raise HTTPException(400, f"Operación inválida: {tipo_operacion}")

    # G9: validación de negocio (antes 1 COP / 1e18 COP / (0,0) / 25 fotos pasaban).
    if not (PRECIO_MIN_COP <= precio_cop <= PRECIO_MAX_COP):
        raise HTTPException(422, f"Precio fuera de rango ({PRECIO_MIN_COP:,.0f} a {PRECIO_MAX_COP:,.0f} COP)")
    if not (LAT_MIN <= lat <= LAT_MAX and LON_MIN <= lon <= LON_MAX):
        raise HTTPException(422, "La ubicación debe estar en el Valle de Aburrá")
    if len([f for f in (fotos or []) if f.filename]) > MAX_FOTOS:
        raise HTTPException(400, f"Máximo {MAX_FOTOS} fotos")
    if telefono and normalizar_telefono(telefono) is None:
        raise HTTPException(422, "Teléfono de contacto inválido: usa solo números (7 a 15 dígitos)")

    # Declaraciones legales obligatorias por operación (espejo del cuestionario).
    declaraciones_obj = {}
    if declaraciones:
        try:
            declaraciones_obj = json.loads(declaraciones)
        except Exception:
            raise HTTPException(400, "Declaraciones legales con formato inválido")
    agente_id = await _get_agente_id(pool, current_user["id"])
    es_agente = await _es_agente_activo(pool, current_user["id"])
    # Al dueño se le exigen; el agente las llena si quiere (él hace la revisión legal).
    if not es_agente:
        _validar_declaraciones(operacion, declaraciones_obj)
    owner_id = await get_or_create_owner(current_user, pool)
    # "Directo con el dueño": solo para no-agentes. No entra al pool/bridge y el
    # listing mostrará su contacto en vez de un realtor.
    directo = bool(directo_dueno) and not es_agente

    # Anti-spam (equivalente a la llamada de verificación de Zillow FSBO):
    # un owner no publica sin teléfono verificado. Los agentes ya pasaron
    # verificación de identidad, no repiten OTP.
    if not es_agente:
        verificado = await pool.fetchval(
            "SELECT telefono_verificado FROM owner WHERE id = $1::uuid", owner_id
        )
        if not verificado:
            raise HTTPException(403, "telefono_no_verificado")
        activos = await pool.fetchval(
            "SELECT COUNT(*) FROM listing WHERE owner_id = $1::uuid "
            "AND estado IN ('en_revision','publicado','pausado')", owner_id)
        if activos >= MAX_ACTIVOS_OWNER:
            raise HTTPException(429, f"Tienes {activos} publicaciones activas (máximo {MAX_ACTIVOS_OWNER}). Baja alguna para publicar otra.")

    if barrio_id is not None:
        cerca = await pool.fetchval(
            "SELECT ST_DWithin(geometry::geography, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography, $3) "
            "FROM raw.barrios WHERE id = $4", lon, lat, RADIO_BARRIO_M, barrio_id)
        if cerca is None:
            raise HTTPException(422, "El barrio seleccionado no existe")
        if not cerca:
            raise HTTPException(422, "El pin del mapa está lejos del barrio seleccionado")
    matricula_norm = _norm_matricula(matricula_inmobiliaria)
    if matricula_norm:
        dup = await pool.fetchval(
            "SELECT 1 FROM listing WHERE upper(regexp_replace(matricula_inmobiliaria, '[^A-Za-z0-9]', '', 'g')) = $1 "
            "AND estado IN ('en_revision','publicado','pausado','borrador') LIMIT 1", matricula_norm)
        if dup:
            raise HTTPException(409, "Ya existe una publicación activa con esa matrícula inmobiliaria")

    # Pidió realtor: cómo se entra a verlo (después de validar datos, ubicación y tope).
    acceso_obj = None
    if not es_agente and not directo:
        try:
            acceso_obj = pool_abierto.Acceso.model_validate_json(acceso or "{}")
        except ValidationError as e:
            msg = e.errors()[0]["msg"].removeprefix("Value error, ")
            raise HTTPException(400, msg if acceso else "Cuéntanos cómo se entra al inmueble para las visitas")
        if not acepta_realtores:
            raise HTTPException(400, "Debes autorizar a los realtors de tu zona a contactarte")

    # Barrio/municipio denormalizados desde raw.barrios (listing guarda texto).
    barrio_nom = municipio_nom = None
    if barrio_id is not None:
        brow = await pool.fetchrow(
            "SELECT nombre, municipio FROM raw.barrios WHERE id = $1", barrio_id
        )
        if brow:
            barrio_nom, municipio_nom = brow["nombre"], brow["municipio"]

    amenidades_arr = []
    if amenidades:
        try:
            amenidades_arr = json.loads(amenidades)
        except Exception:
            logger.warning("crear_listing: excepción suprimida (best-effort)", exc_info=True)
            pass

    # Ficha rica (JSONB catch-all). Solo se persiste si parsea a objeto.
    caracteristicas_obj = {}
    if caracteristicas:
        try:
            parsed = json.loads(caracteristicas)
            if isinstance(parsed, dict):
                # requisitos=[] SÍ se guarda: «Ninguno» en el form = "no pide nada" (pasa
                # los filtros "sin codeudor"…) ≠ llave ausente = "no lo dijo".
                caracteristicas_obj = {k: v for k, v in parsed.items()
                                       if (v not in (None, "", [], {}) or (k == "requisitos" and v == []))
                                       # plano_url: solo vía /realtor/…/plano · tour3d: solo vía /realtor/…/tour3d
                                       and k not in ("plano_url", "tour3d")}
        except Exception:
            logger.warning("crear_listing: excepción suprimida (best-effort)", exc_info=True)
            pass

    # Título: el realtor puede escribir el suyo (mejor SEO/UX); si no, se arma solo.
    titulo = (titulo_custom or "").strip() or \
        f"{tipo_inmueble.capitalize()} en {operacion} · {barrio_nom or municipio_nom or 'Medellín'}"

    # Guardia de datos mínimos (mismo que la máquina de estados). Ningún listing
    # incompleto se publica, aunque el request salte el front.
    fotos_validas = [f for f in (fotos or []) if f.filename and f.size and f.size > 0]
    chk = datos_minimos_completos(SimpleNamespace(
        tipo_inmueble=tipo_inmueble, operacion=operacion, precio=precio_cop,
        geom=True, barrio=barrio_nom, municipio=municipio_nom, area_m2=area_m2,
        titulo=titulo, fotos_portada=len(fotos_validas),
        habitaciones=habitaciones, banos=banos,
    ))
    if not chk["ok"]:
        raise HTTPException(400, "Faltan datos mínimos: " + ", ".join(chk["faltan"]))

    foto_urls: list[str] = []
    for f in fotos_validas:
        foto_urls.append(await upload_file(await read_upload_bounded(f), f.filename or "foto.jpg", folder="listings"))

    listing_id = str(uuid.uuid4())
    slug = f"{(municipio_nom or 'med')[:6]}-{listing_id[:8]}".lower().replace(" ", "-")

    # Zona del pool: el barrio elegido o, si no eligió, el del pin.
    zona_codigo = str(barrio_id) if barrio_id is not None else None
    if acceso_obj is not None and zona_codigo is None:
        try:
            z = await resolver_zona(f"POINT({lon} {lat})", pool)
            zona_codigo = str(z["barrio_id"]) if z and z["barrio_id"] is not None else None
        except Exception:
            logger.warning("crear_listing: no se pudo resolver el barrio del pin", exc_info=True)

    # Estado inicial. Agente publica directo. Owner: si su zona tiene realtors (barrio o
    # comuna) → 'borrador', lo publica el realtor al que el dueño le dé permiso.
    # Sin realtors (zona huérfana) → 'en_revision', cae a la cola admin.
    if es_agente:
        estado_inicial = "publicado"
    elif directo:
        # Dueño directo: no entra al pool ni hay realtor que lo revise, y antes se publicaba solo.
        # Ahora nadie lo ve sin que el equipo lo revise: cae a la cola «en revisión» de la consola
        # y sale en el mapa cuando se aprueba (con la nota "directo con el dueño").
        estado_inicial = "en_revision"
    elif zona_codigo is not None and await zona_cubierta(pool, zona_codigo, solo_asignable=True):
        estado_inicial = "borrador"
    else:
        estado_inicial = "en_revision"

    async with pool.acquire() as conn:
        async with conn.transaction():
            # Realtor (sistema nuevo `agent`): el listing queda a su nombre.
            nuevo_agent_id = nuevo_agency_id = None
            if es_agente:
                nuevo_agent_id = await conn.fetchval(
                    "SELECT id FROM agent WHERE usuario_id = $1 AND estado = 'activo' LIMIT 1",
                    current_user["id"],
                )
                if nuevo_agent_id:
                    nuevo_agency_id = await get_or_create_agency(conn, nuevo_agent_id)
            await conn.execute(
                """
                INSERT INTO listing (
                    id, slug, owner_id, agent_id, agency_id, estado, verificado,
                    geom, municipio, barrio, direccion_aprox, mostrar_exacto,
                    operacion, precio, moneda, administracion,
                    tipo_inmueble, area_m2, area_lote_m2, habitaciones, banos,
                    parqueaderos, estrato, antiguedad_anios,
                    amoblado, amenidades, mascotas, permite_airbnb,
                    titulo, descripcion,
                    nombre_contacto, telefono, email_contacto, horario_contacto,
                    declaraciones, destacado, tour_url, video_url, nombre_edificio,
                    matricula_inmobiliaria, cedula_catastral, caracteristicas,
                    published_at, created_at, updated_at
                ) VALUES (
                    $1, $2, $3, $39, $40,
                    $41::listing_estado,
                    $34,
                    ST_SetSRID(ST_MakePoint($4, $5), 4326), $6, $7, $8, FALSE,
                    $9, $10, 'COP', $11,
                    $12, $13, $14, $15, $16,
                    $17, $18, $19,
                    $20, $21, $22, $23,
                    $24, $25,
                    $26, $27, $28, $29,
                    $30::jsonb, $31, $32, $33, $35, $36, $37, $38::jsonb, NOW(), NOW(), NOW()
                )
                """,
                listing_id, slug, owner_id,
                lon, lat, municipio_nom, barrio_nom, direccion,
                operacion, precio_cop, administracion_cop,
                tipo_inmueble, area_m2, area_lote_m2, habitaciones, banos,
                parqueaderos, estrato,
                _antiguedad_anios(antiguedad, caracteristicas_obj.get("ano_construccion")),  # $19
                amoblado, amenidades_arr,
                _to_bool(mascotas), _to_bool(permite_airbnb),
                titulo, descripcion,
                nombre_contacto, telefono, email_contacto, horario_contacto,
                # $31 destacado: FALSE. "Featured" es una promoción deliberada
                # (pagada/admin), NO un efecto de publicar siendo agente.
                json.dumps(declaraciones_obj), False,
                _safe_embed_url(tour_url), _safe_embed_url(video_url),
                # $34 verificado: SIEMPRE FALSE al publicar. El sello «Verificada»
                # se gana con el due diligence (DD), nunca por ser agente/agencia.
                False,
                nombre_edificio,  # $35
                (matricula_inmobiliaria or "").strip() or None,  # $36
                (cedula_catastral or "").strip() or None,        # $37
                json.dumps(caracteristicas_obj) if caracteristicas_obj else None,  # $38
                nuevo_agent_id, nuevo_agency_id,  # $39, $40
                estado_inicial,  # $41
            )
            for i, url in enumerate(foto_urls):
                await conn.execute(
                    "INSERT INTO listing_media (listing_id, url, orden, es_portada) "
                    "VALUES ($1, $2, $3, $4)",
                    listing_id, url, i, i == 0,
                )
            if acceso_obj is not None:
                # Pool abierto, en la MISMA transacción: un inmueble que pidió realtor nunca
                # queda en borrador sin que nadie lo vea.
                await pool_abierto.guardar_acceso(conn, listing_id, acceso_obj)
                await conn.execute(
                    """
                    INSERT INTO intake (
                        id, owner_id, listing_id, estado, abierto, operacion, tipo_inmueble,
                        geom, municipio, barrio, zona_nivel, zona_codigo,
                        direccion_aprox, precio_esperado, area_m2, habitaciones,
                        banos, declaraciones
                    ) VALUES (
                        $1, $2, $3, 'en_pool', TRUE, $4, $5,
                        ST_SetSRID(ST_MakePoint($6, $7), 4326), $8, $9, 'barrio', $10,
                        $11, $12, $13, $14, $15, $16::jsonb
                    )
                    """,
                    str(uuid.uuid4()), owner_id, listing_id, operacion, tipo_inmueble,
                    lon, lat, municipio_nom, barrio_nom, zona_codigo,
                    direccion, precio_cop, area_m2, habitaciones, banos,
                    json.dumps(declaraciones_obj),
                )

    # "Directo con el dueño": persistir el flag (la columna default es FALSE).
    if directo:
        await pool.execute("UPDATE listing SET directo_dueno = TRUE WHERE id = $1", listing_id)

    ghl_client.spawn(ghl_client.sync_listing(listing_id))
    # Pide realtor → avisa a TODOS los realtors de la zona (el inmueble ya está en su pool).
    if acceso_obj is not None:
        ghl_client.spawn(pool_abierto.avisar_zona(pool, listing_id, zona_codigo))
    elif nuevo_agent_id is not None:
        # Agente auto-publica: NO va al pool (es suyo), pero igual necesita un
        # intake 'aceptado' a su nombre para colgar el checklist DD y poder GANAR
        # el sello «Verificada» (verificado ya no se regala por ser agente).
        try:
            intake_id = str(uuid.uuid4())
            zona_codigo = str(barrio_id) if barrio_id is not None else None
            async with pool.acquire() as conn:
                await conn.execute(
                    """
                    INSERT INTO intake (
                        id, owner_id, listing_id, agent_id, estado, operacion, tipo_inmueble,
                        geom, municipio, barrio, zona_nivel, zona_codigo,
                        direccion_aprox, precio_esperado, area_m2, habitaciones,
                        banos, declaraciones
                    ) VALUES (
                        $1, $2, $3, $4, 'aceptado', $5, $6,
                        ST_SetSRID(ST_MakePoint($7, $8), 4326), $9, $10, 'barrio', $11,
                        $12, $13, $14, $15, $16, $17::jsonb
                    )
                    """,
                    intake_id, owner_id, listing_id, nuevo_agent_id, operacion, tipo_inmueble,
                    lon, lat, municipio_nom, barrio_nom, zona_codigo,
                    direccion, precio_cop, area_m2, habitaciones, banos,
                    json.dumps(declaraciones_obj),
                )
            await generar_checklist(
                SimpleNamespace(id=intake_id, declaraciones=declaraciones_obj, operacion=operacion), pool
            )
        except Exception:
            # El listing ya está publicado; el checklist DD no puede tumbar el flujo.
            logger.exception("crear_listing: intake/DD de agente falló para listing %s", listing_id)

    # Aviso al equipo solo cuando el listing espera SU decisión: el del agente ya está publicado
    # y el del pool lo publica un agente; decirle "pendiente de revisión" era ruido y confundía.
    if estado_inicial == "en_revision":
        await _notify_admin_new_listing(
            listing_id=listing_id, tipo_inmueble=tipo_inmueble,
            tipo_operacion=operacion, precio_cop=precio_cop,
            nombre_contacto=nombre_contacto, email_contacto=email_contacto,
        )

    if es_agente:
        # El agente publica a su nombre → al mapa al instante (sin esperar el refresh horario).
        try:
            await insert_listing_into_cache(pool, listing_id)
        except Exception:
            logger.exception("crear_listing: insert_listing_into_cache falló para %s", listing_id)
        # map_id: mismo hash md5(url=id) que /listings → el front deep-linkea
        # /map?listing=<map_id> para volar al pin recién publicado.
        map_id = await pool.fetchval(
            "SELECT ('x'||substr(md5($1),1,8))::bit(32)::int", str(listing_id)
        )
        return {
            "id": listing_id,
            "map_id": map_id,
            "estado": "publicado",
            "verificado": True,
            "es_agente": es_agente,
            "directo": directo,
            "publicado": True,
            "mensaje": "Tu propiedad ya está en el mapa."
                       + ("" if es_agente else " Aparece como “Directo con el dueño”."),
        }
    _MSG = {
        "borrador": "Tu propiedad ya les llegó a los realtors de tu zona. Te van a llamar: sale en el mapa cuando elijas a uno.",
        "en_revision": "Tu propiedad está en revisión. La publicaremos en el mapa una vez verificada.",
    }
    mensaje = _MSG.get(estado_inicial, _MSG["en_revision"])
    if directo:
        mensaje = ("Tu propiedad está en revisión. Cuando la aprobemos sale en el mapa como "
                   "“Directo con el dueño”, con tu contacto.")
    return {
        "id": listing_id,
        "estado": estado_inicial,
        "verificado": False,
        "es_agente": False,
        "directo": directo,
        "publicado": False,
        "mensaje": mensaje,
    }


def _label_pool_abierto(d: dict) -> str:
    """En qué va un inmueble que pidió realtor, en palabras del propietario."""
    if d["realtor_nombre"]:
        # Quién es el realtor se ve en su propia fila (con enlace al perfil).
        return "En el mapa" if d.get("estado") == "publicado" else "Tu realtor lo está preparando"
    n = int(d["realtors_interesados"] or 0)
    if n:
        return f"{'1 realtor interesado' if n == 1 else f'{n} realtors interesados'} · dale permiso a uno"
    return "Esperando que te llame un realtor de tu zona"


# ── GET /mis-listings ──────────────────────────────────────────────────────────

@router.get("/mis-listings")
async def mis_listings(current_user: dict = Depends(get_current_user)):
    pool = get_pool()
    owner_id = await pool.fetchval(
        "SELECT id::text FROM owner WHERE usuario_id = $1", current_user["id"]
    )
    if not owner_id:
        return []
    rows = await pool.fetch(
        """
        SELECT l.id::text AS id,
               -- id numérico del mapa (hash md5 del url=id, igual que /listings) →
               -- el front enlaza /map?listing=<map_id> para abrir el drawer.
               ('x'||substr(md5(l.id::text),1,8))::bit(32)::int AS map_id,
               l.operacion AS tipo_operacion, l.tipo_inmueble,
               l.precio AS precio_cop, l.area_m2, l.habitaciones, l.estado,
               l.verificado, l.destacado, l.created_at, l.descripcion,
               l.direccion_aprox AS direccion, l.barrio, l.municipio,
               ST_Y(l.geom) AS lat, ST_X(l.geom) AS lon,
               COALESCE(
                   (SELECT array_agg(m.url ORDER BY m.orden) FROM listing_media m
                    WHERE m.listing_id = l.id AND m.url NOT LIKE 'https://placeholder.s3.amazonaws.com/%'), '{}'
               ) AS fotos,
               (SELECT i.estado::text FROM intake i WHERE i.listing_id = l.id
                ORDER BY i.created_at DESC LIMIT 1) AS verificacion_estado,
               EXISTS (SELECT 1 FROM intake i WHERE i.listing_id = l.id AND i.abierto) AS pool_abierto,
               (SELECT COUNT(*) FROM listing_representante_abierto r
                 WHERE r.listing_id = l.id AND r.estado = 'contactando') AS realtors_interesados,
               (SELECT a.nombre FROM agent a WHERE a.id = l.agent_id) AS realtor_nombre,
               -- El realtor que lleva el inmueble: el dueño lo ve y abre su perfil.
               (SELECT json_build_object('id', a.id::text, 'slug', a.slug, 'nombre', a.nombre,
                                         'foto_url', a.foto_url, 'telefono', a.telefono)::text
                  FROM agent a WHERE a.id = l.agent_id) AS realtor,
               (SELECT m.motivo FROM listing_moderacion m WHERE m.listing_id = l.id
                  AND m.accion = 'rechazado' ORDER BY m.created_at DESC LIMIT 1) AS motivo_rechazo,
               l.motivo_cierre,
               -- Métricas de desempeño del listing (dashboard owner). Clave de join:
               -- l.id::text / l.slug (igual que mapa, favoritos y visitas).
               (SELECT COUNT(*) FROM public.user_events e
                 WHERE e.event_type = 'listing_view'
                   AND e.entity_id IN (l.id::text, l.slug)) AS vistas_total,
               (SELECT COUNT(*) FROM public.user_events e
                 WHERE e.event_type = 'listing_view'
                   AND e.entity_id IN (l.id::text, l.slug)
                   AND e.created_at > NOW() - INTERVAL '30 days') AS vistas_30d,
               -- Guardados: raw.favoritos_listings (public.favoritos es de barrios).
               (SELECT COUNT(*) FROM raw.favoritos_listings f
                 WHERE f.url IN (l.id::text, l.slug)) AS favoritos,
               (SELECT COUNT(*) FROM visita_solicitud v
                 WHERE v.listing_url IN (l.id::text, l.slug)) AS visitas_total,
               (SELECT COUNT(*) FROM visita_solicitud v
                 WHERE v.listing_url IN (l.id::text, l.slug)
                   AND v.estado = 'pendiente') AS visitas_pendientes
        FROM listing l
        WHERE l.owner_id = $1
        ORDER BY l.created_at DESC
        """,
        owner_id,
    )
    # SLA visible: el owner ve en qué va la verificación de su publicación
    _SLA_LABEL = {
        "nuevo": "En cola de asignación",
        "asignado": "Un agente de tu zona la está revisando",
        "en_pool": "Buscando agente disponible",
        "en_verificacion": "Agente verificando documentos",
        "aceptado": "Agente verificando documentos",
        "descartado": "Verificación descartada",
    }
    out = []
    for r in rows:
        d = dict(r)
        d["realtor"] = json.loads(d["realtor"]) if d.get("realtor") else None
        est = d.get("estado")
        if est == "cerrado":
            d["verificacion_label"] = "Publicación cerrada"
        elif est == "rechazado":
            d["verificacion_label"] = "No aprobada"
        elif est == "pausado":
            d["verificacion_label"] = "Pausada"
        else:
            d["verificacion_label"] = (
                _label_pool_abierto(d) if d.get("pool_abierto")
                else "Verificada" if d.get("verificado")
                else _SLA_LABEL.get(d.get("verificacion_estado") or "", "En proceso de verificación (máx. 72 h)")
            )
        # Acciones que el dueño puede ejecutar según el estado (la UI las muestra).
        d["acciones"] = {
            "publicado": ["pausar", "bajar", "editar"],
            "pausado": ["reanudar", "bajar", "editar"],
            "en_revision": ["bajar", "editar"],
        }.get(est, [])
        out.append(d)
    return out


async def _owner_de_listing(pool, listing_id: str, user_id: int) -> None:
    """Verifica que el listing pertenezca al owner del usuario, o 404/403."""
    row = await pool.fetchrow(
        "SELECT o.usuario_id FROM listing l JOIN owner o ON o.id = l.owner_id "
        "WHERE l.id = $1", listing_id,
    )
    if not row:
        raise HTTPException(404, "Listing no encontrado")
    if row["usuario_id"] != user_id:
        raise HTTPException(403, "No autorizado")


PRECIO_MIN_COP = 100_000            # mismo mínimo que el front
PRECIO_MAX_COP = 100_000_000_000    # tope razonable (100 mil millones COP)
MAX_FOTOS = 20                      # mismo tope que la UI
MAX_ACTIVOS_OWNER = 10              # publicaciones vivas por propietario (anti-spam)
LAT_MIN, LAT_MAX, LON_MIN, LON_MAX = 5.9, 6.5, -75.8, -75.2   # Valle de Aburrá
RADIO_BARRIO_M = 2500               # el pin debe caer cerca del barrio elegido


def _norm_matricula(m: Optional[str]) -> str:
    return "".join(ch for ch in (m or "") if ch.isalnum()).upper()


# ── PATCH /{listing_id} ────────────────────────────────────────────────────────



@router.patch("/{listing_id}")
async def actualizar_listing(
    listing_id: str,
    precio_cop:   Optional[float] = Form(None),
    descripcion:  Optional[str]   = Form(None),
    estado:       Optional[str]   = Form(None),
    current_user: dict = Depends(get_current_user),
):
    pool = get_pool()
    await _owner_de_listing(pool, listing_id, current_user["id"])
    actual = await pool.fetchrow(
        "SELECT estado::text AS estado, verificado, agent_id, precio, "
        "COALESCE(titulo, 'Un inmueble') AS titulo FROM listing WHERE id = $1", listing_id,
    )

    if precio_cop is not None and not (PRECIO_MIN_COP <= precio_cop <= PRECIO_MAX_COP):
        raise HTTPException(422, "Precio inválido")
    if estado is not None and estado not in ("publicado", "pausado"):
        raise HTTPException(422, "Estado no permitido")

    # Un listing publicado que cambia precio/descripción vuelve a moderación.
    remoderar = actual["estado"] == "publicado" and (precio_cop is not None or descripcion is not None)

    updates: list[str] = []
    params: list = []
    idx = 1

    if precio_cop is not None:
        updates.append(f"precio = ${idx}"); params.append(precio_cop); idx += 1
    if descripcion is not None:
        updates.append(f"descripcion = ${idx}"); params.append(descripcion); idx += 1
    if remoderar:
        updates.append("estado = 'en_revision'::listing_estado")
        updates.append("verificado = FALSE")
    elif estado is not None:
        # Solo publicado<->pausado; nunca desde en_revision/rechazado/cerrado/borrador.
        # Reanudar exige listing aprobado: verificado por el equipo, o con el realtor
        # que el propietario eligió en el pool (el dueño no se auto-aprueba).
        if estado not in TRANSICIONES_VALIDAS.get(actual["estado"], frozenset()):
            raise HTTPException(409, f"Transición no permitida: {actual['estado']} → {estado}")
        if estado == "publicado" and not (actual["verificado"] or actual.get("agent_id")):
            raise HTTPException(409, "Tu inmueble se publica cuando elijas a un realtor o el equipo lo apruebe")
        updates.append(f"estado = ${idx}::listing_estado"); params.append(estado); idx += 1

    if not updates:
        raise HTTPException(400, "Nada que actualizar")

    updates.append("updated_at = NOW()")
    params.append(listing_id)
    await pool.execute(
        f"UPDATE listing SET {', '.join(updates)} WHERE id = ${idx}",
        *params,
    )
    # El mapa refleja el cambio al instante (antes seguía mostrando pausados/re-moderados
    # hasta el refresh horario). Best-effort.
    try:
        if remoderar or estado == "pausado":
            await remove_listing_from_cache(pool, listing_id)
        elif estado == "publicado":
            await insert_listing_into_cache(pool, listing_id)
    except Exception:
        logger.exception("actualizar_listing: cache falló para %s", listing_id)
    ghl_client.spawn(ghl_client.sync_listing(listing_id))
    try:
        await _campanita_cambio_listing(pool, listing_id, dict(actual), precio_cop,
                                        estado if not remoderar else None)
    except Exception:
        logger.exception("actualizar_listing: campanita falló para %s", listing_id)
    return {"ok": True}


async def _campanita_cambio_listing(pool, listing_id: str, actual, precio_nuevo, estado_nuevo) -> None:
    """Campanita: el propietario pausó → avisa a su realtor; bajó el precio → avisa a
    quienes lo tienen en favoritos. Best-effort (notificar nunca lanza)."""
    from api.services import notificaciones_service as notif
    if estado_nuevo == "pausado" and actual["estado"] != "pausado" and actual.get("agent_id"):
        await notif.notificar_agente(
            pool, actual["agent_id"], "listing_pausado",
            f"El propietario pausó «{actual.get('titulo') or 'tu inmueble'}»",
            "Ya no sale en el mapa. Llámalo para saber qué pasó.", notif.URL_MIS_LISTINGS,
            f"listing_pausado:{listing_id}:{date.today().isoformat()}",
        )
    antes = float(actual.get("precio") or 0)
    if precio_nuevo is not None and antes > 0 and float(precio_nuevo) < antes:
        try:
            favs = await pool.fetch(
                "SELECT usuario_id FROM raw.favoritos_listings WHERE url = $1", str(listing_id))
        except Exception:
            logger.exception("campanita: favoritos de %s", listing_id)
            return
        pct = round((antes - float(precio_nuevo)) / antes * 100)
        for f in favs:
            await notif.notificar(
                pool, f["usuario_id"], "favorito_baja", f"Bajó de precio: {actual.get('titulo') or 'tu favorito'}",
                f"Ahora cuesta ${float(precio_nuevo):,.0f} ({pct}% menos).".replace(",", "."),
                f"/map?listing={_map_id(listing_id)}", f"favorito_baja:{listing_id}:{int(float(precio_nuevo))}",
            )


def _map_id(url: str) -> int:
    """Id numérico del mapa: ('x'||substr(md5(url),1,8))::bit(32)::int en SQL."""
    import hashlib
    v = int(hashlib.md5(str(url).encode()).hexdigest()[:8], 16)
    return v - (1 << 32) if v >= (1 << 31) else v


# ── DELETE /{listing_id} ───────────────────────────────────────────────────────

@router.delete("/{listing_id}", status_code=204)
async def desactivar_listing(
    listing_id: str,
    motivo: Optional[str] = Query(None, pattern="^(vendida|bajada)$"),
    current_user: dict = Depends(get_current_user),
):
    """Da de baja la publicación. `motivo` = respuesta a "¿vendiste o la bajaste?"."""
    pool = get_pool()
    await _owner_de_listing(pool, listing_id, current_user["id"])
    await pool.execute(
        "UPDATE listing SET estado = 'cerrado', motivo_cierre = COALESCE($2, motivo_cierre), "
        "updated_at = NOW() WHERE id = $1",
        listing_id, motivo,
    )
    # Cierre propaga: el lead del realtor deja de estar vivo y el mapa lo retira ya.
    await pool.execute(
        "UPDATE intake SET estado = 'descartado', updated_at = NOW() "
        "WHERE listing_id = $1 AND estado IN ('nuevo','asignado','en_pool','en_verificacion')",
        listing_id,
    )
    try:
        await remove_listing_from_cache(pool, listing_id)
    except Exception:
        logger.exception("desactivar_listing: cache falló para %s", listing_id)
    ghl_client.spawn(ghl_client.sync_listing(listing_id))
# ── Email ──────────────────────────────────────────────────────────────────────

async def _notify_admin_new_listing(
    listing_id: int,
    tipo_inmueble: str,
    tipo_operacion: str,
    precio_cop: float,
    nombre_contacto: Optional[str],
    email_contacto: Optional[str],
) -> None:
    precio_fmt = f"${precio_cop:,.0f} COP"
    html = _wrap(f"""
      <h3 style="color:#1D9E75">Nueva propiedad pendiente de revisión</h3>
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:6px;color:#62736d;width:140px">ID</td><td style="padding:6px;font-weight:600">#{listing_id}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Tipo</td><td style="padding:6px">{esc(tipo_inmueble)} · {esc(tipo_operacion)}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Precio</td><td style="padding:6px">{precio_fmt}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Contacto</td><td style="padding:6px">{esc(nombre_contacto) or '—'}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Email</td><td style="padding:6px">{esc(email_contacto) or '—'}</td></tr>
      </table>
      <p style="margin-top:16px;font-size:13px;color:#62736d">
        Este listing está en estado <strong>pendiente</strong> hasta que lo apruebes.
      </p>
    """)
    await send_email(
        ADMIN_EMAIL,
        f"Nueva propiedad pendiente de revisión — #{listing_id}",
        html,
    )


# ── GET /agentes-para-contactar ────────────────────────────────────────────────

@router.get("/agentes-para-contactar")
async def agentes_para_contactar(current_user: dict = Depends(get_current_user)):
    """Verified active agents, for logged-in users. No email/telefono: the UI only
    uses WhatsApp and the contact request goes through POST /solicitudes."""
    pool = get_pool()
    rows = await pool.fetch(
        """
        SELECT id, nombre_completo, foto_perfil, whatsapp,
               zonas_opera
        FROM public.agentes
        WHERE estado = 'aprobado'
        ORDER BY nombre_completo
        """
    )
    return [dict(r) for r in rows]


# ── POST /solicitudes ──────────────────────────────────────────────────────────

@router.post("/solicitudes", status_code=201)
async def crear_solicitud(
    listing_id: int             = Form(...),
    agente_id:  int             = Form(...),
    mensaje:    Optional[str]   = Form(None),
    current_user: dict = Depends(get_current_user),
):
    pool = get_pool()
    listing = await pool.fetchrow(
        """SELECT id, tipo_inmueble, tipo_operacion, precio_cop
           FROM public.listings_propios
           WHERE id = $1 AND user_id = $2""",
        listing_id, current_user["id"],
    )
    if not listing:
        raise HTTPException(404, "Listing no encontrado o no es tuyo")

    agente = await pool.fetchrow(
        """SELECT id, nombre_completo, email, whatsapp
           FROM public.agentes WHERE id = $1 AND estado = 'aprobado'""",
        agente_id,
    )
    if not agente:
        raise HTTPException(404, "Agente no encontrado")

    try:
        sol = await pool.fetchrow(
            """INSERT INTO public.agente_solicitudes (listing_id, agente_id, user_id, mensaje)
               VALUES ($1, $2, $3, $4) RETURNING id""",
            listing_id, agente_id, current_user["id"], mensaje,
        )
    except Exception:
        raise HTTPException(409, "Ya enviaste una solicitud a este agente para esta propiedad")

    await _notify_agente_nueva_solicitud(sol["id"], dict(agente), dict(listing), current_user)
    return {"id": sol["id"], "ok": True}


# ── GET /solicitudes/pendientes ────────────────────────────────────────────────

@router.get("/solicitudes/pendientes")
async def solicitudes_pendientes(current_user: dict = Depends(get_current_user)):
    """Verified agent sees their pending solicitudes."""
    pool = get_pool()
    agente_id = await _get_agente_id(pool, current_user["id"])
    if not agente_id:
        raise HTTPException(403, "Solo agentes verificados pueden ver solicitudes")

    rows = await pool.fetch(
        """
        SELECT
            s.id, s.estado, s.mensaje, s.created_at,
            l.id AS listing_id, l.tipo_operacion, l.tipo_inmueble,
            l.precio_cop, l.area_m2, l.habitaciones, l.barrio_id, l.direccion, l.fotos,
            u.nombre AS propietario_nombre, u.apellido AS propietario_apellido,
            u.email AS propietario_email
        FROM public.agente_solicitudes s
        JOIN public.listings_propios l ON l.id = s.listing_id
        JOIN public.usuarios u ON u.id = s.user_id
        WHERE s.agente_id = $1
        ORDER BY s.created_at DESC
        """,
        agente_id,
    )
    return [dict(r) for r in rows]


# ── PATCH /solicitudes/{sol_id} ────────────────────────────────────────────────

@router.patch("/solicitudes/{sol_id}")
async def actualizar_solicitud(
    sol_id: int,
    accion: str = Form(...),   # 'aceptar' | 'rechazar'
    current_user: dict = Depends(get_current_user),
):
    pool = get_pool()
    agente_id = await _get_agente_id(pool, current_user["id"])
    if not agente_id:
        raise HTTPException(403, "Solo agentes verificados")

    sol = await pool.fetchrow(
        """
        SELECT s.id, s.listing_id, s.user_id, s.estado,
               u.email AS propietario_email, u.nombre AS propietario_nombre
        FROM public.agente_solicitudes s
        JOIN public.usuarios u ON u.id = s.user_id
        WHERE s.id = $1 AND s.agente_id = $2
        """,
        sol_id, agente_id,
    )
    if not sol:
        raise HTTPException(404, "Solicitud no encontrada")
    if sol["estado"] != "pendiente":
        raise HTTPException(400, "Solicitud ya procesada")

    if accion == "aceptar":
        nuevo_estado = "aceptada"
        await pool.execute(
            """UPDATE public.listings_propios
               SET agente_id = $1, estado = 'activo', destacado = true, updated_at = NOW()
               WHERE id = $2""",
            agente_id, sol["listing_id"],
        )
        await pool.execute(
            """UPDATE public.agente_solicitudes
               SET estado = 'rechazada', updated_at = NOW()
               WHERE listing_id = $1 AND id != $2 AND estado = 'pendiente'""",
            sol["listing_id"], sol_id,
        )
    elif accion == "rechazar":
        nuevo_estado = "rechazada"
    else:
        raise HTTPException(400, "Accion debe ser 'aceptar' o 'rechazar'")

    await pool.execute(
        "UPDATE public.agente_solicitudes SET estado = $1, updated_at = NOW() WHERE id = $2",
        nuevo_estado, sol_id,
    )

    agente_info = await pool.fetchrow(
        "SELECT nombre_completo FROM public.agentes WHERE id = $1", agente_id
    )
    await _notify_propietario_respuesta(
        accion=accion,
        propietario_email=sol["propietario_email"],
        propietario_nombre=sol["propietario_nombre"],
        agente_nombre=agente_info["nombre_completo"],
        listing_id=sol["listing_id"],
    )
    return {"ok": True, "estado": nuevo_estado}


# ── Solicitud email helpers ─────────────────────────────────────────────────────

async def _notify_agente_nueva_solicitud(
    sol_id: int,
    agente: dict,
    listing: dict,
    propietario: dict,
) -> None:
    agente_email = agente.get("email") or ""
    if not agente_email:
        return
    precio_fmt = f"${listing['precio_cop']:,.0f} COP"
    html = _wrap(f"""
      <h3 style="color:#1D9E75">Nueva solicitud de gestión — #{sol_id}</h3>
      <p style="font-size:14px;color:#1A1208">
        Hola <strong>{esc(agente.get('nombre',''))}</strong>, un propietario quiere que gestiones su propiedad.
      </p>
      <table style="width:100%;border-collapse:collapse;margin:12px 0">
        <tr><td style="padding:6px;color:#62736d;width:150px">Tipo</td><td style="padding:6px">{esc(listing['tipo_inmueble'])} · {esc(listing['tipo_operacion'])}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Precio</td><td style="padding:6px">{precio_fmt}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Propietario</td><td style="padding:6px">{esc(propietario.get('nombre',''))} {esc(propietario.get('apellido',''))}</td></tr>
        <tr><td style="padding:6px;color:#62736d">Email contacto</td><td style="padding:6px">{esc(propietario.get('email','—'))}</td></tr>
      </table>
      <a href="{_APP_URL}/solicitudes"
         style="display:inline-block;background:#1D9E75;color:#fff;padding:10px 20px;border-radius:6px;font-weight:700;text-decoration:none;font-size:13px">
        Ver solicitudes →
      </a>
    """)
    await send_email(agente_email, f"Nueva solicitud de gestión — #{sol_id}", html)


async def _notify_propietario_respuesta(
    accion: str,
    propietario_email: str,
    propietario_nombre: str,
    agente_nombre: str,
    listing_id: int,
) -> None:
    if not propietario_email:
        return
    if accion == "aceptar":
        titulo = "¡Tu propiedad ya está activa!"
        detalle = f"""
          <p style="font-size:14px;color:#1A1208;margin-bottom:12px">
            El agente <strong>{esc(agente_nombre)}</strong> aceptó gestionar tu propiedad.
            Tu listing está ahora <strong>activo</strong> en el MLS de Medellín Social.
          </p>
          <a href="{_APP_URL}/mis-listings"
             style="display:inline-block;background:#1D9E75;color:#fff;padding:10px 20px;border-radius:6px;font-weight:700;text-decoration:none;font-size:13px">
            Ver mi propiedad →
          </a>
        """
    else:
        titulo = "Actualización sobre tu solicitud"
        detalle = f"""
          <p style="font-size:14px;color:#1A1208">
            El agente <strong>{esc(agente_nombre)}</strong> no pudo aceptar tu solicitud en este momento.
            Puedes conectar con otro agente desde tu panel.
          </p>
          <a href="{_APP_URL}/conectar-agente?listing_id={listing_id}"
             style="display:inline-block;background:#1D9E75;color:#fff;padding:10px 20px;border-radius:6px;font-weight:700;text-decoration:none;font-size:13px">
            Ver otros agentes →
          </a>
        """
    html = _wrap(f"""
      <h3 style="color:#1D9E75">{titulo}</h3>
      <p style="font-size:14px;color:#1A1208;margin-bottom:8px">Hola <strong>{esc(propietario_nombre)}</strong>,</p>
      {detalle}
    """)
    await send_email(propietario_email, titulo, html)
