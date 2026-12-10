// Classificação automática do edital: categoria (o tipo de apoio) e áreas (o assunto).
//
// A fonte quase nunca declara esses dados, então eles são deduzidos do texto por regras explícitas
// (detalhes em documentação/CLASSIFICACAO_SPRINT_10.md):
// - o que a fonte declara ("Tipo de programa: Bolsa individual") vale mais que a dedução;
// - toda classificação guarda, em `evidencias`, o trecho que a justifica;
// - sem indício no texto o campo fica vazio: nunca há um valor padrão;
// - um campo definido por uma pessoa (classificacaoManual) ou um edital VALIDADO não é alterado.
//
// Os padrões são comparados com o texto sem acentos e em minúsculas. São expressões específicas de
// propósito: "tecnologia", "educação" ou "direito" sozinhos aparecem em quase todo edital
// ("ciência, tecnologia e inovação", "Ministério da Educação", "instituições de direito público").

const DECLARADO = "declarado pela fonte";
const DEDUZIDO = "classificação automática pelo texto do edital";
export const DEFINIDO_POR_PESSOA = "definido por uma pessoa";

/** "Tipo de programa", em parte das páginas da CAPES, e "Modalidade", na listagem da FAPESP. */
const CATEGORIA_DECLARADA = [
  ["BOLSA", /tipo de programa:?\s+bolsas? individua(?:l|is)/],
  ["PESQUISA", /tipo de programa:?\s+projetos? conjuntos? de pesquisa/],
  ["BOLSA", /\bmodalidades?:\s+(?:bolsas?|bepe)\b/],
  ["PESQUISA", /\bmodalidades?:\s+(?:auxilios? a pesquisa|pipe)\b/], // PIPE: pesquisa em pequenas empresas
];

// Em cada lista vale a primeira regra que se aplica, então as mais específicas vêm antes.
const CATEGORIA_PELO_TITULO = [
  ["OUTRA", /\bconcurso (?:publico|de admissao|para)\b|\bpremio\b|\bnovacao\b|proposta de curso novo|estudos? de ingressantes/],
  ["BOLSA", /\bbolsas?\b|doutorado[ -]sanduiche|professor(?:es)? visitantes?|\bcatedra\b|pe-de-meia/],
  ["FOMENTO", /\beventos? (?:cientificos?|no pais)|\bcursos? de\b|\bformacao (?:profissional|de professores)/],
  ["PESQUISA", /\bpesquisas?\b/],
];
const CATEGORIA_PELA_DESCRICAO = [
  ["BOLSA", /conceder bolsas|concessao de bolsas|selecao de bolsistas?|selecionar candidatos para desenvolver parte de suas pesquisas/],
  ["PESQUISA", /projetos? (?:conjuntos? )?de pesquisa|realizacao de pesquisas|fomentar a pesquisa|redes de pesquisa/],
  [
    "FOMENTO",
    /turmas (?:temporarias )?de mestrado|formacao de estudantes|acoes de intercambio|suporte academico|apresentarem propostas para a implementacao|apoi(?:o financeiro|ar financeiramente)/,
  ],
];
// Último recurso: páginas cuja descrição é só um aviso, mas que anexam o modelo do projeto.
const CATEGORIA_PELOS_DOCUMENTOS = [["PESQUISA", /modelo d[eo] projeto de pesquisa|outorga e aceite (?:de |do )?projeto/]];

const AREAS = [
  ["ARTES", /\bartes (?:visuais|cenicas|plasticas|e cultura)\b|projetos? (?:culturais|cultural|artisticos?)\b|linguagens artisticas|economia criativa|\b(?:audiovisual|cinema|teatro|museus?|musica)\b/],
  ["DIREITO", /ambito do direito|pesquisas? judiciarias?|poder judiciario|(?:estudos|ciencias|pesquisas?) juridic[oa]s/],
  ["EDUCACAO", /\blicenciaturas?\b|educacao (?:basica|especial|infantil|das relacoes)|formacao (?:inicial )?d[eo]s? professores|desigualdades[^.]{0,60}\bna educacao\b/],
  ["EXATAS_ENGENHARIAS", /\bmatematica\b|\bengenharias?\b|ciencias exatas|\b(?:quimica|astronomia)\b|(?:industria|setor) (?:de|do) (?:energia|petroleo)|\bbrafitec\b/], // Brafitec: cooperação Brasil-França em engenharia
  ["HISTORIA", /\bhistoria (?:e cultura|do brasil|da arte|oral)\b|\b(?:ensino|pesquisas?) (?:de|em) historia\b|historiografia|patrimonio historico/],
  ["HUMANAS_SOCIAIS", /ciencias (?:humanas|sociais)|etnico-racia|\bracismo\b|feminicidio|violencias? de genero|direitos humanos|\b(?:antropologia|sociologia|filosofia)\b/],
  ["MEIO_AMBIENTE", /biodiversidade|meio ambiente|(?:eventos|desastres|mudancas?) climatic[oa]s?|recursos hidricos|solucoes sustentaveis|\bclimat-amsud\b/],
  ["MILITAR", /(?<!servico )(?<!obrigacoes )\bmilitar(?:es)?\b|forcas armadas|defesa nacional|(?:ministerio|industria|industrial) d[ae] defesa|exercito brasileiro|marinha do brasil|forca aerea/],
  ["SAUDE", /\bnutri(?:cao|cionistas?)\b|saude (?:publica|mental|coletiva)|(?:ciencias|areas?) d[ae] saude|\b(?:medicina|enfermagem|epidemiologia)\b/],
  ["TECNOLOGIA", /tecnologias? d[ae] informacao|inteligencia artificial|ciencia da computacao|\bsoftwares?\b|ciberseguranca|seguranca cibernetica|\brobotica\b|semicondutores|doutorado (?:academico )?para (?:a )?inovacao/],
];
const TODAS_AS_AREAS = /(?:todas as|diversas|respectivas) areas d[eo] (?:conhecimento|pesquisa)|\bareas?: todas\b/;

/** Sem acentos e em minúsculas, com o mesmo comprimento, para recortar o trecho do texto original. */
function simplificar(texto) {
  return Array.from({ length: texto.length }, (_, i) => {
    const letra = texto[i].normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    if (/\s/.test(letra)) return " ";
    if (/[‐-―]/.test(letra)) return "-";
    return letra.length === 1 ? letra : " ";
  }).join("");
}

const limpo = (texto) => (texto ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

/** Trecho original em torno do que a regra encontrou, cortado em limites de palavra; null se não houver. */
function procurar(texto, padrao, margem = 60) {
  const encontrado = padrao.exec(simplificar(texto));
  if (!encontrado) return null;
  let inicio = Math.max(0, encontrado.index - margem);
  let fim = Math.min(texto.length, encontrado.index + encontrado[0].length + margem);
  while (inicio > 0 && texto[inicio - 1] !== " ") inicio -= 1;
  while (fim < texto.length && texto[fim] !== " ") fim += 1;
  return `${inicio > 0 ? "…" : ""}${texto.slice(inicio, fim).trim()}${fim < texto.length ? "…" : ""}`;
}

/**
 * Classifica um edital pelo título, pela descrição e pelos títulos dos documentos.
 * Retorna { categoria, areas, evidencias }; `evidencias` só tem os campos classificados.
 */
export function classificarEdital({ titulo, descricao, documentos = [], urlOrigem = null }) {
  const textos = { titulo: limpo(titulo), descricao: limpo(descricao) };
  const evidencias = {};
  const evidencia = (trecho, observacao) => ({ situacao: "encontrado", origem: urlOrigem, trecho, observacao });

  let categoria = null;
  const etapas = [
    [CATEGORIA_DECLARADA, [textos.descricao], DECLARADO],
    [CATEGORIA_PELO_TITULO, [textos.titulo], DEDUZIDO],
    [CATEGORIA_PELA_DESCRICAO, [textos.descricao], DEDUZIDO],
    [CATEGORIA_PELOS_DOCUMENTOS, documentos.map((documento) => limpo(documento.titulo)), DEDUZIDO],
  ];
  for (const [regras, candidatos, observacao] of etapas) {
    for (const [valor, padrao] of regras) {
      const trecho = candidatos.map((texto) => procurar(texto, padrao)).find(Boolean);
      if (!trecho) continue;
      categoria = valor;
      evidencias.categoria = evidencia(trecho, observacao);
      break;
    }
    if (categoria) break;
  }

  const nosTextos = (padrao) => procurar(textos.titulo, padrao, 25) ?? procurar(textos.descricao, padrao, 25);
  let encontradas = AREAS.map(([area, padrao]) => [area, nosTextos(padrao)]).filter(([, trecho]) => trecho);
  // "Todas as áreas" só vale quando o texto diz isso e não há um assunto específico.
  if (!encontradas.length) encontradas = [["TODAS", nosTextos(TODAS_AS_AREAS)]].filter(([, trecho]) => trecho);
  if (encontradas.length) {
    evidencias.areas = evidencia([...new Set(encontradas.map(([, trecho]) => trecho))].join(" | "), DEDUZIDO);
  }
  return { categoria, areas: encontradas.map(([area]) => area), evidencias };
}

const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Recalcula a classificação de um edital gravado e, se mudou, grava-a com um evento por campo.
 * Retorna as mudanças: [{ campo, valorAnterior, valorNovo }].
 * `comEventos: false` é para um edital recém-criado, cuja criação já está no histórico;
 * `simular: true` só informa o que mudaria.
 */
export async function atualizarClassificacao(tx, id, { coletaId = null, comEventos = true, simular = false } = {}) {
  const edital = await tx.edital.findUniqueOrThrow({
    where: { id },
    include: { documentos: { where: { removidoEm: null }, orderBy: { id: "asc" } } },
  });
  if (edital.estadoValidacao === "VALIDADO") return [];

  const nova = classificarEdital(edital);
  const evidencias = { ...(edital.evidencias ?? {}) };
  const dados = {};
  const mudancas = [];
  for (const campo of ["categoria", "areas"]) {
    if (edital.classificacaoManual.includes(campo)) continue;
    if (nova.evidencias[campo]) evidencias[campo] = nova.evidencias[campo];
    else delete evidencias[campo];
    if (igual(edital[campo], nova[campo])) continue;
    dados[campo] = nova[campo];
    mudancas.push({ campo, valorAnterior: edital[campo], valorNovo: nova[campo] });
  }
  if (!simular) await gravar(tx, id, { ...dados, evidencias }, mudancas, { coletaId, comEventos });
  return mudancas;
}

/**
 * Grava a categoria e/ou as áreas escolhidas por uma pessoa. As coletas seguintes não alteram
 * esses campos, até que voltem a ser automáticos (voltarAoAutomatico).
 */
export async function definirClassificacao(tx, id, valores) {
  const edital = await tx.edital.findUniqueOrThrow({ where: { id } });
  const campos = Object.keys(valores);
  const manual = { situacao: "encontrado", origem: null, trecho: null, observacao: DEFINIDO_POR_PESSOA };
  const mudancas = campos
    .filter((campo) => !igual(edital[campo], valores[campo]))
    .map((campo) => ({ campo, valorAnterior: edital[campo], valorNovo: valores[campo] }));
  const dados = {
    ...valores,
    classificacaoManual: [...new Set([...edital.classificacaoManual, ...campos])],
    evidencias: { ...(edital.evidencias ?? {}), ...Object.fromEntries(campos.map((campo) => [campo, manual])) },
  };
  await gravar(tx, id, dados, mudancas, { coletaId: null, comEventos: true });
  return mudancas;
}

export async function voltarAoAutomatico(tx, id) {
  await tx.edital.update({ where: { id }, data: { classificacaoManual: [] } });
  return atualizarClassificacao(tx, id);
}

async function gravar(tx, id, dados, mudancas, { coletaId, comEventos }) {
  await tx.edital.update({ where: { id }, data: dados });
  if (!comEventos || !mudancas.length) return;
  await tx.eventoEdital.createMany({
    data: mudancas.map(({ campo, valorAnterior, valorNovo }) => ({
      editalId: id,
      coletaId,
      tipo: "CAMPO_ALTERADO",
      campo,
      valorAnterior: valorAnterior ?? undefined, // ausente: coluna NULL, como nos outros eventos
      valorNovo: valorNovo ?? undefined,
    })),
  });
}
