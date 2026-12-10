"""Estruturas de dados produzidas pelos coletores."""

from dataclasses import dataclass, field
from datetime import date


@dataclass
class Publicacao:
    """Publicação candidata a edital, como encontrada na fonte.

    Campos ausentes na fonte permanecem None, como no banco de dados.
    """

    titulo: str
    url_origem: str
    data_publicacao: date | None = None


@dataclass
class ResultadoColeta:
    fonte: str
    url_fonte: str
    publicacoes: list[Publicacao] = field(default_factory=list)
    erros: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)
    falhou: bool = False

    @property
    def situacao(self) -> str:
        if self.falhou:
            return "falha"
        return "parcial" if self.erros else "sucesso"
