"""Regras determinísticas para reconhecer número, datas, valores e tipos de documento.

As expressões regulares exigem o rótulo junto do valor ("Data limite para submissão das
propostas 02/03/2027"), para não confundir uma data qualquer do texto com o prazo. Quando o
rótulo não aparece, o campo fica ausente em vez de ser deduzido.
"""

import re

from modelos import AUSENTE, ENCONTRADO, INCERTO, Campo
from normalizacao import formatar_reais, interpretar_data, interpretar_valor
from pdf import TextoPdf

_D = r"\d{1,2}/\d{1,2}/\d{4}"

# "no" sem ponto não é aceito: é a preposição em "Programa de Bolsas no 2026/2027".
NUMERO = re.compile(r"\bn(?:º|°|o\.|\.)\s*(\d{1,4})\s*/\s*(\d{4})\b", re.IGNORECASE)
PERIODO_INSCRICOES = re.compile(
    rf"Inscri[çc][õo]es\s*:?\s*(?:de\s+)?({_D})\s*(?:a|até|-|–)\s*({_D})", re.IGNORECASE
)
PDF_FIM_INSCRICOES = re.compile(
    rf"Data limite para (?:a )?(?:submiss[ãa]o|envio) das propostas\.?\s*({_D})", re.IGNORECASE
)
PDF_INICIO_INSCRICOES = re.compile(
    rf"Data de in[íi]cio do per[íi]odo de submiss[ãa]o das propostas\.?\s*({_D})", re.IGNORECASE
)
PDF_LANCAMENTO = re.compile(rf"Lan[çc]amento da Chamada no Di[áa]rio Oficial da Uni[ãa]o[^\d]{{0,80}}?({_D})")
PDF_VALOR_GLOBAL = re.compile(
    r"(?:valor global(?: estimado)?(?: de)?|totalizam)(?: até)?\s*R\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})",
    re.IGNORECASE,
)

# A ordem importa: "Alteração do Resultado" é resultado, "Edital nº 17/2026 - Prorrogação" altera o
# edital, e "Edital nº 13/2026 - Lista de Inscritos" não é o edital, embora comece por "Edital".
_TIPOS_DOCUMENTO = (
    (re.compile(r"resultado", re.IGNORECASE), "RESULTADO"),
    (re.compile(r"\b(?:lista(?:gem)?|rela[çc][ãa]o)\b.*\b(?:inscri|projetos|programas)", re.IGNORECASE), "OUTRO"),
    (re.compile(r"retifica|errata|altera[çc][ãa]o|prorroga", re.IGNORECASE), "RETIFICACAO"),
    (re.compile(r"anexo", re.IGNORECASE), "ANEXO"),
    (re.compile(r"termo de outorga|\bmodelo\b|declara[çc][ãa]o de", re.IGNORECASE), "OUTRO"),
    (re.compile(r"^(?:chamada|edital)\b", re.IGNORECASE), "EDITAL"),
)
EXTENSOES_DOCUMENTO = (".pdf", ".doc", ".docx", ".odt", ".xls", ".xlsx", ".ods", ".zip")


def extrair_numero(titulo: str | None, origem: str) -> Campo:
    """Número oficial no formato "33/2026", a partir de "nº 33/2026" no título."""
    encontrado = NUMERO.search(titulo) if titulo else None
    if not encontrado:
        return Campo()
    numero, ano = encontrado.groups()
    return Campo.encontrado(f"{int(numero)}/{ano}", origem, encontrado.group(0))


def extrair_periodo_inscricoes(texto: str, origem: str) -> tuple[Campo, Campo]:
    """Início e fim de "Inscrições: DD/MM/AAAA a DD/MM/AAAA".

    Uma errata pode repetir a linha com o prazo prorrogado; datas diferentes para o mesmo
    rótulo deixam o campo incerto, como no PDF.
    """
    inicios, fins = {}, {}
    for encontrado in PERIODO_INSCRICOES.finditer(texto):
        trecho = " ".join(encontrado.group(0).split())
        for datas, grupo in ((inicios, 1), (fins, 2)):
            data = interpretar_data(encontrado.group(grupo))
            if data:
                datas.setdefault(data, (origem, trecho))
    return _primeira_data(inicios, "a página"), _primeira_data(fins, "a página")


def extrair_data_pdf(pdf: TextoPdf, padrao: re.Pattern) -> Campo:
    """Primeira data rotulada por `padrao`; incerta se o PDF trouxer datas diferentes para o rótulo."""
    datas = {}
    for encontrado in pdf.buscar(padrao):
        data = interpretar_data(encontrado.group(1))
        if data:
            datas.setdefault(data, (pdf.origem(encontrado.start()), encontrado.group(0)))
    return _primeira_data(datas, "o PDF")


def _primeira_data(datas: dict, fonte: str) -> Campo:
    """Primeira data de {data: (origem, trecho)}; incerta se houver mais de uma."""
    if not datas:
        return Campo()
    data, (origem, trecho) = next(iter(datas.items()))
    campo = Campo.encontrado(data, origem, trecho)
    if len(datas) > 1:
        campo.situacao = INCERTO
        campo.observacao = f"{fonte} traz datas diferentes: " + ", ".join(f"{d:%d/%m/%Y}" for d in datas)
    return campo


def extrair_valor_global(pdf: TextoPdf, padrao: re.Pattern = PDF_VALOR_GLOBAL) -> Campo:
    """Valor global dos recursos; sem valor se o PDF citar mais de um (por exemplo, um por linha)."""
    valores = {}
    for encontrado in pdf.buscar(padrao):
        valores.setdefault(interpretar_valor(encontrado.group(1)), encontrado)
    valores.pop(None, None)
    if not valores:
        return Campo()
    valor, encontrado = next(iter(valores.items()))
    if len(valores) == 1:
        return Campo.encontrado(valor, pdf.origem(encontrado.start()), encontrado.group(0))
    return Campo(
        situacao=INCERTO,
        origem=pdf.origem(encontrado.start()),
        trecho=encontrado.group(0),
        observacao=f"o PDF cita valores globais diferentes ({'; '.join(map(formatar_reais, valores))});"
        " o total precisa ser conferido",
    )


def conciliar(pagina: Campo, pdf: Campo, rotulo: str) -> Campo:
    """Combina o valor da página com o do PDF.

    Se os dois divergirem, vale a página, que é onde saem as prorrogações (o PDF é a versão
    original); a observação registra as duas versões. Um campo já incerto na página
    continua incerto, com o valor do PDF acrescentado à observação.
    """
    if pagina.situacao == INCERTO:
        if pdf.situacao != AUSENTE:
            pagina.observacao += f"; o PDF ({pdf.origem}) informa {_formatar(pdf.valor)}"
        return pagina
    if pagina.situacao == ENCONTRADO and pdf.situacao == ENCONTRADO:
        if pagina.valor == pdf.valor:
            pagina.observacao = f"confirmado no PDF ({pdf.origem})"
            return pagina
        pagina.observacao = (
            f"{rotulo} diverge: a página informa {_formatar(pagina.valor)} e o PDF ({pdf.origem}) "
            f"informa {_formatar(pdf.valor)}; possível prorrogação"
        )
        return pagina
    if pagina.situacao == ENCONTRADO:
        return pagina
    return pdf if pdf.situacao != AUSENTE else pagina


def divergencia(pagina: Campo, pdf: Campo) -> bool:
    """Se a página e o PDF trazem, sem ambiguidade em nenhum dos dois, valores diferentes."""
    return pagina.situacao == pdf.situacao == ENCONTRADO and pagina.valor != pdf.valor


def classificar_documento(titulo: str | None) -> str:
    for padrao, tipo in _TIPOS_DOCUMENTO:
        if titulo and padrao.search(titulo):
            return tipo
    return "OUTRO"


def _formatar(valor) -> str:
    return f"{valor:%d/%m/%Y}" if hasattr(valor, "strftime") else str(valor)
