"""Execução completa do coletor com fontes falsas, sem rede nem banco."""

import contextlib
import io
import json
import logging
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import execucoes
import historico
import main
from fontes import Fonte, cnpq
from modelos import Campo, Edital, ResultadoColeta
from trava import trava_exclusiva


def fonte(nome, coletar, intervalo_horas=12):
    return Fonte(cnpq.CADASTRO, f"https://{nome}.invalid", coletar, intervalo_horas)


def coletar_bem(_cliente, detalhes=True, ler_pdf=True):
    edital = Edital("boa", "https://boa.invalid/1", titulo=Campo.encontrado("Chamada", "https://boa.invalid"))
    return ResultadoColeta(
        "boa", "https://boa.invalid", cnpq.CADASTRO, editais=[edital], detalhes=detalhes, ler_pdf=ler_pdf
    )


def coletar_com_erro(*_args, **_kwargs):
    raise RuntimeError("formato não previsto")


class Execucao(unittest.TestCase):
    def setUp(self):
        temporaria = tempfile.TemporaryDirectory()
        self.addCleanup(temporaria.cleanup)
        self.pasta = Path(temporaria.name)
        raiz = logging.getLogger()
        anteriores, nivel = raiz.handlers[:], raiz.level

        def restaurar():
            for destino in raiz.handlers:
                destino.close()
            raiz.handlers, raiz.level = anteriores, nivel

        self.addCleanup(restaurar)
        self.importados = []
        self.importacao = {"situacao": "ok", "novos": 1, "alterados": 0}
        for alvo, valor in {
            "main.PASTA_LOGS": self.pasta / "logs",
            "main.PASTA_CACHE": self.pasta / "cache",
            "main.importar": lambda caminho: self.importados.append(caminho) or self.importacao,
        }.items():
            substituto = mock.patch(alvo, valor)
            substituto.start()
            self.addCleanup(substituto.stop)
        # "a_ruim" vem antes de "boa" na ordem de execução.
        fontes = mock.patch.dict(
            main.FONTES, {"a_ruim": fonte("ruim", coletar_com_erro), "boa": fonte("boa", coletar_bem)}, clear=True
        )
        fontes.start()
        self.addCleanup(fontes.stop)

    def executar(self, *argumentos):
        with contextlib.redirect_stderr(io.StringIO()) as self.console:
            return main.main([*argumentos, "--saida", str(self.pasta / "saida")])

    def registros(self):
        return execucoes.ler(self.pasta / "logs" / "execucoes.jsonl")

    def test_falha_em_uma_fonte_nao_impede_as_demais_e_fica_registrada(self):
        self.assertEqual(self.executar(), 1)

        ruim, boa = self.registros()
        self.assertEqual((ruim["fonte"], ruim["situacao"], ruim["encontrados"]), ("a_ruim", "falha", 0))
        self.assertIn("RuntimeError: formato não previsto", ruim["erros"][0])
        self.assertEqual((boa["situacao"], boa["encontrados"], boa["processados"], boa["falhas"]), ("sucesso", 1, 1, 0))
        for registro in (ruim, boa):
            self.assertLessEqual(registro["inicio"], registro["fim"])
            self.assertGreaterEqual(registro["duracao_s"], 0)
        self.assertEqual(len(self.importados), 2)  # a coleta com falha também é registrada no banco
        dados = json.loads(self.importados[0].read_text(encoding="utf-8"))
        self.assertEqual((dados["situacao"], dados["editais"]), ("falha", []))

    def test_log_estruturado_traz_execucao_fonte_e_excecao(self):
        self.executar()
        eventos = execucoes.ler(self.pasta / "logs" / "coletor.jsonl")
        erro = next(e for e in eventos if "excecao" in e)
        self.assertEqual((erro["nivel"], erro["fonte"]), ("ERROR", "a_ruim"))
        self.assertEqual(erro["execucao"], self.registros()[0]["execucao"])
        self.assertIn("Traceback", erro["excecao"])

    def test_agendado_coleta_so_o_que_venceu(self):
        self.assertEqual(self.executar("--fonte", "boa", "--agendado"), 0)
        self.assertEqual(self.executar("--fonte", "boa", "--agendado"), 0)
        self.assertEqual(len(self.registros()), 1)
        self.assertIn("Fora do horário", self.console.getvalue())
        self.assertEqual(self.executar("--fonte", "boa"), 0)  # manual: coleta sempre
        self.assertEqual(len(self.registros()), 2)

    def test_importacao_que_falhou_e_retomada_com_o_mesmo_arquivo(self):
        self.importacao = {"situacao": "falha"}
        self.assertEqual(self.executar("--fonte", "boa", "--agendado"), 1)
        self.importacao = {"situacao": "ok"}
        with mock.patch("execucoes.NOVA_TENTATIVA", execucoes.TOLERANCIA):
            self.assertEqual(self.executar("--fonte", "boa", "--agendado"), 0)
            self.assertEqual(self.executar("--fonte", "boa", "--agendado"), 0)
        self.assertEqual([r["tipo"] for r in self.registros()], ["coleta", "importacao"])
        self.assertEqual(self.importados[0], self.importados[1])

    def test_outra_coleta_em_andamento(self):
        # Em outro processo: no Linux, a trava é por arquivo aberto; no Windows, por processo.
        codigo = (
            "import sys, pathlib; from trava import trava_exclusiva\n"
            "with trava_exclusiva(pathlib.Path(sys.argv[1])): print('ok', flush=True); sys.stdin.read()"
        )
        processo = subprocess.Popen(
            [sys.executable, "-c", codigo, str(self.pasta / "logs" / "coletor.lock")],
            cwd=main.PASTA, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True,
        )
        try:
            self.assertEqual(processo.stdout.readline().strip(), "ok")
            self.assertEqual(self.executar(), 3)
            self.assertEqual(self.registros(), [])
        finally:
            processo.communicate()
        with trava_exclusiva(self.pasta / "logs" / "coletor.lock"):  # liberada com o fim do processo
            pass

    def test_historico_lista_execucoes_e_mostra_o_log(self):
        self.executar()
        with contextlib.redirect_stdout(io.StringIO()) as saida:
            self.assertEqual(historico.main(["--falhas"], self.pasta / "logs"), 0)
        self.assertIn("a_ruim: falha", saida.getvalue())
        self.assertNotIn("boa: sucesso", saida.getvalue())

        execucao = self.registros()[0]["execucao"]
        with contextlib.redirect_stdout(io.StringIO()) as saida:
            self.assertEqual(historico.main([execucao, "--fonte", "a_ruim", "--nivel", "ERROR"], self.pasta / "logs"), 0)
        self.assertIn("formato não previsto", saida.getvalue())
        self.assertNotIn("Iniciando", saida.getvalue())


class Importador(unittest.TestCase):
    """A chamada ao importador do backend, com o processo do Node.js simulado."""

    def importar(self, **kwargs):
        with mock.patch("main.subprocess.run", **kwargs), self.assertLogs("coletor"):
            return main.importar(Path("cnpq.json"))

    def test_contagens_e_falhas(self):
        saida = '{"coletaId":7,"novos":2,"alterados":1}\n'
        ok = self.importar(return_value=subprocess.CompletedProcess([], 0, saida, ""))
        self.assertEqual(ok, {"situacao": "ok", "coletaId": 7, "novos": 2, "alterados": 1})
        falha = self.importar(return_value=subprocess.CompletedProcess([], 1, "", "Can't reach database server"))
        self.assertEqual(falha, {"situacao": "falha"})

    def test_node_ausente_ou_travado(self):
        self.assertEqual(self.importar(side_effect=FileNotFoundError()), {"situacao": "falha"})
        self.assertEqual(self.importar(side_effect=subprocess.TimeoutExpired("node", 1)), {"situacao": "falha"})


if __name__ == "__main__":
    unittest.main()
