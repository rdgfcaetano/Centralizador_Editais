"""Coletor da página "Chamadas de Propostas" da FAPESP.

Estrutura observada em dezembro de 2026:
- a página tem blocos recolhíveis (`.js-accordion-item`); o primeiro, "Chamadas Abertas (Todas)",
  reúne todas as abertas, e os outros repetem as mesmas por tipo, então só o primeiro é lido;
- cada chamada é um `h3` com o link, seguido de linhas de texto até o próximo `hr`: o prazo
  ("Data-limite para submissão de proposta: 11/12/2026"), "Áreas: ..." e "Modalidade: ...";
- o prazo também pode ser "fluxo contínuo", uma previsão sem dia ("fim de março de 2027") ou a data
  de uma edição ("22/02/2027 (Edição 2)");
- o link curto (fapesp.br/18498) responde com uma página que só redireciona, por `<meta refresh>`;
- a página da chamada tem o texto completo em `.page-body`, com "Publicada em DD/MM/AAAA" em um
  `small`. Em geral não há PDF: a página é o edital.
"""

import logging
import re
from urllib.parse import urlsplit

from bs4 import BeautifulSoup, NavigableString, Tag

import extracao
import prazo
import validacao
from modelos import INCERTO, CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import interpretar_data, limpar_titulo, normalizar_url
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "fapesp"
INTERVALO_HORAS = 24
INSTITUICAO = "Fundação de Amparo à Pesquisa do Estado de São Paulo (FAPESP)"
URL_LISTAGEM = "https://fapesp.br/chamadas/"
CADASTRO = CadastroFonte(
    nome="Chamadas de propostas FAPESP",
    url="https://fapesp.br/chamadas/",
    instituicao="Fundação de Amparo à Pesquisa do Estado de São Paulo",
    sigla="FAPESP",
    site_url="https://fapesp.br/",
)

_ABERTAS = re.compile(r"Chamadas\s+Abertas", re.IGNORECASE)
_PRAZO = re.compile(
    r"^(?:Datas?[-\s]*limites?|Prazos?|Submiss[ãa]o\s+de\s+propostas?)\b[^:]{0,90}:\s*(?P<prazo>.+)$", re.IGNORECASE
)
_CONTINUO = re.compile(r"fluxo\s+cont[íi]nuo|qualquer\s+tempo|o\s+ano\s+todo", re.IGNORECASE)
_ASSUNTO = re.compile(r"^(?:[ÁA]reas?|Modalidades?)\s*:", re.IGNORECASE)
_PUBLICADA = re.compile(r"Publicada\s+em\s+(\d{1,2}/\d{1,2}/\d{4})", re.IGNORECASE)
_REDIRECIONAMENTO = re.compile(r"url\s*=\s*['\"]?([^'\";]+)", re.IGNORECASE)
_NAO_E_APRESENTACAO = re.compile(r"Nota\b|Sum[áa]rio|Prazo|Data|Lan[çc]amento", re.IGNORECASE)
MIN_PARAGRAFO = 150  # caracteres; abaixo disso é um título, uma assinatura ou um item de lista


def extrair_listagem(html: str, url_pagina: str) -> tuple[list[tuple[str, str, list[str]]], list[str]]:
    """Trios (título, URL, linhas) das chamadas abertas e avisos.

    Lança ErroColeta se o bloco "Chamadas Abertas" não existir, o que indica mudança na página.
    """
    sopa = BeautifulSoup(html, "html.parser")
    cabecalho = next((c for c in sopa.select(".js-accordion-header") if _ABERTAS.search(c.get_text(" "))), None)
    bloco = cabecalho.find_parent(class_="js-accordion-item") if cabecalho else None
    if bloco is None:
        raise ErroColeta(f'estrutura inesperada em {url_pagina}: bloco "Chamadas Abertas" não encontrado')

    itens, avisos = [], []
    for cabeca in bloco.find_all("h3"):
        titulo = limpar_titulo(cabeca.get_text())
        link = cabeca.find("a", href=True)
        url = normalizar_url(link["href"], url_pagina) if link else None
        if titulo and url:
            itens.append((titulo, url, _linhas_da_chamada(cabeca)))
        elif titulo:
            avisos.append(f"chamada sem link em {url_pagina}: {titulo!r}")
    if not itens:
        avisos.append(f"nenhuma chamada aberta em {url_pagina} (lista vazia ou estrutura alterada)")
    return itens, avisos


def _linhas_da_chamada(cabeca: Tag) -> list[str]:
    """Texto depois do título, até o próximo `hr` ou `h3`, com uma linha por `br` ou parágrafo.

    A página não fecha os `<p>`, e o interpretador de HTML os aninha; por isso a leitura segue a
    ordem do documento, e não os irmãos do título.
    """
    texto = ""
    for no in cabeca.next_elements:
        if isinstance(no, Tag):
            if no.name in ("hr", "h3"):
                break
            if no.name in ("br", "p", "div"):
                texto += "\n"
        elif type(no) is NavigableString and cabeca not in no.parents:  # ignora comentários
            texto += str(no).replace("\n", " ")
    return [linha for bruta in texto.split("\n") if (linha := limpar_titulo(bruta))]


def interpretar_linhas(edital: Edital, linhas: list[str], url_pagina: str) -> None:
    """Prazo, áreas e modalidade informados na listagem."""
    assuntos = [linha.rstrip(".") for linha in linhas if _ASSUNTO.match(linha)]
    if assuntos:
        # Entra na descrição porque é o que a fonte declara sobre o assunto e o tipo de apoio.
        edital.descricao = Campo.encontrado(". ".join(assuntos), url_pagina, " | ".join(assuntos))

    encontrado = next((m for linha in linhas if (m := _PRAZO.match(linha))), None)
    if encontrado is None:
        return
    linha, texto = encontrado.group(0), encontrado["prazo"]
    inicio, fim = prazo.interpretar_periodo(texto) or (None, None)
    if fim:
        edital.data_fim_inscricoes = Campo.encontrado(fim, url_pagina, linha)
        if inicio:
            edital.data_inicio_inscricoes = Campo.encontrado(inicio, url_pagina, linha)
    elif _CONTINUO.search(texto):
        edital.data_fim_inscricoes = Campo(
            origem=url_pagina, trecho=linha, observacao="submissão em fluxo contínuo, sem data-limite"
        )
        edital.ressalvas.append("a fonte informa submissão em fluxo contínuo, sem data-limite")
    else:
        edital.data_fim_inscricoes = Campo(
            situacao=INCERTO, origem=url_pagina, trecho=linha, observacao=f'a fonte não informa o dia: "{texto}"'
        )


def destino_do_redirecionamento(html: str, url: str) -> str | None:
    """Destino do `<meta refresh>` dos links curtos; None se a página for o próprio conteúdo."""
    meta = BeautifulSoup(html, "html.parser").find("meta", attrs={"http-equiv": re.compile("^refresh$", re.IGNORECASE)})
    encontrado = _REDIRECIONAMENTO.search(meta.get("content", "")) if meta else None
    return normalizar_url(encontrado.group(1), url) if encontrado else None


def interpretar_pagina(edital: Edital, html: str, url: str) -> list[str]:
    """Completa o edital com a página da chamada e retorna os problemas de estrutura."""
    corpo = BeautifulSoup(html, "html.parser").select_one(".page-body")
    if corpo is None:
        return [f"estrutura inesperada em {url}: texto da chamada (.page-body) não encontrado"]

    publicada = _PUBLICADA.search(corpo.get_text(" "))
    data = interpretar_data(publicada.group(1)) if publicada else None
    if data:
        edital.data_publicacao = Campo.encontrado(data, url, publicada.group(0), "data da página no portal")

    paragrafos = (limpar_titulo(p.get_text()) or "" for p in corpo.find_all("p"))
    apresentacao = next(
        (texto for texto in paragrafos if len(texto) >= MIN_PARAGRAFO and not _NAO_E_APRESENTACAO.match(texto)), None
    )
    if apresentacao:
        assuntos = edital.descricao.valor
        descricao = f"{apresentacao}\n{assuntos}" if assuntos else apresentacao
        edital.descricao = Campo.encontrado(descricao, url, apresentacao)
    edital.documentos = _documentos(corpo, url)
    return []


def _documentos(corpo: Tag, url_pagina: str) -> list[Documento]:
    documentos: list[Documento] = []
    for link in corpo.find_all("a", href=True):
        url = normalizar_url(link["href"], url_pagina)
        if not url or not urlsplit(url).path.lower().endswith(extracao.EXTENSOES_DOCUMENTO):
            continue
        if any(documento.url == url for documento in documentos):
            continue
        titulo = limpar_titulo(link.get_text())
        documentos.append(Documento(url, titulo, extracao.classificar_documento(titulo)))
    return documentos


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê a página da chamada, seguindo uma vez o redirecionamento do link curto."""
    url = edital.url_origem
    log.info("Detalhes: %s", url)
    try:
        html = cliente.obter_html(url)
        if destino := destino_do_redirecionamento(html, url):
            url = destino
            html = cliente.obter_html(url)
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"página da chamada não pôde ser lida: {erro}")
        return
    for problema in interpretar_pagina(edital, html, url):
        resultado.registrar_falha(edital, problema, problema)


def coletar(cliente: Cliente, detalhes: bool = True, ler_pdf: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(NOME, URL_LISTAGEM, CADASTRO, detalhes=detalhes, ler_pdf=ler_pdf and detalhes)
    log.info("Listagem: %s", URL_LISTAGEM)
    try:
        itens, avisos = extrair_listagem(cliente.obter_html(URL_LISTAGEM), URL_LISTAGEM)
    except ErroColeta as erro:
        resultado.erros.append(str(erro))
        resultado.falhou = True
        return resultado
    resultado.avisos.extend(avisos)

    vistas: set[str] = set()
    for titulo, url, linhas in itens:
        if url in vistas:
            resultado.avisos.append(f"chamada repetida na listagem: {url}")
            continue
        vistas.add(url)
        edital = Edital(fonte=NOME, url_origem=url, titulo=Campo.encontrado(titulo, URL_LISTAGEM))
        edital.instituicao = Campo.encontrado(
            INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
        )
        edital.numero = extracao.extrair_numero(titulo, URL_LISTAGEM)
        interpretar_linhas(edital, linhas, URL_LISTAGEM)
        resultado.editais.append(edital)

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)
    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado
