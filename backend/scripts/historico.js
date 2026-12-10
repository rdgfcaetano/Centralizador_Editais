// Consulta o histórico gravado pelo importador.
// Uso (em backend/): node scripts/historico.js          últimas coletas e possíveis duplicatas pendentes
//                    node scripts/historico.js <id>     histórico e documentos de um edital
import { prisma } from "../src/db.js";

const formatar = (valor) => (valor == null ? "—" : typeof valor === "string" ? valor : JSON.stringify(valor));
const data = (instante) => instante.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

async function resumo() {
  const coletas = await prisma.coleta.findMany({ orderBy: { iniciadaEm: "desc" }, take: 10, include: { fonte: true } });
  console.log("Últimas coletas:");
  for (const c of coletas) {
    console.log(
      `  #${c.id} ${data(c.iniciadaEm)} ${c.fonte.nome} (${c.situacao}${c.comDetalhes ? "" : ", sem detalhes"}): ` +
        `${c.total} edital(is), ${c.novos} novo(s), ${c.alterados} alterado(s), ${c.inalterados} inalterado(s), ` +
        `${c.duplicatasSinalizadas} duplicata(s) sinalizada(s)`,
    );
  }

  const duplicatas = await prisma.possivelDuplicata.findMany({
    where: { situacao: "PENDENTE" },
    include: { edital: true, candidato: true },
    orderBy: { id: "asc" },
  });
  console.log(`\nPossíveis duplicatas pendentes de revisão: ${duplicatas.length}`);
  for (const d of duplicatas) {
    console.log(`  #${d.edital.id} ${d.edital.titulo}\n  #${d.candidato.id} ${d.candidato.titulo}\n    critérios: ${d.criterios.join(", ")}`);
  }
}

async function historico(id) {
  const edital = await prisma.edital.findUnique({
    where: { id },
    include: {
      fonte: { include: { instituicao: true } },
      documentos: { orderBy: { id: "asc" } },
      eventos: { orderBy: { id: "asc" } },
    },
  });
  if (!edital) throw new Error(`edital #${id} não encontrado`);

  console.log(`#${edital.id} ${edital.titulo}`);
  console.log(`  ${edital.fonte.instituicao.sigla ?? edital.fonte.instituicao.nome} — ${edital.fonte.nome}: ${edital.urlOrigem}`);
  console.log(`  estado: ${edital.estadoValidacao}; verificado em ${edital.ultimaVerificacaoEm ? data(edital.ultimaVerificacaoEm) : "—"}`);
  for (const pendencia of edital.pendencias) console.log(`  pendência: ${pendencia}`);

  console.log("Documentos:");
  for (const d of edital.documentos) {
    const situacao = d.removidoEm ? ` [removido em ${data(d.removidoEm)}]` : "";
    console.log(`  ${d.tipo ?? "?"} ${d.titulo ?? "(sem título)"}${situacao}\n    ${d.url}${d.sha256 ? `\n    sha256 ${d.sha256}` : ""}`);
  }

  console.log("Histórico:");
  for (const e of edital.eventos) {
    const coleta = e.coletaId ? ` (coleta #${e.coletaId})` : "";
    const mudanca = e.valorAnterior != null || e.valorNovo != null ? `: ${formatar(e.valorAnterior)} → ${formatar(e.valorNovo)}` : "";
    console.log(`  ${data(e.criadoEm)} ${e.tipo}${e.campo ? ` ${e.campo}` : ""}${mudanca}${coleta}`);
  }
}

try {
  const id = process.argv[2];
  await (id ? historico(Number.parseInt(id, 10)) : resumo());
} catch (erro) {
  console.error(erro.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
