"""Mostra as últimas coletas e o log de uma delas, para investigar falhas.

Uso: python coletor/historico.py [--fonte cnpq] [--ultimas 20] [--falhas]
     python coletor/historico.py ID          log completo da execução ID
     python coletor/historico.py ID --nivel WARNING
"""

import argparse
import logging
import sys
from datetime import datetime
from pathlib import Path

import execucoes
from fontes import FONTES
from main import PASTA_LOGS, descrever


def tem_problema(registro: dict) -> bool:
    return (
        registro.get("situacao") in ("falha", "parcial")
        or registro["importacao"]["situacao"] == "falha"
        or bool(registro.get("alertas"))
    )


def listar(pasta: Path, fonte: str | None, ultimas: int, so_falhas: bool) -> int:
    registros = execucoes.ler(pasta / "execucoes.jsonl")
    agora = datetime.now().astimezone()
    for nome, definicao in FONTES.items():
        if fonte in (None, nome):
            _, vencimento = execucoes.proxima_acao(nome, definicao.intervalo_horas, registros, agora)
            quando = "agora" if vencimento <= agora else f"{vencimento.astimezone():%d/%m/%Y %H:%M}"
            print(f"{nome}: a cada {definicao.intervalo_horas:g} h; próxima coleta agendada: {quando}")

    escolhidos = [r for r in registros if fonte in (None, r["fonte"]) and (not so_falhas or tem_problema(r))]
    print(f"\n{len(escolhidos[-ultimas:])} execução(ões), da mais recente para a mais antiga:")
    for registro in reversed(escolhidos[-ultimas:]):
        print(f"{registro['execucao']}  {descrever(registro)}")
        for alerta in registro.get("alertas", []):
            print(f"    ALERTA: {alerta}")
        for erro in registro.get("erros", []):
            print(f"    erro: {erro}")
        omitidos = registro.get("total_erros", 0) - len(registro.get("erros", []))
        if omitidos:
            print(f"    ... e mais {omitidos} erro(s); lista completa em {registro['arquivo']}")
    return 0


def mostrar_log(pasta: Path, execucao: str, fonte: str | None, nivel: str) -> int:
    # coletor.jsonl.5 é o mais antigo; coletor.jsonl, o atual.
    arquivos = sorted(pasta.glob("coletor.jsonl.*"), key=lambda a: int(a.suffix[1:]), reverse=True)
    minimo = logging.getLevelName(nivel)
    encontrou = False
    for arquivo in [*arquivos, pasta / "coletor.jsonl"]:
        for evento in execucoes.ler(arquivo):
            if evento["execucao"] != execucao or fonte not in (None, evento["fonte"]):
                continue
            encontrou = True
            if logging.getLevelName(evento["nivel"]) < minimo:
                continue
            print(f"{evento['quando'][11:19]} {evento['nivel']:<7} {evento['fonte'] or '-'} {evento['mensagem']}")
            if "excecao" in evento:
                print(evento["excecao"])
    if not encontrou:
        print(f"nenhum registro da execução {execucao} em {pasta}", file=sys.stderr)
    return 0 if encontrou else 1


def main(argumentos: list[str] | None = None, pasta: Path = PASTA_LOGS) -> int:
    parser = argparse.ArgumentParser(description="Consulta o histórico e o log das coletas.")
    parser.add_argument("execucao", nargs="?", help="identificador da execução, como 20261210T133839")
    parser.add_argument("--fonte", choices=sorted(FONTES))
    parser.add_argument("--ultimas", type=int, default=20)
    parser.add_argument("--falhas", action="store_true", help="só as execuções com falha, erro ou alerta")
    parser.add_argument("--nivel", choices=["INFO", "WARNING", "ERROR"], default="INFO")
    args = parser.parse_args(argumentos)
    if args.execucao:
        return mostrar_log(pasta, args.execucao, args.fonte, args.nivel)
    return listar(pasta, args.fonte, args.ultimas, args.falhas)


if __name__ == "__main__":
    sys.exit(main())
