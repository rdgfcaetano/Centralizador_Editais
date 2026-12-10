"""Extração de texto de PDFs digitais com PyMuPDF.

PDFs digitalizados (só imagem) não têm camada de texto. Eles não passam por OCR: são
reconhecidos pela pouca quantidade de texto e sinalizados para leitura manual.
"""

import bisect
import hashlib
import re
from dataclasses import dataclass

import pymupdf

from modelos import TextoLido
from normalizacao import corrigir_caracteres

# Uma página de edital tem milhares de caracteres; abaixo disso o PDF provavelmente é imagem.
MIN_CARACTERES_POR_PAGINA = 200


class ErroPdf(Exception):
    """PDF inválido, protegido ou sem texto extraível."""


@dataclass
class TextoPdf:
    """Texto do PDF em uma linha só, com o início de cada página para localizar trechos."""

    url: str
    texto: str
    inicios: list[int]
    referencia: TextoLido

    def pagina(self, posicao: int) -> int:
        """Número da página (a partir de 1) que contém `posicao` em `texto`."""
        return bisect.bisect_right(self.inicios, posicao)

    def origem(self, posicao: int) -> str:
        return f"{self.url}#page={self.pagina(posicao)}"

    def buscar(self, padrao: re.Pattern) -> list[re.Match]:
        return list(padrao.finditer(self.texto))


def extrair_texto_pdf(conteudo: bytes, url: str) -> TextoPdf:
    """Lê o texto de todas as páginas; lança ErroPdf se o arquivo não puder ser interpretado."""
    # O PyMuPDF tenta reparar arquivos danificados e chega a "abrir" HTML como PDF.
    if b"%PDF-" not in conteudo[:1024]:
        raise ErroPdf(f"PDF inválido em {url}: cabeçalho %PDF ausente")
    try:
        documento = pymupdf.open(stream=conteudo, filetype="pdf")
    except Exception as erro:  # PyMuPDF lança tipos diferentes para arquivos corrompidos
        raise ErroPdf(f"PDF inválido em {url}: {erro}") from erro

    with documento:
        if documento.needs_pass:
            raise ErroPdf(f"PDF protegido por senha em {url}")
        # Download interrompido: o PyMuPDF abre o arquivo, mas sem páginas.
        if documento.page_count == 0:
            raise ErroPdf(f"PDF inválido em {url}: nenhuma página legível (arquivo truncado ou corrompido)")
        paginas = [" ".join(corrigir_caracteres(pagina.get_text()).split()) for pagina in documento]
        reparado = documento.is_repaired

    texto, inicios = "", []
    for pagina in paginas:
        inicios.append(len(texto))
        texto += pagina + " "
    texto = texto.rstrip()

    referencia = TextoLido(url, hashlib.sha256(conteudo).hexdigest(), len(paginas), len(texto))
    if len(texto) < MIN_CARACTERES_POR_PAGINA * max(len(paginas), 1):
        # Pouco texto num arquivo que precisou ser reparado indica arquivo danificado, não imagem.
        if reparado:
            raise ErroPdf(
                f"PDF danificado em {url} ({len(texto)} caracteres em {len(paginas)} página(s) após reparo);"
                " arquivo truncado ou corrompido, baixe novamente"
            )
        raise ErroPdf(
            f"PDF sem texto suficiente em {url} ({len(texto)} caracteres em {len(paginas)} página(s));"
            " provavelmente digitalizado, requer leitura manual ou OCR"
        )
    return TextoPdf(url, texto, inicios, referencia)
