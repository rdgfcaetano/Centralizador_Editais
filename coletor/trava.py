"""Impede duas coletas ao mesmo tempo (uma manual durante a agendada, por exemplo).

A trava é do sistema operacional sobre um arquivo aberto: ela some com o processo, então uma
coleta interrompida à força não bloqueia as seguintes.
"""

import os
from contextlib import contextmanager
from pathlib import Path

if os.name == "nt":
    import msvcrt

    def _travar(arquivo) -> None:
        msvcrt.locking(arquivo.fileno(), msvcrt.LK_NBLCK, 1)
else:
    import fcntl

    def _travar(arquivo) -> None:
        fcntl.flock(arquivo, fcntl.LOCK_EX | fcntl.LOCK_NB)


class ColetaEmAndamento(Exception):
    """Outro processo já está coletando."""


@contextmanager
def trava_exclusiva(caminho: Path):
    caminho.parent.mkdir(parents=True, exist_ok=True)
    with open(caminho, "a", encoding="utf-8") as arquivo:
        arquivo.seek(0)
        try:
            _travar(arquivo)
        except OSError as erro:
            raise ColetaEmAndamento(f"outra coleta está em andamento ({caminho})") from erro
        yield
