"""Coletor dos concursos da Polícia Militar do Estado de São Paulo (WordPress, tema Avada).

Estrutura observada em dezembro de 2026:
- a categoria "Abertos" lista um `article.fusion-portfolio-post` por concurso, com o link em `h2 a`.
  Um concurso continua nela durante as provas, com as inscrições já encerradas; quem decide é o prazo;
- a página do concurso tem o texto em `.project-content`: a apresentação, "Início das Inscrições: 09
  de novembro de 2026" e "Término das Inscrições: 22 de dezembro de 2026" (ou DD/MM/AAAA);
- cada documento é um `.reading-box` com o nome em `h2` e dois links iguais, "Clique Aqui";
- o número segue o padrão da Diretoria de Pessoal: "DP-4/321/26";
- quando o prazo muda, o PDF do edital é trocado por uma versão "(Atualizado conforme Comunicado nº
  ...)", mas a página nem sempre é corrigida. No DP-4/321/26, a página dizia 22/12/2026 e o edital
  atualizado, 07/01/2027.
"""

import logging
import re
from datetime import date
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

import extracao
import prazo
import validacao
from modelos import AUSENTE, INCERTO, CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import limpar_texto, limpar_titulo, marcar_linhas, normalizar_url
from pdf import ErroPdf, TextoPdf, extrair_texto_pdf
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "pmesp"
INTERVALO_HORAS = 24
INSTITUICAO = "Polícia Militar do Estado de São Paulo (PMESP)"
URL_LISTAGEM = "https://concursos.policiamilitar.sp.gov.br/portfolio_category/abertos/"
CADASTRO = CadastroFonte(
    nome="Concursos da Polícia Militar de São Paulo",
    url="https://concursos.policiamilitar.sp.gov.br/portfolio_category/abertos/",
    instituicao="Polícia Militar do Estado de São Paulo",
    sigla="PMESP",
    site_url="https://www.policiamilitar.sp.gov.br/",
)
MAX_PAGINAS = 5

_NUMERO = re.compile(r"\bDP\s*-\s*(\d+)\s*/\s*(\d+)\s*/\s*(\d{2})\b", re.IGNORECASE)
_INICIO = re.compile(r"In[íi]cio das inscri[çc][õo]es\s*:\s*([^\n]+)", re.IGNORECASE)
_FIM = re.compile(r"T[ée]rmino das inscri[çc][õo]es\s*:\s*([^\n]+)", re.IGNORECASE)
_DATAS = re.compile(r"^(?:In[íi]cio|T[ée]rmino) das inscri[çc][õo]es", re.IGNORECASE)
_CABECALHO = re.compile(r"^Descri[çc][ãa]o do Concurso$", re.IGNORECASE)
_EDITAL = re.compile(r"\bedital de concurso\b", re.IGNORECASE)
# "(Publicado no DOESP n° 211, de 05/11/26)"
_PUBLICADO = re.compile(r"\((Publicado no DOE[^)]{0,40}?\bde\s+(\d{1,2})/(\d{1,2})/(\d{4}|\d{2}))\b", re.IGNORECASE)
_ATUALIZADO = re.compile(r"\((Atualizado conforme[^)]{0,160})\)", re.IGNORECASE)


def extrair_listagem(html: str, url_pagina: str) -> tuple[list[tuple[str, str]], str | None, list[str]]:
    """Pares (título, URL), a URL da próxima página e avisos.

    Lança ErroColeta se a página não tiver nenhum concurso. A categoria mantém os que estão em
    andamento, então uma lista vazia indica mudança na página.
    """
    sopa = BeautifulSoup(html, "html.parser")
    artigos = sopa.select("article.fusion-portfolio-post")
    if not artigos:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: nenhum article.fusion-portfolio-post encontrado")
    itens, avisos = [], []
    for artigo in artigos:
        link = artigo.select_one("h2 a[href]")
        titulo = limpar_titulo(link.get_text()) if link else None
        url = normalizar_url(link["href"], url_pagina) if link else None
        if titulo and url:
            itens.append((titulo, url))
        else:
            avisos.append(f"concurso sem título ou link em {url_pagina}")
    proxima = sopa.select_one("a.pagination-next[href]")
    return itens, normalizar_url(proxima["href"], url_pagina) if proxima else None, avisos


def extrair_numero(titulo: str, origem: str) -> Campo:
    """Número no padrão da Diretoria de Pessoal: "Edital DP- 4/321/26" vira "DP-4/321/26"."""
    encontrado = _NUMERO.search(titulo)
    if not encontrado:
        return Campo()
    return Campo.encontrado("DP-{}/{}/{}".format(*encontrado.groups()), origem, encontrado.group(0))


def interpretar_pagina(edital: Edital, html: str) -> list[str]:
    """Preenche o edital com a página do concurso e retorna os problemas de estrutura."""
    url = edital.url_origem
    sopa = BeautifulSoup(html, "html.parser")
    conteudo = sopa.select_one(".project-content .project-description") or sopa.select_one(".project-content")
    if conteudo is None:
        return [f"estrutura inesperada em {url}: conteúdo do concurso (.project-content) não encontrado"]

    edital.documentos = _documentos(conteudo, url)
    for caixa in conteudo.select(".reading-box"):
        caixa.extract()
    marcar_linhas(conteudo, ("p", "li", "h3"))
    texto = limpar_texto(conteudo.get_text()) or ""

    descricao = _descricao(texto)
    if descricao:
        edital.descricao = Campo.encontrado(descricao, url)
    edital.data_inicio_inscricoes = _data_rotulada(_INICIO, texto, url)
    edital.data_fim_inscricoes = _data_rotulada(_FIM, texto, url)
    return []


def _descricao(texto: str) -> str | None:
    """Apresentação do concurso: o que vem antes das datas."""
    linhas = []
    for linha in texto.split("\n"):
        if _DATAS.match(linha):
            break
        if not _CABECALHO.match(linha):
            linhas.append(linha)
    return "\n".join(linhas) or None


def _data_rotulada(padrao: re.Pattern, texto: str, url: str) -> Campo:
    encontrado = padrao.search(texto)
    periodo = prazo.interpretar_periodo(encontrado.group(1)) if encontrado else None
    if not periodo or not periodo[1]:
        return Campo()
    return Campo.encontrado(periodo[1], url, encontrado.group(0))


def _documentos(conteudo, url_pagina: str) -> list[Documento]:
    documentos: list[Documento] = []
    for caixa in conteudo.select(".reading-box"):
        link = caixa.select_one("a[href]")
        url = normalizar_url(link["href"], url_pagina) if link else None
        if not url or not urlsplit(url).path.lower().endswith(extracao.EXTENSOES_DOCUMENTO):
            continue
        if any(documento.url == url for documento in documentos):
            continue
        titulo = limpar_titulo(caixa.h2.get_text(" ")) if caixa.h2 else None
        tipo = "EDITAL" if titulo and _EDITAL.search(titulo) else extracao.classificar_documento(titulo)
        documentos.append(Documento(url, titulo, tipo))
    return documentos


def interpretar_pdf(edital: Edital, pdf: TextoPdf) -> None:
    """Data de publicação e conferência do prazo com o texto do edital."""
    edital.pdf_lido = pdf.referencia
    publicado = _PUBLICADO.search(pdf.texto)
    if publicado and (data := _data_curta(*publicado.groups()[1:])):
        edital.data_publicacao = Campo.encontrado(
            data, pdf.origem(publicado.start()), publicado.group(1), "publicação no Diário Oficial do Estado"
        )
    periodos = prazo.ler_periodos_de_inscricao(pdf.texto, pdf.origem)
    if periodos:
        atualizado = _ATUALIZADO.search(pdf.texto)
        conciliar_prazo(edital, periodos, atualizado.group(1) if atualizado else None)


def conciliar_prazo(edital: Edital, periodos: list[prazo.Prazo], atualizacao: str | None) -> None:
    """Combina o prazo da página com o do edital em PDF.

    - Só um dos dois: vale o que existe.
    - Iguais: confirmado.
    - Diferentes, e o PDF diz que foi atualizado: vale o PDF, com uma ressalva visível.
    - Diferentes, sem indicação de qual é o mais novo: incerto, com a data mais próxima, para que
      ninguém perca o prazo por confiar na mais distante.
    """
    pagina = edital.data_fim_inscricoes
    do_pdf = next((p for p in periodos if p.fim == pagina.valor), None) or min(periodos, key=lambda p: p.fim)
    fim = Campo.encontrado(do_pdf.fim, do_pdf.origem, do_pdf.trecho)
    if edital.data_inicio_inscricoes.situacao == AUSENTE and do_pdf.inicio:
        edital.data_inicio_inscricoes = Campo.encontrado(do_pdf.inicio, do_pdf.origem, do_pdf.trecho)

    if pagina.situacao == AUSENTE:
        edital.data_fim_inscricoes = fim
        if len(periodos) > 1:
            fim.situacao = INCERTO
            fim.observacao = "o PDF traz datas diferentes: " + ", ".join(f"{p.fim:%d/%m/%Y}" for p in periodos)
    elif pagina.valor == fim.valor:
        pagina.observacao = f"confirmado no PDF ({fim.origem})"
    elif atualizacao and len(periodos) == 1:
        fim.observacao = f"{atualizacao}; a página do concurso ainda informa {pagina.valor:%d/%m/%Y}"
        edital.data_fim_inscricoes = fim
        edital.ressalvas.append(f"prazo do edital difere da página: {fim.observacao}")
    else:
        menor = min(pagina, fim, key=lambda campo: campo.valor)
        menor.situacao = INCERTO
        menor.observacao = f"a página informa {pagina.valor:%d/%m/%Y} e o PDF ({fim.origem}), {fim.valor:%d/%m/%Y}"
        edital.data_fim_inscricoes = menor


def _data_curta(dia: str, mes: str, ano: str) -> date | None:
    """Data com o ano em dois ou quatro dígitos."""
    try:
        return date(int(ano) + (2000 if len(ano) == 2 else 0), int(mes), int(dia))
    except ValueError:
        return None


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê a página do concurso e, se `ler_pdf`, o edital em PDF."""
    log.info("Detalhes: %s", edital.url_origem)
    try:
        html = cliente.obter_html(edital.url_origem)
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"página do concurso não pôde ser lida: {erro}")
        return
    problemas = interpretar_pagina(edital, html)
    for problema in problemas:
        resultado.registrar_falha(edital, problema, problema)
    if problemas or not ler_pdf:
        return

    principal = next((d for d in edital.documentos if d.tipo == "EDITAL"), None)
    if principal is None:
        edital.pendencias.append("PDF do edital não encontrado entre os documentos")
        return
    log.info("PDF: %s", principal.url)
    try:
        interpretar_pdf(edital, extrair_texto_pdf(cliente.obter_pdf(principal.url), principal.url))
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"PDF do edital não pôde ser obtido: {erro}")
    except ErroPdf as erro:
        resultado.avisos.append(str(erro))
        edital.pendencias.append(f"PDF do edital não pôde ser interpretado: {erro}")


def coletar(cliente: Cliente, detalhes: bool = True, ler_pdf: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(NOME, URL_LISTAGEM, CADASTRO, detalhes=detalhes, ler_pdf=ler_pdf and detalhes)
    vistas: set[str] = set()
    paginas: set[str] = set()
    url: str | None = URL_LISTAGEM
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
                resultado.avisos.append(f"concurso repetido na listagem: {url_item}")
                continue
            vistas.add(url_item)
            edital = Edital(fonte=NOME, url_origem=url_item, titulo=Campo.encontrado(titulo, pagina))
            edital.instituicao = Campo.encontrado(
                INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
            )
            edital.numero = extrair_numero(titulo, pagina)
            resultado.editais.append(edital)

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)
    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado
