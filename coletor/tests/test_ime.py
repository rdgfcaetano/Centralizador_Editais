import unittest
from datetime import date

from fontes import ime
from modelos import ENCONTRADO, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO
from rede import ErroColeta
from tests.auxiliar import ClienteFalso, gerar_pdf

ARQUIVOS = "https://www.ime.eb.mil.br/images/"
URL_ATIVA, URL_RESERVA, URL_CFRM = (ARQUIVOS + nome for nome in ("CFG%20ATIVA.pdf", "CFG%20RESERVA.pdf", "CFORM.pdf"))
URL_ADITAMENTO = ARQUIVOS + "Adt_001.pdf"
PAGINA_CFG = """
<nav><a href="/images/livro_honra.pdf">Edital do menu</a></nav>
<div class="com-content-article__body">
  <p>Para mais informações, <a href="https://inscricoes.ime.eb.br/">clique aqui</a></p>
  <p>Clique aqui para acessar <a href="/images/CFG%20ATIVA.pdf">EDITAL CFG/ATIVA 2026-2027</a></p>
  <p>Clique aqui para acessar <a href="/images/CFG%20RESERVA.pdf">EDITAL CFG/RESERVA 2026-2027</a></p>
</div>
"""
PAGINA_CFRM = """
<div class="com-content-article__body">
  <a href="/images/CFORM.pdf">EDITAL C Form 2026-2027</a>
  <a href="/images/Adt_001.pdf">Adt 01/2026 - CA C Form 2026-2027</a>
  <a href="/images/resultado.pdf">Resultado Preliminar - CA CForm 2026-2027</a>
</div>
"""


def pdf(numero=2, periodo="27 de maio a 8 de julho de 2026"):
    return gerar_pdf(
        [
            "DIÁRIO OFICIAL DA UNIÃO\nPublicado em: 06/05/2026 | Edição: 83 | Seção: 3\n"
            f"EDITAL Nº {numero}, DE 5 DE MAIO DE 2026\nCONCURSO DE ADMISSÃO\n"
            f"O Comando do Exército torna pública a abertura das inscrições, no período de {periodo}, para o Concurso de "
            "Admissão aos Cursos de Formação do Quadro de Engenheiros Militares, sendo observadas as seguintes "
            "instruções: CAPÍTULO I. Lei nº 9.786, de 8 de fevereiro de 1999."
        ]
    )


def coletar(aditamento=None, **opcoes):
    paginas = dict(zip(ime.PAGINAS, (PAGINA_CFG, PAGINA_CFRM)))
    paginas |= {URL_ATIVA: pdf(2), URL_RESERVA: pdf(3), URL_CFRM: pdf(4)}
    if aditamento:
        paginas[URL_ADITAMENTO] = aditamento
    return ime.coletar(ClienteFalso(paginas), **opcoes)


class ExtrairPagina(unittest.TestCase):
    def test_um_edital_por_link_fora_do_menu(self):
        editais = ime.extrair_pagina(PAGINA_CFG, ime.PAGINAS[0])
        self.assertEqual([e.url_origem for e in editais], [URL_ATIVA, URL_RESERVA])
        self.assertEqual(
            editais[0].titulo.valor, "Concurso de admissão ao IME (Exército Brasileiro) - EDITAL CFG/ATIVA 2026-2027"
        )
        self.assertEqual(editais[0].titulo.trecho, "EDITAL CFG/ATIVA 2026-2027")

    def test_aditamento_e_resultado_sao_documentos(self):
        (edital,) = ime.extrair_pagina(PAGINA_CFRM, ime.PAGINAS[1])
        self.assertEqual([d.tipo for d in edital.documentos], ["EDITAL", "RETIFICACAO", "RESULTADO"])

    def test_estrutura_alterada_gera_erro(self):
        for html in ("<main></main>", '<div class="com-content-article__body">Em breve</div>'):
            with self.subTest(html), self.assertRaisesRegex(ErroColeta, "estrutura inesperada"):
                ime.extrair_pagina(html, ime.PAGINAS[0])


class Coletar(unittest.TestCase):
    def test_dados_do_edital_vem_do_pdf(self):
        edital = coletar(pdf(9)).editais[0]
        self.assertEqual(edital.numero.valor, "2/2026")
        self.assertEqual(edital.data_publicacao.valor, date(2026, 5, 6))
        self.assertEqual(edital.data_inicio_inscricoes.valor, date(2026, 5, 27))
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2026, 7, 8))
        self.assertTrue(edital.descricao.valor.startswith("A abertura das inscrições, no período de 27 de maio"))
        self.assertEqual(edital.estado_validacao, PENDENTE)

    def test_aditamento_que_prorroga_substitui_o_prazo(self):
        fim = coletar(pdf(4, "27 de maio a 20 de julho de 2026")).editais[2].data_fim_inscricoes
        self.assertEqual((fim.valor, fim.situacao), (date(2026, 7, 20), ENCONTRADO))
        self.assertIn("Adt_001", fim.origem)

    def test_aditamento_ilegivel_deixa_o_prazo_incerto(self):
        for nome, aditamento, situacao in (("digitalizado", gerar_pdf([""]), "sucesso"), ("fora do ar", None, "parcial")):
            with self.subTest(nome):
                resultado = coletar(aditamento)
                self.assertEqual(resultado.situacao, situacao)
                cfrm = resultado.editais[2]
                self.assertEqual(cfrm.data_fim_inscricoes.valor, date(2026, 7, 8))
                self.assertEqual(cfrm.data_fim_inscricoes.situacao, INCERTO)
                self.assertEqual(cfrm.estado_validacao, REQUER_REVISAO)

    def test_uma_pagina_fora_do_ar_nao_impede_a_outra(self):
        resultado = ime.coletar(ClienteFalso({ime.PAGINAS[0]: PAGINA_CFG}), ler_pdf=False)
        self.assertEqual(resultado.situacao, "parcial")
        self.assertEqual({e.estado_validacao for e in resultado.editais}, {INCOMPLETO})

    def test_falha_na_listagem(self):
        self.assertEqual(ime.coletar(ClienteFalso({})).situacao, "falha")


if __name__ == "__main__":
    unittest.main()
