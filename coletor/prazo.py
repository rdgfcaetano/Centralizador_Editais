"""Prazo de inscrição escrito por extenso ou em cronogramas, e a combinação das publicações.

Os editais da CAPES não seguem um rótulo único ("Inscrição das propostas", "Data limite para
submissão das propostas") nem um formato de data ("Até às 17h do dia 30 de dezembro de 2026",
"De 1 de outubro a 3 de novembro de 2026", "13/10/2026 a 30/10/2026"). `ler_prazos` procura um
rótulo conhecido e só aceita a data que vem logo depois, antes do item seguinte do cronograma.

O prazo também muda depois de publicado: `Publicacoes` aplica as alterações do edital em ordem, e
`decidir` confere o resultado com o calendário da página. Uma data só fica `encontrado` quando as
publicações não deixam dúvida sobre ela.
"""

import re
from dataclasses import dataclass, field
from datetime import date

from modelos import INCERTO, Campo

_MESES = (
    "janeiro", "fevereiro", "março", "abril", "maio", "junho",
    "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
)  # fmt: skip
_NUMERO_DO_MES = {nome: numero for numero, nome in enumerate(_MESES, 1)} | {"marco": 3}

_DIA_E_MES = rf"(\d{{1,2}})\s*[º°]?\s+(?:de\s+)?({'|'.join(_NUMERO_DO_MES)})"
_DATA = re.compile(rf"\b(?:(\d{{1,2}})/(\d{{1,2}})/(\d{{4}})|{_DIA_E_MES}\s+(?:de\s+)?(\d{{4}}))\b", re.IGNORECASE)
# Início de um período cujo mês ou ano só aparece no fim: "De 06 a 31 de julho de 2026".
_INICIO_PARCIAL = re.compile(rf"\bde\s+(?:{_DIA_E_MES}|(\d{{1,2}})\s*[º°]?)\s+(?:a|até)\b", re.IGNORECASE)
# Entre as duas datas de um período: "a", "até dia", "até as 18h do dia", "até às 23:59 do dia".
_ENTRE_DATAS = re.compile(
    r"\s*(?:até|a\b|-|–)\s*(?:(?:o\s+)?dia\s*|[àa]s\s+\d{1,2}h\s+de\s+|(?:[àa]s\s*)?\d{1,2}\s*[h:][^.;]{0,50}?\bdia\s*)?",
    re.IGNORECASE,
)

_PROPOSTAS = r"(?:das?|de|dos)\s+(?:propostas?|candidaturas?|projetos?)"
_ROTULO_FIM = re.compile(
    rf"""\b(?:
        Data[-\s]*(?:limite|final)\s+(?:para|de)\s+(?:a\s+)?(?:submiss[ãa]o|envio|inscri[çc][ãa]o)\s+{_PROPOSTAS}
      | (?:Encerramento|Reabertura)\s+do\s+per[ií]odo\s+(?:original\s+)?de\s+submiss[ãa]o\s+{_PROPOSTAS}
      | Encerramento\s+das\s+inscri[çc][õo]es
      | Per[ií]odo\s+de\s+(?:submiss[ãa]o|inscri[çc][ãa]o)\s+{_PROPOSTAS}
      | (?:Inscri[çc][ãa]o|Submiss[ãa]o)\s+{_PROPOSTAS}
      | Inscri[çc][ãa]o\s+d[oa]s\s*(?:\([ao]s\))?\s+candidat[oa]s(?:\s*\([ao]s\))?
      | (?:propostas|candidaturas)\s+dever[ãa]o\s+ser\s+submetidas
      | submiss[ãa]o\s+dever[áa]\s+ser\s+feita\s+no\s+per[ií]odo
      | Envio\s+{_PROPOSTAS}
      | Inscri[çc][õo]es(?=:?\s+de\s+\d)
    )""",
    re.IGNORECASE | re.VERBOSE,
)
_ROTULO_INICIO = re.compile(
    rf"\bIn[íi]cio\s+(?:das\s+inscri[çc][õo]es|(?:do\s+(?:prazo|per[íi]odo)\s+)?(?:para|de)\s+(?:a\s+)?submiss[ãa]o\s+{_PROPOSTAS})",
    re.IGNORECASE,
)
# Um rótulo de fim precedido disto trata de outra coisa: "Início do período de submissão das
# propostas", "Prazo para envio de recurso referente à inscrição das propostas".
_NAO_E_O_FIM = re.compile(r"(?:in[íi]cio|recurso|homologa[çc][ãa]o|an[áa]lise|valida[çc][ãa]o|resultado)\b[^.;:]{0,40}$", re.IGNORECASE)
# O que pode vir imediatamente antes da data: nada (célula ao lado do rótulo), "até", "do dia" ou,
# num período, "de" e "a". Sem isso, "publicado no DOU de 29 de junho de 2026" viraria prazo.
_ANTES_DO_FIM = re.compile(r"(?:^[\s:.)]*|\b(?:até|até\s+o|até\s+o\s+dia|do\s+dia|até\s+dia))\s*$", re.IGNORECASE)
_ANTES_DO_PERIODO = re.compile(r"(?:^[\s:.)]*|\bde)\s*$", re.IGNORECASE)
# Começo de outro item do cronograma ou de outra cláusula: a data depois dele não é do rótulo. As
# iniciais maiúsculas separam o item da palavra comum no meio de uma frase.
_OUTRO_ITEM = re.compile(
    r"\b(?:Resultado|Divulga[çc][ãa]o|Publica[çc][ãa]o|An[áa]lise|In[íi]cio|Homologa[çc][ãa]o|Interposi[çc][ãa]o|"
    r"Prazo|Recurso|Sele[çc][ãa]o|Valida[çc][ãa]o|Solicita[çc][ãa]o|Cadastr\w+|Lei|Decreto|Portaria|[Aa] partir d[eo]|"
    r"publicad[oa]s?|assinado)\b|\s\d{1,2}(?:\.\d{1,2})+\.?\s+[A-Z]"
)
_ALCANCE = 280  # o rótulo mais longo ("Inscrição das propostas, incluindo...") tem uns 230 caracteres

_ONDE_SE_LE = re.compile(r"onde\s+se\s+l[êe]\b.*?\bleia-?\s?se\b:?", re.IGNORECASE | re.DOTALL)
_ASSINATURA = re.compile(r"assinado eletronicamente por [^/]{0,160}?\bem (\d{1,2}/\d{1,2}/\d{4})", re.IGNORECASE)


@dataclass(frozen=True)
class Prazo:
    """Fim das inscrições (e início, se o texto trouxer o período) com a referência para conferência."""

    fim: date
    inicio: date | None
    origem: str
    trecho: str


def _data(partes: re.Match) -> date | None:
    dia, mes, ano, dia_extenso, mes_extenso, ano_extenso = partes.groups()
    try:
        if dia:
            return date(int(ano), int(mes), int(dia))
        return date(int(ano_extenso), _NUMERO_DO_MES[mes_extenso.lower()], int(dia_extenso))
    except ValueError:
        return None


def _inicio_parcial(texto: str, fim: date) -> date | None:
    """Início em "De 1 de outubro a 3 de novembro de 2026": o que falta vem da data final."""
    partes = _INICIO_PARCIAL.search(texto)
    if not partes:
        return None
    dia, mes, dia_sem_mes = partes.groups()
    try:
        inicio = date(fim.year, _NUMERO_DO_MES[mes.lower()] if mes else fim.month, int(dia or dia_sem_mes))
        return inicio if inicio <= fim else inicio.replace(year=fim.year - 1)
    except ValueError:
        return None


def _janela(texto: str, rotulo: re.Match) -> str:
    trecho = texto[rotulo.end() : rotulo.end() + _ALCANCE]
    outro = _OUTRO_ITEM.search(trecho)
    return trecho[: outro.start()] if outro else trecho


def ler_prazos(texto: str, origem) -> list[Prazo]:
    """Datas de fim das inscrições em `texto`, sem repetição; `origem(posição)` devolve a URL de referência."""
    prazos: dict[date, Prazo] = {}
    for rotulo in _ROTULO_FIM.finditer(texto):
        if _NAO_E_O_FIM.search(texto[max(0, rotulo.start() - 60) : rotulo.start()]):
            continue
        janela = _janela(texto, rotulo)
        primeira = _DATA.search(janela)
        if not primeira or not (fim := _data(primeira)):
            continue
        antes, final = janela[: primeira.start()], primeira.end()
        inicio = _inicio_parcial(antes, fim)
        ligacao = _ENTRE_DATAS.match(janela, primeira.end())
        segunda = _DATA.match(janela, ligacao.end()) if ligacao else None
        if segunda and _ANTES_DO_PERIODO.search(antes) and (data := _data(segunda)):
            inicio, fim, final = fim, data, segunda.end()
        elif not inicio and not _ANTES_DO_FIM.search(antes):
            continue
        if inicio and inicio > fim:
            inicio = None
        trecho = " ".join(texto[rotulo.start() : rotulo.end() + final].split())
        if fim not in prazos or (inicio and not prazos[fim].inicio):
            prazos[fim] = Prazo(fim, inicio, origem(rotulo.start()), trecho)
    return list(prazos.values())


# Concursos: "torna pública a abertura das inscrições, no período de 27 de maio a 8 de julho de 2026" e
# "As inscrições deverão ser realizadas [...] no período das 10h00 de 09 de novembro de 2026 às 23h59 de
# 07 de janeiro de 2027". O mês ou o ano do início podem vir só na data final.
_HORA = r"\d{1,2}\s*(?:h|:)\s*(?:\d{2})?\s*(?:min)?"
_PERIODO_DE_INSCRICAO = re.compile(
    rf"\bper[íi]odo\s+(?P<inicio>(?:das?\s+{_HORA}\s+)?(?:d[eo]\s+)(?:dia\s+)?[^.;]{{1,30}}?)"
    rf"\s+(?:a|até|(?:até\s+)?[àa]s\s+{_HORA}\s+d[eo])\s+(?:o\s+)?(?:dia\s+)?(?P<fim>{_DATA.pattern})",
    re.IGNORECASE,
)
_INSCRICAO = re.compile(r"\binscri[çc](?:[ãa]o|[õo]es)\b", re.IGNORECASE)
_OUTRO_PERIODO = re.compile(r"isen[çc][ãa]o|recurso|pagamento|matr[íi]cula", re.IGNORECASE)


def ler_periodos_de_inscricao(texto: str, origem) -> list[Prazo]:
    """Períodos de inscrição de um concurso, sem repetição; a frase precisa citar as inscrições."""
    prazos: dict[date, Prazo] = {}
    for periodo in _PERIODO_DE_INSCRICAO.finditer(texto):
        frase = max(0, periodo.start() - 200)
        antes = texto[frase : periodo.start()]
        depois = texto[periodo.end() : periodo.end() + 40]
        # O assunto do período é o que vem mais perto dele ("pedido de isenção ... no período de").
        if _OUTRO_PERIODO.search(antes[-120:]) or not _INSCRICAO.search(antes + depois):
            continue
        fim = _data(_DATA.fullmatch(periodo["fim"]))
        if not fim or fim in prazos:
            continue
        inicio = _data(partes) if (partes := _DATA.search(periodo["inicio"])) else None
        inicio = inicio or _inicio_parcial(f"de {_DE_INICIAL.sub('', periodo['inicio'])} a", fim)
        if inicio and inicio > fim:
            inicio = None
        comeco = max(frase + m.start() for m in _INSCRICAO.finditer(antes)) if _INSCRICAO.search(antes) else periodo.start()
        prazos[fim] = Prazo(fim, inicio, origem(periodo.start()), " ".join(texto[comeco : periodo.end()].split()))
    return list(prazos.values())


# Tudo o que vem antes do dia no início do período: "de", "das 10h00 de", "do dia".
_DE_INICIAL = re.compile(rf"^(?:das?\s+{_HORA}\s+)?d[eo]\s+(?:dia\s+)?", re.IGNORECASE)
_A_PARTIR = re.compile(r"\ba\s+partir\s+d[eo]\s*$", re.IGNORECASE)


def interpretar_periodo(texto: str) -> tuple[date | None, date | None] | None:
    """Início e fim de um texto que só traz o período ("03 a 30 de junho de 2026", "até 22/07/2026").

    Retorna None se não houver data ou se houver mais de duas, quando não se sabe qual é o prazo.
    """
    encontradas = [(m, _data(m)) for m in _DATA.finditer(texto)]
    if not encontradas or len(encontradas) > 2 or any(data is None for _, data in encontradas):
        return None
    if len(encontradas) == 2:
        inicio, fim = encontradas[0][1], encontradas[1][1]
        return (inicio, fim) if inicio <= fim else None
    unica, data = encontradas[0]
    antes = texto[: unica.start()]
    if _A_PARTIR.search(antes):
        return data, None
    return _inicio_parcial(f"de {_DE_INICIAL.sub('', antes.strip())} ", data), data


def ler_inicio(texto: str, origem) -> Campo:
    """Início das inscrições com rótulo próprio ("Início das inscrições. A partir de 11 de maio de 2026")."""
    for rotulo in _ROTULO_INICIO.finditer(texto):
        data = _DATA.search(texto, rotulo.end(), rotulo.end() + 45)
        if data and (valor := _data(data)):
            return Campo.encontrado(valor, origem(rotulo.start()), texto[rotulo.start() : data.end()])
    return Campo()


def data_da_assinatura(texto: str) -> date | None:
    """Data da (última) assinatura eletrônica: ordena as alterações que o portal lista sem data."""
    datas = [_data(m) for m in map(_DATA.search, _ASSINATURA.findall(texto)) if m]
    return max((d for d in datas if d), default=None)


def descartar_redacao_anterior(texto: str) -> str:
    """Apaga os trechos "Onde se lê ... Leia-se", mantendo as posições para localizar a página."""
    return _ONDE_SE_LE.sub(lambda trecho: " " * len(trecho.group(0)), texto)


@dataclass
class Publicacoes:
    """Prazos vigentes segundo o edital e as suas alterações, aplicadas na ordem de publicação."""

    vigentes: dict[date, Prazo] = field(default_factory=dict)
    substituidos: set[date] = field(default_factory=set)
    ilegiveis: list[str] = field(default_factory=list)  # alterações que não puderam ser lidas

    def edital(self, prazos: list[Prazo]) -> None:
        self.vigentes.update({p.fim: p for p in prazos})

    def alteracao(self, prazos: list[Prazo]) -> None:
        """Substitui o prazo pelo da alteração.

        Em alguns PDFs a tabela da redação anterior sai do texto depois de "Leia-se"; por isso as
        datas já conhecidas não contam como novas. Num edital com várias chamadas, uma data nova
        substitui a mais próxima, que é a da chamada prorrogada.
        """
        novos = {p.fim: p for p in prazos if p.fim not in self.vigentes and p.fim not in self.substituidos}
        if not novos:
            return
        if len(novos) == 1 and len(self.vigentes) > 1:
            nova = next(iter(novos))
            anteriores = [min(self.vigentes, key=lambda d: abs((d - nova).days))]
        else:
            anteriores = list(self.vigentes)
        for anterior in anteriores:
            del self.vigentes[anterior]
            self.substituidos.add(anterior)
        self.vigentes.update(novos)


def decidir(publicacoes: Publicacoes, blocos: list[list[Prazo]], hoje: date) -> tuple[Campo, Campo]:
    """Início e fim das inscrições a partir das publicações e do calendário da página.

    `blocos` traz os prazos de cada tabela da página; tabelas diferentes são chamadas diferentes.
    - A página com uma data que uma alteração já substituiu está desatualizada: vale a alteração.
    - Com todas as datas no passado, as inscrições encerraram: vale a última.
    - Com várias chamadas, vale a próxima a fechar.
    - Nos demais casos com datas diferentes, ou com uma alteração ilegível, o campo fica incerto.
    """
    vigentes, substituidos = publicacoes.vigentes, publicacoes.substituidos
    da_pagina = {p.fim: p for bloco in blocos for p in bloco}
    pagina = {fim: p for fim, p in da_pagina.items() if fim not in substituidos}
    todos = pagina | vigentes
    if not todos:
        return Campo(), Campo()

    datas = sorted(todos)
    proxima = next((d for d in datas if d >= hoje), None)
    escolhido = todos[proxima or datas[-1]]
    inicio = Campo.encontrado(escolhido.inicio, escolhido.origem, escolhido.trecho) if escolhido.inicio else Campo()
    fim = Campo.encontrado(escolhido.fim, escolhido.origem, escolhido.trecho)
    lista = ", ".join(f"{d:%d/%m/%Y}" for d in datas)

    divergem = bool(pagina and vigentes) and not set(pagina) <= set(vigentes)
    chamadas = len([b for b in blocos if b]) > 1 and all(len(b) <= 1 for b in blocos)
    so_na_pagina = escolhido.fim in pagina and escolhido.fim not in vigentes
    if publicacoes.ilegiveis and not (so_na_pagina and vigentes):
        fim.situacao = INCERTO
        fim.observacao = "uma alteração do edital não pôde ser lida e pode ter mudado o prazo"
    elif len(datas) == 1:
        if escolhido.fim in pagina and escolhido.fim in vigentes:
            fim.observacao = "a página e o PDF informam a mesma data"
        elif substituidos & set(da_pagina):
            fim.observacao = "prazo alterado depois do edital; o calendário da página ainda mostra a data anterior"
        elif substituidos:
            fim.observacao = "prazo alterado depois da publicação do edital"
    elif proxima is None:
        fim.observacao = f"última das datas publicadas ({lista}), todas já encerradas"
    elif chamadas and not divergem:
        fim.observacao = f"próxima de várias chamadas ({lista})"
    else:
        fim.situacao = INCERTO
        fim.observacao = f"as publicações trazem datas diferentes: {lista}"
    return inicio, fim
