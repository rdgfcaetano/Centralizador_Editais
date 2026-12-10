"""Atribui o estado de validação de um edital a partir dos campos extraídos.

- Obrigatórios: sem eles o registro não identifica a oportunidade.
- Essenciais: sem eles o registro existe, mas não serve ao usuário (por exemplo, sem prazo).
- Opcionais: podem ficar ausentes sem pendência.

REQUER_REVISAO fica para o que pode levar alguém a perder o prazo ou a ler o edital errado: campo
incerto, datas inconsistentes e documentos não interpretados. Ele prevalece sobre INCOMPLETO.
Campos secundários incertos e ressalvas da extração também aparecem nas pendências, mas não mudam
o estado. Sem problema essencial, o edital fica PENDENTE (extraído, não conferido por uma pessoa).
"""

from modelos import AUSENTE, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO, Edital

OBRIGATORIOS = ("titulo",)
ESSENCIAIS = ("data_fim_inscricoes",)
# Incertos, aparecem como "Não confirmado" na interface, e o edital continua utilizável.
SECUNDARIOS = ("descricao", "data_publicacao", "valor_global")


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
            revisar = revisar or nome not in SECUNDARIOS

    for problema in _inconsistencias(edital):
        edital.pendencias.append(problema)
        revisar = True

    edital.pendencias.extend(edital.ressalvas)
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
