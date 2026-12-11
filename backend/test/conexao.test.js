import assert from "node:assert/strict";
import { test } from "node:test";
import { configurarConexao } from "../src/conexao.ts";

test("sem certificado, a URL é usada como está", () => {
  const url = "postgresql://u:s@localhost:5432/banco?schema=public";
  assert.deepEqual(configurarConexao(url, undefined), { connectionString: url });
  assert.deepEqual(configurarConexao(url, ""), { connectionString: url });
});

test("com certificado, o servidor é verificado e os parâmetros ssl da URL não o descartam", () => {
  const url = "postgresql://u.ref:s%23nha@host:6543/postgres?sslmode=no-verify&sslrootcert=x&schema=public";
  assert.deepEqual(configurarConexao(url, "PEM"), {
    connectionString: "postgresql://u.ref:s%23nha@host:6543/postgres?schema=public",
    ssl: { ca: "PEM", rejectUnauthorized: true },
  });
});
