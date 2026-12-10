import unittest
from datetime import date

import prazo
from modelos import AUSENTE, ENCONTRADO, INCERTO

URL = "https://exemplo.invalid/edital.pdf"
HOJE = date(2026, 12, 10)


def ler(texto):
    return prazo.ler_prazos(texto, lambda _: URL)


def periodo(texto):
    return [(p.inicio, p.fim) for p in ler(texto)]


class LerPrazos(unittest.TestCase):
    def test_formatos_publicados_pela_capes(self):
        casos = {
            "Prazo para dúvidas. Até o dia 28 de dezembro de 2026. Inscrição das propostas, incluindo preenchimento do "
            "formulário de inscrição de projetos online e envio da documentação obrigatória. "
            "(https://inscricao.capes.gov.br/) Até às 17h do dia 30 de dezembro de 2026 (horário oficial de Brasília). "
            "Publicação da relação das inscrições.": (None, date(2026, 12, 30)),
            "Data limite para submissão das propostas. Até 02 de outubro de 2026. Resultado": (None, date(2026, 10, 2)),
            "Data final para submissão das propostas 20/10/2026 Divulgação": (None, date(2026, 10, 20)),
            "8.1. As propostas deverão ser submetidas à CAPES até as 23h59min (horário de Brasília) do dia 22 de julho "
            "de 2026, exclusivamente": (None, date(2026, 7, 22)),
            "envio da documentação. Inscrição das candidaturas no sistema da CAPES. De 1 de outubro a 3 de novembro de "
            "2026 até às 17h": (date(2026, 10, 1), date(2026, 11, 3)),
            "Inscrição dos(as) candidatos(as) De 17 de agosto a 1º de outubro de 2026": (date(2026, 8, 17), date(2026, 10, 1)),
            "Submissão de propostas 13/10/2026 a 30/10/2026 até às 17horas": (date(2026, 10, 13), date(2026, 10, 30)),
            "Inscrições De 28/09/2026 até às 23:59 do dia 04/10/2026": (date(2026, 9, 28), date(2026, 10, 4)),
            "Período de submissão das propostas de cursos novos De 24 de agosto de 2026 até as 18h de 18 de dezembro de "
            "2026 Análise": (date(2026, 8, 24), date(2026, 12, 18)),
            "A submissão deverá ser feita no período de 24 de agosto de 2026 até as 18h do dia 18 de dezembro de 2026.": (
                date(2026, 8, 24),
                date(2026, 12, 18),
            ),
            "Envio de propostas no SiCapes pelas IES de 27/07/2026 até 17h do dia 25/08/2026": (
                date(2026, 7, 27),
                date(2026, 8, 25),
            ),
        }
        for texto, esperado in casos.items():
            with self.subTest(texto[:60]):
                self.assertEqual(periodo(texto), [esperado])

    def test_datas_de_outras_coisas_nao_viram_prazo(self):
        for texto in (
            "Início do período de submissão de propostas 24/08/2026",
            "Envio de Proposta de Curso Novo (APCN), publicado no DOU nº 119, de 29 de junho de 2026.",
            "Inscrição das propostas. Assinado eletronicamente por Fulano, Presidente, em 02/07/2026",
            "Submissão de propostas. 6.4. O evento deve ocorrer no período de 18 de janeiro de 2027 a 11 de dezembro de 2027",
            "Inscrição das propostas, conforme cronograma. Divulgação do resultado Até 31 de dezembro de 2026",
            "Inscrição das propostas até 31 de fevereiro de 2026",
            "Data limite para submissão das propostas 2 de outubro Resultado preliminar A partir de 15 de outubro de 2026",
        ):
            with self.subTest(texto[:60]):
                self.assertEqual(ler(texto), [])


class Decidir(unittest.TestCase):
    def decidir(self, edital="", alteracoes=(), pagina=(), ilegiveis=()):
        publicacoes = prazo.Publicacoes(ilegiveis=list(ilegiveis))
        publicacoes.edital(ler(edital))
        for texto in alteracoes:
            publicacoes.alteracao(ler(prazo.descartar_redacao_anterior(texto)))
        _, fim = prazo.decidir(publicacoes, [ler(bloco) for bloco in pagina], HOJE)
        return fim.valor, fim.situacao

    @staticmethod
    def ate(*datas):
        return " ".join(f"Data limite para submissão das propostas {d}." for d in datas)

    def test_sem_data_fica_ausente(self):
        self.assertEqual(self.decidir(), (None, AUSENTE))

    def test_alteracao_prevalece_sobre_pagina_desatualizada(self):
        alteracao = f"Onde se lê: {self.ate('20/12/2026')} Leia-se: {self.ate('15/01/2027')}"
        resultado = self.decidir(self.ate("20/12/2026"), [alteracao], [self.ate("20/12/2026")])
        self.assertEqual(resultado, (date(2027, 1, 15), ENCONTRADO))

    def test_redacao_anterior_fora_de_ordem_no_pdf_nao_conta(self):
        alteracao = f"ONDE SE LÊ: LEIA-SE: {self.ate('20/12/2026')} {self.ate('15/01/2027')}"
        self.assertEqual(self.decidir(self.ate("20/12/2026"), [alteracao]), (date(2027, 1, 15), ENCONTRADO))

    def test_alteracao_de_outro_assunto_mantem_o_prazo(self):
        resultado = self.decidir(self.ate("20/12/2026"), ["Acrescentar o item 14.12.1."])
        self.assertEqual(resultado, (date(2026, 12, 20), ENCONTRADO))

    def test_pagina_com_data_desconhecida_dos_pdfs_fica_incerta(self):
        resultado = self.decidir(self.ate("20/12/2026"), pagina=[self.ate("15/01/2027")])
        self.assertEqual(resultado[1], INCERTO)

    def test_varias_chamadas_vale_a_proxima_e_a_prorrogacao_so_muda_a_sua(self):
        chamadas = [self.ate("02/12/2026"), self.ate("01/07/2027")]
        resultado = self.decidir(" ".join(chamadas), pagina=chamadas)
        self.assertEqual(resultado, (date(2027, 7, 1), ENCONTRADO))
        resultado = self.decidir(" ".join(chamadas), [self.ate("13/12/2026")], chamadas)
        self.assertEqual(resultado, (date(2026, 12, 13), ENCONTRADO))

    def test_datas_diferentes_no_mesmo_texto_ficam_incertas_se_alguma_nao_passou(self):
        self.assertEqual(self.decidir(self.ate("01/12/2026", "20/12/2026"))[1], INCERTO)
        self.assertEqual(self.decidir(self.ate("01/11/2026", "01/12/2026")), (date(2026, 12, 1), ENCONTRADO))

    def test_alteracao_ilegivel_impede_confirmar(self):
        self.assertEqual(self.decidir(self.ate("20/12/2026"), ilegiveis=[URL])[1], INCERTO)


class PeriodosDeInscricao(unittest.TestCase):
    def ler(self, texto):
        return [(p.inicio, p.fim) for p in prazo.ler_periodos_de_inscricao(texto, lambda _: URL)]

    def test_formatos_dos_concursos(self):
        casos = {
            "torna pública a abertura das inscrições, no período de 27 de maio a 8 de julho de 2026, para o": (
                date(2026, 5, 27), date(2026, 7, 8)),
            "estarão abertas, no período de 27 de abril de 2026 a 16 de junho de 2026, as inscrições": (
                date(2026, 4, 27), date(2026, 6, 16)),
            "As inscrições serão pela internet, no período das 10h00 de 09 de novembro de 2026 às 23h59 de 07 de "
            "janeiro de 2027, devendo": (date(2026, 11, 9), date(2027, 1, 7)),
            "período de inscrição de 1 de dezembro a 12 de janeiro de 2026": None,
        }  # fmt: skip
        for texto, esperado in casos.items():
            with self.subTest(texto):
                self.assertEqual(self.ler(texto), [esperado] if esperado else [])

    def test_periodos_de_outros_assuntos_nao_contam(self):
        for texto in (
            "solicitar a isenção da taxa de inscrição no período de 1 de junho a 5 de junho de 2026",
            "as provas serão realizadas no período de 1 de junho a 5 de junho de 2026, na capital",
        ):
            self.assertEqual(self.ler(texto), [], texto)


class InterpretarPeriodo(unittest.TestCase):
    def test_formatos(self):
        casos = {
            "03 a 30 de junho de 2026": (date(2026, 6, 3), date(2026, 6, 30)),
            "de 4 de maio a 3 de julho de 2026": (date(2026, 5, 4), date(2026, 7, 3)),
            "de 03/12/2026 até 14/01/2027": (date(2026, 12, 3), date(2027, 1, 14)),
            "até 22/07/2026": (None, date(2026, 7, 22)),
            "a partir de 03/12/2026": (date(2026, 12, 3), None),  # só o início: não é o prazo
            "fim de março de 2027": None,
            "01/02/2026, 01/03/2026 e 01/04/2026": None,
            "10/12/2026 a 01/12/2026": None,
            "31/02/2026": None,
        }
        for texto, esperado in casos.items():
            with self.subTest(texto):
                self.assertEqual(prazo.interpretar_periodo(texto), esperado)


class DataDaAssinatura(unittest.TestCase):
    def test_usa_a_ultima(self):
        texto = "assinado eletronicamente por Fulano, Presidente, em {}, às 17:00"
        self.assertEqual(
            prazo.data_da_assinatura(texto.format("18/11/2026") + texto.format("07/12/2026")), date(2026, 12, 7)
        )
        self.assertIsNone(prazo.data_da_assinatura("sem assinatura"))


if __name__ == "__main__":
    unittest.main()
