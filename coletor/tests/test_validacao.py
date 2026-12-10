import unittest
from datetime import date

from modelos import INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO, Campo, Edital
from validacao import validar

URL = "https://fonte.invalid/chamada"


def edital(**campos) -> Edital:
    dados = {
        "titulo": Campo.encontrado("Chamada nº 1/2026", URL),
        "data_inicio_inscricoes": Campo.encontrado(date(2026, 10, 1), URL),
        "data_fim_inscricoes": Campo.encontrado(date(2026, 12, 1), URL),
    }
    dados.update(campos)
    return Edital(fonte="teste", url_origem=URL, **dados)


class Validar(unittest.TestCase):
    def test_completo_aguarda_revisao_humana(self):
        resultado = validar(edital())
        self.assertEqual(resultado.estado_validacao, PENDENTE)
        self.assertEqual(resultado.pendencias, [])

    def test_opcionais_ausentes_nao_geram_pendencia(self):
        resultado = validar(edital(data_inicio_inscricoes=Campo()))
        self.assertEqual(resultado.estado_validacao, PENDENTE)

    def test_sem_prazo_fica_incompleto(self):
        resultado = validar(edital(data_fim_inscricoes=Campo()))
        self.assertEqual(resultado.estado_validacao, INCOMPLETO)
        self.assertEqual(resultado.pendencias, ["campo essencial ausente: data_fim_inscricoes"])

    def test_sem_titulo_fica_incompleto(self):
        self.assertEqual(validar(edital(titulo=Campo())).estado_validacao, INCOMPLETO)

    def test_campo_incerto_requer_revisao(self):
        incerto = Campo(date(2027, 1, 15), INCERTO, URL, observacao="a página e o PDF divergem")
        resultado = validar(edital(data_fim_inscricoes=incerto))
        self.assertEqual(resultado.estado_validacao, REQUER_REVISAO)
        self.assertIn("a página e o PDF divergem", resultado.pendencias[0])

    def test_campo_secundario_incerto_vira_pendencia_sem_exigir_revisao(self):
        resultado = validar(edital(valor_global=Campo(situacao=INCERTO, observacao="valores diferentes")))
        self.assertEqual(resultado.estado_validacao, PENDENTE)
        self.assertEqual(resultado.pendencias, ["campo incerto: valor_global (valores diferentes)"])

    def test_ressalva_vira_pendencia_sem_esconder_outro_problema(self):
        registro = edital()
        registro.ressalvas.append("prazo da página difere do PDF")
        self.assertEqual(validar(registro).estado_validacao, PENDENTE)
        self.assertEqual(registro.pendencias, ["prazo da página difere do PDF"])

        registro = edital(data_fim_inscricoes=Campo())
        registro.ressalvas.append("prazo da página difere do PDF")
        self.assertEqual(validar(registro).estado_validacao, INCOMPLETO)

    def test_datas_inconsistentes_requerem_revisao(self):
        resultado = validar(edital(data_fim_inscricoes=Campo.encontrado(date(2026, 9, 1), URL)))
        self.assertEqual(resultado.estado_validacao, REQUER_REVISAO)
        self.assertIn("antes do início", resultado.pendencias[0])

    def test_pendencia_da_extracao_prevalece_sobre_incompleto(self):
        registro = edital(data_fim_inscricoes=Campo())
        registro.pendencias.append("PDF da chamada não pôde ser interpretado")
        self.assertEqual(validar(registro).estado_validacao, REQUER_REVISAO)


if __name__ == "__main__":
    unittest.main()
