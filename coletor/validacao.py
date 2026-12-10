"""Atribui o estado de validação de um edital a partir dos campos extraídos.

- Obrigatórios: sem eles o registro não identifica a oportunidade.
- Essenciais: sem eles o registro existe, mas não serve ao usuário (por exemplo, sem prazo).
- Opcionais: podem ficar ausentes sem pendência.

Campos incertos, datas inconsistentes e documentos não interpretados levam a REQUER_REVISAO,
que prevalece sobre INCOMPLETO. Sem nenhum problema, o edital fica PENDENTE de revisão humana.
"""

from modelos import AUSENTE, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO, Edital

OBRIGATORIOS = ("titulo",)
ESSENCIAIS = ("data_fim_inscricoes",)


def validar(edital: Edital) -> Edital:
    """Preenche `estado_validacao` e acrescenta as pendências encontradas; retorna o próprio edital."""
    # Pendências anteriores vêm da extração (PDF ilegível, falha de acesso) e exigem revisão.
    revisar = bool(edital.pendencias)
    incompleto = False
    for nome in OBRIGATORIOS + ESSENCIAIS:
        if getattr(edital, nome).situacao == AUSENTE:
            tipo = "obrigatório" if nome in OBRIGATORIOS else "essencial"
            edital.pendencias.append(f"campo {tipo} ausente: {nome}")
            incompleto = True

    for nome in Edital.CAMPOS:
        campo = getattr(edital, nome)
        if campo.situacao == INCERTO:
            edital.pendencias.append(f"campo incerto: {nome} ({campo.observacao})")
            revisar = True

    for problema in _inconsistencias(edital):
        edital.pendencias.append(problema)
        revisar = True

    edital.estado_validacao = REQUER_REVISAO if revisar else INCOMPLETO if incompleto else PENDENTE
    return edital


def _inconsistencias(edital: Edital) -> list[str]:
    inicio = edital.data_inicio_inscricoes.valor
    fim = edital.data_fim_inscricoes.valor
    publicacao = edital.data_publicacao.valor
    problemas = []
    if inicio and fim and fim < inicio:
        problemas.append(f"datas inconsistentes: fim das inscrições ({fim}) antes do início ({inicio})")
    if publicacao and fim and fim < publicacao:
        problemas.append(f"datas inconsistentes: fim das inscrições ({fim}) antes da publicação ({publicacao})")
    return problemas
