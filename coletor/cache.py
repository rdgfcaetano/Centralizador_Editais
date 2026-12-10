"""Cache em disco para requisições condicionais (ETag e Last-Modified).

Guarda o corpo da resposta e os validadores que o servidor enviou. Na coleta seguinte o cliente
pergunta se o arquivo mudou; com 304, usa a cópia local em vez de baixar de novo. O cache é
descartável: apagar a pasta só faz a próxima coleta baixar tudo.

Medido em 10/12/2026 no gov.br: os PDFs da CAPES respondem 304; as páginas HTML da CAPES trazem um
ETag que muda a cada resposta; o CNPq não envia validador nenhum. Detalhes em
documentação/AUTOMACAO_SPRINT_9.md.
"""

import hashlib
import json
import logging
import os
import re
import time
from dataclasses import dataclass
from pathlib import Path

log = logging.getLogger(__name__)

DIAS_SEM_USO = 90
# O agente de monitoramento do portal (Dynatrace) acrescenta ":dtagent..." ao ETag na resposta, e
# o servidor não reconhece o valor alterado. Sem o sufixo, a comparação funciona.
_SUFIXO_DYNATRACE = re.compile(r':dtagent[^"]*')


@dataclass
class Entrada:
    conteudo: bytes
    etag: str | None
    last_modified: str | None

    def cabecalhos(self) -> dict[str, str]:
        """Cabeçalhos que pedem o conteúdo só se ele tiver mudado."""
        cabecalhos = {}
        if self.etag:
            cabecalhos["If-None-Match"] = self.etag
        if self.last_modified:
            cabecalhos["If-Modified-Since"] = self.last_modified
        return cabecalhos


class Cache:
    """Um par de arquivos por URL: o corpo (.bin) e os metadados (.json).

    Erros de disco viram aviso: sem o cache a coleta é mais lenta, mas continua correta.
    """

    def __init__(self, pasta: Path):
        self.pasta = pasta

    def ler(self, url: str) -> Entrada | None:
        corpo, metadados = self._caminhos(url)
        try:
            dados = json.loads(metadados.read_text(encoding="utf-8"))
            conteudo = corpo.read_bytes()
        except FileNotFoundError:
            return None
        except (OSError, ValueError) as erro:
            log.warning("cache ilegível para %s: %s", url, erro)
            return None
        if hashlib.sha256(conteudo).hexdigest() != dados.get("sha256"):
            log.warning("cache corrompido para %s; o arquivo será baixado de novo", url)
            return None
        return Entrada(conteudo, dados.get("etag"), dados.get("last_modified"))

    def salvar(self, url: str, conteudo: bytes, cabecalhos) -> None:
        """Guarda a resposta se o servidor tiver enviado algum validador."""
        etag = _SUFIXO_DYNATRACE.sub("", cabecalhos.get("ETag") or "") or None
        last_modified = cabecalhos.get("Last-Modified")
        if not etag and not last_modified:
            return
        corpo, metadados = self._caminhos(url)
        dados = {
            "url": url,
            "etag": etag,
            "last_modified": last_modified,
            "sha256": hashlib.sha256(conteudo).hexdigest(),
        }
        try:
            self.pasta.mkdir(parents=True, exist_ok=True)
            # O hash nos metadados detecta uma gravação interrompida entre os dois arquivos.
            corpo.write_bytes(conteudo)
            metadados.write_text(json.dumps(dados, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError as erro:
            log.warning("não foi possível gravar o cache de %s: %s", url, erro)

    def marcar_uso(self, url: str) -> None:
        for caminho in self._caminhos(url):
            try:
                os.utime(caminho)
            except OSError:
                pass

    def limpar(self, dias: int = DIAS_SEM_USO) -> int:
        """Apaga os arquivos sem uso há mais de `dias` dias; retorna quantos foram apagados."""
        limite = time.time() - dias * 86_400
        apagados = 0
        for caminho in [*self.pasta.glob("*.bin"), *self.pasta.glob("*.json")]:
            try:
                if caminho.stat().st_mtime < limite:
                    caminho.unlink()
                    apagados += 1
            except OSError as erro:
                log.warning("não foi possível limpar %s do cache: %s", caminho.name, erro)
        return apagados

    def _caminhos(self, url: str) -> tuple[Path, Path]:
        nome = hashlib.sha256(url.encode()).hexdigest()[:32]
        return self.pasta / f"{nome}.bin", self.pasta / f"{nome}.json"
