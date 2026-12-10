"""Coletor da página "Chamadas abertas" do CNPq (portal gov.br, Plone).

Estrutura observada em dezembro de 2026 (detalhes em documentação/COLETOR_SPRINT_3.md e
documentação/EXTRACAO_SPRINT_4.md):
- cada chamada é um `article` dentro de `#results`, com o link em `h2.tileHeadline a`;
- a paginação usa `b_start:int` e o link "Próximo" tem a classe `proximo`;
- a listagem não mostra datas; a página de cada chamada informa "Publicado em" em
  `.documentPublished .value` (por exemplo, "07/10/2026 10h29");
- o texto da chamada fica em `#parent-fieldname-text`: parágrafos de apresentação, uma lista
  de links para o PDF da chamada e anexos, e a linha "Inscrições: DD/MM/AAAA a DD/MM/AAAA";
- o PDF da chamada é digital e traz um cronograma com "Data limite para submissão das
  propostas" e, em "Recursos Financeiros", o valor global.
"""

import logging
import re
from datetime import date
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

import extracao
import validacao
from modelos import AUSENTE, CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import interpretar_data, limpar_texto, limpar_titulo, normalizar_url
from pdf import ErroPdf, TextoPdf, extrair_texto_pdf
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "cnpq"
# Chamadas e prorrogações saem em qualquer dia útil, e uma coleta faz cerca de 25 requisições.
INTERVALO_HORAS = 12
INSTITUICAO = "Conselho Nacional de Desenvolvimento Científico e Tecnológico (CNPq)"
# A ordenação padrão (relevância) repete e omite itens entre páginas; a alfabética é estável.
URL_LISTAGEM = "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas?sort_on=sortable_title"
MAX_PAGINAS = 20
CADASTRO = CadastroFonte(
    nome="Chamadas abertas",
    url="https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas",
    instituicao="Conselho Nacional de Desenvolvimento Científico e Tecnológico",
    sigla="CNPq",
    site_url="https://www.gov.br/cnpq/pt-br",
)

# Parágrafos que não fazem parte da apresentação da chamada.
_FIM_DA_DESCRICAO = re.compile(r"^(?:Inscri[çc][õo]es|Errata|Retifica)", re.IGNORECASE)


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
    return interpretar_data(valor.get_text()) if valor else None


def interpretar_pagina(edital: Edital, html: str) -> list[str]:
    """Preenche o edital com os dados da página da chamada e retorna os problemas de estrutura."""
    url = edital.url_origem
    sopa = BeautifulSoup(html, "html.parser")
    for quebra in sopa.find_all("br"):
        quebra.replace_with("\n")

    titulo = limpar_titulo(_texto(sopa.select_one("h1.documentFirstHeading")))
    if titulo:
        edital.titulo = Campo.encontrado(titulo, url)

    publicado = sopa.select_one(".documentPublished")
    data = interpretar_data(_texto(publicado.select_one(".value"))) if publicado else None
    if data:
        edital.data_publicacao = Campo.encontrado(
            data,
            url,
            limpar_titulo(publicado.get_text(" ")),
            "data da página no portal, que pode ser posterior ao lançamento da chamada",
        )

    corpo = sopa.select_one("#parent-fieldname-text")
    if corpo is None:
        return [f"estrutura inesperada em {url}: texto da chamada (#parent-fieldname-text) não encontrado"]

    descricao = _descricao(corpo)
    if descricao:
        edital.descricao = Campo.encontrado(descricao, url)
    edital.data_inicio_inscricoes, edital.data_fim_inscricoes = extracao.extrair_periodo_inscricoes(
        corpo.get_text(" "), url
    )
    edital.documentos = _documentos(corpo, url)
    return []


def interpretar_pdf(edital: Edital, pdf: TextoPdf) -> None:
    """Completa e confere o edital com o texto do PDF da chamada."""
    edital.pdf_lido = pdf.referencia
    edital.data_inicio_inscricoes = extracao.conciliar(
        edital.data_inicio_inscricoes,
        extracao.extrair_data_pdf(pdf, extracao.PDF_INICIO_INSCRICOES),
        "o início das inscrições",
    )
    fim_no_pdf = extracao.extrair_data_pdf(pdf, extracao.PDF_FIM_INSCRICOES)
    divergem = extracao.divergencia(edital.data_fim_inscricoes, fim_no_pdf)
    prorrogado = divergem and edital.data_fim_inscricoes.valor > fim_no_pdf.valor
    edital.data_fim_inscricoes = extracao.conciliar(edital.data_fim_inscricoes, fim_no_pdf, "o fim das inscrições")
    if divergem:
        # O prazo da página vale, mas a diferença fica visível para quem for conferir o edital. Uma
        # data posterior à do PDF é uma prorrogação normal; uma anterior não tem explicação.
        destino = edital.ressalvas if prorrogado else edital.pendencias
        destino.append(f"prazo da página difere do PDF: {edital.data_fim_inscricoes.observacao}")

    # O lançamento no Diário Oficial é a data de publicação da chamada; a da página é só um indício.
    lancamento = extracao.extrair_data_pdf(pdf, extracao.PDF_LANCAMENTO)
    if lancamento.situacao != AUSENTE:
        pagina = edital.data_publicacao.valor
        if pagina and pagina != lancamento.valor:
            nota = f"a página no portal tem data {pagina:%d/%m/%Y}"
            # Não apaga o motivo de um lançamento incerto (datas diferentes no PDF).
            lancamento.observacao = f"{lancamento.observacao}; {nota}" if lancamento.observacao else nota
        edital.data_publicacao = lancamento

    edital.valor_global = extracao.extrair_valor_global(pdf)


def documento_principal(edital: Edital) -> Documento | None:
    """O PDF da chamada: primeiro documento do tipo EDITAL em PDF."""
    for documento in edital.documentos:
        if documento.tipo == "EDITAL" and urlsplit(documento.url).path.lower().endswith(".pdf"):
            return documento
    return None


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê a página e, se `ler_pdf`, o PDF da chamada; falhas viram erros da coleta e pendências."""
    log.info("Detalhes: %s", edital.url_origem)
    try:
        html = cliente.obter_html(edital.url_origem)
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"página da chamada não pôde ser lida: {erro}")
        return

    for problema in interpretar_pagina(edital, html):
        resultado.registrar_falha(edital, problema, problema)
    if not ler_pdf:
        return

    principal = documento_principal(edital)
    if principal is None:
        edital.pendencias.append("PDF da chamada não encontrado entre os links da página")
        return

    log.info("PDF: %s", principal.url)
    try:
        pdf = extrair_texto_pdf(cliente.obter_pdf(principal.url), principal.url)
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"PDF da chamada não pôde ser obtido: {erro}")
        return
    except ErroPdf as erro:
        resultado.avisos.append(str(erro))
        edital.pendencias.append(f"PDF da chamada não pôde ser interpretado: {erro}")
        return
    interpretar_pdf(edital, pdf)


def coletar(cliente: Cliente, detalhes: bool = True, ler_pdf: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(NOME, URL_LISTAGEM, CADASTRO, detalhes=detalhes, ler_pdf=ler_pdf and detalhes)
    vistas: set[str] = set()
    url: str | None = URL_LISTAGEM
    paginas: set[str] = set()

    while url and url not in paginas:
        if len(paginas) == MAX_PAGINAS:
            resultado.avisos.append(f"limite de {MAX_PAGINAS} páginas atingido; listagem interrompida")
            break
        paginas.add(url)
        pagina = url
        log.info("Listagem: %s", pagina)
        try:
            itens, url, avisos = extrair_listagem(cliente.obter_html(pagina), pagina)
        except ErroColeta as erro:
            # Sem a primeira página não há coleta; nas seguintes, o que já foi obtido é mantido.
            resultado.erros.append(str(erro))
            resultado.falhou = not resultado.editais
            break

        resultado.avisos.extend(avisos)
        for titulo, url_item in itens:
            if url_item in vistas:
                resultado.avisos.append(f"chamada repetida na paginação: {url_item}")
                continue
            vistas.add(url_item)
            edital = Edital(fonte=NOME, url_origem=url_item, titulo=Campo.encontrado(titulo, pagina))
            edital.instituicao = Campo.encontrado(
                INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
            )
            edital.numero = extracao.extrair_numero(titulo, pagina)
            resultado.editais.append(edital)

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)

    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado


def _texto(elemento) -> str | None:
    return elemento.get_text() if elemento else None


def _descricao(corpo) -> str | None:
    """Parágrafos de apresentação, do início do texto até a lista de documentos."""
    paragrafos = []
    for elemento in corpo.find_all(recursive=False):
        if elemento.name != "p" or elemento.find("a"):
            break
        texto = limpar_texto(elemento.get_text())
        if texto and _FIM_DA_DESCRICAO.match(texto):
            break
        if texto:
            paragrafos.append(texto)
    return "\n".join(paragrafos) or None


def _documentos(corpo, url_pagina: str) -> list[Documento]:
    """Links para arquivos; links seguidos para o mesmo arquivo têm o título unido.

    A união é para títulos partidos ("Anexo III - Lista de" + "Territórios"); um texto repetido
    não é acrescentado.
    """
    documentos: list[Documento] = []
    for link in corpo.find_all("a", href=True):
        url = normalizar_url(link["href"], url_pagina)
        if not url or not urlsplit(url).path.lower().endswith(extracao.EXTENSOES_DOCUMENTO):
            continue
        titulo = limpar_titulo(link.get_text())
        if documentos and documentos[-1].url == url:
            anterior = documentos[-1]
            if titulo and (anterior.titulo or "").casefold() == titulo.casefold():
                continue
            anterior.titulo = limpar_titulo(f"{anterior.titulo or ''} {titulo or ''}")
            anterior.tipo = extracao.classificar_documento(anterior.titulo)
            continue
        if any(documento.url == url for documento in documentos):
            continue
        documentos.append(Documento(url, titulo, extracao.classificar_documento(titulo)))
    return documentos
