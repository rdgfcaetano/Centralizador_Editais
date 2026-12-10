"""Coletor da seção "Editais Abertos" da página "Editais e resultados CAPES" (portal gov.br, Volto).

Estrutura observada em dezembro de 2026 (detalhes em documentação/PERSISTENCIA_SPRINT_5.md):
- a página tem um `#page-document` com títulos `h2.sectionTitle` ("Editais Abertos",
  "Resultados de editais") seguidos de listas de links editadas à mão, sem datas;
- a maioria dos links leva à página permanente de um **programa** (Probral, PAEP), que acumula
  os editais de todos os anos; alguns levam direto ao PDF de um edital, e as alterações desse
  edital aparecem como itens separados ("Edital nº 20/2026 - Alteração");
- arquivos são servidos em `.../arquivo.pdf/@@display-file/file` ou `.../@@download/file`;
- nas páginas de programa, os documentos ficam em tabelas com as colunas "Publicação na WEB" e
  "Nome do documento", e a legenda da tabela (`caption`) costuma trazer o número do edital;
- o prazo aparece no cronograma do PDF e, em muitas páginas, numa tabela "Calendário", quase sempre
  por extenso ("Até às 17h do dia 28 de maio de 2026");
- prorrogações saem como PDFs de alteração, e o calendário da página nem sempre é atualizado; por
  isso as alterações são lidas e aplicadas em ordem (prazo.py).
"""

import logging
import re
from datetime import date
from urllib.parse import urlsplit

from bs4 import BeautifulSoup

import extracao
import prazo
import validacao
from modelos import ENCONTRADO, INCERTO, CadastroFonte, Campo, Documento, Edital, ResultadoColeta
from normalizacao import interpretar_data, limpar_texto, limpar_titulo, normalizar_url
from pdf import ErroPdf, TextoPdf, extrair_texto_pdf
from processamento import processar_itens
from rede import Cliente, ErroColeta

log = logging.getLogger(__name__)

NOME = "capes"
# A página é editada à mão, com poucas mudanças por semana, e uma coleta faz cerca de 120 requisições.
INTERVALO_HORAS = 24
INSTITUICAO = "Coordenação de Aperfeiçoamento de Pessoal de Nível Superior (CAPES)"
URL_LISTAGEM = "https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes"
CADASTRO = CadastroFonte(
    nome="Editais e resultados CAPES",
    url="https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/",
    instituicao="Coordenação de Aperfeiçoamento de Pessoal de Nível Superior",
    sigla="CAPES",
    site_url="https://www.gov.br/capes/pt-br",
)
SECAO = re.compile(r"Editais\s+Abertos", re.IGNORECASE)

# "Edital CAPES/DAAD Probral nº 08/2026": o número só conta se vier depois da palavra "Edital",
# para não confundir com "Portaria nº 129/2026" ou "Ato nº 3/2026" na mesma página.
_NUMERO_DE_EDITAL = re.compile(
    r"\bEdital\b(?:(?!\b(?:Edital|Portaria|Ato|Lei|Decreto)\b)[^.;]){0,160}?" + extracao.NUMERO.pattern, re.IGNORECASE
)
# Sufixo de tamanho dos links: ", formato, pdf, 68,9Kb" ou " - pdf, 191kb".
_SUFIXO_FORMATO = re.compile(r"[\s,.-]*(?:formato\b.*|(?:pdf|docx?|xlsx?)[.,]?\s*\d[\d,.]*\s*[km]b)$", re.IGNORECASE)
# Qualquer ato numerado ("Portaria nº 159, de 9 de abril"), mesmo sem o ano junto do número.
_CITA_NUMERO = re.compile(r"\bn(?:º|°|o\.|\.)\s*\d", re.IGNORECASE)
# Aviso na página de que as inscrições terminaram antes do prazo do edital (AURORA: "Em razão do
# esgotamento orçamentário [...], ficam encerrados os ciclos mensais de inscrição").
_ENCERRAMENTO_ANTECIPADO = re.compile(
    r"\bfic(?:am?|ou|aram) (?:encerrad|suspens|cancelad|revogad)[oa]s?\b[^.]{0,80}"
    r"|\binscri[çc][õo]es (?:est[ãa]o |foram )?(?:encerradas|suspensas|canceladas)\b",
    re.IGNORECASE,
)
_CRONOGRAMA = re.compile(r"cronograma|calend[áa]rio", re.IGNORECASE)
_SUFIXOS_ARQUIVO = ("/@@display-file/file", "/@@download/file")


def eh_arquivo(url: str) -> bool:
    caminho = urlsplit(url).path.lower()
    return caminho.endswith(_SUFIXOS_ARQUIVO) or caminho.endswith(extracao.EXTENSOES_DOCUMENTO)


def extrair_listagem(html: str, url_pagina: str) -> tuple[list[tuple[str, str]], list[str]]:
    """Pares (título, URL) da seção "Editais Abertos" e avisos.

    Lança ErroColeta se a seção não existir, o que indica mudança na página.
    """
    sopa = BeautifulSoup(html, "html.parser")
    titulo = next((h for h in sopa.select("h2.sectionTitle") if SECAO.search(h.get_text())), None)
    if titulo is None:
        raise ErroColeta(f"estrutura inesperada em {url_pagina}: seção \"Editais Abertos\" não encontrada")

    itens, avisos = [], []
    for elemento in titulo.find_next_siblings():
        if elemento.name == "h2":
            break
        for link in elemento.find_all("a"):
            texto = limpar_titulo(link.get_text())
            url = normalizar_url(link.get("href"), url_pagina)
            if texto and url:
                itens.append((texto, url))
            else:
                avisos.append(f"item sem título ou link em {url_pagina}: {texto!r}")
    if not itens:
        avisos.append(f"nenhum edital encontrado em {url_pagina} (lista vazia ou estrutura alterada)")
    return itens, avisos


def agrupar_listagem(itens: list[tuple[str, str]], pagina: str) -> list[Edital]:
    """Cria um edital por item; alterações publicadas como itens separados viram documentos.

    Um PDF cujo título indica alteração ou retificação é anexado ao edital da listagem com o
    mesmo número. Sem esse edital, a alteração fica como registro próprio, para revisão.
    """
    editais: list[Edital] = []
    alteracoes: list[tuple[str, str, Campo]] = []
    for titulo, url in itens:
        numero = extracao.extrair_numero(titulo, pagina)
        if eh_arquivo(url) and extracao.classificar_documento(titulo) == "RETIFICACAO" and numero.valor:
            alteracoes.append((titulo, url, numero))
            continue
        edital = Edital(fonte=NOME, url_origem=url, titulo=Campo.encontrado(titulo, pagina), numero=numero)
        edital.instituicao = Campo.encontrado(
            INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
        )
        if eh_arquivo(url):
            edital.documentos.append(Documento(url, titulo, "EDITAL"))
        editais.append(edital)

    for titulo, url, numero in alteracoes:
        edital = next((e for e in editais if e.numero.valor == numero.valor and eh_arquivo(e.url_origem)), None)
        if edital is None:
            edital = Edital(fonte=NOME, url_origem=url, titulo=Campo.encontrado(titulo, pagina), numero=numero)
            edital.instituicao = Campo.encontrado(
                INSTITUICAO, URL_LISTAGEM, observacao="definida pela fonte, não extraída do texto"
            )
            edital.pendencias.append("alteração listada sem o edital correspondente na listagem")
            editais.append(edital)
        edital.documentos.append(Documento(url, titulo, "RETIFICACAO"))
    return editais


def numeros_de_edital(texto: str | None) -> list[str]:
    """Números de edital ("8/2026") citados em `texto` depois da palavra "Edital"."""
    if not texto:
        return []
    return [f"{int(m.group(1))}/{m.group(2)}" for m in _NUMERO_DE_EDITAL.finditer(texto)]


def identificar_edital_vigente(documento, url: str) -> Campo:
    """Número do edital vigente em uma página de programa.

    Um título "Edital vigente: Edital nº 25/2026" é aceito como encontrado. Sem ele, vale o edital
    do ano mais recente publicado por último, quando as datas dos documentos permitem saber qual é.
    Nos outros casos o número é só um indício e fica incerto ou, se houver mais de um no ano, sem
    valor.
    """
    for titulo in documento.find_all(["h2", "h3", "h4"]):
        texto = limpar_titulo(titulo.get_text())
        if texto and "vigente" in texto.lower() and numeros_de_edital(texto):
            return Campo.encontrado(numeros_de_edital(texto)[0], url, texto)

    citados = {numero for numero in numeros_de_edital(documento.get_text(" "))}
    if not citados:
        return Campo()
    ano = max(int(numero.split("/")[1]) for numero in citados)
    do_ano = sorted((n for n in citados if n.endswith(f"/{ano}")), key=lambda n: int(n.split("/")[0]))

    mais_recente = _publicado_por_ultimo(documento, url, do_ano)
    if mais_recente:
        numero, principal = mais_recente
        return Campo.encontrado(
            numero,
            url,
            principal.titulo,
            f"edital publicado mais recentemente na página do programa ({principal.data_publicacao:%d/%m/%Y})",
        )

    if len(do_ano) == 1:
        return Campo(
            do_ano[0],
            INCERTO,
            url,
            observacao="edital mais recente citado na página do programa; a página não indica qual está vigente",
        )
    return Campo(
        situacao=INCERTO,
        origem=url,
        observacao=f"a página do programa cita vários editais de {ano} ({', '.join(do_ano)}); não há indicação do vigente",
    )


def _publicado_por_ultimo(documento, url: str, numeros: list[str]) -> tuple[str, Documento] | None:
    """O edital cujo PDF saiu depois do primeiro documento de todos os outros, ou None na dúvida."""
    principais, primeiros = {}, {}
    for numero in numeros:
        documentos = documentos_do_edital(documento, url, numero)
        datas = [d.data_publicacao for d in documentos if d.data_publicacao]
        if not datas:
            return None
        primeiros[numero] = min(datas)
        principal = principal_da_lista(documentos)
        if principal and principal.data_publicacao:
            principais[numero] = principal
    for numero, principal in principais.items():
        if all(principal.data_publicacao > primeiros[outro] for outro in numeros if outro != numero):
            return numero, principal
    return None


def prazos_da_pagina(documento, url: str, numero: str | None) -> list[list[prazo.Prazo]]:
    """Prazos do calendário da página: uma lista por tabela e uma para o texto fora das tabelas.

    Ignora as tabelas de documentos e as que têm a legenda de outro edital.
    """
    blocos = []
    for tabela in documento.find_all("table"):
        if any(eh_arquivo(normalizar_url(link["href"], url) or "") for link in tabela.find_all("a", href=True)):
            continue
        da_legenda = numeros_de_edital(_texto(tabela.caption)) if tabela.caption else []
        if numero and da_legenda and numero not in da_legenda:
            continue
        blocos.append(_texto(tabela))
    # Uma cópia, porque as tabelas saem do texto e a página ainda será usada.
    resto = BeautifulSoup(str(documento), "html.parser")
    for tabela in resto.find_all("table"):
        tabela.decompose()
    blocos.append(_texto(resto))
    prazos = (prazo.ler_prazos(" ".join(bloco.split()), lambda _: url) for bloco in blocos)
    return [bloco for bloco in prazos if bloco]


def interpretar_pagina(edital: Edital, html: str) -> list[str]:
    """Preenche o edital com os dados da página do programa e retorna os problemas de estrutura."""
    url = edital.url_origem
    sopa = BeautifulSoup(html, "html.parser")
    documento = sopa.select_one("#page-document")
    if documento is None:
        return [f"estrutura inesperada em {url}: conteúdo da página (#page-document) não encontrado"]

    titulo = limpar_titulo(_texto(documento.select_one("h1")))
    if titulo:
        edital.titulo = Campo.encontrado(titulo, url)
    descricao = _descricao(documento)
    if descricao:
        edital.descricao = Campo.encontrado(descricao, url)

    if edital.numero.situacao != ENCONTRADO:
        edital.numero = identificar_edital_vigente(documento, url)
    if not edital.numero.valor:
        edital.pendencias.append("página de programa sem edital vigente identificado; documentos não associados")
        return []

    edital.documentos = documentos_do_edital(documento, url, edital.numero.valor)
    principal = documento_principal(edital)
    if principal and principal.data_publicacao:
        edital.data_publicacao = Campo.encontrado(
            principal.data_publicacao,
            url,
            limpar_titulo(f"{principal.data_publicacao:%d/%m/%Y} {principal.titulo or ''}"),
            "data de publicação do edital no portal (coluna \"Publicação na WEB\")",
        )
    return []


def aplicar_prazo(
    edital: Edital, publicacoes: prazo.Publicacoes, blocos: list[list[prazo.Prazo]], aviso: str | None, hoje: date
) -> None:
    """Grava o prazo decidido; um aviso de encerramento na página impede confirmar um prazo futuro."""
    inicio, fim = prazo.decidir(publicacoes, blocos, hoje)
    if aviso and fim.valor and fim.valor >= hoje:
        fim.situacao = INCERTO
        fim.observacao = f"a página avisa que as inscrições terminaram antes do prazo: \"{aviso}\""
    if fim.valor:
        edital.data_fim_inscricoes = fim
        # O início com rótulo próprio, lido do PDF, só falta quando o período traz as duas datas.
        if inicio.valor:
            edital.data_inicio_inscricoes = inicio
    elif aviso:
        edital.pendencias.append(f"a página avisa que as inscrições foram interrompidas: \"{aviso}\"")
    atual = edital.data_inicio_inscricoes.valor
    if atual and fim.valor and atual > fim.valor:
        edital.data_inicio_inscricoes = Campo()


def documentos_do_edital(documento, url_pagina: str, numero: str) -> list[Documento]:
    """Arquivos da página que citam o número do edital no título ou na legenda da tabela.

    As páginas de programa listam os editais de todos os anos; sem o filtro pelo número, o edital
    vigente receberia documentos de edições anteriores. A legenda só vale para links cujo título
    não cita outro número ("Anexo - Termo de Outorga"), porque ela é editada à mão e às vezes
    está errada (na página do AURORA, a tabela de portarias tem a legenda do edital).
    """
    documentos: list[Documento] = []
    for link in documento.find_all("a", href=True):
        url = normalizar_url(link["href"], url_pagina)
        if not url or not eh_arquivo(url):
            continue
        titulo = limpar_titulo(_SUFIXO_FORMATO.sub("", link.get_text()))
        anterior = next((d for d in documentos if d.url == url), None)
        if anterior:
            # O mesmo arquivo pode ter um link sem texto (ícone) antes do link com o nome.
            if titulo and not anterior.titulo:
                anterior.titulo, anterior.tipo = titulo, extracao.classificar_documento(titulo)
            continue
        tabela = link.find_parent("table")
        legenda = _texto(tabela.caption) if tabela and tabela.caption else None
        cita_numero = bool(titulo and _CITA_NUMERO.search(titulo))
        if numero not in numeros_de_edital(titulo) and (cita_numero or numero not in numeros_de_edital(legenda)):
            continue
        linha = link.find_parent("tr")
        data = interpretar_data(_texto(linha.find("td"))) if linha else None
        documentos.append(Documento(url, titulo, extracao.classificar_documento(titulo), data))
    return documentos


def documento_principal(edital: Edital) -> Documento | None:
    return principal_da_lista(edital.documentos)


def principal_da_lista(documentos: list[Documento]) -> Documento | None:
    """O PDF do edital: primeiro documento do tipo EDITAL que não seja .doc/.docx."""
    return next((d for d in documentos if d.tipo == "EDITAL" and _eh_pdf(d)), None)


def documentos_com_prazo(edital: Edital) -> list[Documento]:
    """Alterações do edital e anexos de cronograma, na ordem da página (mais recentes primeiro)."""
    return [
        d
        for d in edital.documentos
        if _eh_pdf(d) and (d.tipo == "RETIFICACAO" or (d.tipo == "ANEXO" and _CRONOGRAMA.search(d.titulo or "")))
    ]


def interpretar_pdf(edital: Edital, pdf: TextoPdf) -> None:
    """Aplica ao PDF do edital as regras genéricas de extração; rótulos ausentes deixam o campo ausente."""
    edital.pdf_lido = pdf.referencia
    edital.data_inicio_inscricoes = prazo.ler_inicio(pdf.texto, pdf.origem)
    edital.valor_global = extracao.extrair_valor_global(pdf)


def processar(cliente: Cliente, edital: Edital, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Lê a página do programa (se o item não for um arquivo) e, se `ler_pdf`, os PDFs do edital."""
    blocos, aviso = [], None
    if not eh_arquivo(edital.url_origem):
        log.info("Detalhes: %s", edital.url_origem)
        try:
            html = cliente.obter_html(edital.url_origem)
        except ErroColeta as erro:
            resultado.registrar_falha(edital, str(erro), f"página do programa não pôde ser lida: {erro}")
            return
        for problema in interpretar_pagina(edital, html):
            resultado.registrar_falha(edital, problema, problema)
        documento = BeautifulSoup(html, "html.parser").select_one("#page-document")
        if documento is not None:
            blocos = prazos_da_pagina(documento, edital.url_origem, edital.numero.valor)
            # Um calendário de antes da publicação do edital é o da edição anterior do programa.
            if publicacao := edital.data_publicacao.valor:
                blocos = [[p for p in bloco if p.fim >= publicacao] for bloco in blocos]
            encontrado = _ENCERRAMENTO_ANTECIPADO.search(" ".join(documento.get_text(" ").split()))
            aviso = encontrado.group(0) if encontrado else None

    publicacoes = ler_publicacoes(cliente, edital, resultado) if ler_pdf else prazo.Publicacoes()
    aplicar_prazo(edital, publicacoes, blocos, aviso, date.today())


def ler_publicacoes(cliente: Cliente, edital: Edital, resultado: ResultadoColeta) -> prazo.Publicacoes:
    """Lê o PDF do edital, o anexo de cronograma e as alterações, da mais antiga à mais recente."""
    publicacoes = prazo.Publicacoes()
    principal = documento_principal(edital)
    if principal is None:
        if edital.numero.valor:
            edital.pendencias.append("PDF do edital não encontrado entre os documentos")
    elif pdf := _ler_pdf(cliente, edital, resultado, principal, "PDF do edital"):
        interpretar_pdf(edital, pdf)
        publicacoes.edital(prazo.ler_prazos(pdf.texto, pdf.origem))

    alteracoes = []
    # A página lista o mais recente primeiro; invertida, a ordenação estável desempata por ela.
    for documento in reversed(documentos_com_prazo(edital)):
        nome = "PDF do cronograma" if documento.tipo == "ANEXO" else "PDF da alteração"
        pdf = _ler_pdf(cliente, edital, resultado, documento, nome)
        if pdf is None:
            publicacoes.ilegiveis.append(documento.url)
        elif documento.tipo == "ANEXO":
            publicacoes.edital(prazo.ler_prazos(pdf.texto, pdf.origem))
        else:
            data = documento.data_publicacao or prazo.data_da_assinatura(pdf.texto) or date.min
            alteracoes.append((data, pdf))
    for _, pdf in sorted(alteracoes, key=lambda alteracao: alteracao[0]):
        publicacoes.alteracao(prazo.ler_prazos(prazo.descartar_redacao_anterior(pdf.texto), pdf.origem))
    return publicacoes


def _ler_pdf(
    cliente: Cliente, edital: Edital, resultado: ResultadoColeta, documento: Documento, nome: str
) -> TextoPdf | None:
    """Texto do PDF, ou None com o motivo registrado na coleta e nas pendências do edital."""
    log.info("PDF: %s", documento.url)
    try:
        return extrair_texto_pdf(cliente.obter_pdf(documento.url), documento.url)
    except ErroColeta as erro:
        resultado.registrar_falha(edital, str(erro), f"{nome} não pôde ser obtido: {erro}")
    except ErroPdf as erro:
        resultado.avisos.append(str(erro))
        edital.pendencias.append(f"{nome} não pôde ser interpretado: {erro}")
    return None


def _eh_pdf(documento: Documento) -> bool:
    return "pdf" in urlsplit(documento.url).path.lower()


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
    unicos = []
    for titulo, url in itens:
        if url in vistas:
            resultado.avisos.append(f"item repetido na listagem: {url}")
            continue
        vistas.add(url)
        unicos.append((titulo, url))
    resultado.editais = agrupar_listagem(unicos, URL_LISTAGEM)

    if detalhes:
        processar_itens(processar, cliente, resultado, ler_pdf)

    for edital in resultado.editais:
        validacao.validar(edital)
    return resultado


def _texto(elemento) -> str | None:
    return elemento.get_text(" ") if elemento else None


def _descricao(documento) -> str | None:
    """Parágrafos logo após o título, até o primeiro subtítulo ou tabela."""
    paragrafos = []
    for elemento in documento.find_all(recursive=False):
        if elemento.name in ("h2", "h3", "h4") or elemento.find("table"):
            if paragrafos:
                break
            continue
        if elemento.name != "p":
            continue
        for quebra in elemento.find_all("br"):
            quebra.replace_with("\n")
        texto = limpar_texto(elemento.get_text())
        if texto:
            paragrafos.append(texto)
    return "\n".join(paragrafos) or None
