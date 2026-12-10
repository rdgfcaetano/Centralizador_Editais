"""Resumo de cada execução (logs/execucoes.jsonl): decide o que coletar agora e aponta anomalias.

Cada linha descreve uma coleta ("tipo": "coleta") ou uma nova tentativa de importar o JSON de uma
coleta anterior ("tipo": "importacao").
"""

import json
from collections.abc import Iterable
from datetime import datetime, timedelta
from pathlib import Path

COLETAR = "coletar"
IMPORTAR = "importar"

NOVA_TENTATIVA = timedelta(hours=3)  # depois de uma coleta ou importação que falhou
TOLERANCIA = timedelta(minutes=10)  # a tarefa horária não dispara sempre no mesmo segundo
FALHAS_PARA_ALERTA = 3
MINIMO_PARA_QUEDA = 4  # com menos itens, perder metade é uma variação normal


def ler(arquivo: Path) -> list[dict]:
    """Registros em ordem de gravação; linhas ilegíveis (gravação interrompida) são ignoradas."""
    try:
        linhas = arquivo.read_text(encoding="utf-8", errors="replace").splitlines()
    except FileNotFoundError:
        return []
    registros = []
    for linha in linhas:
        try:
            registro = json.loads(linha)
        except ValueError:
            continue
        if isinstance(registro, dict):
            registros.append(registro)
    return registros


def gravar(arquivo: Path, registro: dict) -> None:
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    with open(arquivo, "a", encoding="utf-8") as saida:
        saida.write(json.dumps(registro, ensure_ascii=False) + "\n")


def coletas(registros: Iterable[dict], fonte: str) -> list[dict]:
    """Coletas completas da fonte: as de teste (--sem-banco, --sem-detalhes, --sem-pdf) não contam."""
    return [r for r in registros if r["fonte"] == fonte and r["tipo"] == "coleta" and r["completa"]]


def proxima_acao(
    fonte: str, intervalo_horas: float, registros: list[dict], agora: datetime
) -> tuple[str | None, datetime]:
    """O que fazer com a fonte agora (COLETAR, IMPORTAR ou None) e quando vence a próxima coleta.

    Uma coleta que falhou é repetida antes do intervalo normal. Se só a importação falhou (banco
    fora do ar), o JSON da última coleta é importado de novo, sem acessar a fonte outra vez.
    """
    anteriores = coletas(registros, fonte)
    if not anteriores:
        return COLETAR, agora
    ultima = anteriores[-1]
    intervalo = timedelta(hours=intervalo_horas)
    falhou = ultima["situacao"] == "falha"
    vencimento = _instante(ultima["inicio"]) + (min(NOVA_TENTATIVA, intervalo) if falhou else intervalo)
    if agora >= vencimento - TOLERANCIA:
        return COLETAR, vencimento

    importacao = [r for r in registros if r["arquivo"] == ultima["arquivo"]][-1]
    if not falhou and importacao["importacao"]["situacao"] == "falha":
        if agora >= _instante(importacao["inicio"]) + NOVA_TENTATIVA - TOLERANCIA:
            return IMPORTAR, vencimento
    return None, vencimento


def alertas(atual: dict, registros: list[dict]) -> list[str]:
    """Anomalias que não são erros da coleta, mas costumam indicar uma mudança na página da fonte."""
    anteriores = coletas(registros, atual["fonte"])
    if atual["situacao"] == "falha":
        seguidas = 1
        for registro in reversed(anteriores):
            if registro["situacao"] != "falha":
                break
            seguidas += 1
        return [f"{seguidas} coletas seguidas falharam"] if seguidas >= FALHAS_PARA_ALERTA else []

    if atual["encontrados"] == 0:
        return ["nenhum edital encontrado: a lista pode estar vazia ou a página pode ter mudado"]
    if not atual["completa"]:
        return []
    anterior = next((r for r in reversed(anteriores) if r["situacao"] != "falha" and r["encontrados"]), None)
    if anterior is None:
        return []
    mensagens = []
    if anterior["encontrados"] >= MINIMO_PARA_QUEDA and atual["encontrados"] < anterior["encontrados"] / 2:
        mensagens.append(f"queda de {anterior['encontrados']} para {atual['encontrados']} editais encontrados")
    if anterior["com_prazo"] >= MINIMO_PARA_QUEDA and atual["com_prazo"] < anterior["com_prazo"] / 2:
        mensagens.append(f"queda de {anterior['com_prazo']} para {atual['com_prazo']} editais com prazo extraído")
    return mensagens


def _instante(texto: str) -> datetime:
    return datetime.fromisoformat(texto)
