"""Acesso HTTP às fontes: identificação, robots.txt, limites de requisição, repetições e erros."""

import logging
import ssl
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit
from urllib.robotparser import RobotFileParser

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.ssl_ import create_urllib3_context

from cache import Cache

log = logging.getLogger(__name__)

USER_AGENT = (
    "CentralizadorEditais/0.1 "
    "(coletor acadêmico de editais; +https://github.com/rdgfcaetano/Centralizador_Editais)"
)
TIMEOUT = (10, 30)  # segundos para conectar e para receber cada bloco da resposta
TEMPO_TOTAL = 120  # segundos para baixar uma resposta inteira (o TIMEOUT não limita o total)
INTERVALO_MINIMO = 1.0  # segundos entre requisições ao mesmo site
TENTATIVAS = 3
ESPERA_MAXIMA = 120  # segundos; um Retry-After maior encerra o acesso ao site nesta coleta
FALHAS_SEGUIDAS = 3  # URLs seguidas sem resposta até considerar o site indisponível
MAX_REQUISICOES = 400  # por fonte, contando repetições; uma coleta normal faz de 25 a 120
STATUS_TEMPORARIOS = {429, 500, 502, 503, 504}
TAMANHO_MAXIMO = 30 * 2**20  # os editais do CNPq têm menos de 1 MB
# As páginas HTML do gov.br não têm validador estável (ver cache.py), então só PDFs vão para o cache.
TIPOS_EM_CACHE = {"pdf"}
INTERMEDIARIOS = Path(__file__).resolve().parent / "certificados" / "intermediarios.pem"


class ErroColeta(Exception):
    """Falha que impede obter ou interpretar uma página da fonte."""


@dataclass
class Metricas:
    """Uso da rede na coleta de uma fonte."""

    requisicoes: int = 0
    repeticoes: int = 0
    nao_modificados: int = 0  # respostas 304, atendidas pelo cache
    bytes_recebidos: int = 0


@dataclass
class Resposta:
    status: int
    cabecalhos: requests.structures.CaseInsensitiveDict
    conteudo: bytes
    codificacao: str | None

    @property
    def texto(self) -> str:
        try:
            return self.conteudo.decode(self.codificacao or "utf-8", errors="replace")
        except LookupError:  # charset desconhecido no Content-Type
            return self.conteudo.decode("utf-8", errors="replace")


class AdaptadorHttps(HTTPAdapter):
    """HTTPS com certificados intermediários que alguns servidores não enviam.

    O site da PMESP e o do IME mandam só o próprio certificado. O navegador baixa o que falta na
    cadeia, mas o OpenSSL não, e a conexão é recusada. Os intermediários só completam a cadeia: a
    verificação continua ligada e termina em uma raiz do certifi, porque a confiança direta em um
    certificado intermediário (cadeia parcial) é desativada.
    """

    def init_poolmanager(self, *args, **kwargs):
        contexto = create_urllib3_context()
        contexto.verify_flags &= ~ssl.VERIFY_X509_PARTIAL_CHAIN
        contexto.load_verify_locations(INTERMEDIARIOS)
        return super().init_poolmanager(*args, ssl_context=contexto, **kwargs)


class Cliente:
    """Faz GETs educados: respeita robots.txt, espaça e limita as requisições a cada site."""

    def __init__(
        self,
        intervalo: float = INTERVALO_MINIMO,
        tentativas: int = TENTATIVAS,
        cache: Cache | None = None,
        max_requisicoes: int = MAX_REQUISICOES,
    ):
        self.sessao = requests.Session()
        self.sessao.headers.update({"User-Agent": USER_AGENT, "Accept-Language": "pt-BR,pt;q=0.9"})
        self.sessao.mount("https://", AdaptadorHttps())
        self.intervalo = intervalo
        self.tentativas = tentativas
        self.cache = cache
        self.max_requisicoes = max_requisicoes
        self.metricas = Metricas()
        self._robots: dict[str, RobotFileParser] = {}
        self._ultima_requisicao: dict[str, float] = {}
        self._falhas_seguidas: dict[str, int] = {}

    def iniciar_fonte(self) -> None:
        """Zera métricas e limites: a falha de uma fonte não impede a seguinte de tentar.

        O intervalo entre requisições é mantido, porque as fontes podem estar no mesmo site.
        """
        self.metricas = Metricas()
        self._falhas_seguidas.clear()

    def obter_html(self, url: str) -> str:
        """Retorna o HTML de `url` ou lança ErroColeta com o motivo."""
        return self._obter(url, "html").texto

    def obter_pdf(self, url: str) -> bytes:
        """Retorna o conteúdo do PDF em `url` ou lança ErroColeta com o motivo."""
        return self._obter(url, "pdf").conteudo

    def _obter(self, url: str, tipo_esperado: str) -> Resposta:
        if not self._permitido(url):
            raise ErroColeta(f"robots.txt não permite acessar {url}")

        cache = self.cache if tipo_esperado in TIPOS_EM_CACHE else None
        entrada = cache.ler(url) if cache else None
        resposta = self._requisitar(url, entrada.cabecalhos() if entrada else None)
        if resposta.status == 304 and entrada:
            self.metricas.nao_modificados += 1
            cache.marcar_uso(url)
            log.info("Sem mudança desde a última coleta: %s", url)
            resposta.conteudo = entrada.conteudo
            return resposta
        if resposta.status != 200:
            raise ErroColeta(f"HTTP {resposta.status} ao acessar {url}")

        tipo = resposta.cabecalhos.get("Content-Type", "")
        if tipo_esperado not in tipo:
            raise ErroColeta(f"resposta inesperada de {url}: Content-Type {tipo or 'ausente'}")
        if cache and b"%PDF-" in resposta.conteudo[:1024]:  # um arquivo inválido não é reaproveitado
            cache.salvar(url, resposta.conteudo, resposta.cabecalhos)
        return resposta

    def _requisitar(self, url: str, cabecalhos: dict[str, str] | None = None) -> Resposta:
        """GET com repetições limitadas; retorna qualquer resposta que não seja um erro temporário."""
        site = urlsplit(url).netloc
        if self._falhas_seguidas.get(site, 0) >= FALHAS_SEGUIDAS:
            raise ErroColeta(f"{site} indisponível nesta coleta; {url} não foi acessado")

        for tentativa in range(1, self.tentativas + 1):
            if self.metricas.requisicoes >= self.max_requisicoes:
                raise ErroColeta(f"limite de {self.max_requisicoes} requisições da coleta atingido antes de {url}")
            self._aguardar(url)
            self.metricas.requisicoes += 1
            self.metricas.repeticoes += tentativa > 1
            espera = self.intervalo * 2**tentativa
            try:
                resposta = self._baixar(url, cabecalhos)
            except requests.Timeout:
                motivo = "tempo limite esgotado"
            except (requests.ConnectionError, requests.exceptions.ChunkedEncodingError) as erro:
                motivo = f"falha de conexão ({erro.__class__.__name__})"
            except requests.RequestException as erro:
                raise ErroColeta(f"erro ao acessar {url}: {erro}") from erro
            else:
                if resposta.status not in STATUS_TEMPORARIOS:
                    self._falhas_seguidas[site] = 0
                    return resposta
                motivo = f"HTTP {resposta.status}"
                pedida = _retry_after(resposta.cabecalhos.get("Retry-After"))
                if pedida > ESPERA_MAXIMA:
                    self._falhas_seguidas[site] = FALHAS_SEGUIDAS
                    raise ErroColeta(f"{motivo} ao acessar {url}: o site pediu para esperar {pedida:.0f} s")
                espera = max(espera, pedida)

            if tentativa < self.tentativas:
                log.warning("%s ao acessar %s; nova tentativa em %.0f s", motivo, url, espera)
                time.sleep(espera)

        self._falhas_seguidas[site] = self._falhas_seguidas.get(site, 0) + 1
        raise ErroColeta(f"{motivo} ao acessar {url} após {self.tentativas} tentativas")

    def _baixar(self, url: str, cabecalhos: dict[str, str] | None) -> Resposta:
        """Um GET, limitando o tamanho e o tempo total da resposta."""
        inicio = time.monotonic()
        with self.sessao.get(url, headers=cabecalhos, timeout=TIMEOUT, stream=True) as resposta:
            conteudo = bytearray()
            for bloco in resposta.iter_content(2**16):
                conteudo += bloco
                if len(conteudo) > TAMANHO_MAXIMO:
                    raise ErroColeta(f"resposta de {url} excede {TAMANHO_MAXIMO // 2**20} MB")
                if time.monotonic() - inicio > TEMPO_TOTAL:
                    raise requests.ReadTimeout(f"download de {url} passou de {TEMPO_TOTAL} s")
            self.metricas.bytes_recebidos += len(conteudo)
            return Resposta(resposta.status_code, resposta.headers, bytes(conteudo), resposta.encoding)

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
        # RFC 9309, seção 2.3.1: um 4xx indica que não há regras (libera tudo); um 5xx ou a falta
        # de resposta indica que as regras existem mas não puderam ser lidas, e a coleta não
        # prossegue sem conhecê-las. Duas exceções mais cautelosas que a RFC, como no
        # RobotFileParser.read(): 401/403 proíbem tudo; e 429 (o servidor pediu para ir mais
        # devagar) é tratado como 5xx, não como arquivo inexistente.
        robots = RobotFileParser(url)
        try:
            resposta = self._requisitar(url)
        except ErroColeta as erro:
            raise ErroColeta(f"não foi possível obter {url}; regras de coleta desconhecidas: {erro}") from erro

        if resposta.status >= 500:
            raise ErroColeta(f"HTTP {resposta.status} ao obter {url}; regras de coleta desconhecidas")
        if resposta.status in (401, 403):
            robots.disallow_all = True
        elif resposta.status >= 400:
            robots.allow_all = True
        else:
            robots.parse(resposta.texto.splitlines())
        return robots


def _retry_after(valor: str | None) -> float:
    """Segundos pedidos no cabeçalho Retry-After (número ou data HTTP); 0 se ausente ou inválido."""
    if not valor:
        return 0
    try:
        return max(0.0, float(int(valor)))
    except ValueError:
        pass
    try:
        instante = parsedate_to_datetime(valor)
    except ValueError:
        return 0
    if instante.tzinfo is None:
        instante = instante.replace(tzinfo=timezone.utc)
    return max(0.0, (instante - datetime.now(timezone.utc)).total_seconds())
