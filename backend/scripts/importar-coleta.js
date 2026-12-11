// Importa no banco os arquivos JSON gravados pelo coletor.
// Uso (em backend/): node scripts/importar-coleta.js ../coletor/saida/cnpq-20261210T124349.json [...]
// Com --json, escreve uma linha JSON com as contagens de cada arquivo, em vez de texto.
// O coletor chama este script (com --json) ao fim de cada coleta, a menos que receba --sem-banco.
import fs from "node:fs";
import path from "node:path";
import { prisma } from "../src/db.ts";
import { descreverErro, importarColeta } from "../src/persistencia/importar.js";

const argumentos = process.argv.slice(2);
const emJson = argumentos.includes("--json");
const arquivos = argumentos.filter((argumento) => argumento !== "--json");
if (!arquivos.length) {
  console.error("Informe um ou mais arquivos JSON do coletor.");
  process.exit(2);
}

let sucesso = true;
try {
  for (const arquivo of arquivos) {
    const dados = JSON.parse(fs.readFileSync(arquivo, "utf8"));
    const nome = path.basename(arquivo);
    const resultado = await importarColeta(prisma, dados, { arquivo: nome });
    for (const falha of resultado.falhas ?? []) {
      console.error(`${nome}: não importado: ${falha}`);
      sucesso = false;
    }
    if (emJson) {
      const { falhas = [], ...contagens } = resultado;
      console.log(JSON.stringify({ ...contagens, naoImportados: falhas.length }));
      continue;
    }
    if (resultado.jaImportada) {
      console.log(`${nome}: já importado (coleta #${resultado.coletaId}); nada foi alterado`);
      continue;
    }
    if (resultado.retomada) {
      console.log(`${nome}: a importação anterior da coleta #${resultado.coletaId} não foi concluída; retomando`);
    }
    console.log(
      `${nome}: coleta #${resultado.coletaId}, ${dados.editais.length} edital(is): ` +
        `${resultado.novos} novo(s), ${resultado.alterados} alterado(s), ${resultado.inalterados} inalterado(s), ` +
        `${resultado.duplicatasSinalizadas} possível(is) duplicata(s) sinalizada(s)`,
    );
  }
} catch (erro) {
  console.error(descreverErro(erro));
  if (erro.code === "ECONNREFUSED" || erro.code === "P1001") console.error("O PostgreSQL de DATABASE_URL está rodando?");
  sucesso = false;
} finally {
  await prisma.$disconnect();
}
process.exit(sucesso ? 0 : 1);
