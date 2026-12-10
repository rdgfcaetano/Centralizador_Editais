import unittest

from pdf import ErroPdf, extrair_texto_pdf
from tests.auxiliar import gerar_pdf, pdf_de_chamada

URL = "https://fonte.invalid/chamada.pdf"


class ExtrairTextoPdf(unittest.TestCase):
    def test_extrai_texto_em_uma_linha_e_localiza_paginas(self):
        pdf = extrair_texto_pdf(pdf_de_chamada(), URL)

        self.assertIn("Data limite para submissão das propostas 15/12/2026", pdf.texto)
        self.assertEqual(pdf.referencia.paginas, 2)
        self.assertEqual(len(pdf.referencia.sha256), 64)
        self.assertEqual(pdf.origem(pdf.texto.index("Data limite")), URL + "#page=1")
        self.assertEqual(pdf.origem(pdf.texto.index("valor global")), URL + "#page=2")

    def test_pdf_sem_texto_e_sinalizado(self):
        with self.assertRaisesRegex(ErroPdf, "digitalizado"):
            extrair_texto_pdf(gerar_pdf(["", ""]), URL)

    def test_arquivo_invalido(self):
        with self.assertRaisesRegex(ErroPdf, "inválido"):
            extrair_texto_pdf("<html>não é PDF</html>".encode(), URL)

    def test_arquivo_truncado_nao_e_tratado_como_digitalizado(self):
        conteudo = pdf_de_chamada()
        sem_paginas = conteudo.replace(b"/Count 2", b"/Count 0")
        for truncado in (conteudo[: len(conteudo) // 3], sem_paginas[: len(sem_paginas) // 3]):
            with self.subTest(tamanho=len(truncado)):
                with self.assertRaisesRegex(ErroPdf, "truncado") as contexto:
                    extrair_texto_pdf(truncado, URL)
                self.assertNotIn("digitalizado", str(contexto.exception))


if __name__ == "__main__":
    unittest.main()
