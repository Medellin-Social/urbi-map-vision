#!/usr/bin/env python3
"""Chequeo liviano de secretos para el pre-commit (sin dependencias).

Complementa a gitleaks (CI, job `secretos`): si gitleaks no está instalado en la
máquina, el hook corre esto sobre lo que está en stage. Atrapa el caso que ya nos
pasó — una URL de Postgres con la contraseña real en un archivo trackeado — y los
formatos de llave más comunes.

Uso:
    python3 scripts/check_secrets.py            # archivos en stage (git diff --cached)
    python3 scripts/check_secrets.py --all      # todos los archivos trackeados
Sale con 1 si encuentra algo. Nunca imprime el secreto completo.
"""
from __future__ import annotations

import re
import subprocess
import sys

PATRONES = {
    "postgres-uri-con-password": re.compile(
        r"postgres(?:ql)?(?:\+\w+)?://[^:@/\s\"'`]+:([^@/\s\"'`]{4,})@[^\s\"'`]+"
    ),
    "aws-access-key": re.compile(r"\b(AKIA[0-9A-Z]{16})\b"),
    "google-api-key": re.compile(r"\b(AIza[0-9A-Za-z_-]{35})\b"),
    "github-token": re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})\b"),
    "openai-anthropic-key": re.compile(r"\b(sk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,})\b"),
    "stripe-live-key": re.compile(r"\b([sr]k_live_[A-Za-z0-9]{20,})\b"),
    "slack-token": re.compile(r"\b(xox[abposr]-[A-Za-z0-9-]{10,})\b"),
    "private-key": re.compile(r"(-----BEGIN [A-Z ]*PRIVATE KEY-----)"),
    # Llave en código: KEY = "valor-largo"
    "api-key-en-codigo": re.compile(
        r"(?i)(?:api_?key|secret|token|passw(?:or)?d)\w*[\"']?\s*[:=]\s*[\"']([A-Za-z0-9_./+=-]{20,})[\"']"
    ),
    # Llave en archivo .env / .example: KEY=valor (también comentada)
    "api-key-en-env": re.compile(
        r"^\s*#?\s*[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD)[A-Z0-9_]*\s*=\s*[\"']?([A-Za-z0-9_./+=-]{16,})[\"']?\s*$"
    ),
}

# Valores que son placeholders, referencias, fixtures o la DB efímera de CI.
PERMITIDO = re.compile(
    r"\$\{|\{\{|^\{|^<|^\$|PASSWORD|password|^pass$|changeme|cambia|example|ejemplo|placeholder|"
    r"pon_tu|genera|your_|xxx|\*\*\*|^ci$|^test$|unit-test|pytest|demo|dummy|fake|mock",
    re.IGNORECASE,
)
USUARIO_PLACEHOLDER = re.compile(r"://(user|usuario|username)(:|@)", re.IGNORECASE)
ARCHIVOS_IGNORADOS = re.compile(r"(^|/)(\.gitleaks\.toml|package-lock\.json)$|(^|/)node_modules/")


def archivos(todos: bool) -> list[str]:
    cmd = ["git", "ls-files"] if todos else ["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR"]
    return [f for f in subprocess.run(cmd, capture_output=True, text=True, check=True).stdout.splitlines() if f]


def contenido(path: str, todos: bool) -> str:
    if todos:
        try:
            with open(path, encoding="utf-8", errors="ignore") as fh:
                return fh.read()
        except (IsADirectoryError, FileNotFoundError):
            return ""
    r = subprocess.run(["git", "show", f":{path}"], capture_output=True)
    return r.stdout.decode("utf-8", errors="ignore")


def main() -> int:
    todos = "--all" in sys.argv
    hallazgos = []
    for path in archivos(todos):
        if ARCHIVOS_IGNORADOS.search(path):
            continue
        texto = contenido(path, todos)
        if "\0" in texto[:4096]:  # binario
            continue
        for n, linea in enumerate(texto.splitlines(), 1):
            if "check-secrets: ignore" in linea:
                continue
            for regla, rx in PATRONES.items():
                for m in rx.finditer(linea):
                    valor = m.group(1)
                    if PERMITIDO.search(valor) or USUARIO_PLACEHOLDER.search(m.group(0)):
                        continue
                    # Nombres tipo "medellin_auth_token" (claves de localStorage, etc.):
                    # una llave real casi siempre mezcla letras y dígitos.
                    if regla.startswith("api-key") and not (re.search(r"\d", valor) and re.search(r"[A-Za-z]", valor)):
                        continue
                    hallazgos.append((path, n, regla, valor[:3] + "…"))
    for path, n, regla, muestra in hallazgos:
        print(f"  {path}:{n}  [{regla}]  {muestra}")
    if hallazgos:
        print(
            f"\n✋ {len(hallazgos)} posible(s) secreto(s). Saca el valor a una variable de entorno "
            "(Railway / .env, que está en .gitignore).\n"
            "   Si es un falso positivo, agrega `check-secrets: ignore` en esa línea."
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
