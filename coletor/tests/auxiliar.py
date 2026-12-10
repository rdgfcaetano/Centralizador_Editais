"""PDFs gerados em memória e cliente HTTP falso para os testes, sem rede nem arquivos binários."""

import pymupdf

from rede import ErroColeta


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


def gerar_pdf(paginas: list[str]) -> bytes:
    """PDF digital com um texto por página; texto vazio gera uma página sem camada de texto."""
    documento = pymupdf.open()
    for texto in paginas:
        pagina = documento.new_page()
        if texto:
            pagina.insert_textbox(pymupdf.Rect(50, 50, 545, 790), texto, fontsize=9)
    conteudo = documento.tobytes()
    documento.close()
    return conteudo


# Trechos no formato dos editais do CNPq, com mais de 200 caracteres por página.
PREAMBULO = (
    "Chamada CNPq Nº 99/2026 - Chamada de teste\n"
    "O Conselho Nacional de Desenvolvimento Científico e Tecnológico - CNPq torna pública a presente "
    "Chamada e convida os interessados a apresentarem propostas nos termos aqui estabelecidos.\n"
)
CRONOGRAMA = (
    "CRONOGRAMA\nFASES DATA\n"
    "Lançamento da Chamada no Diário Oficial da União e na página do CNPq\n01/10/2026\n"
    "Prazo para impugnação da Chamada\n10/10/2026\n"
    "Data limite para submissão das propostas\n{fim}\n"
    "Período de Julgamento\nMarço a Maio/2027\n"
)
RECURSOS = (
    "4. Recursos Financeiros\n"
    "4.1 As propostas aprovadas serão financiadas com recursos no valor global de R$ 3.000.000,00 "
    "(três milhões de reais), oriundos do orçamento do CNPq, a serem liberados de acordo com a "
    "disponibilidade orçamentária e financeira do CNPq.\n"
)


def pdf_de_chamada(fim: str = "15/12/2026") -> bytes:
    return gerar_pdf([PREAMBULO + CRONOGRAMA.format(fim=fim), RECURSOS])
