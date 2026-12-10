"""Formato comum de edital, independente da fonte, e resultado de uma coleta."""

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

# Situação de cada campo extraído.
ENCONTRADO = "encontrado"
AUSENTE = "ausente"  # a fonte não informa ou a extração não reconheceu
INCERTO = "incerto"  # há indício, mas o valor diverge entre fontes ou é ambíguo

# Estados de validação do edital, os mesmos do enum EstadoValidacao do banco.
PENDENTE = "PENDENTE"  # dados essenciais sem problema, ainda não conferidos por uma pessoa
VALIDADO = "VALIDADO"  # conferido por uma pessoa; o coletor nunca atribui este estado
INCOMPLETO = "INCOMPLETO"  # falta informação essencial
REQUER_REVISAO = "REQUER_REVISAO"  # problema em um dado essencial ou documento não interpretado


@dataclass
class Campo:
    """Valor extraído com a referência que permite conferi-lo na fonte.

    `origem` é a URL lida (em PDFs, com `#page=N`) e `trecho`, o texto que justifica o valor.
    """

    valor: str | date | Decimal | None = None
    situacao: str = AUSENTE
    origem: str | None = None
    trecho: str | None = None
    observacao: str | None = None

    @classmethod
    def encontrado(cls, valor, origem: str, trecho: str | None = None, observacao: str | None = None):
        return cls(valor, ENCONTRADO, origem, trecho, observacao)


@dataclass
class Documento:
    url: str
    titulo: str | None = None
    tipo: str | None = None  # EDITAL, RETIFICACAO, ANEXO, RESULTADO ou OUTRO, como no banco
    data_publicacao: date | None = None  # quando a fonte informa a data de cada documento


@dataclass
class TextoLido:
    """Referência ao PDF de onde o texto foi extraído."""

    url: str
    sha256: str
    paginas: int
    caracteres: int


@dataclass
class Edital:
    fonte: str
    url_origem: str
    titulo: Campo = field(default_factory=Campo)
    instituicao: Campo = field(default_factory=Campo)
    numero: Campo = field(default_factory=Campo)
    descricao: Campo = field(default_factory=Campo)
    data_publicacao: Campo = field(default_factory=Campo)
    data_inicio_inscricoes: Campo = field(default_factory=Campo)
    data_fim_inscricoes: Campo = field(default_factory=Campo)
    valor_global: Campo = field(default_factory=Campo)
    documentos: list[Documento] = field(default_factory=list)
    pdf_lido: TextoLido | None = None
    estado_validacao: str = PENDENTE
    pendencias: list[str] = field(default_factory=list)
    # Pontos a conferir que não comprometem o uso do edital; viram pendências sem mudar o estado.
    ressalvas: list[str] = field(default_factory=list)

    CAMPOS = (
        "titulo",
        "instituicao",
        "numero",
        "descricao",
        "data_publicacao",
        "data_inicio_inscricoes",
        "data_fim_inscricoes",
        "valor_global",
    )


@dataclass
class CadastroFonte:
    """Identificação da fonte e da instituição no banco (tabelas `fontes` e `instituicoes`)."""

    nome: str
    url: str
    instituicao: str
    sigla: str
    site_url: str


@dataclass
class ResultadoColeta:
    fonte: str
    url_fonte: str
    cadastro: CadastroFonte
    editais: list[Edital] = field(default_factory=list)
    erros: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)
    # URLs dos itens cuja página ou PDF não pôde ser obtido, ou cuja página mudou de estrutura. Um PDF
    # obtido mas ilegível (digitalizado, por exemplo) é um aviso e uma pendência do edital, não uma falha.
    itens_com_falha: list[str] = field(default_factory=list)
    falhou: bool = False
    # Opções da coleta: sem detalhes, os campos ausentes não indicam que a fonte os removeu.
    detalhes: bool = True
    ler_pdf: bool = True

    def registrar_falha(self, edital: Edital, erro: str, pendencia: str) -> None:
        """Falha em um item: a coleta fica parcial, e o edital, com uma pendência para revisão."""
        self.erros.append(erro)
        edital.pendencias.append(pendencia)
        if edital.url_origem not in self.itens_com_falha:
            self.itens_com_falha.append(edital.url_origem)

    @property
    def processados(self) -> int:
        return len(self.editais) - len(self.itens_com_falha)

    @property
    def situacao(self) -> str:
        if self.falhou:
            return "falha"
        return "parcial" if self.erros else "sucesso"
