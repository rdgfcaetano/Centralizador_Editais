"""Coletor da página "Chamadas abertas" do CNPq (portal gov.br, Plone).

Estrutura observada em dezembro de 2026 (detalhes em documentação/COLETOR_SPRINT_3.md):
- cada chamada é um `article` dentro de `#results`, com o link em `h2.tileHeadline a`;
- a paginação usa `b_start:int` e o link "Próximo" tem a classe `proximo`;
- a listagem não mostra datas; a página de cada chamada informa "Publicado em" em
  `.documentPublished .value` (por exemplo, "07/10/2026 10h29").
"""

import logging
import re
from datetime import date

from bs4 import BeautifulSoup

from modelos import Publicacao, ResultadoColeta
from normalizacao import limpar_titulo, normalizar_url
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "cnpq"
# A ordenação padrão (relevância) repete e omite itens entre páginas; a alfabética é estável.
URL_LISTAGEM = "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas?sort_on=sortable_title"
MAX_PAGINAS = 20

_DATA = re.compile(r"(\d{2})/(\d{2})/(\d{4})")


def extrair_listagem(html: str, url_pagina: str) -> tuple[list[tuple[str, str]], str | None, list[str]]:
    """Retorna os pares (título, URL) da página, a URL da próxima página e avisos.

    Lança ErroColeta se o contêiner de resultados não existir, o que indica mudança na página.
    """
    sopa = BeautifulSoup(html, "html.parser")
    resultados = sopa.select_one("#results")
    if resultados is None:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: elemento #results não encontrado")

    itens, avisos = [], []
    for artigo in resultados.find_all("article"):
        link = artigo.select_one("h2.tileHeadline a")
        titulo = limpar_titulo(link.get_text()) if link else None
        url = normalizar_url(link.get("href"), url_pagina) if link else None
        if titulo and url:
            itens.append((titulo, url))
        else:
            avisos.append(f"item sem título ou link em {url_pagina}: {limpar_titulo(artigo.get_text())!r}")

    if not itens:
        avisos.append(f"nenhuma chamada encontrada em {url_pagina} (lista vazia ou estrutura alterada)")

    proximo = sopa.select_one("a.proximo")
    return itens, normalizar_url(proximo.get("href"), url_pagina) if proximo else None, avisos


def extrair_data_publicacao(html: str) -> date | None:
    """Data de "Publicado em" da página da chamada, ou None se não constar."""
    valor = BeautifulSoup(html, "html.parser").select_one(".documentPublished .value")
    encontrada = _DATA.search(valor.get_text()) if valor else None
    if not encontrada:
        return None
    dia, mes, ano = map(int, encontrada.groups())
    try:
        return date(ano, mes, dia)
    except ValueError:
        return None


def coletar(cliente: Cliente, detalhes: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(fonte=NOME, url_fonte=URL_LISTAGEM)
    vistas: set[str] = set()
    url: str | None = URL_LISTAGEM
    paginas: set[str] = set()

    while url and url not in paginas:
        if len(paginas) == MAX_PAGINAS:
            resultado.avisos.append(f"limite de {MAX_PAGINAS} páginas atingido; listagem interrompida")
            break
        paginas.add(url)
        log.info("Listagem: %s", url)
        try:
            itens, url, avisos = extrair_listagem(cliente.obter_html(url), url)
        except ErroColeta as erro:
            # Sem a primeira página não há coleta; nas seguintes, o que já foi obtido é mantido.
            resultado.erros.append(str(erro))
            resultado.falhou = not resultado.publicacoes
            return resultado

        resultado.avisos.extend(avisos)
        for titulo, url_item in itens:
            if url_item in vistas:
                resultado.avisos.append(f"chamada repetida na paginação: {url_item}")
                continue
            vistas.add(url_item)
            resultado.publicacoes.append(Publicacao(titulo=titulo, url_origem=url_item))

    if detalhes:
        for publicacao in resultado.publicacoes:
            log.info("Detalhes: %s", publicacao.url_origem)
            try:
                publicacao.data_publicacao = extrair_data_publicacao(cliente.obter_html(publicacao.url_origem))
            except ErroColeta as erro:
                resultado.erros.append(str(erro))
                continue
            if publicacao.data_publicacao is None:
                resultado.avisos.append(f"data de publicação não encontrada em {publicacao.url_origem}")

    return resultado
