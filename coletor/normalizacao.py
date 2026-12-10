"""Limpeza de títulos e URLs extraídos das páginas."""

import re
import unicodedata
from urllib.parse import urljoin, urlsplit, urlunsplit

_INVISIVEIS = re.compile("[​‌‍⁠﻿­]")


def limpar_titulo(texto: str | None) -> str | None:
    """Remove caracteres invisíveis e espaços repetidos; retorna None se nada restar."""
    if texto is None:
        return None
    texto = _INVISIVEIS.sub("", unicodedata.normalize("NFC", texto))
    texto = " ".join(texto.split())  # inclui quebras de linha, tabulações e espaço não separável
    return texto or None


def normalizar_url(href: str | None, base: str) -> str | None:
    """Resolve `href` em relação a `base` e descarta o fragmento.

    Retorna None para links vazios ou que não sejam http(s), como mailto: e javascript:.
    """
    if not href or not href.strip():
        return None
    partes = urlsplit(urljoin(base, href.strip()))
    if partes.scheme not in ("http", "https") or not partes.netloc:
        return None
    return urlunsplit((partes.scheme, partes.netloc.lower(), partes.path or "/", partes.query, ""))
