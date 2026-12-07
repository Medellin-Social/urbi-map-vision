"""Embajador — assurance / qualification (representación del doc Ambassador Management
& Assurance, DISCUSSION DRAFT nov-2026).

Representa el modelo del doc (roles, APQ, ratings, scoring ponderado, requisitos
obligatorios, bandas de clearance, lifecycle) para poder mostrarlo y poblarlo —
PERO NO lo enforza: para test el embajador se activa automáticamente y el clearance
se otorga solo ('cleared'). Los números del doc son provisionales ("validate during
pilot"), así que viven como config acá + en JSONB, no cableados a ningún gate.

`calcular_score` es función de DISPLAY (muestra el número), no una compuerta.
"""
import json
import logging
from typing import Optional

from api.db import get_pool

logger = logging.getLogger(__name__)

# ── Roles (doc p4) ───────────────────────────────────────────────────────────
ROLES = ("brand", "community", "event", "business", "lead")
ROL_LABEL = {
    "brand": "Marca (promoción/referidos)",
    "community": "Comunidad (engagement/relaciones)",
    "event": "Eventos (hosting/coordinación)",
    "business": "Negocios (alianzas/comercial)",
    "lead": "Líder (coordinación/supervisión)",
}

# ── APQ secciones (doc p4) — cuestionario de prequalificación ────────────────
APQ_SECCIONES = [
    ("APQ-100", "Información general, identidad y elegibilidad"),
    ("APQ-200", "Experiencia profesional y comunitaria"),
    ("APQ-300", "Comunicación y habilidades interpersonales"),
    ("APQ-400", "Engagement comunitario y motivación"),
    ("APQ-500", "Ética, conducta profesional y conflictos de interés"),
    ("APQ-600", "Seguridad y gestión de riesgo"),
    ("APQ-700", "Confiabilidad, disponibilidad y compromiso"),
    ("APQ-800", "Competencias por rol, liderazgo y credenciales"),
    ("APQ-900", "Declaraciones y acuerdos obligatorios"),
]

# ── Matriz de scoring ponderado (doc p5) — pesos % por categoría y rol ────────
CATEGORIAS = ("relevant_experience", "communication", "community_engagement",
              "ethics", "safety", "reliability")
CATEGORIA_LABEL = {
    "relevant_experience": "Experiencia relevante",
    "communication": "Comunicación",
    "community_engagement": "Engagement comunitario",
    "ethics": "Ética y conducta",
    "safety": "Seguridad y riesgo",
    "reliability": "Confiabilidad y compromiso",
}
# peso por rol (cada columna suma 100). Provisional — del doc p5.
SCORING_WEIGHTS = {
    "brand":     {"relevant_experience": 15, "communication": 25, "community_engagement": 20, "ethics": 20, "safety": 10, "reliability": 10},
    "community": {"relevant_experience": 15, "communication": 20, "community_engagement": 20, "ethics": 20, "safety": 15, "reliability": 10},
    "event":     {"relevant_experience": 20, "communication": 15, "community_engagement": 10, "ethics": 20, "safety": 25, "reliability": 10},
    "business":  {"relevant_experience": 20, "communication": 20, "community_engagement": 15, "ethics": 20, "safety": 10, "reliability": 15},
    "lead":      {"relevant_experience": 15, "communication": 15, "community_engagement": 10, "ethics": 20, "safety": 20, "reliability": 20},
}

# ── Requisitos obligatorios por rol (doc p7) — "*" = solo si asignado ────────
_REQ_TODOS = [
    "prequalification_questionnaire", "identity_verification", "agreement_code_of_conduct",
    "brand_platform_training", "privacy_confidentiality", "conflict_of_interest",
    "community_safety_orientation", "final_clearance_review",
]
MANDATORY_REQUIREMENTS = {
    "brand":     _REQ_TODOS,
    "community": _REQ_TODOS + ["professional_references", "emergency_response_orientation"],
    "event":     _REQ_TODOS + ["professional_references", "event_management_assessment", "emergency_response_orientation"],
    "business":  _REQ_TODOS + ["professional_references", "commercial_authority_assessment"],
    "lead":      _REQ_TODOS + ["professional_references", "event_management_assessment",
                               "emergency_response_orientation", "leadership_assessment"],
}
REQ_LABEL = {
    "prequalification_questionnaire": "Cuestionario de prequalificación (APQ)",
    "identity_verification": "Verificación de identidad",
    "agreement_code_of_conduct": "Acuerdo / código de conducta",
    "brand_platform_training": "Capacitación de marca / plataforma",
    "privacy_confidentiality": "Reconocimiento de privacidad / confidencialidad",
    "conflict_of_interest": "Declaración de conflicto de interés",
    "community_safety_orientation": "Orientación de seguridad comunitaria",
    "professional_references": "Referencias profesionales",
    "event_management_assessment": "Evaluación de gestión de eventos",
    "emergency_response_orientation": "Orientación de respuesta a emergencias",
    "commercial_authority_assessment": "Evaluación de autoridad comercial",
    "leadership_assessment": "Evaluación de liderazgo",
    "final_clearance_review": "Revisión final de clearance",
}
REQ_ESTADOS = ("not_submitted", "pending", "accepted", "rejected", "incomplete", "expired", "na")

# ── Bandas de clearance (doc p8) ─────────────────────────────────────────────
def banda(score: Optional[float]) -> dict:
    """Rating cualitativo + acción según el score (doc p8). score None = pendiente."""
    if score is None:
        return {"rating": "pending", "label": "Pendiente de evaluación", "action": "Completar APQ y evidencia"}
    s = float(score)
    if s >= 95: return {"rating": "highly_qualified", "label": "Altamente calificado", "action": "Proceder a clearance"}
    if s >= 85: return {"rating": "qualified", "label": "Calificado", "action": "Proceder a clearance"}
    if s >= 70: return {"rating": "conditionally_qualified", "label": "Condicionalmente calificado", "action": "Capacitación / reevaluación"}
    if s >= 60: return {"rating": "further_assessment", "label": "Requiere más evaluación", "action": "Cerrar brechas significativas"}
    return {"rating": "not_qualified", "label": "No calificado por ahora", "action": "Feedback y opciones de revisión"}


def calcular_score(role: str, ratings: dict) -> Optional[float]:
    """DISPLAY ONLY (doc p5): weighted points = (rating/5) × peso, sumado. ratings = {categoria: 0-5}.
    Devuelve None si no hay ratings (pendiente, no 0 — doc: 'unreviewed answers remain pending')."""
    pesos = SCORING_WEIGHTS.get(role)
    if not pesos or not ratings:
        return None
    aplicables = {k: v for k, v in ratings.items() if k in pesos and isinstance(v, (int, float))}
    if not aplicables:
        return None
    total = sum((float(aplicables[k]) / 5.0) * pesos[k] for k in aplicables)
    return round(total, 1)


def _requisitos_iniciales(roles: list) -> list:
    """Unión de requisitos de los roles, cada uno 'not_submitted' (doc p7)."""
    reqs = {}
    for r in roles:
        for key in MANDATORY_REQUIREMENTS.get(r, []):
            reqs.setdefault(key, {"requisito": key, "label": REQ_LABEL.get(key, key), "estado": "not_submitted"})
    return list(reqs.values())


async def crear_assessment(conn, embajador_id: int, roles: Optional[list] = None) -> None:
    """Crea el assessment del embajador representando el modelo del doc. Best-effort:
    el caller lo envuelve para que NO rompa el alta si falla.

    TEST: clearance auto-'cleared' + lifecycle 'active' (el embajador ya está activo).
    Score queda NULL (pendiente — no se recogió APQ en el alta). El enforcement real
    (gates del doc) se activa después."""
    roles = [r for r in (roles or ["community"]) if r in ROLES] or ["community"]
    payload = {
        "apq": {ref: {"label": lbl, "estado": "pending"} for ref, lbl in APQ_SECCIONES},
        "category_ratings": {},                       # 0-5 por categoría — vacío = pendiente
        "requirements": _requisitos_iniciales(roles),
        "authorized_activities": [],
        "nota": "auto-cleared para test; enforcement del doc de assurance pendiente",
    }
    await conn.execute(
        "INSERT INTO public.embajador_assessment "
        "(embajador_id, roles, assessment, qualification_score, mandatory_compliance_pct, "
        " clearance_status, lifecycle_stage) "
        "VALUES ($1, $2, $3::jsonb, NULL, 0, 'cleared', 'active') "
        "ON CONFLICT (embajador_id) DO NOTHING",
        embajador_id, roles, json.dumps(payload),
    )


def _row_to_panel(row) -> dict:
    a = row["assessment"]
    if isinstance(a, str):
        a = json.loads(a)
    roles = list(row["roles"] or [])
    score = float(row["qualification_score"]) if row["qualification_score"] is not None else None
    reqs = a.get("requirements", [])
    aplicables = [r for r in reqs if r.get("estado") != "na"]
    aceptados = [r for r in aplicables if r.get("estado") == "accepted"]
    return {
        "roles": roles,
        "roles_label": [ROL_LABEL.get(r, r) for r in roles],
        "qualification_score": score,
        "banda": banda(score),
        "clearance_status": row["clearance_status"],
        "lifecycle_stage": row["lifecycle_stage"],
        "mandatory": {
            "total": len(aplicables),
            "aceptados": len(aceptados),
            "pct": round(len(aceptados) / len(aplicables) * 100) if aplicables else 0,
            "lista": reqs,
        },
        "apq": a.get("apq", {}),
        "category_ratings": a.get("category_ratings", {}),
        "nota": a.get("nota"),
    }


async def panel_assessment(conn, embajador_id: int) -> Optional[dict]:
    row = await conn.fetchrow(
        "SELECT roles, assessment, qualification_score, clearance_status, lifecycle_stage "
        "FROM public.embajador_assessment WHERE embajador_id = $1", embajador_id)
    return _row_to_panel(row) if row else None


async def listar_assurance(pool=None) -> list:
    """Dashboard admin (doc p11): embajadores con su estado de assurance."""
    pool = pool or get_pool()
    rows = await pool.fetch(
        "SELECT e.id AS embajador_id, e.codigo, e.barrio_id, ue.nombre, ue.email, "
        "       a.roles, a.assessment, a.qualification_score, a.clearance_status, a.lifecycle_stage "
        "FROM public.embajadores e "
        "JOIN usuarios ue ON ue.id = e.usuario_id "
        "LEFT JOIN public.embajador_assessment a ON a.embajador_id = e.id "
        "ORDER BY e.created_at DESC")
    out = []
    for r in rows:
        base = {"embajador_id": r["embajador_id"], "codigo": r["codigo"], "barrio_id": r["barrio_id"],
                "nombre": r["nombre"], "email": r["email"]}
        if r["roles"] is None:
            base["assessment"] = None
        else:
            base["assessment"] = _row_to_panel(r)
        out.append(base)
    return out
