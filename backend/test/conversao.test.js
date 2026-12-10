// Conversão do JSON do coletor nos campos do banco (função pura, sem acesso ao banco).
import { test } from "node:test";
import assert from "node:assert/strict";
import { converter } from "../src/persistencia/importar.js";

function edital(datas) {
  const campo = (valor) => (valor === undefined ? undefined : { valor, situacao: "encontrado" });
  return {
    url_origem: "https://fonte.invalid/chamada-1",
    estado_validacao: "PENDENTE",
    titulo: campo("Chamada 1/2027"),
    data_inicio_inscricoes: campo(datas.inicio),
    data_fim_inscricoes: campo(datas.fim),
  };
}

test("início sem fim é mantido (null < data é verdadeiro em JavaScript)", () => {
  for (const fim of [null, undefined]) {
    const registro = converter(edital({ inicio: "2027-01-10", fim }));
    assert.deepEqual(registro.dataInicioInscricoes, new Date("2027-01-10"), `fim = ${fim}`);
    assert.equal(registro.dataFimInscricoes, null);
  }
});

test("fim antes do início descarta o início; datas coerentes são mantidas", () => {
  const invertido = converter(edital({ inicio: "2027-02-10", fim: "2027-01-10" }));
  assert.equal(invertido.dataInicioInscricoes, null);
  assert.deepEqual(invertido.dataFimInscricoes, new Date("2027-01-10"));

  const coerente = converter(edital({ inicio: "2027-01-10", fim: "2027-02-10" }));
  assert.deepEqual(coerente.dataInicioInscricoes, new Date("2027-01-10"));
  assert.deepEqual(coerente.dataFimInscricoes, new Date("2027-02-10"));
});
