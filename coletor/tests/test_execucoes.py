import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import execucoes
from execucoes import COLETAR, IMPORTAR

AGORA = datetime(2026, 12, 11, 12, 0, tzinfo=timezone(timedelta(hours=-3)))


def coleta(horas_atras=0.0, **dados):
    return {
        "tipo": "coleta",
        "fonte": "cnpq",
        "completa": True,
        "inicio": (AGORA - timedelta(hours=horas_atras)).isoformat(),
        "situacao": "sucesso",
        "encontrados": 11,
        "com_prazo": 11,
        "arquivo": f"cnpq-{horas_atras}.json",
        "importacao": {"situacao": "ok"},
        **dados,
    }


class ProximaAcao(unittest.TestCase):
    def acao(self, *registros):
        return execucoes.proxima_acao("cnpq", 12, list(registros), AGORA)[0]

    def test_fonte_nunca_coletada(self):
        self.assertEqual(self.acao(), COLETAR)
        self.assertEqual(self.acao(coleta(1, fonte="capes")), COLETAR)

    def test_respeita_o_intervalo_da_fonte(self):
        self.assertIsNone(self.acao(coleta(11)))
        self.assertEqual(self.acao(coleta(12)), COLETAR)
        self.assertEqual(self.acao(coleta(11.95)), COLETAR)  # tolerância da tarefa horária
        self.assertEqual(self.acao(coleta(100)), COLETAR)  # computador desligado por dias

    def test_coleta_de_teste_nao_adia_a_agendada(self):
        self.assertEqual(self.acao(coleta(13), coleta(1, completa=False)), COLETAR)

    def test_coleta_que_falhou_e_repetida_antes(self):
        self.assertIsNone(self.acao(coleta(1, situacao="falha")))
        self.assertEqual(self.acao(coleta(3, situacao="falha")), COLETAR)
        self.assertIsNone(self.acao(coleta(3, situacao="parcial")))  # um item com erro não antecipa

    def test_importacao_que_falhou_e_repetida_sem_nova_coleta(self):
        falha = {"situacao": "falha"}
        self.assertIsNone(self.acao(coleta(1, importacao=falha)))
        pendente = coleta(6, importacao=falha)
        self.assertEqual(self.acao(pendente), IMPORTAR)

        def tentativa(horas, situacao):
            return {**pendente, "tipo": "importacao", "importacao": {"situacao": situacao}, "inicio": coleta(horas)["inicio"]}

        self.assertIsNone(self.acao(pendente, tentativa(1, "falha")))  # espera entre tentativas
        self.assertEqual(self.acao(pendente, tentativa(3, "falha")), IMPORTAR)
        self.assertIsNone(self.acao(pendente, tentativa(3, "ok")))
        self.assertEqual(self.acao(coleta(12, importacao=falha)), COLETAR)  # vencida: coleta de novo


class Alertas(unittest.TestCase):
    def alertas(self, atual, *anteriores):
        return execucoes.alertas(atual, list(anteriores))

    def test_coleta_normal(self):
        self.assertEqual(self.alertas(coleta(), coleta(12)), [])
        self.assertEqual(self.alertas(coleta(encontrados=9, com_prazo=9), coleta(12)), [])
        self.assertEqual(self.alertas(coleta()), [])

    def test_lista_vazia_e_quedas_bruscas(self):
        self.assertIn("nenhum edital", self.alertas(coleta(encontrados=0, com_prazo=0))[0])
        self.assertEqual(
            self.alertas(coleta(encontrados=3, com_prazo=1), coleta(12)),
            ["queda de 11 para 3 editais encontrados", "queda de 11 para 1 editais com prazo extraído"],
        )

    def test_compara_com_a_ultima_coleta_que_encontrou_editais(self):
        vazias = [coleta(24), coleta(12, situacao="falha", encontrados=0, com_prazo=0)]
        self.assertEqual(len(self.alertas(coleta(encontrados=2, com_prazo=2), *vazias)), 2)

    def test_falhas_seguidas(self):
        falha = coleta(situacao="falha", encontrados=0, com_prazo=0)
        self.assertEqual(self.alertas(falha, coleta(6), falha), [])
        self.assertEqual(self.alertas(falha, coleta(9), falha, falha), ["3 coletas seguidas falharam"])


class Arquivo(unittest.TestCase):
    def test_linha_interrompida_e_ignorada(self):
        with tempfile.TemporaryDirectory() as pasta:
            arquivo = Path(pasta) / "logs" / "execucoes.jsonl"
            self.assertEqual(execucoes.ler(arquivo), [])
            execucoes.gravar(arquivo, coleta(2))
            with open(arquivo, "a", encoding="utf-8") as saida:
                saida.write('{"tipo": "cole\n')
            execucoes.gravar(arquivo, coleta(1))
            self.assertEqual([r["arquivo"] for r in execucoes.ler(arquivo)], ["cnpq-2.json", "cnpq-1.json"])


if __name__ == "__main__":
    unittest.main()
