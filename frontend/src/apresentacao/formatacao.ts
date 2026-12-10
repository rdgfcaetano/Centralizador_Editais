// Formatação de datas e valores para leitura. Datas do edital chegam como "AAAA-MM-DD", sem fuso.

export const NAO_INFORMADO = "Não informado";

/** "2027-03-02" → "02/03/2027". */
export function dataCurta(data: string): string {
  const [ano, mes, dia] = data.slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
}

/** Instante ISO → "10/12/2026, 13:39", no horário de Brasília. */
export function dataHora(instante: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(instante));
}

/** Instante ISO → "10/12/2026", no horário de Brasília. */
export function dataDoInstante(instante: string): string {
  return new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" }).format(new Date(instante));
}

/** "3000000.00" → "R$ 3.000.000,00". */
export function dinheiro(valor: string): string {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(valor));
}

export function plural(quantidade: number, singular: string, varios: string): string {
  return `${quantidade.toLocaleString("pt-BR")} ${quantidade === 1 ? singular : varios}`;
}
