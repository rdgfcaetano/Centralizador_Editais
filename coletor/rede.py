"""Acesso HTTP às fontes: identificação, robots.txt, intervalo entre requisições e erros."""

import logging
import time
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import requests

log = logging.getLogger(__name__)

USER_AGENT = (
    "CentralizadorEditais/0.1 "
    "(coletor acadêmico de editais; +https://github.com/rdgfcaetano/Centralizador_Editais)"
)
TIMEOUT = (10, 30)  # segundos para conectar e para receber a resposta
INTERVALO_MINIMO = 1.0  # segundos entre requisições ao mesmo site
TENTATIVAS = 3
STATUS_TEMPORARIOS = {429, 500, 502, 503, 504}
TAMANHO_MAXIMO_PDF = 30 * 2**20  # os editais do CNPq têm menos de 1 MB


class ErroColeta(Exception):
    """Falha que impede obter ou interpretar uma página da fonte."""


class Cliente:
    """Faz GETs educados: respeita robots.txt e espaça as requisições a cada site."""

    def __init__(self, intervalo: float = INTERVALO_MINIMO, tentativas: int = TENTATIVAS):
        self.sessao = requests.Session()
        self.sessao.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"})
        self.intervalo = intervalo
        self.tentativas = tentativas
        self._robots: dict[str, RobotFileParser] = {}
        self._ultima_requisicao: dict[str, float] = {}

    def obter_html(self, url: str) -> str:
        """Retorna o HTML de `url` ou lança ErroColeta com o motivo."""
        return self._obter(url, "html").text

    def obter_pdf(self, url: str) -> bytes:
        """Retorna o conteúdo do PDF em `url` ou lança ErroColeta com o motivo."""
        resposta = self._obter(url, "pdf")
        if len(resposta.content) > TAMANHO_MAXIMO_PDF:
            raise ErroColeta(f"PDF em {url} excede {TAMANHO_MAXIMO_PDF // 2**20} MB")
        return resposta.content

    def _obter(self, url: str, tipo_esperado: str) -> requests.Response:
        if not self._permitido(url):
            raise ErroColeta(f"robots.txt não permite acessar {url}")

        resposta = self._get(url)
        tipo = resposta.headers.get("Content-Type", "")
        if tipo_esperado not in tipo:
            raise ErroColeta(f"resposta inesperada de {url}: Content-Type {tipo or 'ausente'}")
        return resposta

    def _get(self, url: str) -> requests.Response:
        for tentativa in range(1, self.tentativas + 1):
            self._aguardar(url)
            try:
                resposta = self.sessao.get(url, timeout=TIMEOUT)
            except requests.Timeout:
                motivo = "tempo limite esgotado"
            except requests.ConnectionError as erro:
                motivo = f"falha de conexão ({erro.__class__.__name__})"
            except requests.RequestException as erro:
                raise ErroColeta(f"erro ao acessar {url}: {erro}") from erro
            else:
                if resposta.ok:
                    return resposta
                if resposta.status_code not in STATUS_TEMPORARIOS:
                    raise ErroColeta(f"HTTP {resposta.status_code} ao acessar {url}")
                motivo = f"HTTP {resposta.status_code}"

            if tentativa == self.tentativas:
                raise ErroColeta(f"{motivo} ao acessar {url} após {tentativa} tentativas")
            espera = self.intervalo * 2**tentativa
            log.warning("%s ao acessar %s; nova tentativa em %.0f s", motivo, url, espera)
            time.sleep(espera)

    def _aguardar(self, url: str) -> None:
        site = urlsplit(url).netloc
        anterior = self._ultima_requisicao.get(site)
        if anterior is not None:
            restante = self._intervalo_do_site(url) - (time.monotonic() - anterior)
            if restante > 0:
                time.sleep(restante)
        self._ultima_requisicao[site] = time.monotonic()

    def _intervalo_do_site(self, url: str) -> float:
        robots = self._robots.get(urlsplit(url).netloc)
        atraso = robots.crawl_delay(USER_AGENT) if robots else None
        return max(self.intervalo, float(atraso or 0))

    def _permitido(self, url: str) -> bool:
        partes = urlsplit(url)
        robots = self._robots.get(partes.netloc)
        if robots is None:
            robots = self._carregar_robots(f"{partes.scheme}://{partes.netloc}/robots.txt")
            self._robots[partes.netloc] = robots
        return robots.can_fetch(USER_AGENT, url)

    def _carregar_robots(self, url: str) -> RobotFileParser:
        # Mesmas regras do RobotFileParser.read(): 401/403 proíbem tudo e outros 4xx liberam tudo.
        # Se o arquivo não puder ser obtido, a coleta não prossegue sem saber as regras.
        robots = RobotFileParser(url)
        try:
            resposta = self.sessao.get(url, timeout=TIMEOUT)
        except requests.RequestException as erro:
            raise ErroColeta(f"não foi possível obter {url}: {erro}") from erro
        self._ultima_requisicao[urlsplit(url).netloc] = time.monotonic()

        if resposta.status_code in (401, 403):
            robots.disallow_all = True
        elif resposta.status_code >= 400:
            robots.allow_all = True
        else:
            robots.parse(resposta.text.splitlines())
        return robots
