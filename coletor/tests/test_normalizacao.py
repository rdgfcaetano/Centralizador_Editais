import unittest

from normalizacao import limpar_titulo, normalizar_url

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


if __name__ == "__main__":
    unittest.main()
