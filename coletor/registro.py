"""Log da coleta: texto no terminal e uma linha JSON por evento em logs/coletor.jsonl.

Cada linha do arquivo traz a execução e a fonte em curso, para separar depois as de uma coleta
com falha (`python coletor/historico.py ID`).
"""

import json
import logging
import sys
from datetime import datetime
from logging.handlers import RotatingFileHandler
from pathlib import Path

TAMANHO_MAXIMO = 5 * 2**20
ARQUIVOS_ANTIGOS = 5

# Uma execução coleta uma fonte por vez, então o contexto pode ser do módulo.
contexto: dict[str, str | None] = {"execucao": None, "fonte": None}


class FormatoJson(logging.Formatter):
    def format(self, registro: logging.LogRecord) -> str:
        dados = {
            "quando": datetime.fromtimestamp(registro.created).astimezone().isoformat(timespec="milliseconds"),
            "nivel": registro.levelname,
            **contexto,
            "origem": registro.name,
            "mensagem": registro.getMessage(),
        }
        if registro.exc_info:
            dados["excecao"] = self.formatException(registro.exc_info)
        return json.dumps(dados, ensure_ascii=False)


def configurar_log(arquivo: Path) -> None:
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    em_arquivo = RotatingFileHandler(
        arquivo, maxBytes=TAMANHO_MAXIMO, backupCount=ARQUIVOS_ANTIGOS, encoding="utf-8"
    )
    em_arquivo.setFormatter(FormatoJson())
    destinos: list[logging.Handler] = [em_arquivo]
    if sys.stderr is not None:  # no agendamento do Windows (pythonw) não há terminal
        console = logging.StreamHandler()
        console.setFormatter(
            logging.Formatter("%(asctime)s %(levelname)-7s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S")
        )
        destinos.append(console)
    logging.basicConfig(level=logging.INFO, handlers=destinos, force=True)
    logging.getLogger("urllib3").setLevel(logging.WARNING)
