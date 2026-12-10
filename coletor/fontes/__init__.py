"""Coletores específicos de cada fonte oficial."""

from fontes import cnpq

COLETORES = {cnpq.NOME: cnpq.coletar}
