"""Cliente HTTP contra um servidor local: repetições, limites, cache condicional e tempo total."""

import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import rede
from cache import Cache
from rede import Cliente, ErroColeta
from tests.auxiliar import pdf_de_chamada

PDF = pdf_de_chamada()


class ComServidor(unittest.TestCase):
    """Cada teste define `self.rotas`: caminho → função(cabeçalhos) → (status, cabeçalhos, corpo)."""

    def setUp(self):
        self.rotas = {}
        self.pedidos = []
        teste = self

        class Tratador(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/robots.txt":
                    status, cabecalhos, corpo = 404, {}, b""
                else:
                    teste.pedidos.append((self.path, dict(self.headers)))
                    status, cabecalhos, corpo = teste.rotas[self.path](self.headers)
                self.send_response(status)
                for nome, valor in {"Content-Length": str(len(corpo)), **cabecalhos}.items():
                    self.send_header(nome, valor)
                self.end_headers()
                self.wfile.write(corpo)

            def log_message(self, *args):
                pass

        servidor = ThreadingHTTPServer(("127.0.0.1", 0), Tratador)
        threading.Thread(target=servidor.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        self.addCleanup(servidor.server_close)
        self.addCleanup(servidor.shutdown)
        self.base = f"http://127.0.0.1:{servidor.server_port}"

        self.esperas = []
        espera = mock.patch("rede.time.sleep", side_effect=self.esperas.append)
        espera.start()
        self.addCleanup(espera.stop)

        temporaria = tempfile.TemporaryDirectory()
        self.addCleanup(temporaria.cleanup)
        self.cache = Cache(Path(temporaria.name) / "cache")

    def fixa(self, caminho, status=200, cabecalhos=None, corpo=b"<p>ok</p>", tipo="text/html; charset=utf-8"):
        self.rotas[caminho] = lambda _: (status, {"Content-Type": tipo, **(cabecalhos or {})}, corpo)


class Indisponibilidade(ComServidor):
    def test_site_indisponivel_deixa_de_ser_acessado_e_a_fonte_seguinte_tenta_de_novo(self):
        for i in range(5):
            self.fixa(f"/{i}", status=503)
        self.fixa("/ok")
        cliente = Cliente(intervalo=0, tentativas=2)
        for i in range(5):
            with self.assertRaises(ErroColeta) as erro:
                cliente.obter_html(f"{self.base}/{i}")
        self.assertIn("indisponível nesta coleta", str(erro.exception))
        self.assertEqual(len(self.pedidos), rede.FALHAS_SEGUIDAS * 2)  # as duas últimas URLs não são pedidas

        cliente.iniciar_fonte()
        self.assertEqual(cliente.obter_html(self.base + "/ok"), "<p>ok</p>")
        self.assertEqual(cliente.metricas.requisicoes, 1)

    def test_404_nao_conta_como_site_indisponivel(self):
        for i in range(5):
            self.fixa(f"/{i}", status=404)
        cliente = Cliente(intervalo=0)
        for i in range(5):
            with self.assertRaisesRegex(ErroColeta, "HTTP 404"):
                cliente.obter_html(f"{self.base}/{i}")
        self.assertEqual(len(self.pedidos), 5)

    def test_servidor_desligado(self):
        cliente = Cliente(intervalo=0, tentativas=2)
        with self.assertRaisesRegex(ErroColeta, "regras de coleta desconhecidas.*falha de conexão"):
            cliente.obter_html("http://127.0.0.1:9/pagina")  # porta 9 (discard): ninguém atende

    def test_retry_after_e_respeitado(self):
        respostas = iter([(503, {"Retry-After": "7"}, b""), (200, {"Content-Type": "text/html"}, b"ok")])
        self.rotas["/a"] = lambda _: next(respostas)
        self.assertEqual(Cliente(intervalo=0).obter_html(self.base + "/a"), "ok")
        self.assertIn(7, self.esperas)

    def test_retry_after_longo_encerra_o_acesso_ao_site(self):
        self.fixa("/a", status=429, cabecalhos={"Retry-After": "3600"})
        self.fixa("/b")
        cliente = Cliente(intervalo=0)
        with self.assertRaisesRegex(ErroColeta, "pediu para esperar 3600 s"):
            cliente.obter_html(self.base + "/a")
        with self.assertRaisesRegex(ErroColeta, "indisponível nesta coleta"):
            cliente.obter_html(self.base + "/b")
        self.assertEqual(len(self.pedidos), 1)

    def test_limite_de_requisicoes_por_coleta(self):
        self.fixa("/a")
        cliente = Cliente(intervalo=0, max_requisicoes=3)  # robots.txt + 2 páginas
        cliente.obter_html(self.base + "/a")
        cliente.obter_html(self.base + "/a")
        with self.assertRaisesRegex(ErroColeta, "limite de 3 requisições"):
            cliente.obter_html(self.base + "/a")

    def test_download_interrompido_e_repetido(self):
        respostas = iter([(200, {"Content-Length": str(len(PDF) + 50)}, PDF[:500]), (200, {}, PDF)])

        def responder(_):
            status, cabecalhos, corpo = next(respostas)
            return status, {"Content-Type": "application/pdf", "Connection": "close", **cabecalhos}, corpo

        self.rotas["/a.pdf"] = responder
        cliente = Cliente(intervalo=0)
        self.assertEqual(cliente.obter_pdf(self.base + "/a.pdf"), PDF)
        self.assertEqual(cliente.metricas.repeticoes, 1)

    def test_limites_de_tempo_total_e_de_tamanho(self):
        self.fixa("/a")
        with mock.patch("rede.TEMPO_TOTAL", -1):
            with self.assertRaisesRegex(ErroColeta, "tempo limite esgotado"):
                self.cliente_com_robots().obter_html(self.base + "/a")
        with mock.patch("rede.TAMANHO_MAXIMO", 3):
            with self.assertRaisesRegex(ErroColeta, "excede"):
                self.cliente_com_robots().obter_html(self.base + "/a")

    def cliente_com_robots(self):
        cliente = Cliente(intervalo=0)
        cliente._permitido = lambda url: True
        return cliente


class CacheCondicional(ComServidor):
    def servir_pdf(self, etag='W/"abc"', enviado=None, corpo=PDF):
        """Responde 304 ao ETag esperado; `enviado` é o ETag como sai na resposta."""

        def responder(cabecalhos):
            if cabecalhos.get("If-None-Match") == etag:
                return 304, {}, b""
            return 200, {"Content-Type": "application/pdf", "ETag": enviado or etag}, corpo

        self.rotas["/a.pdf"] = responder

    def obter(self):
        """Um cliente novo, como em outra execução do coletor."""
        self.cliente = Cliente(intervalo=0, cache=self.cache)
        return self.cliente.obter_pdf(self.base + "/a.pdf")

    def test_304_usa_a_copia_local(self):
        self.servir_pdf()
        self.assertEqual(self.obter(), PDF)
        self.assertEqual(self.cliente.metricas.nao_modificados, 0)
        self.assertEqual(self.obter(), PDF)
        self.assertEqual(self.cliente.metricas.nao_modificados, 1)

    def test_sufixo_do_dynatrace_e_removido_do_etag(self):
        self.servir_pdf(etag='W/"abc"', enviado='W/"abc:dtagent1034+TA:dtagent1034+TA"')
        self.obter()
        self.assertEqual(self.obter(), PDF)
        self.assertEqual(self.pedidos[-1][1]["If-None-Match"], 'W/"abc"')
        self.assertEqual(self.cliente.metricas.nao_modificados, 1)

    def test_last_modified(self):
        data = "Wed, 09 Dec 2026 12:00:00 GMT"

        def responder(cabecalhos):
            if cabecalhos.get("If-Modified-Since") == data:
                return 304, {}, b""
            return 200, {"Content-Type": "application/pdf", "Last-Modified": data}, PDF

        self.rotas["/a.pdf"] = responder
        self.obter()
        self.assertEqual(self.obter(), PDF)
        self.assertEqual(self.cliente.metricas.nao_modificados, 1)

    def test_arquivo_alterado_substitui_a_copia(self):
        self.servir_pdf()
        self.obter()
        novo = pdf_de_chamada("30/01/2027")
        self.servir_pdf(etag='W/"novo"', corpo=novo)
        self.assertEqual(self.obter(), novo)
        self.assertEqual(self.obter(), novo)
        self.assertEqual(self.cliente.metricas.nao_modificados, 1)

    def test_copia_corrompida_e_baixada_de_novo(self):
        self.servir_pdf()
        self.obter()
        next(self.cache.pasta.glob("*.bin")).write_bytes(b"%PDF-lixo")
        with self.assertLogs("cache", "WARNING"):
            self.assertEqual(self.obter(), PDF)
        self.assertNotIn("If-None-Match", self.pedidos[-1][1])

    def test_sem_validador_ou_com_conteudo_invalido_nao_guarda(self):
        self.fixa("/a.pdf", tipo="application/pdf", corpo=PDF)
        self.obter()
        self.fixa("/a.pdf", tipo="application/pdf", cabecalhos={"ETag": '"x"'}, corpo=b"<html>erro</html>")
        self.obter()
        self.assertFalse(self.cache.pasta.exists())

    def test_limpeza_apaga_so_o_que_nao_e_usado(self):
        self.servir_pdf()
        self.obter()
        self.assertEqual(self.cache.limpar(dias=1), 0)
        self.assertEqual(self.cache.limpar(dias=-1), 2)


if __name__ == "__main__":
    unittest.main()
