import unittest
from datetime import date

from fontes import capes
from modelos import ENCONTRADO, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO, Campo, Edital
from rede import ErroColeta
from tests.auxiliar import ClienteFalso, gerar_pdf, pdf_de_chamada

BASE = "https://www.gov.br/capes/pt-br/"
URL_PROGRAMA = BASE + "programas/probral"
URL_EDITAL_20 = BASE + "centrais-de-conteudo/editais/edital_20_2026.pdf/@@display-file/file"
URL_ALTERACAO_20 = BASE + "centrais-de-conteudo/editais/edital_20_2026_alteracao.pdf/@@display-file/file"

LISTAGEM = f"""
<div id="page-document">
  <h2 class="sectionTitle">Editais e resultados CAPES</h2>
  <h2 class="sectionTitle">Editais Abertos</h2>
  <ul>
    <li><a href="/capes/pt-br/programas/probral">Probral</a></li>
    <li><a href="{URL_EDITAL_20}">Chamada Pública para Curso Novo - Edital nº 20/2026</a></li>
    <li><a href="{URL_ALTERACAO_20}">Chamada Pública para Curso Novo - Edital nº 20/2026 - Alteração</a></li>
    <li><a href="/capes/pt-br/programas/probral">Probral</a></li>
  </ul>
  <h2 class="sectionTitle">Resultados de editais</h2>
  <ul><li><a href="/capes/pt-br/resultados/antigo">Resultado antigo</a></li></ul>
</div>
"""

PROGRAMA = """
<div id="page-document">
  <h1 class="documentFirstHeading">Probral</h1>
  <p>O Programa CAPES/PROBRAL <strong>apoia</strong> projetos conjuntos.</p>
  <h3>Legislação</h3>
  <div class="slate-table"><table><caption>Edital nº 08/2026</caption><tbody>
    <tr><td><p>25/03/2026</p></td><td><a href="/capes/portaria-129.pdf/@@display-file/file">Portaria nº 129, de 25 de março de 2026</a></td></tr>
  </tbody></table></div>
  <h3>Editais</h3>
  <div class="slate-table"><table><caption>Edital nº 08/2026</caption><tbody>
    <tr><td><p>13/04/2026</p></td><td><a href="/capes/alteracao-8.pdf/@@display-file/file">Alteração do Edital CAPES/DAAD Probral nº 08/2026, formato - pdf, 48kb</a></td></tr>
    <tr><td><p>01/04/2026</p></td><td>
      <a href="/capes/edital-8.pdf/@@display-file/file"></a>
      <a href="/capes/edital-8.pdf/@@display-file/file">Edital CAPES/DAAD Probral nº 08/2026, formato - pdf, 214kb</a></td></tr>
    <tr><td><p>01/04/2026</p></td><td><a href="/capes/anexo-1.docx/@@download/file">Anexo - Termo de Outorga, formato, doc, 50,6kb</a></td></tr>
  </tbody></table></div>
  <div class="slate-table"><table><caption>Edital nº 09/2024</caption><tbody>
    <tr><td><p>04/04/2024</p></td><td><a href="/capes/edital-9-2024.pdf/@@display-file/file">Edital CAPES/DAAD Probral nº 09/2024</a></td></tr>
    <tr><td><p>04/04/2024</p></td><td><a href="/capes/anexo-2024.pdf/@@display-file/file">Anexo I - Termo</a></td></tr>
  </tbody></table></div>
</div>
"""

TEXTO_COMUM = "A Presidente da CAPES, no uso de suas atribuições, torna pública a alteração do edital. " * 3
SEM_PRAZO = gerar_pdf([TEXTO_COMUM + "Acrescentar o item 14.12.1 ao edital, publicado no DOU de 01 de abril de 2026."])


def pdf_de_alteracao(anterior, novo):
    item = "Data limite para submissão das propostas {}."
    return gerar_pdf([f"{TEXTO_COMUM} Onde se lê: {item.format(anterior)} Leia-se: {item.format(novo)}"])


def edital_do_programa(url=URL_PROGRAMA):
    return Edital(fonte=capes.NOME, url_origem=url, titulo=Campo.encontrado("Probral", capes.URL_LISTAGEM))


class ExtrairListagem(unittest.TestCase):
    def test_le_apenas_a_secao_de_editais_abertos(self):
        itens, avisos = capes.extrair_listagem(LISTAGEM, capes.URL_LISTAGEM)
        self.assertEqual([url for _, url in itens], [URL_PROGRAMA, URL_EDITAL_20, URL_ALTERACAO_20, URL_PROGRAMA])
        self.assertEqual(avisos, [])

    def test_estrutura_alterada_gera_erro(self):
        with self.assertRaisesRegex(ErroColeta, "Editais Abertos"):
            capes.extrair_listagem("<div id='page-document'><p>Manutenção</p></div>", capes.URL_LISTAGEM)

    def test_reconhece_arquivos_servidos_pelo_plone(self):
        self.assertTrue(capes.eh_arquivo(URL_EDITAL_20))
        self.assertTrue(capes.eh_arquivo(BASE + "modelo.docx/@@download/file"))
        self.assertFalse(capes.eh_arquivo(URL_PROGRAMA))


class AgruparListagem(unittest.TestCase):
    def test_alteracao_vira_documento_do_edital_com_o_mesmo_numero(self):
        itens, _ = capes.extrair_listagem(LISTAGEM, capes.URL_LISTAGEM)
        editais = capes.agrupar_listagem(itens[:3], capes.URL_LISTAGEM)

        self.assertEqual([e.url_origem for e in editais], [URL_PROGRAMA, URL_EDITAL_20])
        edital_20 = editais[1]
        self.assertEqual(edital_20.numero.valor, "20/2026")
        self.assertEqual([(d.tipo, d.url) for d in edital_20.documentos], [("EDITAL", URL_EDITAL_20), ("RETIFICACAO", URL_ALTERACAO_20)])

    def test_alteracao_sem_edital_fica_como_registro_para_revisao(self):
        editais = capes.agrupar_listagem([("Edital nº 20/2026 - Alteração", URL_ALTERACAO_20)], capes.URL_LISTAGEM)
        self.assertEqual(len(editais), 1)
        self.assertIn("sem o edital correspondente", editais[0].pendencias[0])


class InterpretarPagina(unittest.TestCase):
    def setUp(self):
        self.edital = edital_do_programa()
        self.avisos = capes.interpretar_pagina(self.edital, PROGRAMA)

    def test_titulo_descricao_e_numero_inferido(self):
        self.assertEqual(self.avisos, [])
        self.assertEqual(self.edital.titulo.valor, "Probral")
        self.assertEqual(self.edital.descricao.valor, "O Programa CAPES/PROBRAL apoia projetos conjuntos.")
        self.assertEqual(self.edital.numero.valor, "8/2026")
        self.assertEqual(self.edital.numero.situacao, ENCONTRADO)
        self.assertIn("publicado mais recentemente", self.edital.numero.observacao)

    def test_edital_so_citado_sem_o_pdf_fica_incerto(self):
        edital = edital_do_programa()
        capes.interpretar_pagina(edital, '<div id="page-document"><h1>Probral</h1><p>Edital nº 08/2026.</p></div>')
        self.assertEqual((edital.numero.valor, edital.numero.situacao), ("8/2026", INCERTO))

    def test_entre_dois_editais_do_ano_vale_o_publicado_por_ultimo(self):
        edital = edital_do_programa()
        html = PROGRAMA.replace("nº 09/2024", "nº 09/2026").replace("04/04/2024", "08/09/2026")
        capes.interpretar_pagina(edital, html)
        self.assertEqual((edital.numero.valor, edital.numero.situacao), ("9/2026", ENCONTRADO))

    def test_so_os_documentos_do_edital_vigente(self):
        documentos = [(d.tipo, d.titulo, d.data_publicacao) for d in self.edital.documentos]
        self.assertEqual(
            documentos,
            [
                ("RETIFICACAO", "Alteração do Edital CAPES/DAAD Probral nº 08/2026", date(2026, 4, 13)),
                ("EDITAL", "Edital CAPES/DAAD Probral nº 08/2026", date(2026, 4, 1)),
                ("ANEXO", "Anexo - Termo de Outorga", date(2026, 4, 1)),  # sem número: vale a legenda da tabela
            ],
        )
        self.assertEqual(self.edital.data_publicacao.valor, date(2026, 4, 1))

    def test_edital_vigente_declarado_e_encontrado(self):
        edital = edital_do_programa()
        html = PROGRAMA.replace("<h3>Editais</h3>", "<h3>Edital vigente: Edital nº 25/2026 – Edição 2027</h3>")
        capes.interpretar_pagina(edital, html)
        self.assertEqual((edital.numero.valor, edital.numero.situacao), ("25/2026", ENCONTRADO))

    def test_varios_editais_sem_data_ficam_sem_numero_nem_documentos(self):
        edital = edital_do_programa()
        capes.interpretar_pagina(edital, PROGRAMA.replace("nº 09/2024", "nº 09/2026").replace("04/04/2024", ""))
        self.assertEqual(edital.numero.situacao, INCERTO)
        self.assertIsNone(edital.numero.valor)
        self.assertIn("8/2026, 9/2026", edital.numero.observacao)
        self.assertEqual(edital.documentos, [])
        self.assertIn("sem edital vigente", edital.pendencias[0])


class Coletar(unittest.TestCase):
    def test_coleta_programas_e_editais_diretos(self):
        cliente = ClienteFalso(
            {
                capes.URL_LISTAGEM: LISTAGEM,
                URL_PROGRAMA: PROGRAMA,
                BASE.removesuffix("pt-br/") + "edital-8.pdf/@@display-file/file": pdf_de_chamada("28/05/2026"),
                BASE.removesuffix("pt-br/") + "alteracao-8.pdf/@@display-file/file": SEM_PRAZO,
                URL_EDITAL_20: pdf_de_chamada("15/12/2026"),
                URL_ALTERACAO_20: pdf_de_alteracao("15/12/2026", "17/02/2027"),
            }
        )

        resultado = capes.coletar(cliente)

        self.assertEqual(resultado.situacao, "sucesso")
        self.assertTrue(any("repetido" in aviso for aviso in resultado.avisos))
        programa, edital_20 = resultado.editais
        self.assertEqual(programa.data_fim_inscricoes.valor, date(2026, 5, 28))  # rótulo do PDF
        self.assertIsNotNone(programa.pdf_lido)
        self.assertEqual(programa.estado_validacao, PENDENTE)
        self.assertEqual(edital_20.data_fim_inscricoes.valor, date(2027, 2, 17))  # prorrogado pela alteração
        self.assertIn("edital_20_2026_alteracao", edital_20.data_fim_inscricoes.origem)
        self.assertEqual(edital_20.pdf_lido.url, URL_EDITAL_20)
        self.assertEqual(cliente.acessos.count(URL_EDITAL_20), 1)  # baixado como PDF, não aberto como página

    def coletar_edital_20(self, alteracao):
        itens = f'<li><a href="{URL_EDITAL_20}">Edital nº 20/2026</a></li><li><a href="{URL_ALTERACAO_20}">Edital nº 20/2026 - Alteração</a></li>'
        listagem = f'<div><h2 class="sectionTitle">Editais Abertos</h2><ul>{itens}</ul></div>'
        paginas = {capes.URL_LISTAGEM: listagem, URL_EDITAL_20: pdf_de_chamada("15/12/2099")}
        if alteracao:
            paginas[URL_ALTERACAO_20] = alteracao
        return capes.coletar(ClienteFalso(paginas)).editais[0]

    def test_alteracao_que_nao_pode_ser_lida_deixa_o_prazo_incerto(self):
        for nome, alteracao in {"digitalizada": gerar_pdf([""]), "fora do ar": None}.items():
            with self.subTest(nome):
                edital = self.coletar_edital_20(alteracao)
                self.assertEqual(edital.data_fim_inscricoes.situacao, INCERTO)
                self.assertEqual(edital.estado_validacao, REQUER_REVISAO)

    def test_aviso_de_encerramento_na_pagina_impede_confirmar_o_prazo(self):
        calendario = "<table><tr><td>Inscrição das propostas</td><td>Até 5 de dezembro de 2099</td></tr></table>"
        aviso = "<p>Em razão do esgotamento orçamentário, ficam encerrados os ciclos mensais de inscrição.</p>"
        listagem = '<h2 class="sectionTitle">Editais Abertos</h2><ul><li><a href="/capes/pt-br/programas/probral">P</a></li></ul>'
        for html, situacao in ((calendario, ENCONTRADO), (calendario + aviso, INCERTO)):
            with self.subTest(situacao):
                pagina = f'<div id="page-document"><h1>P</h1>{html}</div>'
                cliente = ClienteFalso({capes.URL_LISTAGEM: f"<div>{listagem}</div>", URL_PROGRAMA: pagina})
                edital = capes.coletar(cliente).editais[0]
                self.assertEqual(edital.data_fim_inscricoes.valor, date(2099, 12, 5))
                self.assertEqual(edital.data_fim_inscricoes.situacao, situacao)

    def test_sem_detalhes_so_le_a_listagem(self):
        cliente = ClienteFalso({capes.URL_LISTAGEM: LISTAGEM})
        resultado = capes.coletar(cliente, detalhes=False)
        self.assertEqual(cliente.acessos, [capes.URL_LISTAGEM])
        self.assertFalse(resultado.detalhes)
        self.assertEqual({e.estado_validacao for e in resultado.editais}, {INCOMPLETO})

    def test_falha_na_listagem(self):
        resultado = capes.coletar(ClienteFalso({}))
        self.assertEqual(resultado.situacao, "falha")


if __name__ == "__main__":
    unittest.main()
