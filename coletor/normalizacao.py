"""Limpeza de textos, URLs, datas e valores extraídos das páginas e dos PDFs."""

import re
import unicodedata
from datetime import date
from decimal import Decimal
from urllib.parse import urljoin, urlsplit, urlunsplit

from bs4 import Tag

_INVISIVEIS = re.compile("[​‌‍⁠﻿­]")

# Ligaduras tipográficas e glifos que alguns PDFs (fonte Calibri) exportam no lugar de "ti" e "tí":
# "Cienơfico" é "Científico" e "administraƟvo" é "administrativo". Nenhum desses caracteres é
# usado em português, então a troca não altera texto legítimo.
_CARACTERES_TROCADOS = str.maketrans(
    {
        "ﬀ": "ff",
        "ﬁ": "fi",
        "ﬂ": "fl",
        "ﬃ": "ffi",
        "ﬄ": "ffl",
        "Ɵ": "ti",
        "ơ": "tí",
    }
)

_DATA = re.compile(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b")
_VALOR = re.compile(r"^\d{1,3}(?:\.\d{3})*,\d{2}$")


def corrigir_caracteres(texto: str) -> str:
    """Normaliza para NFC, remove invisíveis e desfaz ligaduras e glifos trocados."""
    return _INVISIVEIS.sub("", unicodedata.normalize("NFC", texto)).translate(_CARACTERES_TROCADOS)


def limpar_titulo(texto: str | None) -> str | None:
    """Reduz o texto a uma linha, sem espaços repetidos; retorna None se nada restar."""
    if texto is None:
        return None
    texto = " ".join(corrigir_caracteres(texto).split())  # inclui quebras de linha, tabulações e nbsp
    return texto or None


def limpar_texto(texto: str | None) -> str | None:
    """Como limpar_titulo, mas mantém as quebras de linha entre trechos não vazios."""
    if texto is None:
        return None
    linhas = (limpar_titulo(linha) for linha in texto.splitlines())
    return "\n".join(linha for linha in linhas if linha) or None


def marcar_linhas(elemento: Tag, blocos: tuple[str, ...]) -> None:
    """Altera `elemento` para que seu texto tenha uma linha por `<br>` e por elemento de `blocos`.

    As quebras de linha do código-fonte não aparecem na página e viram espaços.
    """
    for texto in elemento.find_all(string=True):
        if "\n" in texto or "\r" in texto:
            texto.replace_with(type(texto)(re.sub(r"[\r\n]+", " ", texto)))
    for quebra in elemento.find_all("br"):
        quebra.replace_with("\n")
    for bloco in elemento.find_all(blocos):
        bloco.append("\n")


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


def interpretar_data(texto: str | None) -> date | None:
    """Primeira data DD/MM/AAAA de `texto`, ou None se não houver uma data válida."""
    encontrada = _DATA.search(texto) if texto else None
    if not encontrada:
        return None
    dia, mes, ano = map(int, encontrada.groups())
    try:
        return date(ano, mes, dia)
    except ValueError:
        return None


def interpretar_valor(texto: str | None) -> Decimal | None:
    """Converte um valor no formato brasileiro ("3.000.000,00") em Decimal."""
    texto = texto.strip() if texto else ""
    if not _VALOR.match(texto):
        return None
    return Decimal(texto.replace(".", "").replace(",", "."))


def formatar_reais(valor: Decimal) -> str:
    """Formata no padrão brasileiro: Decimal("3000000") vira "R$ 3.000.000,00"."""
    return "R$ " + f"{valor:,.2f}".translate(str.maketrans(",.", ".,"))
