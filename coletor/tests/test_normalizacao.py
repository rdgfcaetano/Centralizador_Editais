import unittest
from datetime import date
from decimal import Decimal

from normalizacao import (
    corrigir_caracteres,
    formatar_reais,
    interpretar_data,
    interpretar_valor,
    limpar_texto,
    limpar_titulo,
    normalizar_url,
)

BASE = "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas"


class LimparTitulo(unittest.TestCase):
    def test_remove_espacos_quebras_e_invisiveis(self):
        self.assertEqual(
            limpar_titulo("\n  Chamada CNPq   nº 33/2026​ -\tBolsas \n"),
            "Chamada CNPq nº 33/2026 - Bolsas",
        )

    def test_texto_vazio_vira_none(self):
        self.assertIsNone(limpar_titulo(" \n​ "))
        self.assertIsNone(limpar_titulo(None))


class NormalizarUrl(unittest.TestCase):
    def test_resolve_urls_relativas(self):
        self.assertEqual(
            normalizar_url("../todas-as-chamadas/x", BASE),
            "https://www.gov.br/cnpq/pt-br/todas-as-chamadas/x",
        )
        self.assertEqual(normalizar_url("/cnpq/a.pdf", BASE), "https://www.gov.br/cnpq/a.pdf")
        self.assertEqual(normalizar_url("?b_start:int=5", BASE), BASE + "?b_start:int=5")

    def test_remove_fragmento_e_espacos(self):
        self.assertEqual(normalizar_url("  https://WWW.gov.br/x#topo ", BASE), "https://www.gov.br/x")

    def test_descarta_links_que_nao_sao_http(self):
        for href in ("", "  ", None, "mailto:a@b.br", "javascript:void(0)", "#topo"):
            with self.subTest(href=href):
                esperado = BASE if href == "#topo" else None
                self.assertEqual(normalizar_url(href, BASE), esperado)


class CorrigirCaracteres(unittest.TestCase):
    def test_desfaz_ligaduras_e_glifos_trocados_dos_pdfs(self):
        self.assertEqual(
            corrigir_caracteres("Cienơﬁco e administraƟvo, Oﬁcial"), "Científico e administrativo, Oficial"
        )

    def test_preserva_ordinais_e_acentos(self):
        self.assertEqual(corrigir_caracteres("Chamada nº 33/2026 – Edição"), "Chamada nº 33/2026 – Edição")


class LimparTexto(unittest.TestCase):
    def test_mantem_quebras_entre_linhas_nao_vazias(self):
        self.assertEqual(
            limpar_texto("  Objetivos:  \n\n a)  valorizar pesquisadores \n \n"),
            "Objetivos:\na) valorizar pesquisadores",
        )

    def test_texto_vazio_vira_none(self):
        self.assertIsNone(limpar_texto("\n \n"))
        self.assertIsNone(limpar_texto(None))


class InterpretarData(unittest.TestCase):
    def test_primeira_data_do_texto(self):
        self.assertEqual(interpretar_data("Publicado em 07/10/2026 10h29"), date(2026, 10, 7))
        self.assertEqual(interpretar_data("1/2/2027"), date(2027, 2, 1))

    def test_data_ausente_ou_invalida(self):
        for texto in (None, "", "Março de 2027", "31/02/2026", "2026-10-07"):
            with self.subTest(texto=texto):
                self.assertIsNone(interpretar_data(texto))


class InterpretarValor(unittest.TestCase):
    def test_formato_brasileiro(self):
        self.assertEqual(interpretar_valor("3.000.000,00"), Decimal("3000000.00"))
        self.assertEqual(interpretar_valor(" 950,50 "), Decimal("950.50"))

    def test_formato_nao_reconhecido(self):
        for texto in (None, "", "3,000,000.00", "3.000.000", "três milhões"):
            with self.subTest(texto=texto):
                self.assertIsNone(interpretar_valor(texto))

    def test_formata_em_reais(self):
        self.assertEqual(formatar_reais(Decimal("23525040")), "R$ 23.525.040,00")


if __name__ == "__main__":
    unittest.main()
