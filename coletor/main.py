"""Executa a coleta de uma fonte e grava os editais extraídos em JSON.

Uso: python coletor/main.py [--fonte cnpq] [--sem-detalhes] [--sem-pdf] [--saida PASTA]
Código de saída: 0 para coleta completa ou parcial, 1 se a fonte não pôde ser coletada.
"""

import argparse
import logging
import sys
from datetime import datetime
from pathlib import Path

from fontes import COLETORES
from modelos import AUSENTE, INCERTO
from rede import Cliente
from saida import resumir, salvar_json

PASTA = Path(__file__).resolve().parent
log = logging.getLogger("coletor")


def configurar_log(arquivo: Path) -> None:
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    formato = logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S")
    console = logging.StreamHandler()
    console.setFormatter(formato)
    em_arquivo = logging.FileHandler(arquivo, encoding="utf-8")
    em_arquivo.setFormatter(formato)
    logging.basicConfig(level=logging.INFO, handlers=[console, em_arquivo])
    logging.getLogger("urllib3").setLevel(logging.WARNING)


def main() -> int:
    parser = argparse.ArgumentParser(description="Coleta publicações candidatas a edital.")
    parser.add_argument("--fonte", choices=sorted(COLETORES), default="cnpq")
    parser.add_argument(
        "--sem-detalhes",
        action="store_true",
        help="não abre a página de cada chamada (só título, número e link; implica --sem-pdf)",
    )
    parser.add_argument(
        "--sem-pdf",
        action="store_true",
        help="não baixa o PDF de cada chamada (sem valor global e sem conferência das datas)",
    )
    parser.add_argument("--saida", type=Path, default=PASTA / "saida", help="pasta dos arquivos JSON")
    args = parser.parse_args()

    configurar_log(PASTA / "logs" / "coletor.log")
    inicio = datetime.now().astimezone()
    log.info("Iniciando coleta da fonte %s", args.fonte)

    try:
        resultado = COLETORES[args.fonte](Cliente(), detalhes=not args.sem_detalhes, ler_pdf=not args.sem_pdf)
    except Exception:
        log.exception("Erro inesperado na coleta da fonte %s", args.fonte)
        return 1

    for aviso in resultado.avisos:
        log.warning(aviso)
    for erro in resultado.erros:
        log.error(erro)

    resumo = resumir(resultado.editais)
    for nome, contagem in resumo["campos"].items():
        if contagem[AUSENTE] or contagem[INCERTO]:
            log.info("Campo %s: %s", nome, contagem)
    log.info("Estados de validação: %s", resumo["estados_validacao"])

    caminho = salvar_json(resultado, args.saida, inicio, datetime.now().astimezone())
    log.info(
        "Coleta %s: %d edital(is), %d erro(s), %d aviso(s). Resultado em %s",
        resultado.situacao,
        len(resultado.editais),
        len(resultado.erros),
        len(resultado.avisos),
        caminho,
    )
    return 1 if resultado.falhou else 0


if __name__ == "__main__":
    sys.exit(main())
