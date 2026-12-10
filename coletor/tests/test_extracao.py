import unittest
from datetime import date
from decimal import Decimal

import extracao
from modelos import AUSENTE, ENCONTRADO, INCERTO, Campo
from pdf import extrair_texto_pdf
from tests.auxiliar import PREAMBULO, RECURSOS, gerar_pdf, pdf_de_chamada

URL = "https://fonte.invalid/chamada"
URL_PDF = "https://fonte.invalid/chamada.pdf"


class ExtrairNumero(unittest.TestCase):
    def test_variacoes_de_grafia(self):
        casos = {
            "Chamada CNPq nº 33/2026 - Bolsas": "33/2026",
            "CHAMADA CNPq N° 38/2026 - CIÊNCIA": "38/2026",
            "Chamada CNPq/MIR Nº 23/2026": "23/2026",
            "Edital no. 033 / 2026": "33/2026",
        }
        for titulo, numero in casos.items():
            with self.subTest(titulo=titulo):
                campo = extracao.extrair_numero(titulo, URL)
                self.assertEqual((campo.valor, campo.situacao), (numero, ENCONTRADO))

    def test_titulo_sem_numero(self):
        self.assertEqual(extracao.extrair_numero("Programa de bolsas 2026", URL).situacao, AUSENTE)

    def test_preposicao_no_nao_e_numero(self):
        self.assertEqual(extracao.extrair_numero("Programa de Bolsas no 2026/2027", URL).situacao, AUSENTE)


class ExtrairPeriodoInscricoes(unittest.TestCase):
    def test_periodo_com_quebra_de_linha(self):
        inicio, fim = extracao.extrair_periodo_inscricoes("Chamada FAQ Inscrições:\n26/11/2026 a 02/03/2027", URL)
        self.assertEqual((inicio.valor, fim.valor), (date(2026, 11, 26), date(2027, 3, 2)))
        self.assertEqual(fim.trecho, "Inscrições: 26/11/2026 a 02/03/2027")
        self.assertEqual(fim.origem, URL)

    def test_prorrogacao_na_errata_deixa_o_fim_incerto(self):
        texto = "Inscrições: 07/10/2026 a 07/01/2027 Errata nº 1 Inscrições: 07/10/2026 a 30/01/2027"
        inicio, fim = extracao.extrair_periodo_inscricoes(texto, URL)
        self.assertEqual((inicio.valor, inicio.situacao), (date(2026, 10, 7), ENCONTRADO))
        self.assertEqual(fim.situacao, INCERTO)
        self.assertIn("07/01/2027, 30/01/2027", fim.observacao)

    def test_sem_periodo(self):
        inicio, fim = extracao.extrair_periodo_inscricoes("Inscrições até 11 de dezembro", URL)
        self.assertEqual((inicio.situacao, fim.situacao), (AUSENTE, AUSENTE))


class ExtrairDoPdf(unittest.TestCase):
    def test_prazo_e_valor_com_pagina_de_origem(self):
        pdf = extrair_texto_pdf(pdf_de_chamada("15/12/2026"), URL_PDF)

        fim = extracao.extrair_data_pdf(pdf, extracao.PDF_FIM_INSCRICOES)
        self.assertEqual((fim.valor, fim.situacao), (date(2026, 12, 15), ENCONTRADO))
        self.assertEqual(fim.origem, URL_PDF + "#page=1")
        self.assertEqual(fim.trecho, "Data limite para submissão das propostas 15/12/2026")

        lancamento = extracao.extrair_data_pdf(pdf, extracao.PDF_LANCAMENTO)
        self.assertEqual(lancamento.valor, date(2026, 10, 1))

        valor = extracao.extrair_valor_global(pdf)
        self.assertEqual((valor.valor, valor.situacao), (Decimal("3000000.00"), ENCONTRADO))
        self.assertEqual(valor.origem, URL_PDF + "#page=2")

    def test_rotulo_sem_data_nao_e_confundido_com_prazo(self):
        texto = PREAMBULO + "O proponente deve ter vínculo até a data limite para submissão das propostas; " * 3
        pdf = extrair_texto_pdf(gerar_pdf([texto]), URL_PDF)
        self.assertEqual(extracao.extrair_data_pdf(pdf, extracao.PDF_FIM_INSCRICOES).situacao, AUSENTE)
        self.assertEqual(extracao.extrair_valor_global(pdf).situacao, AUSENTE)

    def test_varios_valores_globais_deixam_o_valor_incerto(self):
        linhas = RECURSOS + "4.2 A Linha 2 será financiada com recursos no valor global estimado de R$ 425.438.160,00."
        pdf = extrair_texto_pdf(gerar_pdf([PREAMBULO + linhas]), URL_PDF)

        valor = extracao.extrair_valor_global(pdf)
        self.assertEqual(valor.situacao, INCERTO)
        self.assertIsNone(valor.valor)
        self.assertIn("R$ 3.000.000,00; R$ 425.438.160,00", valor.observacao)


class Conciliar(unittest.TestCase):
    def pagina(self, valor):
        return Campo.encontrado(valor, URL, "Inscrições: ...")

    def pdf(self, valor):
        return Campo.encontrado(valor, URL_PDF + "#page=3", "Data limite ...")

    def test_valores_iguais_sao_confirmados(self):
        campo = extracao.conciliar(self.pagina(date(2027, 1, 7)), self.pdf(date(2027, 1, 7)), "o prazo")
        self.assertEqual((campo.situacao, campo.origem), (ENCONTRADO, URL))
        self.assertIn("confirmado no PDF", campo.observacao)

    def test_divergencia_mantem_o_valor_da_pagina_e_registra_o_do_pdf(self):
        campo = extracao.conciliar(self.pagina(date(2027, 1, 15)), self.pdf(date(2026, 12, 8)), "o prazo")
        self.assertEqual((campo.valor, campo.situacao), (date(2027, 1, 15), ENCONTRADO))
        self.assertIn("a página informa 15/01/2027", campo.observacao)
        self.assertIn("informa 08/12/2026", campo.observacao)

    def test_pagina_incerta_nao_e_confirmada_pelo_pdf(self):
        pagina = Campo(date(2027, 1, 7), INCERTO, URL, "Inscrições: ...", "a página traz datas diferentes")
        campo = extracao.conciliar(pagina, self.pdf(date(2027, 1, 7)), "o prazo")
        self.assertEqual(campo.situacao, INCERTO)
        self.assertIn("a página traz datas diferentes", campo.observacao)
        self.assertIn("o PDF (" + URL_PDF + "#page=3) informa 07/01/2027", campo.observacao)

    def test_usa_o_valor_que_estiver_disponivel(self):
        self.assertEqual(extracao.conciliar(Campo(), self.pdf(date(2027, 1, 7)), "o prazo").origem, URL_PDF + "#page=3")
        self.assertEqual(extracao.conciliar(self.pagina(date(2027, 1, 7)), Campo(), "o prazo").origem, URL)
        self.assertEqual(extracao.conciliar(Campo(), Campo(), "o prazo").situacao, AUSENTE)


class ClassificarDocumento(unittest.TestCase):
    def test_tipos(self):
        casos = {
            "Chamada": "EDITAL",
            "Retificação nº 01": "RETIFICACAO",
            "Errata nº 1 - 13/10/2026": "RETIFICACAO",
            "ANEXO I - Modelo Estruturado de Proposta": "ANEXO",
            "Resultado preliminar": "RESULTADO",
            "Alteração do Resultado Final do Edital nº 5/2026": "RESULTADO",
            "Edital nº 17/2026 - Prorrogação": "RETIFICACAO",
            "Edital nº 13/2026 - Lista de Inscritos": "OUTRO",
            "Edital nº 17/2026 - Relação das Inscrições Recebidas": "OUTRO",
            "Edital nº 5/2026 - Termo de Outorga e Aceite de Bolsa": "OUTRO",
            "FAQ": "OUTRO",
            None: "OUTRO",
        }
        for titulo, tipo in casos.items():
            with self.subTest(titulo=titulo):
                self.assertEqual(extracao.classificar_documento(titulo), tipo)


if __name__ == "__main__":
    unittest.main()
