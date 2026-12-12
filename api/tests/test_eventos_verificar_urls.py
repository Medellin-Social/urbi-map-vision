"""Lógica pura del verificador de links de eventos (sin red ni DB)."""
from scraping.eventos.verificar_urls import EVENT_MARKERS, braked_domains, ce_slug, ce_verdict
from scraping.link_checker.classify import Fetch, classify
from scraping.link_checker.config import Markers


def test_ce_slug_solo_para_paginas_de_evento_de_ce():
    assert ce_slug("https://www.culturaetereamed.com/evento/obra-x-2027-01-01") == "obra-x-2027-01-01"
    assert ce_slug("https://culturaetereamed.com/evento/obra-x/") == "obra-x"
    assert ce_slug("https://www.comfama.com/agenda/evento/obra-x/") is None
    assert ce_slug("https://www.culturaetereamed.com/") is None


def test_ce_verdict():
    assert ce_verdict(404, None)[0] == "gone"
    assert ce_verdict(200, {"oculto": True})[0] == "gone"
    assert ce_verdict(200, {"oculto": False})[0] == "ok"
    assert ce_verdict(500, None)[0] == "unknown"
    assert ce_verdict(None, None)[0] == "unknown"


def test_clasificador_eventos():
    m = Markers(EVENT_MARKERS)
    url = "https://www.comfama.com/agenda/evento/biblioteca-x/"
    assert classify(url, Fetch(404, url, "<h1>No encontramos esta página</h1>"), m).result == "gone"
    assert classify(url, Fetch(200, url, "<h1>No encontramos esta página</h1>"), m).result == "gone"
    assert classify(url, Fetch(200, "https://www.comfama.com/agenda/", "x"), m).result == "gone"
    assert classify(url, Fetch(200, url, "<h1>Biblioteca X</h1>"), m).result == "ok"
    assert classify(url, Fetch(403, url, ""), m).result == "blocked"
    assert classify(url, Fetch(503, url, ""), m).result == "error"


def test_freno_masivo_por_dominio():
    mk = lambda dom, v, reason="marker: pagina no encontrada": {"domain": dom, "verdict": v, "reason": reason}
    res = [mk("a.com", "gone")] * 8 + [mk("a.com", "ok", "ok")] * 2 + [mk("b.com", "gone")] * 3
    assert braked_domains(res) == {"a.com"}          # 80% blando de 10 → frena
    assert braked_domains(res[-3:]) == set()          # 3 < mínimo → no frena
    # 404 explícitos masivos (atraso real) no frenan
    hard = [mk("c.com", "gone", "http 404")] * 9 + [mk("c.com", "gone", "oculto en Cultura Etérea")] * 3
    assert braked_domains(hard) == set()
