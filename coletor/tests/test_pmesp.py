import unittest
from datetime import date

from fontes import pmesp
from modelos import ENCONTRADO, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO
from rede import ErroColeta
from tests.auxiliar import ClienteFalso, gerar_pdf

BASE = "https://concursos.policiamilitar.sp.gov.br/"
URL_CONCURSO = BASE + "concursos/edital-dp-4/"
URL_PDF = BASE + "wp-content/uploads/edital-4.pdf"
ARTIGO = '<article class="fusion-portfolio-post post-1"><h2><a href="{}">{}</a></h2></article>'
LISTAGEM = ARTIGO.format(URL_CONCURSO, "Edital DP- 4/321/26 – Concurso para Aluno-Soldado PM")


def caixa(titulo, url):
    link = f'<a class="button" href="{url}"><span>Clique Aqui</span></a>'
    return f'<div class="reading-box">{link}<h2>{titulo}</h2><div>Edital 4/321/26</div>{link}</div>'


def pagina(inicio="09 de novembro de 2026", fim="22 de dezembro de 2026"):
    return f"""
    <div class="project-content"><span class="updated">2026-11-27T15:52:54-03:00</span>
     <div class="project-description post-content"><h3>Descrição do Concurso</h3>
      <p>A Diretoria de Pessoal torna pública a abertura das inscrições.</p>
      <ul><li><p>Início das Inscrições: {inicio}</p></li><li><p>Término das Inscrições: {fim}</p></li>
      <li><p>Vagas: 2000</p></li></ul>
      {caixa("Consulte o Edital de Concurso Público", URL_PDF)}
      {caixa("Classificação Final Definitiva", BASE + "wp-content/uploads/classificacao.pdf")}
     </div>
     <div class="project-info">Categories: 2026</div></div>"""


def pdf(fim="07 de janeiro de 2027", atualizado=True, extra=""):
    nota = "(Atualizado conforme Comunicado nº DP-34/321/26, de 27/11/26)" if atualizado else ""
    return gerar_pdf(
        [
            f"EDITAL DE CONCURSO PÚBLICO Nº DP-4/321/26\n(Publicado no DOESP n° 211, de 05/11/26)\n{nota}\n"
            "A Diretoria de Pessoal da Polícia Militar do Estado de São Paulo torna pública a abertura das inscrições.\n"
            "5. As inscrições deverão ser realizadas somente pela INTERNET, no site www.vunesp.com.br, no período das "
            f"10h00 de 09 de novembro de 2026 às 23h59 de {fim}, devendo o pagamento ser efetuado até o dia seguinte.\n"
            "19. O candidato poderá solicitar a isenção total do pagamento da taxa de inscrição: 19.1. acessar, no "
            f"período das 14h00 de 09 de novembro de 2026 às 23h59 de 11 de novembro de 2026, o link próprio. {extra}"
        ]
    )


def coletar(html=None, documento=None, **opcoes):
    paginas = {pmesp.URL_LISTAGEM: LISTAGEM}
    if html:
        paginas[URL_CONCURSO] = html
    if documento:
        paginas[URL_PDF] = documento
    return pmesp.coletar(ClienteFalso(paginas), **opcoes)


class ExtrairListagem(unittest.TestCase):
    def test_itens_e_proxima_pagina(self):
        html = LISTAGEM + '<a class="pagination-next" href="/portfolio_category/abertos/page/2/">Próximo</a>'
        itens, proxima, avisos = pmesp.extrair_listagem(html, pmesp.URL_LISTAGEM)
        self.assertEqual(itens, [(URL_CONCURSO, "Edital DP- 4/321/26 – Concurso para Aluno-Soldado PM")[::-1]])
        self.assertEqual(proxima, pmesp.URL_LISTAGEM + "page/2/")
        self.assertEqual(avisos, [])

    def test_estrutura_alterada_gera_erro(self):
        with self.assertRaisesRegex(ErroColeta, "estrutura inesperada"):
            pmesp.extrair_listagem("<main>Em manutenção</main>", pmesp.URL_LISTAGEM)

    def test_numero_da_diretoria_de_pessoal(self):
        for titulo in ("Edital DP- 4/321/26 – Concurso", "Edital DP-4/321/26"):
            self.assertEqual(pmesp.extrair_numero(titulo, "u").valor, "DP-4/321/26")
        self.assertIsNone(pmesp.extrair_numero("Concurso para Cadete PM", "u").valor)


class Prazo(unittest.TestCase):
    def test_pagina_e_pdf_iguais(self):
        edital = coletar(pagina(), pdf("22 de dezembro de 2026")).editais[0]
        self.assertEqual(edital.data_inicio_inscricoes.valor, date(2026, 11, 9))
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2026, 12, 22))
        self.assertIn("confirmado no PDF", edital.data_fim_inscricoes.observacao)
        self.assertEqual((edital.estado_validacao, edital.pendencias), (PENDENTE, []))

    def test_edital_atualizado_vale_mais_que_a_pagina(self):
        edital = coletar(pagina(), pdf()).editais[0]
        fim = edital.data_fim_inscricoes
        self.assertEqual((fim.valor, fim.situacao), (date(2027, 1, 7), ENCONTRADO))
        self.assertIn("Comunicado nº DP-34/321/26", edital.pendencias[0])
        self.assertIn("22/12/2026", edital.pendencias[0])
        self.assertEqual(edital.estado_validacao, PENDENTE)

    def test_divergencia_sem_explicacao_fica_incerta_com_a_data_mais_proxima(self):
        edital = coletar(pagina(), pdf(atualizado=False)).editais[0]
        fim = edital.data_fim_inscricoes
        self.assertEqual((fim.valor, fim.situacao), (date(2026, 12, 22), INCERTO))
        self.assertEqual(edital.estado_validacao, REQUER_REVISAO)

    def test_pagina_sem_datas_usa_o_pdf(self):
        edital = coletar(pagina("a definir", "a definir"), pdf()).editais[0]
        self.assertEqual(edital.data_inicio_inscricoes.valor, date(2026, 11, 9))
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2027, 1, 7))


class Coletar(unittest.TestCase):
    def test_dados_do_concurso(self):
        resultado = coletar(pagina("16/03/2026", "07/05/2026"), pdf("07 de maio de 2027"))
        edital = resultado.editais[0]
        self.assertEqual(resultado.situacao, "sucesso")
        self.assertEqual(edital.numero.valor, "DP-4/321/26")
        self.assertEqual(edital.descricao.valor, "A Diretoria de Pessoal torna pública a abertura das inscrições.")
        self.assertEqual(edital.data_publicacao.valor, date(2026, 11, 5))
        self.assertEqual([d.tipo for d in edital.documentos], ["EDITAL", "OUTRO"])

    def test_pdf_digitalizado_mantem_o_prazo_da_pagina(self):
        resultado = coletar(pagina(), gerar_pdf([""]))
        self.assertEqual(resultado.situacao, "sucesso")
        self.assertEqual(resultado.editais[0].data_fim_inscricoes.valor, date(2026, 12, 22))
        self.assertEqual(resultado.editais[0].estado_validacao, REQUER_REVISAO)

    def test_falhas_em_um_concurso_deixam_a_coleta_parcial(self):
        casos = {"página fora do ar": None, "página alterada": "<main></main>", "PDF fora do ar": pagina()}
        for nome, html in casos.items():
            with self.subTest(nome):
                resultado = coletar(html)
                self.assertEqual(resultado.situacao, "parcial")
                self.assertEqual(resultado.itens_com_falha, [URL_CONCURSO])

    def test_item_repetido_gera_aviso(self):
        resultado = pmesp.coletar(ClienteFalso({pmesp.URL_LISTAGEM: LISTAGEM * 2}), detalhes=False)
        self.assertEqual(len(resultado.editais), 1)
        self.assertTrue(any("repetido" in aviso for aviso in resultado.avisos))
        self.assertEqual(resultado.editais[0].estado_validacao, INCOMPLETO)

    def test_falha_na_listagem(self):
        self.assertEqual(pmesp.coletar(ClienteFalso({})).situacao, "falha")


if __name__ == "__main__":
    unittest.main()
