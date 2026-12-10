"""Coletor dos concursos de admissão ao Instituto Militar de Engenharia (Exército Brasileiro).

Estrutura observada em dezembro de 2026 (site Joomla):
- cada concurso aberto a civis tem uma página fixa: CFG (ensino médio, vagas da ativa e da reserva) e
  CFrm (engenheiros formados). O CG, só para oficiais já formados pela AMAN, não é coletado;
- os links para os arquivos ficam em `.com-content-article__body`. O do edital começa por "EDITAL"
  ("EDITAL CFG/ATIVA 2026-2027"); os demais são aditamentos ("Adt 01/2026"), manual e resultados;
- a página não informa datas. O edital em PDF é a cópia do Diário Oficial da União: traz "Publicado
  em: 06/05/2026", "EDITAL Nº 2, DE 5 DE MAIO DE 2026" e "torna pública a abertura das inscrições, no
  período de 27 de maio a 8 de julho de 2026";
- o edital do ano seguinte substitui o link na mesma página, com outra URL, e vira um registro novo;
- os aditamentos podem ser digitalizados. Sem conseguir lê-los, não dá para saber se o prazo mudou, e
  ele fica incerto.
"""

import logging
import re
from datetime import date
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

import extracao
import prazo
import validacao
from modelos import CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import interpretar_data, limpar_titulo, normalizar_url
from pdf import ErroPdf, TextoPdf, extrair_texto_pdf
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "ime"
INTERVALO_HORAS = 24
INSTITUICAO = "Instituto Militar de Engenharia (IME)"
_BASE = "https://www.ime.eb.mil.br/vestibular-e-concursos/"
PAGINAS = (_BASE + "cfg-ensino-medio/inscricoes", _BASE + "cfrm/informacoes-cfrm")
URL_LISTAGEM = PAGINAS[0]
CADASTRO = CadastroFonte(
    nome="Concursos de admissão ao IME",
    url=PAGINAS[0],
    instituicao="Instituto Militar de Engenharia",
    sigla="IME",
    site_url="https://www.ime.eb.mil.br/",
)
# Os links só dizem "EDITAL CFG/ATIVA 2026-2027", o que não identifica o concurso fora do site.
PREFIXO_DO_TITULO = "Concurso de admissão ao IME (Exército Brasileiro)"

_EDITAL = re.compile(r"^edital\b", re.IGNORECASE)
_ADITAMENTO = re.compile(r"^adt\b|aditamento", re.IGNORECASE)
_PUBLICADO = re.compile(r"Publicado em:\s*(\d{1,2}/\d{1,2}/\d{4})", re.IGNORECASE)
_NUMERO = re.compile(r"\bEDITAL N[º°]\s*(\d{1,4}),\s*DE\s+\d{1,2}[º°]?\s+DE\s+\w+\s+DE\s+(\d{4})", re.IGNORECASE)
_DESCRICAO = re.compile(
    r"\btorna pública (?P<texto>a abertura das inscrições.{20,500}?)(?:,\s*sendo observadas|\.\s)", re.IGNORECASE
)


def extrair_pagina(html: str, url_pagina: str) -> list[Edital]:
    """Um edital por link "EDITAL ..." da página, com os demais arquivos como documentos.

    Lança ErroColeta se o conteúdo não existir ou não tiver edital, o que indica mudança na página.
    """
    corpo = BeautifulSoup(html, "html.parser").select_one(".com-content-article__body")
    if corpo is None:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: .com-content-article__body não encontrado")

    editais: list[Edital] = []
    outros: list[Documento] = []
    vistas: set[str] = set()
    for link in corpo.find_all("a", href=True):
        url = normalizar_url(link["href"], url_pagina)
        titulo = limpar_titulo(link.get_text())
        if not url or not titulo or url in vistas or not urlsplit(url).path.lower().endswith(".pdf"):
            continue
        vistas.add(url)
        if not _EDITAL.match(titulo):
            tipo = "RETIFICACAO" if _ADITAMENTO.search(titulo) else extracao.classificar_documento(titulo)
            outros.append(Documento(url, titulo, tipo))
            continue
        edital = Edital(fonte=NOME, url_origem=url, documentos=[Documento(url, titulo, "EDITAL")])
        edital.titulo = Campo.encontrado(
            f"{PREFIXO_DO_TITULO} - {titulo}", url_pagina, titulo, "o nome do concurso foi acrescentado pelo coletor"
        )
        edital.instituicao = Campo.encontrado(
            INSTITUICAO, url_pagina, observacao="definida pela fonte, não extraída do texto"
        )
        editais.append(edital)
    if not editais:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: nenhum link de edital encontrado")

    # Com dois editais na página não há como saber de qual é cada arquivo; eles entram nos dois.
    for edital in editais:
        edital.documentos.extend(outros)
    return editais


def interpretar_pdf(edital: Edital, pdf: TextoPdf) -> None:
    """Número, data de publicação e descrição, que só constam no PDF."""
    edital.pdf_lido = pdf.referencia
    if numero := _NUMERO.search(pdf.texto):
        edital.numero = Campo.encontrado(
            f"{int(numero.group(1))}/{numero.group(2)}", pdf.origem(numero.start()), numero.group(0)
        )
    publicado = _PUBLICADO.search(pdf.texto)
    if publicado and (data := interpretar_data(publicado.group(1))):
        edital.data_publicacao = Campo.encontrado(
            data, pdf.origem(publicado.start()), publicado.group(0), "publicação no Diário Oficial da União"
        )
    if descricao := _DESCRICAO.search(pdf.texto):
        texto = descricao["texto"]
        edital.descricao = Campo.encontrado(f"{texto[0].upper()}{texto[1:]}.", pdf.origem(descricao.start()), texto)


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê o edital e os aditamentos, em que sairia uma prorrogação."""
    if not ler_pdf:
        return
    publicacoes = prazo.Publicacoes()
    for documento in edital.documentos:
        if documento.tipo not in ("EDITAL", "RETIFICACAO"):
            continue
        principal = documento.tipo == "EDITAL"
        log.info("PDF: %s", documento.url)
        try:
            pdf = extrair_texto_pdf(cliente.obter_pdf(documento.url), documento.url)
        except (ErroColeta, ErroPdf) as erro:
            pendencia = f"PDF do {'edital' if principal else 'aditamento'} não pôde ser lido: {erro}"
            if isinstance(erro, ErroColeta):
                resultado.registrar_falha(edital, str(erro), pendencia)
            else:
                resultado.avisos.append(str(erro))
                edital.pendencias.append(pendencia)
            if not principal:
                publicacoes.ilegiveis.append(documento.url)
            continue
        if principal:
            interpretar_pdf(edital, pdf)
            publicacoes.edital(prazo.ler_periodos_de_inscricao(pdf.texto, pdf.origem))
        else:
            texto = prazo.descartar_redacao_anterior(pdf.texto)
            publicacoes.alteracao(prazo.ler_periodos_de_inscricao(texto, pdf.origem))
    edital.data_inicio_inscricoes, edital.data_fim_inscricoes = prazo.decidir(publicacoes, [], date.today())


def coletar(cliente: Cliente, detalhes: bool = True, ler_pdf: bool = True) -> ResultadoColeta:
    resultado = ResultadoColeta(NOME, URL_LISTAGEM, CADASTRO, detalhes=detalhes, ler_pdf=ler_pdf and detalhes)
    vistas: set[str] = set()
    for pagina in PAGINAS:
        log.info("Listagem: %s", pagina)
        try:
            editais = extrair_pagina(cliente.obter_html(pagina), pagina)
        except ErroColeta as erro:
            resultado.erros.append(str(erro))  # a falha de uma página não impede ler a outra
            continue
        for edital in editais:
            if edital.url_origem in vistas:
                resultado.avisos.append(f"edital repetido na listagem: {edital.url_origem}")
                continue
            vistas.add(edital.url_origem)
            resultado.editais.append(edital)
    if not resultado.editais:
        resultado.falhou = True
        return resultado

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)
    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado
