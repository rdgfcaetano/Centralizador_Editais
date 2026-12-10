import unittest
from datetime import date

from fontes import cnpq
from rede import ErroColeta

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
<div class="documentByLine">
  <span class="documentPublished"><span>Publicado em</span><span class="value">07/10/2026 10h29</span></span>
  <span class="documentModified"><span>Atualizado em</span><span class="value">09/11/2026 08h51</span></span>
</div>
"""

URL_PAGINA_2 = "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas?sort_on=sortable_title&b_start:int=3"


class ClienteFalso:
    """Responde com HTML fixo por URL; URLs ausentes simulam falha de acesso."""

    def __init__(self, paginas):
        self.paginas = paginas
        self.acessos = []

    def obter_html(self, url):
        self.acessos.append(url)
        if url not in self.paginas:
            raise ErroColeta(f"HTTP 503 ao acessar {url}")
        return self.paginas[url]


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


class Coletar(unittest.TestCase):
    def test_percorre_paginas_remove_repetidas_e_obtem_datas(self):
        base = "https://www.gov.br/cnpq/pt-br/chamadas/"
        cliente = ClienteFalso(
            {
                cnpq.URL_LISTAGEM: PAGINA_1,
                URL_PAGINA_2: PAGINA_2,
                base + "a": DETALHE,
                base + "b": "<p>sem data</p>",
                # base + "d" ausente: falha ao abrir a página da chamada
            }
        )

        resultado = cnpq.coletar(cliente)

        self.assertEqual([p.url_origem for p in resultado.publicacoes], [base + "a", base + "b", base + "d"])
        self.assertEqual([p.data_publicacao for p in resultado.publicacoes], [date(2026, 10, 7), None, None])
        self.assertEqual(resultado.erros, [f"HTTP 503 ao acessar {base}d"])
        self.assertTrue(any("repetida" in a for a in resultado.avisos))
        self.assertEqual(resultado.situacao, "parcial")

    def test_sem_detalhes_acessa_apenas_a_listagem(self):
        cliente = ClienteFalso({cnpq.URL_LISTAGEM: PAGINA_2})
        resultado = cnpq.coletar(cliente, detalhes=False)
        self.assertEqual(cliente.acessos, [cnpq.URL_LISTAGEM])
        self.assertEqual(resultado.situacao, "sucesso")

    def test_falha_na_primeira_pagina_marca_coleta_como_falha(self):
        resultado = cnpq.coletar(ClienteFalso({}))
        self.assertEqual(resultado.situacao, "falha")
        self.assertEqual(resultado.publicacoes, [])
        self.assertEqual(len(resultado.erros), 1)


if __name__ == "__main__":
    unittest.main()
