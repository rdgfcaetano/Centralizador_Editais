"""Coletores específicos de cada fonte oficial.

Para acrescentar uma fonte, siga "Adicionar uma fonte" em documentação/OPERACAO.md.
"""

from collections.abc import Callable
from dataclasses import dataclass

from fontes import capes, cnpq, faperj, fapesp, ime, pmesp
from modelos import CadastroFonte, ResultadoColeta


@dataclass(frozen=True)
class Fonte:
    cadastro: CadastroFonte
    url_listagem: str
    coletar: Callable[..., ResultadoColeta]
    intervalo_horas: float  # entre duas coletas agendadas


FONTES = {
    modulo.NOME: Fonte(modulo.CADASTRO, modulo.URL_LISTAGEM, modulo.coletar, modulo.INTERVALO_HORAS)
    for modulo in (cnpq, capes, faperj, fapesp, pmesp, ime)
}
