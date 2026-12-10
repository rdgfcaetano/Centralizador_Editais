"""Leitura dos itens de uma listagem, comum às fontes."""

import logging
from collections.abc import Callable

from modelos import ResultadoColeta
from rede import Cliente

log = logging.getLogger(__name__)


def processar_itens(processar: Callable, cliente: Cliente, resultado: ResultadoColeta, ler_pdf: bool) -> None:
    """Chama `processar(cliente, edital, resultado, ler_pdf)` para cada edital da coleta.

    Um erro não previsto (um formato que o código não trata) fica restrito ao item em que ocorreu.
    """
    for edital in resultado.editais:
        try:
            processar(cliente, edital, resultado, ler_pdf)
        except Exception as erro:
            log.exception("Erro inesperado em %s", edital.url_origem)
            motivo = f"erro inesperado ({type(erro).__name__}: {erro})"
            resultado.registrar_falha(
                edital, f"{motivo} ao processar {edital.url_origem}", f"leitura interrompida por {motivo}"
            )
