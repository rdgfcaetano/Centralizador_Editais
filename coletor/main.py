"""Coleta as fontes, grava os editais extraídos em JSON e os importa no banco de dados.

Uso: python coletor/main.py [--fonte cnpq capes] [--agendado] [--sem-detalhes] [--sem-pdf]
                            [--saida PASTA] [--sem-banco] [--sem-cache]
Código de saída: 0 se todas as fontes foram coletadas (mesmo que parcialmente) e importadas;
1 se alguma fonte não pôde ser coletada ou importada; 3 se já havia outra coleta em andamento.
"""

import argparse
import json
import logging
import subprocess
import sys
from dataclasses import asdict
from datetime import datetime
from pathlib import Path

import execucoes
from cache import Cache
from fontes import FONTES
from modelos import AUSENTE, INCERTO, ResultadoColeta
from rede import Cliente
from registro import configurar_log, contexto
from saida import resumir, salvar_json
from trava import ColetaEmAndamento, trava_exclusiva

PASTA = Path(__file__).resolve().parent
PASTA_LOGS = PASTA / "logs"
PASTA_CACHE = PASTA / "cache"
IMPORTADOR = PASTA.parent / "backend" / "scripts" / "importar-coleta.js"
TEMPO_IMPORTACAO = 15 * 60  # segundos; uma importação interrompida é retomada na tentativa seguinte
MAX_MENSAGENS = 10  # erros copiados para o resumo da execução; a lista completa fica no JSON
log = logging.getLogger("coletor")


def agora() -> datetime:
    return datetime.now().astimezone()


def coletar(fonte: str, cliente: Cliente, args: argparse.Namespace) -> ResultadoColeta:
    """Coleta uma fonte; um erro não previsto vira uma coleta com falha, em vez de parar as demais."""
    definicao = FONTES[fonte]
    detalhes, ler_pdf = not args.sem_detalhes, not (args.sem_pdf or args.sem_detalhes)
    cliente.iniciar_fonte()
    try:
        return definicao.coletar(cliente, detalhes=detalhes, ler_pdf=ler_pdf)
    except Exception as erro:
        log.exception("Erro inesperado na coleta da fonte %s", fonte)
        return ResultadoColeta(
            fonte,
            definicao.url_listagem,
            definicao.cadastro,
            erros=[f"erro inesperado na coleta ({type(erro).__name__}: {erro})"],
            falhou=True,
            detalhes=detalhes,
            ler_pdf=ler_pdf,
        )


def importar(caminho: Path) -> dict:
    """Grava o JSON no banco com o importador do backend (Prisma); retorna a situação e as contagens."""
    log.info("Importando %s no banco de dados", caminho.name)
    try:
        processo = subprocess.run(
            ["node", str(IMPORTADOR), "--json", str(caminho)],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=TEMPO_IMPORTACAO,
            # Sem isso, a tarefa agendada (sem terminal) abre uma janela do Node.js no Windows.
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
    except FileNotFoundError:
        log.error("Node.js não encontrado; instale-o ou use --sem-banco")
        return {"situacao": "falha"}
    except subprocess.TimeoutExpired:
        log.error("A importação passou de %d s e foi interrompida", TEMPO_IMPORTACAO)
        return {"situacao": "falha"}

    contagens = {}
    for linha in processo.stdout.splitlines():
        try:
            contagens = json.loads(linha)
            log.info("Importação: %s", linha)
        except ValueError:
            log.info("[importador] %s", linha)
    for linha in processo.stderr.splitlines():
        log.error("[importador] %s", linha)
    return {"situacao": "ok" if processo.returncode == 0 else "falha", **contagens}


def executar_coleta(fonte: str, cliente: Cliente, args: argparse.Namespace, registros: list[dict]) -> dict:
    """Coleta e importa uma fonte; grava e retorna o resumo da execução."""
    inicio = agora()
    log.info("Iniciando coleta da fonte %s", fonte)
    resultado = coletar(fonte, cliente, args)
    for aviso in resultado.avisos:
        log.warning(aviso)
    for erro in resultado.erros:
        log.error(erro)

    resumo = resumir(resultado.editais)
    for nome, contagem in resumo["campos"].items():
        if contagem[AUSENTE] or contagem[INCERTO]:
            log.info("Campo %s: %s", nome, contagem)
    fim = agora()
    caminho = salvar_json(resultado, args.saida, inicio, fim, contexto["execucao"])
    # Uma coleta que falhou também é importada: a falha fica registrada no banco e visível na API.
    importacao = {"situacao": "nao_executada"} if args.sem_banco else importar(caminho)

    prazo = resumo["campos"]["data_fim_inscricoes"]
    execucao = {
        "tipo": "coleta",
        "execucao": contexto["execucao"],
        "fonte": fonte,
        "agendada": args.agendado,
        "completa": resultado.detalhes and resultado.ler_pdf and not args.sem_banco,
        "inicio": inicio.isoformat(timespec="seconds"),
        "fim": fim.isoformat(timespec="seconds"),
        "duracao_s": round((fim - inicio).total_seconds(), 1),
        "situacao": resultado.situacao,
        "encontrados": len(resultado.editais),
        "processados": resultado.processados,
        "falhas": len(resultado.itens_com_falha),
        "com_prazo": len(resultado.editais) - prazo[AUSENTE],
        "estados_validacao": resumo["estados_validacao"],
        "rede": asdict(cliente.metricas),
        "erros": resultado.erros[:MAX_MENSAGENS],
        "total_erros": len(resultado.erros),
        "total_avisos": len(resultado.avisos),
        "arquivo": str(caminho),
        "importacao": importacao,
    }
    execucao["alertas"] = execucoes.alertas(execucao, registros)
    for alerta in execucao["alertas"]:
        log.warning("ALERTA (%s): %s", fonte, alerta)
    return execucao


def executar_importacao(fonte: str, registros: list[dict]) -> dict:
    """Importa de novo o JSON da última coleta da fonte, cuja importação falhou."""
    anterior = execucoes.coletas(registros, fonte)[-1]
    log.info("Nova tentativa de importar a última coleta da fonte %s", fonte)
    inicio = agora()
    importacao = importar(Path(anterior["arquivo"]))
    fim = agora()
    return {
        "tipo": "importacao",
        "execucao": contexto["execucao"],
        "fonte": fonte,
        "agendada": True,
        "inicio": inicio.isoformat(timespec="seconds"),
        "fim": fim.isoformat(timespec="seconds"),
        "duracao_s": round((fim - inicio).total_seconds(), 1),
        "arquivo": anterior["arquivo"],
        "importacao": importacao,
    }


def planejar(args: argparse.Namespace, registros: list[dict]) -> dict[str, str]:
    """A ação de cada fonte nesta execução; com --agendado, só as que venceram."""
    if not args.agendado:
        return {fonte: execucoes.COLETAR for fonte in args.fonte}
    plano, vencimentos = {}, []
    for fonte in args.fonte:
        acao, vencimento = execucoes.proxima_acao(fonte, FONTES[fonte].intervalo_horas, registros, agora())
        if acao:
            plano[fonte] = acao
        else:
            vencimentos.append(f"{fonte} às {vencimento.astimezone():%d/%m %H:%M}")
    if vencimentos:
        log.info("Fora do horário de coleta; próximas: %s", ", ".join(vencimentos))
    return plano


def executar(args: argparse.Namespace) -> bool:
    """Executa o plano, uma fonte por vez; retorna se todas foram coletadas e importadas."""
    arquivo = PASTA_LOGS / "execucoes.jsonl"
    registros = execucoes.ler(arquivo)
    cache = None if args.sem_cache else Cache(PASTA_CACHE)
    cliente = Cliente(cache=cache)
    sucesso = True
    linhas = []
    for fonte, acao in planejar(args, registros).items():
        contexto["fonte"] = fonte
        try:
            if acao == execucoes.IMPORTAR:
                execucao = executar_importacao(fonte, registros)
            else:
                execucao = executar_coleta(fonte, cliente, args, registros)
            execucoes.gravar(arquivo, execucao)
        except Exception:  # por exemplo, disco cheio ao gravar o JSON
            log.exception("A execução da fonte %s foi interrompida", fonte)
            linhas.append(f"{fonte}: interrompida por erro inesperado")
            sucesso = False
            continue
        finally:
            contexto["fonte"] = None
        linhas.append(descrever(execucao))
        if execucao.get("situacao") == "falha" or execucao["importacao"]["situacao"] == "falha":
            sucesso = False
    if linhas:
        log.info("Resumo da execução %s:\n  %s", contexto["execucao"], "\n  ".join(linhas))
        if cache:
            cache.limpar()
    return sucesso


def descrever(execucao: dict) -> str:
    """Uma execução em uma linha, para o log e para historico.py."""
    importacao = execucao["importacao"]
    banco = {"ok": "importada", "falha": "IMPORTAÇÃO FALHOU", "nao_executada": "sem banco"}[importacao["situacao"]]
    if "novos" in importacao:
        banco += f" ({importacao['novos']} novo(s), {importacao['alterados']} alterado(s))"
    if execucao["tipo"] == "importacao":
        return f"{execucao['fonte']}: nova tentativa de importação, {banco}"
    rede = execucao["rede"]
    return (
        f"{execucao['fonte']}: {execucao['situacao']} em {execucao['duracao_s']:.0f} s, "
        f"{execucao['encontrados']} encontrado(s), {execucao['processados']} processado(s), "
        f"{execucao['falhas']} com falha, {execucao['total_erros']} erro(s), {execucao['total_avisos']} aviso(s); "
        f"{rede['requisicoes']} requisição(ões), {rede['repeticoes']} repetida(s), "
        f"{rede['nao_modificados']} sem mudança; {banco}"
    )


def main(argumentos: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Coleta publicações candidatas a edital e as grava no banco.")
    parser.add_argument("--fonte", nargs="+", choices=sorted(FONTES), default=sorted(FONTES))
    parser.add_argument(
        "--agendado",
        action="store_true",
        help="coleta só as fontes cujo intervalo venceu (usado pela tarefa periódica)",
    )
    parser.add_argument(
        "--sem-detalhes",
        action="store_true",
        help="não abre a página de cada item (só título, número e link; implica --sem-pdf)",
    )
    parser.add_argument(
        "--sem-pdf",
        action="store_true",
        help="não baixa o PDF de cada edital (sem valor global, sem hash e sem conferência das datas)",
    )
    parser.add_argument("--saida", type=Path, default=PASTA / "saida", help="pasta dos arquivos JSON")
    parser.add_argument("--sem-banco", action="store_true", help="só grava o JSON, sem importar no banco")
    parser.add_argument("--sem-cache", action="store_true", help="baixa todos os PDFs, mesmo os que não mudaram")
    args = parser.parse_args(argumentos)
    args.saida = args.saida.resolve()  # o caminho fica no histórico e é usado por outra execução

    try:
        with trava_exclusiva(PASTA_LOGS / "coletor.lock"):
            configurar_log(PASTA_LOGS / "coletor.jsonl")
            contexto["execucao"] = f"{agora():%Y%m%dT%H%M%S}"
            try:
                return 0 if executar(args) else 1
            except Exception:
                log.exception("A execução foi interrompida")
                return 1
    except ColetaEmAndamento as erro:
        if sys.stderr is not None:
            print(erro, file=sys.stderr)
        return 3


if __name__ == "__main__":
    sys.exit(main())
