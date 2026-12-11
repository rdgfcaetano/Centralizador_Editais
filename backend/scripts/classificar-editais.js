// Classifica os editais gravados por categoria e área, ou corrige a classificação de um deles.
// Uso (em backend/):
//   npm run editais:classificar -- --simular        mostra o que mudaria, sem gravar
//   npm run editais:classificar                     reclassifica todos (depois de mudar as regras)
//   npm run editais:classificar -- --edital 12 --areas HISTORIA,EDUCACAO --categoria BOLSA
//   npm run editais:classificar -- --edital 12 --automatico     desfaz a correção manual
// NENHUMA deixa o campo vazio. O que for definido aqui não é alterado pelas próximas coletas.
import { parseArgs } from "node:util";
import { prisma } from "../src/db.ts";
import { AreaEdital, CategoriaEdital } from "../src/generated/prisma/enums.ts";
import { atualizarClassificacao, definirClassificacao, voltarAoAutomatico } from "../src/persistencia/classificacao.js";
import { descreverErro } from "../src/persistencia/importar.js";

class ErroDeUso extends Error {}

function lerOpcoes() {
  let opcoes;
  try {
    opcoes = parseArgs({
      options: {
        simular: { type: "boolean", default: false },
        edital: { type: "string" },
        categoria: { type: "string" },
        areas: { type: "string" },
        automatico: { type: "boolean", default: false },
      },
    }).values;
  } catch (erro) {
    throw new ErroDeUso(erro.message);
  }
  const { simular, edital, categoria, areas, automatico } = opcoes;
  const define = categoria !== undefined || areas !== undefined;
  if (edital === undefined && (define || automatico)) throw new ErroDeUso("informe o edital com --edital <id>");
  if (edital !== undefined) {
    if (!/^[1-9]\d{0,8}$/.test(edital)) throw new ErroDeUso(`id de edital inválido: ${edital}`);
    if (simular) throw new ErroDeUso("--simular vale só para a classificação de todos os editais");
    if (define === automatico) throw new ErroDeUso("com --edital, use --categoria e/ou --areas, ou então --automatico");
  }

  const valores = {};
  if (categoria !== undefined) {
    const [valor, ...outras] = aceitos(categoria, CategoriaEdital, "categoria");
    if (outras.length) throw new ErroDeUso("um edital tem uma só categoria");
    valores.categoria = valor ?? null;
  }
  if (areas !== undefined) valores.areas = aceitos(areas, AreaEdital, "área");
  return { simular, id: edital && Number(edital), automatico, valores };
}

function aceitos(texto, permitidos, nome) {
  const valores = [...new Set(texto.toUpperCase().split(",").map((valor) => valor.trim()).filter(Boolean))];
  if (valores.length === 1 && valores[0] === "NENHUMA") return [];
  const invalidos = valores.filter((valor) => !Object.hasOwn(permitidos, valor));
  if (!valores.length || invalidos.length) {
    throw new ErroDeUso(`${nome} inválida: ${invalidos.join(", ") || "(vazia)"}; aceitas: ${Object.keys(permitidos).join(", ")}, NENHUMA`);
  }
  return valores;
}

const texto = (valor) => (Array.isArray(valor) ? valor.join(", ") : valor) || "(vazio)";

function mostrar({ id, titulo }, mudancas) {
  console.log(`#${id} ${titulo}`);
  for (const { campo, valorAnterior, valorNovo } of mudancas) console.log(`   ${campo}: ${texto(valorAnterior)} -> ${texto(valorNovo)}`);
}

async function corrigirUm({ id, automatico, valores }) {
  const edital = await prisma.edital.findUnique({ where: { id }, select: { id: true, titulo: true } });
  if (!edital) throw new ErroDeUso(`edital #${id} não encontrado`);
  const mudancas = await prisma.$transaction((tx) => (automatico ? voltarAoAutomatico(tx, id) : definirClassificacao(tx, id, valores)));
  mostrar(edital, mudancas);
  console.log(automatico ? "Classificação automática de novo." : "Gravado. As próximas coletas não alteram esses campos.");
}

async function classificarTodos(simular) {
  const editais = await prisma.edital.findMany({ select: { id: true, titulo: true }, orderBy: { id: "asc" } });
  let alterados = 0;
  for (const edital of editais) {
    const mudancas = await prisma.$transaction((tx) => atualizarClassificacao(tx, edital.id, { simular }));
    if (!mudancas.length) continue;
    alterados += 1;
    mostrar(edital, mudancas);
  }
  console.log(`${editais.length} edital(is): ${alterados} ${simular ? "mudaria(m); nada foi gravado" : "alterado(s)"}`);

  const faltam = await prisma.edital.findMany({
    where: { OR: [{ categoria: null }, { areas: { isEmpty: true } }] },
    select: { categoria: true, areas: true },
  });
  if (!simular) {
    console.log(`Sem categoria: ${faltam.filter((e) => !e.categoria).length}; sem área identificada: ${faltam.filter((e) => !e.areas.length).length}`);
  }
}

try {
  const opcoes = lerOpcoes();
  if (opcoes.id) await corrigirUm(opcoes);
  else await classificarTodos(opcoes.simular);
} catch (erro) {
  console.error(erro instanceof ErroDeUso ? erro.message : descreverErro(erro));
  process.exitCode = erro instanceof ErroDeUso ? 2 : 1;
} finally {
  await prisma.$disconnect();
}
