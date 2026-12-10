import unittest
from datetime import date
from decimal import Decimal
from unittest.mock import patch

from fontes import faperj
from modelos import INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO
from rede import ErroColeta
from tests.auxiliar import ClienteFalso, gerar_pdf

BASE = "https://www.faperj.br/"
RISCADO = '<span style="text-decoration: line-through;">{}</span>'

# Reprodução reduzida da página: título partido em dois links, prorrogações riscadas e as três seções.
LISTAGEM = f"""
<div class="tamanho-fonte">
 <h1>LISTA DE EDITAIS / CHAMADAS (2026)</h1>
 <h2>Sumário:<br>1) EDITAIS LANÇADOS EM 2026<br>2) OUTROS PROGRAMAS<br><br>1) EDITAIS 2026: LANÇAMENTOS / RESULTADOS</h2>
 <p><strong><a href="rp/downloads/Edital_01.pdf">Edital FAPERJ Nº 01/2026 - Apoio a Hospitais</a></strong><br>
  <em>Publicado em DO em 12/02/2026</em><br>Lançamento do edital: 19/02/2026<br>
  Submissão de propostas on-line: 19/02/2026 a {RISCADO.format("13/03/2026")} 19/03/2026<br>
  Divulgação do resultado preliminar: 28/05/2026<br>
  Errata: - item 6.3, onde se lê "submissão até 2025", leia-se "2026"<br>
  <strong>Resultado Final (07/10/2026)</strong>:
  <a href="rp/downloads/Resultado_Final_Edital_N%C2%BA_01_2026.pdf">confira a listagem</a><br><br>
  <a href="rp/downloads/Edital_02.pdf"><strong>Edital FAPERJ Nº 02/2026 – Projetos de Inova</strong></a><a
   href="rp/downloads/Edital_02.pdf"><strong>ção na Segurança</strong></a><br>
  Lan<span>çamento do edital: 05/03/2026<br>Submissão das Propostas: de 4 de maio a
  {RISCADO.format("12 de junho de 2026")} 3 de julho de 2099</span></p>
 <p><a href="rp/downloads/Edital_12.pdf">Edital FAPERJ Nº 12/2026 – Centelha</a><br>Período de Inscrições:<br>
  Fase 1 – Submissão das ideias inovadoras: até 22/07/2026<br>
  Fase 2 - Submissão dos Projetos de Fomento: de 23/09/2026 a 22/10/2026</p>
 <h2>2) OUTROS PROGRAMAS E CHAMADAS – COOPERAÇÃO</h2>
 <p>Prazo para submissão na plataforma parceira: 30/09/2026 <a href="rp/downloads/Outro.pdf">edital completo</a></p>
 <h2>3) EDITAIS LANÇADOS EM 2025 (ou anteriormente)</h2>
 <p><a href="rp/downloads/Edital_25.pdf">Edital FAPERJ Nº 25/2025 – Encerrado</a><br>
  Submissão de propostas online: de 04/12/2025 a 22/01/2026</p>
 <p><a href="rp/downloads/Edital_26.pdf">Edital FAPERJ Nº 26/2025 – Ainda aberto</a><br>
  Submissão de propostas online: de 04/12/2025 a 22/01/2099</p>
</div>
"""
EDITAL_PDF = gerar_pdf(
    [
        "EDITAL FAPERJ Nº 01/2026 A Fundação faz saber que estão abertas as inscrições para a seleção de propostas.\n"
        "1. OBJETIVOS 1.1 Apoiar projetos que visam a modernização da infraestrutura dos Hospitais Universitários; "
        "1.2 Estimular parcerias. 2. ELEGIBILIDADE\n"
        "8.1 Os recursos alocados para financiamento do PROGRAMA são da ordem de R$25.000.000,00 (vinte e cinco milhões)."
        " 8.2 Bolsas no valor mensal de R$6.500,00."
    ]
)


def editais_da_listagem():
    blocos, _ = faperj.separar_blocos(LISTAGEM, faperj.URL_LISTAGEM)
    return [faperj.interpretar_bloco(bloco, faperj.URL_LISTAGEM) for bloco in blocos]


class SepararBlocos(unittest.TestCase):
    def test_um_bloco_por_edital_e_o_ano_da_lista(self):
        blocos, ano = faperj.separar_blocos(LISTAGEM, faperj.URL_LISTAGEM)
        self.assertEqual(ano, 2026)
        self.assertEqual([b.url.rsplit("_", 1)[1] for b in blocos], ["01.pdf", "02.pdf", "12.pdf", "25.pdf", "26.pdf"])
        self.assertFalse(any("plataforma parceira" in bloco.texto for bloco in blocos))  # a seção 2 fica fora

    def test_estrutura_alterada_gera_erro(self):
        for html in ("<p>Manutenção</p>", '<div class="tamanho-fonte"><p>Nova lista</p></div>'):
            with self.subTest(html), self.assertRaisesRegex(ErroColeta, "estrutura inesperada"):
                faperj.separar_blocos(html, faperj.URL_LISTAGEM)


class InterpretarBloco(unittest.TestCase):
    def setUp(self):
        self.editais = editais_da_listagem()

    def test_datas_numero_e_documentos(self):
        edital = self.editais[0]
        self.assertEqual(edital.numero.valor, "1/2026")
        self.assertEqual(edital.data_publicacao.valor, date(2026, 2, 12))
        self.assertEqual(edital.data_inicio_inscricoes.valor, date(2026, 2, 19))
        self.assertEqual([d.tipo for d in edital.documentos], ["EDITAL", "RESULTADO"])
        self.assertEqual(edital.documentos[1].titulo, "Resultado Final Edital Nº 01 2026")

    def test_data_riscada_de_uma_prorrogacao_e_ignorada(self):
        self.assertEqual(self.editais[0].data_fim_inscricoes.valor, date(2026, 3, 19))
        self.assertNotIn("13/03/2026", self.editais[0].data_fim_inscricoes.trecho)

    def test_titulo_partido_em_dois_links_e_periodo_por_extenso(self):
        edital = self.editais[1]
        self.assertEqual(edital.titulo.valor, "Edital FAPERJ Nº 02/2026 – Projetos de Inovação na Segurança")
        self.assertEqual(edital.data_publicacao.valor, date(2026, 3, 5))  # sem publicação no DO: o lançamento
        self.assertEqual(edital.data_inicio_inscricoes.valor, date(2099, 5, 4))
        self.assertEqual(edital.data_fim_inscricoes.valor, date(2099, 7, 3))

    def test_mais_de_uma_etapa_deixa_o_prazo_incerto(self):
        fim = self.editais[2].data_fim_inscricoes
        self.assertEqual((fim.valor, fim.situacao), (date(2026, 7, 22), INCERTO))


class Coletar(unittest.TestCase):
    def coletar(self, paginas, **opcoes):
        return faperj.coletar(ClienteFalso({faperj.URL_LISTAGEM: LISTAGEM, **paginas}), **opcoes)

    def test_editais_do_ano_e_os_anteriores_ainda_abertos(self):
        resultado = self.coletar({}, ler_pdf=False)
        self.assertEqual([e.numero.valor for e in resultado.editais], ["1/2026", "2/2026", "12/2026", "26/2025"])
        self.assertEqual([e.estado_validacao for e in resultado.editais], [PENDENTE, PENDENTE, REQUER_REVISAO, PENDENTE])

    def test_pdf_traz_descricao_e_valor(self):
        urls = [f"{BASE}rp/downloads/Edital_{n}.pdf" for n in ("01", "02", "12", "26")]
        resultado = self.coletar({url: EDITAL_PDF for url in urls})
        self.assertEqual(resultado.situacao, "sucesso")
        edital = resultado.editais[0]
        self.assertEqual(edital.valor_global.valor, Decimal("25000000.00"))
        self.assertEqual(
            edital.descricao.valor,
            "Apoiar projetos que visam a modernização da infraestrutura dos Hospitais Universitários",
        )

    def test_pdf_ilegivel_nao_compromete_o_prazo_da_pagina(self):
        urls = [f"{BASE}rp/downloads/Edital_{n}.pdf" for n in ("01", "02", "12", "26")]
        resultado = self.coletar({url: gerar_pdf([""]) for url in urls})
        self.assertEqual(resultado.situacao, "sucesso")
        self.assertEqual(len(resultado.avisos), 4)
        self.assertEqual(resultado.editais[0].estado_validacao, PENDENTE)
        self.assertIn("não pôde ser interpretado", resultado.editais[0].pendencias[0])

    def test_pdf_fora_do_ar_deixa_a_coleta_parcial(self):
        resultado = self.coletar({})
        self.assertEqual(resultado.situacao, "parcial")
        self.assertEqual(len(resultado.itens_com_falha), 4)

    def test_edital_repetido_gera_aviso(self):
        repetida = LISTAGEM.replace("Edital_02.pdf", "Edital_01.pdf")
        resultado = faperj.coletar(ClienteFalso({faperj.URL_LISTAGEM: repetida}), ler_pdf=False)
        self.assertTrue(any("repetido" in aviso for aviso in resultado.avisos))

    def test_sem_prazo_na_pagina_fica_incompleto(self):
        sem_prazo = LISTAGEM.replace("Submissão de propostas on-line", "Cronograma")
        resultado = faperj.coletar(ClienteFalso({faperj.URL_LISTAGEM: sem_prazo}), ler_pdf=False)
        self.assertEqual(resultado.editais[0].estado_validacao, INCOMPLETO)

    def test_falha_na_listagem(self):
        self.assertEqual(faperj.coletar(ClienteFalso({})).situacao, "falha")

    def test_erro_em_um_edital_nao_interrompe_os_demais(self):
        with patch.object(faperj, "interpretar_pdf", side_effect=ValueError("formato novo")), self.assertLogs(level="ERROR"):
            resultado = self.coletar({f"{BASE}rp/downloads/Edital_01.pdf": EDITAL_PDF})
        self.assertEqual(len(resultado.editais), 4)
        self.assertEqual(resultado.situacao, "parcial")


if __name__ == "__main__":
    unittest.main()
