"""Coletor da página "Lista de editais" da FAPERJ.

Estrutura observada em dezembro de 2026:
- uma única página, editada à mão, com todos os editais do ano no elemento `.tamanho-fonte`, em
  seções numeradas: "1) EDITAIS 2026: LANÇAMENTOS / RESULTADOS", "2) OUTROS PROGRAMAS E CHAMADAS –
  COOPERAÇÃO" e "3) EDITAIS LANÇADOS EM 2025 (ou anteriormente)";
- não há um elemento por edital: cada um começa pelo link para o seu PDF, com o título "Edital
  FAPERJ Nº 37/2026 – ...", e vai até o próximo. O título pode estar partido em dois links seguidos;
- as datas ficam em linhas separadas por `<br>`: "Publicado em DO em", "Lançamento do edital" e
  "Submissão de propostas on-line: 19/02/2026 a 19/03/2026";
- numa prorrogação, a data antiga continua no texto, riscada (`text-decoration: line-through`);
- os resultados são links do mesmo bloco ("confira a lista das propostas selecionadas"), e o nome do
  arquivo diz o que são.

São coletados todos os editais do ano corrente e, dos anos anteriores, só os que ainda recebem
propostas (um edital de dezembro muda de seção em janeiro). A seção 2 não é coletada: reúne chamadas
de outras instituições, sem um formato comum.
"""

import logging
import re
from dataclasses import dataclass, field
from datetime import date
from urllib.parse import unquote, urlsplit

from bs4 import BeautifulSoup, NavigableString

import extracao
import prazo
import validacao
from modelos import INCERTO, CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import interpretar_data, limpar_titulo, marcar_linhas, normalizar_url
from pdf import ErroPdf, TextoPdf, extrair_texto_pdf
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "faperj"
# A listagem é uma página só; o resto são os PDFs, um por edital do ano.
INTERVALO_HORAS = 24
INSTITUICAO = "Fundação Carlos Chagas Filho de Amparo à Pesquisa do Estado do Rio de Janeiro (FAPERJ)"
URL_LISTAGEM = "https://www.faperj.br/?id=28.5.7"
CADASTRO = CadastroFonte(
    nome="Lista de editais FAPERJ",
    url="https://www.faperj.br/?id=28.5.7",
    instituicao="Fundação Carlos Chagas Filho de Amparo à Pesquisa do Estado do Rio de Janeiro",
    sigla="FAPERJ",
    site_url="https://www.faperj.br/",
)

_SECAO_DO_ANO = re.compile(r"\bEDITAIS\s+(\d{4})\s*:", re.IGNORECASE)
_SECAO = re.compile(r"^\s*\d\)\s+[A-ZÀ-Ú]{4}")
_INICIO_DE_EDITAL = re.compile(r"^\s*Edital\s+FAPERJ\s+N", re.IGNORECASE)
_PRAZO = re.compile(
    r"^(?:Fase\s+\d+\s*[–-]\s*)?"
    r"(?:Submiss[ãa]o\s+d[aeo]s?\b|Prazo\s+para\s+submiss[ãa]o\b|Per[íi]odo\s+de\s+inscri[çc][õo]es\b)"
    r"[^:]{0,90}:\s*(?P<periodo>.*\d{4}.*)$",
    re.IGNORECASE,
)
_PUBLICACAO = re.compile(r"^(?:Publicado\s+em\s+DO\b|Publica[çc][ãa]o\s+em\s+D\.?O\b)", re.IGNORECASE)
_LANCAMENTO = re.compile(r"^Lan[çc]amento\s+do\s+(?:edital|programa)\b", re.IGNORECASE)
_VALOR = re.compile(
    r"recursos\s+alocados\s+para\s+(?:o\s+)?financiamento[^$]{0,250}?R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})", re.IGNORECASE
)
# "1. OBJETIVOS 1.1 Incentivar os Programas [...]; 1.2 Fomentar [...]"
_OBJETIVO = re.compile(
    r"\b1\.?\s*(?:DOS?\s+)?OBJETIVOS?\b(?:\s+GERA(?:L|IS))?\s*:?\s*(?:1\.1\.?\s*)?"
    r"(?P<texto>[A-ZÀ-Ú][a-zà-ú\s].{40,900}?)(?=\s(?:1\.1\.?1|1\.2|2)\.?\s)"
)


@dataclass
class Bloco:
    """Os links e o texto de um edital na página, com uma linha por `<br>`."""

    titulo: str
    url: str
    links: list[str] = field(default_factory=list)
    texto: str = ""

    @property
    def linhas(self) -> list[str]:
        return [linha for bruta in self.texto.split("\n") if (linha := limpar_titulo(bruta))]


def separar_blocos(html: str, url_pagina: str) -> tuple[list[Bloco], int]:
    """Blocos de todos os editais da FAPERJ na página e o ano da lista.

    Lança ErroColeta se o conteúdo ou a seção do ano não existirem, o que indica mudança na página.
    """
    sopa = BeautifulSoup(html, "html.parser")
    conteudo = sopa.select_one(".tamanho-fonte")
    if conteudo is None:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: conteúdo da lista (.tamanho-fonte) não encontrado")
    secao = _SECAO_DO_ANO.search(conteudo.get_text(" "))
    if secao is None:
        raise ErroColeta(f'estrutura inesperada em {url_pagina}: seção "EDITAIS <ano>:" não encontrada')

    riscados = conteudo.select('[style*="line-through"], s, strike, del')
    for riscado in riscados:
        riscado.extract()  # extract, e não decompose, porque um riscado pode conter outro
    marcar_linhas(conteudo, ("p", "h2", "h3", "li", "div"))

    blocos: list[Bloco] = []
    atual: Bloco | None = None
    for no in list(conteudo.descendants):
        if isinstance(no, NavigableString):
            link = no.find_parent("a")
            if link is None and _SECAO.match(no):
                atual = None  # o texto da seção seguinte não é do último edital
            elif atual and not (link and normalizar_url(link.get("href"), url_pagina) == atual.url):
                atual.texto += str(no)
            continue
        if no.name != "a" or not (url := normalizar_url(no.get("href"), url_pagina)):
            continue
        texto = no.get_text()
        if _INICIO_DE_EDITAL.match(texto):
            atual = Bloco(texto, url)
            blocos.append(atual)
        elif atual and url == atual.url and not atual.linhas:
            atual.titulo += texto  # continuação do título, partido em dois links
        elif atual:
            atual.links.append(url)
    return blocos, int(secao.group(1))


def interpretar_bloco(bloco: Bloco, url_pagina: str) -> Edital:
    """Edital com os dados da listagem: título, número, publicação, prazo e documentos."""
    titulo = limpar_titulo(bloco.titulo)
    edital = Edital(fonte=NOME, url_origem=bloco.url, titulo=Campo.encontrado(titulo, url_pagina))
    edital.instituicao = Campo.encontrado(
        INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
    )
    edital.numero = extracao.extrair_numero(titulo, url_pagina)
    edital.documentos = [Documento(bloco.url, titulo, "EDITAL"), *_documentos(bloco)]

    lancamento = None
    prazos = []
    for linha in bloco.linhas:
        data = interpretar_data(linha)
        if data and not edital.data_publicacao.valor and _PUBLICACAO.match(linha):
            edital.data_publicacao = Campo.encontrado(data, url_pagina, linha)
        elif data and lancamento is None and _LANCAMENTO.match(linha):
            lancamento = Campo.encontrado(data, url_pagina, linha, "data de lançamento do edital")
        elif encontrado := _PRAZO.match(linha):
            prazos.append((linha, prazo.interpretar_periodo(encontrado["periodo"])))
    if lancamento and not edital.data_publicacao.valor:
        edital.data_publicacao = lancamento
    if prazos:
        _aplicar_prazo(edital, prazos, url_pagina)
    return edital


def _aplicar_prazo(edital: Edital, prazos: list, url_pagina: str) -> None:
    """Grava o prazo da primeira etapa; com mais de uma, ele fica incerto."""
    linha, periodo = prazos[0]
    if periodo is None:
        edital.data_fim_inscricoes = Campo(
            situacao=INCERTO, origem=url_pagina, trecho=linha, observacao="datas do prazo não reconhecidas"
        )
        return
    inicio, fim = periodo
    if inicio:
        edital.data_inicio_inscricoes = Campo.encontrado(inicio, url_pagina, linha)
    if fim:
        edital.data_fim_inscricoes = Campo.encontrado(fim, url_pagina, linha)
        if len(prazos) > 1:
            edital.data_fim_inscricoes.situacao = INCERTO
            edital.data_fim_inscricoes.observacao = "o edital tem mais de uma etapa de submissão; data da primeira"


def _documentos(bloco: Bloco) -> list[Documento]:
    """Resultados e anexos do bloco. O texto dos links é genérico, então o título vem do arquivo."""
    documentos: list[Documento] = []
    for url in dict.fromkeys(bloco.links):
        caminho = unquote(urlsplit(url).path)
        if url == bloco.url or not caminho.lower().endswith(extracao.EXTENSOES_DOCUMENTO):
            continue
        titulo = limpar_titulo(caminho.rsplit("/", 1)[-1].rsplit(".", 1)[0].replace("_", " "))
        documentos.append(Documento(url, titulo, extracao.classificar_documento(titulo)))
    return documentos


def interpretar_pdf(edital: Edital, pdf: TextoPdf) -> None:
    """Valor global e descrição, que não constam na listagem."""
    edital.pdf_lido = pdf.referencia
    edital.valor_global = extracao.extrair_valor_global(pdf, _VALOR)
    objetivo = _OBJETIVO.search(pdf.texto)
    if objetivo:
        texto = objetivo["texto"].rstrip(" ;,")
        edital.descricao = Campo.encontrado(
            texto, pdf.origem(objetivo.start("texto")), texto, "primeiro objetivo declarado no edital"
        )


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê o PDF do edital; os demais dados já vieram da listagem."""
    if not ler_pdf:
        return
    log.info("PDF: %s", edital.url_origem)
    try:
        interpretar_pdf(edital, extrair_texto_pdf(cliente.obter_pdf(edital.url_origem), edital.url_origem))
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"PDF do edital não pôde ser obtido: {erro}")
    except ErroPdf as erro:
        resultado.avisos.append(str(erro))
        # O prazo vem da página: sem o PDF só faltam a descrição e o valor.
        edital.ressalvas.append(f"PDF do edital não pôde ser interpretado: {erro}")


def coletar(cliente: Cliente, detalhes: bool = True, ler_pdf: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(NOME, URL_LISTAGEM, CADASTRO, detalhes=detalhes, ler_pdf=ler_pdf and detalhes)
    log.info("Listagem: %s", URL_LISTAGEM)
    try:
        blocos, ano = separar_blocos(cliente.obter_html(URL_LISTAGEM), URL_LISTAGEM)
    except ErroColeta as erro:
        resultado.erros.append(str(erro))
        resultado.falhou = True
        return resultado

    vistas: set[str] = set()
    for bloco in blocos:
        if bloco.url in vistas:
            resultado.avisos.append(f"edital repetido na listagem: {bloco.url}")
            continue
        vistas.add(bloco.url)
        edital = interpretar_bloco(bloco, URL_LISTAGEM)
        fim = edital.data_fim_inscricoes.valor
        if (edital.numero.valor or "").endswith(f"/{ano}") or (fim and fim >= date.today()):
            resultado.editais.append(edital)
    if not resultado.editais:
        resultado.avisos.append(f"nenhum edital de {ano} em {URL_LISTAGEM} (lista vazia ou estrutura alterada)")

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)
    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado
