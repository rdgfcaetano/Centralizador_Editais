// Validação dos parâmetros recebidos (query string e caminho) com Zod. Os esquemas ficam nos
// controllers; aqui estão os tipos de parâmetro comuns e a conversão de falhas em ErroApi.
import * as z from "zod";
import { ErroApi, type DetalheErro } from "./erros.ts";

z.config(z.locales.pt());

// Limite do INTEGER do PostgreSQL. Repetido em frontend/src/api/limites.ts; um teste de lá confere os dois.
const MAIOR_ID = 2_147_483_647;

export const id = z
  .string()
  .regex(/^\d+$/, "deve ser um número inteiro positivo")
  .transform(Number)
  .refine((n) => n >= 1 && n <= MAIOR_ID, "deve ser um número inteiro positivo");

/** Data no formato AAAA-MM-DD, convertida para meia-noite UTC, como o Prisma devolve colunas DATE. */
export const data = z.iso.date("deve ser uma data no formato AAAA-MM-DD").transform((texto) => new Date(`${texto}T00:00:00Z`));

/** Valores separados por vírgula: "BOLSA,FOMENTO". */
export function lista<T extends z.ZodType<unknown, string>>(item: T) {
  return z
    .string()
    .transform((texto) => texto.split(",").map((valor) => valor.trim()).filter(Boolean))
    .pipe(z.array(item).min(1, "informe ao menos um valor"));
}

/** Valor de um enum do banco, sem diferenciar maiúsculas de minúsculas. */
export function enumeracao<const T extends Record<string, string>>(valores: T) {
  return z.string().transform((texto) => texto.toUpperCase()).pipe(z.enum(valores));
}

export function paginacao(maximo = 100) {
  return {
    pagina: id.default(1),
    porPagina: id.refine((n) => n <= maximo, `deve ser no máximo ${maximo}`).default(20),
  };
}

/** Valida `valor` com `esquema`; em caso de falha, lança um erro 400 com um detalhe por parâmetro. */
export function validar<T extends z.ZodType>(esquema: T, valor: unknown): z.output<T> {
  const resultado = esquema.safeParse(valor, { reportInput: true });
  if (resultado.success) return resultado.data;

  const aceitos = esquema instanceof z.ZodObject ? Object.keys(esquema.shape) : [];
  throw new ErroApi(
    400,
    "PARAMETRO_INVALIDO",
    "Um ou mais parâmetros são inválidos.",
    resultado.error.issues.map((issue) => descrever(issue, aceitos)),
  );
}

function descrever(issue: z.core.$ZodIssue, aceitos: string[]): DetalheErro {
  if (issue.code === "unrecognized_keys") {
    return {
      parametro: issue.keys.join(", "),
      mensagem: `parâmetro desconhecido${aceitos.length ? `; aceitos: ${aceitos.join(", ")}` : ""}`,
    };
  }
  const detalhe: DetalheErro = { parametro: issue.path.length ? String(issue.path[0]) : undefined, mensagem: issue.message };
  if (issue.code === "invalid_value") detalhe.mensagem = `valor inválido; aceitos: ${issue.values.join(", ")}`;
  if (issue.code === "invalid_type" && Array.isArray(issue.input)) {
    detalhe.mensagem = "informe o parâmetro uma só vez; para vários valores, separe-os por vírgula";
  }
  if (issue.input !== undefined && typeof issue.input !== "object") detalhe.valor = issue.input;
  return detalhe;
}
