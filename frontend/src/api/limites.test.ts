// @vitest-environment node
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { idDaUrl, MAIOR_ID } from "./limites.ts";

describe("id de um link", () => {
  test("aceita o mesmo intervalo que a API: de 1 até o limite do INTEGER", () => {
    expect(idDaUrl("1")).toBe(1);
    expect(idDaUrl("007")).toBe(7);
    expect(idDaUrl(String(MAIOR_ID))).toBe(MAIOR_ID);
    for (const texto of ["0", String(MAIOR_ID + 1), "9999999999", "99999999999999999999999", "", "-1", "1.5", "1e3", " 1", "abc"]) {
      expect(idDaUrl(texto), texto).toBeNull();
    }
  });

  test("MAIOR_ID é o mesmo do backend", () => {
    const validacao = readFileSync(fileURLToPath(new URL("../../../backend/src/api/validacao.ts", import.meta.url)), "utf8");
    const backend = /const MAIOR_ID = ([\d_]+);/.exec(validacao)?.[1];
    expect(backend, "MAIOR_ID não encontrado em backend/src/api/validacao.ts").toBeDefined();
    expect(Number(backend!.replaceAll("_", ""))).toBe(MAIOR_ID);
  });
});
