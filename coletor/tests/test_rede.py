import unittest
from unittest import mock

import requests

from rede import Cliente, ErroColeta

URL = "https://fonte.invalid/editais"


def resposta(status=200, tipo="text/html; charset=utf-8", texto="<html></html>"):
    r = requests.Response()
    r.status_code = status
    r.headers["Content-Type"] = tipo
    r._content = texto.encode()
    r._content_consumed = True  # o corpo já está em memória; iter_content não lê de um socket
    r.encoding = "utf-8"
    return r


class ClienteSemRobots(Cliente):
    """Cliente cujo robots.txt é definido no teste, sem acessar a rede."""

    def __init__(self, robots="", **kwargs):
        super().__init__(intervalo=0, **kwargs)
        self.robots = robots

    def _carregar_robots(self, url):
        from urllib.robotparser import RobotFileParser

        robots = RobotFileParser(url)
        robots.parse(self.robots.splitlines())
        return robots


class ObterHtml(unittest.TestCase):
    def setUp(self):
        espera = mock.patch("rede.time.sleep")
        espera.start()
        self.addCleanup(espera.stop)

    def test_retorna_html(self):
        cliente = ClienteSemRobots()
        with mock.patch.object(cliente.sessao, "get", return_value=resposta(texto="<p>ok</p>")) as get:
            self.assertEqual(cliente.obter_html(URL), "<p>ok</p>")
        self.assertIsNotNone(get.call_args.kwargs["timeout"])

    def test_retorna_pdf_e_recusa_outro_tipo(self):
        cliente = ClienteSemRobots()
        with mock.patch.object(cliente.sessao, "get", return_value=resposta(tipo="application/pdf", texto="%PDF-1.7")):
            self.assertEqual(cliente.obter_pdf(URL + ".pdf"), b"%PDF-1.7")
        with mock.patch.object(cliente.sessao, "get", return_value=resposta()):
            with self.assertRaisesRegex(ErroColeta, "Content-Type text/html"):
                cliente.obter_pdf(URL + ".pdf")

    def test_respeita_robots_txt(self):
        cliente = ClienteSemRobots("User-agent: *\nDisallow: /editais")
        with mock.patch.object(cliente.sessao, "get") as get:
            with self.assertRaisesRegex(ErroColeta, "robots.txt"):
                cliente.obter_html(URL)
        get.assert_not_called()

    def test_erro_http_definitivo_nao_e_repetido(self):
        cliente = ClienteSemRobots()
        with mock.patch.object(cliente.sessao, "get", return_value=resposta(404)) as get:
            with self.assertRaisesRegex(ErroColeta, "HTTP 404"):
                cliente.obter_html(URL)
        self.assertEqual(get.call_count, 1)

    def test_timeout_e_repetido_ate_o_limite(self):
        cliente = ClienteSemRobots(tentativas=3)
        with mock.patch.object(cliente.sessao, "get", side_effect=requests.ReadTimeout()) as get:
            with self.assertRaisesRegex(ErroColeta, "tempo limite esgotado .* após 3 tentativas"):
                cliente.obter_html(URL)
        self.assertEqual(get.call_count, 3)

    def test_erro_temporario_seguido_de_sucesso(self):
        cliente = ClienteSemRobots()
        respostas = [resposta(503), resposta(texto="<p>ok</p>")]
        with mock.patch.object(cliente.sessao, "get", side_effect=respostas):
            self.assertEqual(cliente.obter_html(URL), "<p>ok</p>")

    def test_rejeita_conteudo_que_nao_e_html(self):
        cliente = ClienteSemRobots()
        with mock.patch.object(cliente.sessao, "get", return_value=resposta(tipo="application/json")):
            with self.assertRaisesRegex(ErroColeta, "Content-Type application/json"):
                cliente.obter_html(URL)



class CarregarRobots(unittest.TestCase):
    """robots.txt segundo a RFC 9309: 4xx libera; 5xx, 429 ou falta de resposta bloqueia a coleta."""

    ROBOTS = "https://fonte.invalid/robots.txt"

    def setUp(self):
        espera = mock.patch("rede.time.sleep")
        espera.start()
        self.addCleanup(espera.stop)

    def obter(self, robots):
        """Chama obter_html com `robots` como resposta (ou exceção) ao pedido do robots.txt."""
        cliente = Cliente(intervalo=0)
        pagina = resposta(texto="<p>ok</p>")

        def get(url, **_kwargs):
            if url != self.ROBOTS:
                return pagina
            if isinstance(robots, Exception):
                raise robots
            return robots

        with mock.patch.object(cliente.sessao, "get", side_effect=get) as chamada:
            try:
                return cliente.obter_html(URL)
            finally:
                self.urls = [c.args[0] for c in chamada.call_args_list]

    def test_regras_do_arquivo_sao_aplicadas(self):
        robots = resposta(tipo="text/plain", texto="User-agent: *\nDisallow: /editais")
        with self.assertRaisesRegex(ErroColeta, "robots.txt não permite"):
            self.obter(robots)
        self.assertEqual(self.urls, [self.ROBOTS])

    def test_4xx_libera_a_coleta(self):
        for status in (400, 404, 410):
            with self.subTest(status=status):
                self.assertEqual(self.obter(resposta(status)), "<p>ok</p>")

    def test_401_e_403_proibem_tudo(self):
        for status in (401, 403):
            with self.subTest(status=status):
                with self.assertRaisesRegex(ErroColeta, "robots.txt não permite"):
                    self.obter(resposta(status))
                self.assertEqual(self.urls, [self.ROBOTS])

    def test_5xx_e_429_bloqueiam_a_coleta(self):
        for status in (429, 500, 502, 503, 504):
            with self.subTest(status=status):
                with self.assertRaisesRegex(ErroColeta, f"não foi possível obter .*robots.txt.*HTTP {status}"):
                    self.obter(resposta(status))
                self.assertEqual(self.urls, [self.ROBOTS] * 3)  # repetido até o limite; a página não é pedida

    def test_sem_resposta_bloqueia_a_coleta(self):
        for erro in (requests.ConnectTimeout(), requests.ReadTimeout(), requests.ConnectionError()):
            with self.subTest(erro=type(erro).__name__):
                with self.assertRaisesRegex(ErroColeta, "não foi possível obter .*robots.txt"):
                    self.obter(erro)
                self.assertEqual(self.urls, [self.ROBOTS] * 3)

if __name__ == "__main__":
    unittest.main()
