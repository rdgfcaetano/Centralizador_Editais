"""Gravação temporária dos resultados em JSON para inspeção da coleta."""

import json
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

from modelos import ResultadoColeta


def salvar_json(resultado: ResultadoColeta, pasta: Path, inicio: datetime, fim: datetime) -> Path:
    """Grava o resultado em `<pasta>/<fonte>-<AAAAMMDDTHHMMSS>.json` e retorna o caminho."""
    pasta.mkdir(parents=True, exist_ok=True)
    caminho = pasta / f"{resultado.fonte}-{inicio:%Y%m%dT%H%M%S}.json"
    dados = {
        "fonte": resultado.fonte,
        "url_fonte": resultado.url_fonte,
        "situacao": resultado.situacao,
        "iniciada_em": inicio.isoformat(timespec="seconds"),
        "concluida_em": fim.isoformat(timespec="seconds"),
        "total": len(resultado.publicacoes),
        "publicacoes": [asdict(p) for p in resultado.publicacoes],
        "erros": resultado.erros,
        "avisos": resultado.avisos,
    }
    caminho.write_text(json.dumps(dados, ensure_ascii=False, indent=2, default=str) + "\n", encoding="utf-8")
    return caminho
