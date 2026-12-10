import unittest
from datetime import date
from decimal import Decimal

from fontes import cnpq
from modelos import AUSENTE, ENCONTRADO, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO, Campo, Edital
from pdf import extrair_texto_pdf
from rede import ErroColeta
from tests.auxiliar import gerar_pdf, pdf_de_chamada

PAGINA_1 = """
<div id="results">
  <article><div class="tileContent"><h2 class="tileHeadline">
    <a href="https://www.gov.br/cnpq/pt-br/chamadas/a">
      Chamada CNPq  nº 01/2026 -
      Bolsas
    </a>
  </h2></div></article>
  <article><h2 class="tileHeadline"><a href="../chamadas/b">Chamada CNPq nº 02/2026</a></h2></article>
  <article><h2 class="tileHeadline"><a href="https://www.gov.br/cnpq/pt-br/chamadas/c"> </a></h2></article>
</div>
<ul class="paginacao"><li><a class="proximo" href="?sort_on=sortable_title&amp;b_start:int=3">Próximo</a></li></ul>
"""

PAGINA_2 = """
<div id="results">
  <article><h2 class="tileHeadline"><a href="https://www.gov.br/cnpq/pt-br/chamadas/b">Repetida</a></h2></article>
  <article><h2 class="tileHeadline"><a href="https://www.gov.br/cnpq/pt-br/chamadas/d">Chamada nº 04/2026</a></h2></article>
</div>
"""

DETALHE = """
<h1 class="documentFirstHeading">Chamada CNPq nº 01/2026 - Bolsas</h1>
<div class="documentByLine">
  <span class="documentPublished"><span>Publicado em</span><span class="value">07/10/2026 10h29</span></span>
  <span class="documentModified"><span>Atualizado em</span><span class="value">09/11/2026 08h51</span></span>
</div>
<div id="content-core"><div id="parent-fieldname-text">
  <p>O CNPq torna pública a Chamada, que tem por objeto a<span>poiar</span> projetos.<br/>São objetivos:<br/>a) valorizar</p>
  <ul>
    <li><a href="https://www.gov.br/cnpq/pt-br/chamadas/a/Chamada_01_2026.pdf">Chamada</a></li>
    <li><a href="https://www.gov.br/cnpq/pt-br/chamadas/a/Chamada_01_2026.pdf"> </a></li>
    <li><a href="anexo.xls">Anexo III - Lista de</a><br/><a href="anexo.xls">Territórios</a></li>
    <li><a href="https://www.gov.br/cnpq/pt-br/chamadas/a/Retificacao01.pdf">Retificação nº 01</a></li>
    <li><a href="https://anr.fr/en/">https://anr.fr/en</a></li>
  </ul>
  <p><strong>Errata nº 1 - 13/10/2026</strong><br/>O CNPq informa alteração.</p>
  <p><strong>Inscrições:</strong><br/>07/10/2026 a 07/01/2027</p>
</div></div>
"""
URL_PDF = "https://www.gov.br/cnpq/pt-br/chamadas/a/Chamada_01_2026.pdf"

URL_PAGINA_2 = "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas?sort_on=sortable_title&b_start:int=3"


class ClienteFalso:
    """Responde com conteúdo fixo por URL; URLs ausentes simulam falha de acesso."""

    def __init__(self, paginas):
        self.paginas = paginas
        self.acessos = []

    def obter_html(self, url):
        self.acessos.append(url)
        if url not in self.paginas:
            raise ErroColeta(f"HTTP 503 ao acessar {url}")
        return self.paginas[url]

    obter_pdf = obter_html


def edital_da_listagem(url="https://www.gov.br/cnpq/pt-br/chamadas/a"):
    return Edital(fonte=cnpq.NOME, url_origem=url, titulo=Campo.encontrado("Chamada", cnpq.URL_LISTAGEM))


class ExtrairListagem(unittest.TestCase):
    def test_extrai_titulos_urls_e_proxima_pagina(self):
        itens, proxima, avisos = cnpq.extrair_listagem(PAGINA_1, cnpq.URL_LISTAGEM)

        self.assertEqual(
            itens,
            [
                ("Chamada CNPq nº 01/2026 - Bolsas", "https://www.gov.br/cnpq/pt-br/chamadas/a"),
                ("Chamada CNPq nº 02/2026", "https://www.gov.br/cnpq/pt-br/chamadas/b"),
            ],
        )
        self.assertEqual(proxima, URL_PAGINA_2)
        self.assertEqual(len(avisos), 1)  # o item sem título

    def test_ultima_pagina_nao_tem_proxima(self):
        _, proxima, _ = cnpq.extrair_listagem(PAGINA_2, URL_PAGINA_2)
        self.assertIsNone(proxima)

    def test_estrutura_alterada_gera_erro(self):
        with self.assertRaisesRegex(ErroColeta, "#results"):
            cnpq.extrair_listagem("<html><body><p>Manutenção</p></body></html>", cnpq.URL_LISTAGEM)

    def test_lista_vazia_gera_aviso(self):
        itens, _, avisos = cnpq.extrair_listagem('<div id="results"></div>', cnpq.URL_LISTAGEM)
        self.assertEqual(itens, [])
        self.assertIn("nenhuma chamada", avisos[0])


class ExtrairDataPublicacao(unittest.TestCase):
    def test_usa_data_de_publicacao_e_nao_de_atualizacao(self):
        self.assertEqual(cnpq.extrair_data_publicacao(DETALHE), date(2026, 10, 7))

    def test_data_ausente_ou_invalida(self):
        self.assertIsNone(cnpq.extrair_data_publicacao("<p>sem data</p>"))
        self.assertIsNone(
            cnpq.extrair_data_publicacao('<span class="documentPublished"><span class="value">31/02/2026</span></span>')
        )


class InterpretarPagina(unittest.TestCase):
    def setUp(self):
        self.edital = edital_da_listagem()
        self.avisos = cnpq.interpretar_pagina(self.edital, DETALHE)

    def test_titulo_descricao_e_datas(self):
        self.assertEqual(self.avisos, [])
        self.assertEqual(self.edital.titulo.valor, "Chamada CNPq nº 01/2026 - Bolsas")
        self.assertEqual(
            self.edital.descricao.valor,
            "O CNPq torna pública a Chamada, que tem por objeto apoiar projetos.\nSão objetivos:\na) valorizar",
        )
        self.assertEqual(self.edital.data_publicacao.valor, date(2026, 10, 7))
        self.assertEqual(self.edital.data_publicacao.trecho, "Publicado em 07/10/2026 10h29")
        self.assertEqual(self.edital.data_inicio_inscricoes.valor, date(2026, 10, 7))
        self.assertEqual(self.edital.data_fim_inscricoes.valor, date(2027, 1, 7))
        self.assertEqual(self.edital.data_fim_inscricoes.origem, self.edital.url_origem)

    def test_documentos_sem_repeticao_e_com_tipo(self):
        documentos = [(d.tipo, d.titulo, d.url.rsplit("/", 1)[-1]) for d in self.edital.documentos]
        self.assertEqual(
            documentos,
            [
                ("EDITAL", "Chamada", "Chamada_01_2026.pdf"),
                ("ANEXO", "Anexo III - Lista de Territórios", "anexo.xls"),
                ("RETIFICACAO", "Retificação nº 01", "Retificacao01.pdf"),
            ],
        )
        self.assertEqual(cnpq.documento_principal(self.edital).url, URL_PDF)

    def test_link_repetido_com_o_mesmo_texto_nao_duplica_o_titulo(self):
        edital = edital_da_listagem()
        html = DETALHE.replace('pdf"> </a>', 'pdf">Chamada</a>')
        cnpq.interpretar_pagina(edital, html)
        self.assertEqual(edital.documentos[0].titulo, "Chamada")

    def test_prorrogacao_na_errata_deixa_o_prazo_incerto_mesmo_confirmado_no_pdf(self):
        edital = edital_da_listagem()
        html = DETALHE.replace("O CNPq informa alteração.", "Inscrições: 07/10/2026 a 30/01/2027")
        cnpq.interpretar_pagina(edital, html)
        cnpq.interpretar_pdf(edital, extrair_texto_pdf(pdf_de_chamada("07/01/2027"), URL_PDF))
        self.assertEqual(edital.data_fim_inscricoes.situacao, INCERTO)
        self.assertIn("30/01/2027", edital.data_fim_inscricoes.observacao)
        cnpq.validacao.validar(edital)
        self.assertEqual(edital.estado_validacao, REQUER_REVISAO)

    def test_pagina_sem_texto_da_chamada(self):
        edital = edital_da_listagem()
        avisos = cnpq.interpretar_pagina(edital, "<h1>Manutenção</h1>")
        self.assertIn("#parent-fieldname-text", avisos[0])
        self.assertEqual(edital.data_fim_inscricoes.situacao, AUSENTE)


class InterpretarPdf(unittest.TestCase):
    def interpretar(self, fim_no_pdf):
        edital = edital_da_listagem()
        cnpq.interpretar_pagina(edital, DETALHE)
        cnpq.interpretar_pdf(edital, extrair_texto_pdf(pdf_de_chamada(fim_no_pdf), URL_PDF))
        return edital

    def test_confirma_prazo_e_acrescenta_valor_e_lancamento(self):
        edital = self.interpretar("07/01/2027")
        self.assertEqual(edital.data_fim_inscricoes.situacao, ENCONTRADO)
        self.assertIn("confirmado no PDF", edital.data_fim_inscricoes.observacao)
        self.assertEqual(edital.valor_global.valor, Decimal("3000000.00"))
        self.assertEqual(edital.data_publicacao.valor, date(2026, 10, 1))
        self.assertEqual(edital.data_publicacao.origem, URL_PDF + "#page=1")
        self.assertIn("07/10/2026", edital.data_publicacao.observacao)
        self.assertEqual(edital.pdf_lido.paginas, 2)

    def test_lancamento_incerto_mantem_o_motivo(self):
        edital = edital_da_listagem()
        cnpq.interpretar_pagina(edital, DETALHE)
        conteudo = pdf_de_chamada("07/01/2027")
        pdf = extrair_texto_pdf(conteudo, URL_PDF)
        pdf.texto += " Lançamento da Chamada no Diário Oficial da União 05/10/2026"
        cnpq.interpretar_pdf(edital, pdf)
        self.assertEqual(edital.data_publicacao.situacao, INCERTO)
        self.assertIn("o PDF traz datas diferentes: 01/10/2026, 05/10/2026", edital.data_publicacao.observacao)
        self.assertIn("a página no portal tem data 07/10/2026", edital.data_publicacao.observacao)

    def test_prazo_divergente_fica_incerto(self):
        edital = self.interpretar("08/12/2026")
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2027, 1, 7))
        self.assertEqual(edital.data_fim_inscricoes.situacao, INCERTO)


class Coletar(unittest.TestCase):
    base = "https://www.gov.br/cnpq/pt-br/chamadas/"

    def test_percorre_paginas_remove_repetidas_e_extrai_editais(self):
        base = self.base
        cliente = ClienteFalso(
            {
                cnpq.URL_LISTAGEM: PAGINA_1,
                URL_PAGINA_2: PAGINA_2,
                base + "a": DETALHE,
                URL_PDF: pdf_de_chamada("07/01/2027"),
                base + "b": "<p>sem data</p>",
                # base + "d" ausente: falha ao abrir a página da chamada
            }
        )

        resultado = cnpq.coletar(cliente)

        self.assertEqual([e.url_origem for e in resultado.editais], [base + "a", base + "b", base + "d"])
        self.assertEqual([e.numero.valor for e in resultado.editais], ["1/2026", "2/2026", "4/2026"])
        self.assertEqual(
            [e.estado_validacao for e in resultado.editais], [PENDENTE, REQUER_REVISAO, REQUER_REVISAO]
        )
        self.assertEqual(resultado.erros, [f"HTTP 503 ao acessar {base}d"])
        self.assertTrue(any("repetida" in a for a in resultado.avisos))
        self.assertEqual(resultado.situacao, "parcial")

    def test_pdf_digitalizado_e_sinalizado_para_revisao(self):
        cliente = ClienteFalso(
            {cnpq.URL_LISTAGEM: PAGINA_2, self.base + "b": DETALHE, self.base + "d": DETALHE, URL_PDF: gerar_pdf([""])}
        )

        edital = cnpq.coletar(cliente).editais[0]

        self.assertEqual(edital.estado_validacao, REQUER_REVISAO)
        self.assertIn("digitalizado", edital.pendencias[0])
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2027, 1, 7))  # o dado da página é mantido

    def test_sem_detalhes_acessa_apenas_a_listagem(self):
        cliente = ClienteFalso({cnpq.URL_LISTAGEM: PAGINA_2})
        resultado = cnpq.coletar(cliente, detalhes=False)
        self.assertEqual(cliente.acessos, [cnpq.URL_LISTAGEM])
        self.assertEqual(resultado.situacao, "sucesso")
        self.assertEqual({e.estado_validacao for e in resultado.editais}, {INCOMPLETO})

    def test_sem_pdf_nao_baixa_documentos(self):
        cliente = ClienteFalso({cnpq.URL_LISTAGEM: PAGINA_2, self.base + "b": DETALHE, self.base + "d": DETALHE})
        resultado = cnpq.coletar(cliente, ler_pdf=False)
        self.assertNotIn(URL_PDF, cliente.acessos)
        self.assertEqual(resultado.editais[0].valor_global.situacao, AUSENTE)
        self.assertEqual(resultado.editais[0].estado_validacao, PENDENTE)

    def test_falha_na_primeira_pagina_marca_coleta_como_falha(self):
        resultado = cnpq.coletar(ClienteFalso({}))
        self.assertEqual(resultado.situacao, "falha")
        self.assertEqual(resultado.editais, [])
        self.assertEqual(len(resultado.erros), 1)


if __name__ == "__main__":
    unittest.main()
