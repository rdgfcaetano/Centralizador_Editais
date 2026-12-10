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


if __name__ == "__main__":
    unittest.main()
