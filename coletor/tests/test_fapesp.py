import unittest
from datetime import date

from fontes import fapesp
from modelos import AUSENTE, INCERTO, INCOMPLETO, PENDENTE, REQUER_REVISAO
from rede import ErroColeta
from tests.auxiliar import ClienteFalso

# Como na página real, os <p> não são fechados e as chamadas se repetem em outros blocos.
LISTAGEM = """
<div class="accordion js-accordion">
 <div class="accordion__item js-accordion-item">
  <div class="accordion-header js-accordion-header"><b>Chamadas</b> <b>Abertas (Todas) </b></div>
  <div class="accordion-body js-accordion-body">
   <h3> <a href="https://fapesp.br/18417">Bolsa no Exterior (BEPE) Mestrado</a></h3>
   Data-limite para submissão de
   proposta: 11/12/2026<br>
   Áreas: todas<br>
   Modalidade: BEPE<p>
   <p>
   <hr>
   <h3><a href="https://fapesp.br/18407">SPRINT 2026 </a></h3>
   Data-limite para submissão de propostas: 22/02/2027 (Edição 2)<br>
   Modalidade: mobilidade de pesquisadores
   <p>
   <hr>
   <h3><a href="https://fapesp.br/18378">Generic Call</a></h3>
   Data-limite para submissão da proposta completa: fim de março de 2027<br>
   <hr>
   <h3><a href="https://fapesp.br/17293">Geociências</a></h3>
   Submissão de propostas: fluxo contínuo<br>
   <!-- <h3><a href="https://fapesp.br/1">Comentada</a></h3> -->
  </div>
 </div>
 <div class="accordion__item js-accordion-item">
  <div class="accordion-header js-accordion-header">Chamadas Próprias (FAPESP)</div>
  <h3><a href="https://fapesp.br/18417">Bolsa no Exterior (BEPE) Mestrado</a></h3>
 </div>
</div>
"""
REDIRECIONAMENTO = """<html><head><meta http-equiv="refresh" content="0; URL='https://fapesp.br/18417/bepe'"/></head></html>"""
APRESENTACAO = (
    "A FAPESP torna pública a presente chamada, que convida pesquisadores do estado de São Paulo a apresentar "
    "solicitações de bolsas de estágio de pesquisa no exterior para estudantes de mestrado."
)
PAGINA = f"""
<main><div class="page-body">
 <small>Página atualizada em 24/11/2026 - Publicada em 05/11/2026</small>
 <p>Fundação de Amparo à Pesquisa do Estado de São Paulo</p>
 <p>Sumário: {"prazos e contatos da chamada " * 10}</p>
 <p>1. Introdução</p>
 <p>{APRESENTACAO}</p>
 <a href="/docs/anexo.pdf">Anexo I</a><a href="/docs/anexo.pdf">Anexo I</a><a href="https://sage.fapesp.br">SAGe</a>
</div></main>
"""


def coletar(paginas, **opcoes):
    return fapesp.coletar(ClienteFalso({fapesp.URL_LISTAGEM: LISTAGEM, **paginas}), **opcoes)


class ExtrairListagem(unittest.TestCase):
    def test_le_so_o_bloco_de_chamadas_abertas(self):
        itens, avisos = fapesp.extrair_listagem(LISTAGEM, fapesp.URL_LISTAGEM)
        self.assertEqual([url.rsplit("/", 1)[1] for _, url, _ in itens], ["18417", "18407", "18378", "17293"])
        self.assertEqual(
            itens[0][2], ["Data-limite para submissão de proposta: 11/12/2026", "Áreas: todas", "Modalidade: BEPE"]
        )
        self.assertEqual(avisos, [])

    def test_estrutura_alterada_gera_erro(self):
        with self.assertRaisesRegex(ErroColeta, "Chamadas Abertas"):
            fapesp.extrair_listagem("<main><h1>Chamadas de Propostas</h1></main>", fapesp.URL_LISTAGEM)


class InterpretarPagina(unittest.TestCase):
    def test_link_curto_redireciona_por_meta_refresh(self):
        destino = fapesp.destino_do_redirecionamento(REDIRECIONAMENTO, "https://fapesp.br/18417")
        self.assertEqual(destino, "https://fapesp.br/18417/bepe")
        self.assertIsNone(fapesp.destino_do_redirecionamento(PAGINA, "https://fapesp.br/18417"))


class Coletar(unittest.TestCase):
    def test_prazos_da_listagem(self):
        bepe, sprint, sem_dia, continuo = coletar({}, detalhes=False).editais
        self.assertEqual(bepe.data_fim_inscricoes.valor, date(2026, 12, 11))
        self.assertEqual(bepe.estado_validacao, PENDENTE)
        self.assertEqual(sprint.data_fim_inscricoes.valor, date(2027, 2, 22))
        self.assertIn("Edição 2", sprint.data_fim_inscricoes.trecho)

        self.assertEqual((sem_dia.data_fim_inscricoes.valor, sem_dia.data_fim_inscricoes.situacao), (None, INCERTO))
        self.assertEqual(sem_dia.estado_validacao, REQUER_REVISAO)
        self.assertEqual(continuo.data_fim_inscricoes.situacao, AUSENTE)
        self.assertEqual(continuo.estado_validacao, INCOMPLETO)
        self.assertTrue(any("fluxo contínuo" in pendencia for pendencia in continuo.pendencias))

    def test_detalhes_seguem_o_redirecionamento(self):
        paginas = {"https://fapesp.br/18417": REDIRECIONAMENTO, "https://fapesp.br/18417/bepe": PAGINA}
        paginas |= {f"https://fapesp.br/{n}": PAGINA for n in (18407, 18378, 17293)}
        resultado = coletar(paginas)
        edital = resultado.editais[0]
        self.assertEqual(resultado.situacao, "sucesso")
        self.assertEqual(edital.url_origem, "https://fapesp.br/18417")  # o link curto identifica a chamada
        self.assertEqual(edital.data_publicacao.valor, date(2026, 11, 5))
        self.assertEqual(edital.descricao.valor, f"{APRESENTACAO}\nÁreas: todas. Modalidade: BEPE")
        self.assertEqual([(d.url, d.tipo) for d in edital.documentos], [("https://fapesp.br/docs/anexo.pdf", "ANEXO")])

    def test_pagina_fora_do_ar_ou_alterada_mantem_o_prazo(self):
        resultado = coletar({"https://fapesp.br/18417": "<main>Nova página</main>"})
        self.assertEqual(resultado.situacao, "parcial")
        self.assertEqual(len(resultado.itens_com_falha), 4)
        self.assertEqual(resultado.editais[0].data_fim_inscricoes.valor, date(2026, 12, 11))
        self.assertIn(".page-body", resultado.editais[0].pendencias[0])

    def test_chamada_repetida_gera_aviso(self):
        listagem = LISTAGEM.replace("fapesp.br/18407", "fapesp.br/18417")
        resultado = fapesp.coletar(ClienteFalso({fapesp.URL_LISTAGEM: listagem}), detalhes=False)
        self.assertEqual(len(resultado.editais), 3)
        self.assertTrue(any("repetida" in aviso for aviso in resultado.avisos))

    def test_falha_na_listagem(self):
        self.assertEqual(fapesp.coletar(ClienteFalso({})).situacao, "falha")


if __name__ == "__main__":
    unittest.main()
