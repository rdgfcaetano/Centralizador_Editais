// Grava no banco o resultado de uma coleta (o JSON produzido por coletor/main.py).
//
// Regras para não perder informação (detalhes em documentação/PERSISTENCIA_SPRINT_5.md):
// - cada edital é gravado em uma transação própria, com seus documentos e eventos;
// - toda alteração de campo ou documento gera um evento com o valor anterior e o novo;
// - um campo ausente na coleta nunca apaga o valor gravado, e documentos que somem da página
//   são marcados como removidos, não excluídos;
// - um edital VALIDADO por uma pessoa volta para REQUER_REVISAO se um dado relevante mudar;
// - possíveis duplicatas são gravadas como editais novos, sinalizados para revisão;
// - reimportar um JSON cuja importação não foi concluída (falhas ou interrupção) retoma a mesma
//   coleta e reprocessa todos os editais: gravar o mesmo edital de novo não altera nada;
// - a categoria e as áreas são classificadas pelo texto gravado, sem alterar o que uma pessoa definiu.
import { atualizarClassificacao } from "./classificacao.js";
import { classificar, numeroPorCoincidencia } from "./deduplicacao.js";
import { normalizarNumero, normalizarTitulo, normalizarUrl } from "./normalizacao.js";

// Campos do edital comparados a cada coleta, na ordem em que os eventos são registrados.
const CAMPOS = [
  "titulo",
  "numero",
  "descricao",
  "dataPublicacao",
  "dataInicioInscricoes",
  "dataFimInscricoes",
  "valorGlobal",
  "urlOrigem",
];
// Alterações nesses campos ou nos documentos invalidam uma validação humana.
const CAMPOS_RELEVANTES = new Set(CAMPOS.filter((campo) => campo !== "descricao"));
const CAMPOS_DO_JSON = {
  titulo: "titulo",
  numero: "numero",
  descricao: "descricao",
  dataPublicacao: "data_publicacao",
  dataInicioInscricoes: "data_inicio_inscricoes",
  dataFimInscricoes: "data_fim_inscricoes",
  valorGlobal: "valor_global",
};
const EVIDENCIAS = [...Object.values(CAMPOS_DO_JSON), "instituicao"];
const DATAS = new Set(["dataPublicacao", "dataInicioInscricoes", "dataFimInscricoes"]);
const SITUACOES_COLETA = { sucesso: "SUCESSO", parcial: "PARCIAL", falha: "FALHA" };

/**
 * Importa uma coleta. `dados` é o conteúdo do JSON do coletor.
 * Retorna { coletaId, jaImportada, retomada, novos, alterados, inalterados, duplicatasSinalizadas, falhas },
 * com as contagens desta execução. Só uma importação CONCLUIDA responde jaImportada; uma com
 * falhas ou interrompida é retomada (retomada: true).
 */
export async function importarColeta(prisma, dados, { arquivo = null } = {}) {
  const fonte = await obterFonte(prisma, dados.cadastro);
  const iniciadaEm = new Date(dados.iniciada_em);
  const anterior = await prisma.coleta.findUnique({
    where: { fonteId_iniciadaEm: { fonteId: fonte.id, iniciadaEm } },
  });
  if (anterior?.situacaoImportacao === "CONCLUIDA") return { coletaId: anterior.id, jaImportada: true };

  const comDetalhes = dados.opcoes?.detalhes ?? true;
  const verificadoEm = new Date(dados.concluida_em);
  // Uma importação retomada mantém as contagens: os editais gravados antes já foram contados e
  // agora voltam como inalterados, e só os que faltavam somam a novos e alterados.
  const coleta = anterior
    ? await prisma.coleta.update({ where: { id: anterior.id }, data: { situacaoImportacao: "EM_ANDAMENTO" } })
    : await prisma.coleta.create({
        data: {
          fonteId: fonte.id,
          situacao: SITUACOES_COLETA[dados.situacao],
          situacaoImportacao: "EM_ANDAMENTO",
          iniciadaEm,
          concluidaEm: verificadoEm,
          arquivo,
          comDetalhes,
          total: dados.editais.length,
          erros: dados.erros ?? [],
          avisos: dados.avisos ?? [],
        },
      });

  const contexto = {
    fonteId: fonte.id,
    coletaId: coleta.id,
    comDetalhes,
    verificadoEm,
    existentes: await carregarExistentes(prisma, fonte.instituicaoId),
    vistos: new Set(),
  };
  const resumo = { novos: 0, alterados: 0, inalterados: 0, duplicatasSinalizadas: 0, falhas: [] };
  for (const edital of dados.editais) {
    try {
      const { resultado, duplicatas } = await prisma.$transaction(
        async (tx) => {
          const importado = await importarEdital(tx, converter(edital), contexto);
          await contarNaColeta(tx, coleta.id, importado);
          return importado;
        },
        { timeout: 30_000 }, // bancos remotos (Neon) podem demorar a acordar
      );
      resumo[resultado] += 1;
      resumo.duplicatasSinalizadas += duplicatas;
    } catch (erro) {
      resumo.falhas.push(`${edital.url_origem}: ${descreverErro(erro)}`);
    }
  }

  // Novos e alterados já foram somados edital a edital; inalterados é o que sobra.
  const { novos, alterados } = await prisma.coleta.findUniqueOrThrow({ where: { id: coleta.id } });
  await prisma.coleta.update({
    where: { id: coleta.id },
    data: {
      situacaoImportacao: resumo.falhas.length ? "COM_FALHAS" : "CONCLUIDA",
      importadaEm: new Date(),
      inalterados: dados.editais.length - novos - alterados - resumo.falhas.length,
      // Erros da coleta e as falhas desta execução; as de uma execução anterior saem.
      erros: [...(dados.erros ?? []), ...resumo.falhas.map((falha) => `importação: ${falha}`)],
    },
  });
  // Uma coleta que falhou fica registrada em "coletas", mas não conta como verificação da fonte.
  if (coleta.situacao !== "FALHA") {
    await prisma.fonte.update({ where: { id: fonte.id }, data: { ultimaVerificacaoEm: verificadoEm } });
  }
  return { coletaId: coleta.id, jaImportada: false, retomada: Boolean(anterior), ...resumo };
}

/** Mensagem em uma linha. O Prisma usa várias e, sem conexão com o banco, só informa o código. */
export function descreverErro(erro) {
  const mensagem = erro.message.split(/\s*\n\s*/).filter(Boolean).join(" ");
  return erro.code ? `${mensagem} [${erro.code}]` : mensagem;
}

/**
 * Soma o edital às contagens da coleta na mesma transação em que ele é gravado: se a importação
 * for interrompida, as contagens correspondem ao que de fato ficou no banco.
 */
function contarNaColeta(tx, coletaId, { resultado, duplicatas }) {
  if (resultado === "inalterados") return null;
  return tx.coleta.update({
    where: { id: coletaId },
    data: { [resultado]: { increment: 1 }, duplicatasSinalizadas: { increment: duplicatas } },
  });
}

/** Fonte cadastrada com a URL informada pelo coletor; cria a fonte e a instituição se faltarem. */
async function obterFonte(prisma, cadastro) {
  const fonte = await prisma.fonte.findUnique({ where: { url: cadastro.url } });
  if (fonte) return fonte;

  const instituicao =
    (await prisma.instituicao.findFirst({
      where: { OR: [{ sigla: cadastro.sigla }, { nome: cadastro.instituicao }] },
    })) ??
    (await prisma.instituicao.create({
      data: { nome: cadastro.instituicao, sigla: cadastro.sigla, siteUrl: cadastro.site_url },
    }));
  return prisma.fonte.create({ data: { instituicaoId: instituicao.id, nome: cadastro.nome, url: cadastro.url } });
}

/** Chaves de comparação dos editais de todas as fontes da instituição. */
async function carregarExistentes(prisma, instituicaoId) {
  const editais = await prisma.edital.findMany({
    where: { fonte: { instituicaoId } },
    select: {
      id: true,
      fonteId: true,
      urlOrigemNormalizada: true,
      tituloNormalizado: true,
      numero: true,
      documentos: { select: { sha256: true }, where: { sha256: { not: null } } },
    },
  });
  return editais.map(({ documentos, ...edital }) => ({ ...edital, hashes: documentos.map((d) => d.sha256) }));
}

/** Converte um edital do JSON do coletor nos campos do banco. */
export function converter(edital) {
  const valor = (campo) => edital[campo]?.valor ?? null;
  const registro = {
    urlOrigem: edital.url_origem,
    estadoValidacao: edital.estado_validacao,
    pendencias: edital.pendencias ?? [],
    evidencias: Object.fromEntries(
      EVIDENCIAS.filter((campo) => edital[campo]).map((campo) => {
        const { valor: _valor, ...evidencia } = edital[campo];
        return [campo, evidencia];
      }),
    ),
  };
  for (const [campo, campoJson] of Object.entries(CAMPOS_DO_JSON)) {
    const bruto = valor(campoJson);
    registro[campo] = bruto == null ? null : DATAS.has(campo) ? new Date(bruto) : String(bruto);
  }
  registro.numero = normalizarNumero(registro.numero);

  // O banco não aceita fim antes do início; o coletor já sinalizou a inconsistência para revisão.
  // As duas datas precisam existir: em JavaScript `null < data` é verdadeiro.
  if (
    registro.dataInicioInscricoes &&
    registro.dataFimInscricoes &&
    registro.dataFimInscricoes < registro.dataInicioInscricoes
  ) {
    registro.dataInicioInscricoes = null;
  }

  const hashDoPdf = edital.pdf_lido ? { [edital.pdf_lido.url]: edital.pdf_lido.sha256 } : {};
  registro.documentos = (edital.documentos ?? []).map((documento) => ({
    url: documento.url,
    urlNormalizada: normalizarUrl(documento.url),
    titulo: documento.titulo ?? null,
    tipo: documento.tipo ?? null,
    dataPublicacao: documento.data_publicacao ? new Date(documento.data_publicacao) : null,
    sha256: hashDoPdf[documento.url] ?? null,
  }));
  return registro;
}

async function importarEdital(tx, registro, contexto) {
  if (!registro.titulo) throw new Error("edital sem título");
  const chaves = {
    fonteId: contexto.fonteId,
    urlOrigemNormalizada: normalizarUrl(registro.urlOrigem),
    tituloNormalizado: normalizarTitulo(registro.titulo),
    numero: registro.numero,
    hashes: registro.documentos.map((d) => d.sha256).filter(Boolean),
  };
  if (!chaves.urlOrigemNormalizada) throw new Error(`URL de origem inválida: ${registro.urlOrigem}`);

  const { existente, suspeitas } = classificar(chaves, contexto.existentes, contexto.vistos);
  if (existente) {
    contexto.vistos.add(existente.id);
    const resultado = await atualizarEdital(tx, existente.id, registro, chaves, contexto);
    Object.assign(existente, chaves, { id: existente.id, hashes: [...existente.hashes, ...chaves.hashes] });
    return { resultado, duplicatas: 0 };
  }

  const id = await criarEdital(tx, registro, chaves, suspeitas, contexto);
  contexto.existentes.push({ id, ...chaves });
  contexto.vistos.add(id);
  return { resultado: "novos", duplicatas: suspeitas.length };
}

async function criarEdital(tx, registro, chaves, suspeitas, contexto) {
  const { documentos, ...campos } = registro;
  const pendencias = [...campos.pendencias, ...suspeitas.map(descreverSuspeita)];
  const edital = await tx.edital.create({
    data: {
      ...campos,
      pendencias,
      estadoValidacao: suspeitas.length ? "REQUER_REVISAO" : campos.estadoValidacao,
      fonteId: contexto.fonteId,
      urlOrigemNormalizada: chaves.urlOrigemNormalizada,
      tituloNormalizado: chaves.tituloNormalizado,
      descricaoNormalizada: campos.descricao ? normalizarTitulo(campos.descricao) : null,
      ultimaVerificacaoEm: contexto.verificadoEm,
      documentos: { create: documentos },
    },
  });

  const eventos = [
    { tipo: "CRIADO", valorNovo: { titulo: edital.titulo, urlOrigem: edital.urlOrigem, numero: edital.numero } },
    ...suspeitas.map(({ edital: candidato, criterios }) => ({
      tipo: "DUPLICATA_SINALIZADA",
      valorNovo: { candidatoId: candidato.id, criterios },
    })),
  ];
  await registrarEventos(tx, edital.id, eventos, contexto);
  if (suspeitas.length) {
    await tx.possivelDuplicata.createMany({
      data: suspeitas.map(({ edital: candidato, criterios }) => ({
        editalId: edital.id,
        candidatoId: candidato.id,
        criterios,
      })),
      skipDuplicates: true,
    });
  }
  await atualizarClassificacao(tx, edital.id, { comEventos: false });
  return edital.id;
}

/** Atualiza um edital existente; retorna "alterados" ou "inalterados". */
async function atualizarEdital(tx, id, registro, chaves, contexto) {
  const atual = await tx.edital.findUniqueOrThrow({ where: { id }, include: { documentos: true } });

  // Sem detalhes, o coletor só leu a listagem: a ausência dos demais dados não significa nada.
  if (!contexto.comDetalhes) {
    await tx.edital.update({ where: { id }, data: { ultimaVerificacaoEm: contexto.verificadoEm } });
    return "inalterados";
  }

  const dados = {};
  const eventos = [];
  for (const campo of CAMPOS) {
    const novo = registro[campo];
    if (novo == null || iguais(atual[campo], novo)) continue; // ausente nunca apaga o valor gravado
    dados[campo] = novo;
    eventos.push({ tipo: "CAMPO_ALTERADO", campo, valorAnterior: serializar(atual[campo]), valorNovo: serializar(novo) });
  }
  if (dados.titulo) dados.tituloNormalizado = chaves.tituloNormalizado;
  if (dados.urlOrigem) dados.urlOrigemNormalizada = chaves.urlOrigemNormalizada;
  // Chave de busca, não um dado do edital: é recalculada sem gerar evento (a migration que criou a
  // coluna preencheu os registros antigos com uma aproximação).
  const descricao = dados.descricao ?? atual.descricao;
  const descricaoNormalizada = descricao ? normalizarTitulo(descricao) : null;
  if (descricaoNormalizada !== atual.descricaoNormalizada) dados.descricaoNormalizada = descricaoNormalizada;

  const inicio = dados.dataInicioInscricoes ?? atual.dataInicioInscricoes;
  const fim = dados.dataFimInscricoes ?? atual.dataFimInscricoes;
  if (inicio && fim && fim < inicio) {
    // Uma prorrogação que antecipa o fim ou um início novo posterior ao fim gravado: o início
    // deixa de ser confiável e fica para a revisão, com o valor anterior no histórico.
    dados.dataInicioInscricoes = null;
    eventos.push({
      tipo: "CAMPO_ALTERADO",
      campo: "dataInicioInscricoes",
      valorAnterior: serializar(atual.dataInicioInscricoes),
      valorNovo: null,
    });
  }

  eventos.push(...(await sincronizarDocumentos(tx, atual, registro.documentos, contexto)));

  const pendencias = [...registro.pendencias];
  const relevante = eventos.some((e) => e.tipo !== "CAMPO_ALTERADO" || CAMPOS_RELEVANTES.has(e.campo));
  let estado = registro.estadoValidacao;
  if (atual.estadoValidacao === "VALIDADO") {
    estado = relevante ? "REQUER_REVISAO" : "VALIDADO";
    if (relevante) pendencias.push("dados alterados na fonte depois da validação; conferir o histórico");
  }
  const duplicatas = await suspeitasPendentes(tx, id, chaves.tituloNormalizado);
  if (duplicatas.length) {
    estado = "REQUER_REVISAO";
    pendencias.push(...duplicatas.map((d) => descreverSuspeita({ edital: { id: d.candidatoId }, criterios: d.criterios })));
  }
  if (estado !== atual.estadoValidacao) {
    eventos.push({
      tipo: "CAMPO_ALTERADO",
      campo: "estadoValidacao",
      valorAnterior: atual.estadoValidacao,
      valorNovo: estado,
    });
  }

  await tx.edital.update({
    where: { id },
    data: {
      ...dados,
      estadoValidacao: estado,
      pendencias,
      evidencias: combinarEvidencias(atual.evidencias, registro.evidencias),
      ultimaVerificacaoEm: contexto.verificadoEm,
    },
  });
  await registrarEventos(tx, id, eventos, contexto);
  // Fica no histórico, mas não conta como alteração: a fonte pode não ter mudado, só as regras.
  await atualizarClassificacao(tx, id, { coletaId: contexto.coletaId });
  return eventos.length ? "alterados" : "inalterados";
}

/**
 * Suspeitas de duplicata ainda sem decisão. As sinalizadas só pelo número, antes da regra que
 * compara os títulos, são descartadas quando os títulos não têm relação.
 */
async function suspeitasPendentes(tx, editalId, tituloNormalizado) {
  const pendentes = await tx.possivelDuplicata.findMany({
    where: { editalId, situacao: "PENDENTE" },
    include: { candidato: { select: { tituloNormalizado: true } } },
  });
  const coincidencia = (d) => numeroPorCoincidencia(d.criterios, tituloNormalizado, d.candidato.tituloNormalizado);
  const descartadas = pendentes.filter(coincidencia);
  if (descartadas.length) {
    await tx.possivelDuplicata.updateMany({
      where: { id: { in: descartadas.map((d) => d.id) } },
      data: { situacao: "DESCARTADA", resolvidoEm: new Date() },
    });
  }
  return pendentes.filter((d) => !coincidencia(d));
}

/** Acrescenta, atualiza e marca como removidos os documentos; retorna os eventos. */
async function sincronizarDocumentos(tx, atual, documentos, contexto) {
  const eventos = [];
  const porUrl = new Map(atual.documentos.map((d) => [d.urlNormalizada ?? normalizarUrl(d.url), d]));
  const encontrados = new Set();

  for (const documento of documentos) {
    const gravado = porUrl.get(documento.urlNormalizada);
    encontrados.add(documento.urlNormalizada);
    if (!gravado) {
      await tx.documento.create({ data: { ...documento, editalId: atual.id } });
      eventos.push({
        tipo: "DOCUMENTO_ADICIONADO",
        campo: documento.url,
        valorNovo: { titulo: documento.titulo, tipo: documento.tipo },
      });
      continue;
    }

    const anterior = {};
    const novo = {};
    for (const campo of ["titulo", "tipo", "dataPublicacao", "sha256"]) {
      if (documento[campo] == null || iguais(gravado[campo], documento[campo])) continue;
      if (gravado[campo] != null) anterior[campo] = serializar(gravado[campo]);
      novo[campo] = serializar(documento[campo]);
    }
    const reapareceu = gravado.removidoEm != null;
    if (!Object.keys(novo).length && !reapareceu && gravado.urlNormalizada) continue;

    await tx.documento.update({
      where: { id: gravado.id },
      data: {
        ...Object.fromEntries(Object.keys(novo).map((campo) => [campo, documento[campo]])),
        urlNormalizada: documento.urlNormalizada,
        removidoEm: null,
      },
    });
    if (reapareceu) {
      eventos.push({ tipo: "DOCUMENTO_ADICIONADO", campo: gravado.url, valorAnterior: { removidoEm: gravado.removidoEm } });
    }
    // Preencher um dado antes ausente não é alteração; mudar um dado existente (inclusive o
    // hash, quando a fonte troca o arquivo na mesma URL) é.
    if (Object.keys(anterior).length) {
      eventos.push({ tipo: "DOCUMENTO_ALTERADO", campo: gravado.url, valorAnterior: anterior, valorNovo: novo });
    }
  }

  // Uma lista vazia indica que a página não foi lida, não que os documentos sumiram.
  if (documentos.length) {
    for (const gravado of atual.documentos) {
      const url = gravado.urlNormalizada ?? normalizarUrl(gravado.url);
      if (encontrados.has(url) || gravado.removidoEm) continue;
      await tx.documento.update({ where: { id: gravado.id }, data: { removidoEm: contexto.verificadoEm } });
      eventos.push({ tipo: "DOCUMENTO_REMOVIDO", campo: gravado.url, valorAnterior: { titulo: gravado.titulo, tipo: gravado.tipo } });
    }
  }
  return eventos;
}

function registrarEventos(tx, editalId, eventos, contexto) {
  if (!eventos.length) return null;
  return tx.eventoEdital.createMany({
    data: eventos.map((evento) => ({ ...evento, editalId, coletaId: contexto.coletaId })),
  });
}

function descreverSuspeita({ edital, criterios }) {
  return `possível duplicata do edital #${edital.id} (${criterios.join(", ")}); não mesclado automaticamente`;
}

function combinarEvidencias(anteriores, novas) {
  // Mantém a evidência de um campo cujo valor gravado foi preservado por estar ausente na coleta.
  const combinadas = { ...(anteriores ?? {}) };
  for (const [campo, evidencia] of Object.entries(novas)) {
    if (evidencia.situacao !== "ausente" || !combinadas[campo]) combinadas[campo] = evidencia;
  }
  return combinadas;
}

function serializar(valor) {
  if (valor instanceof Date) return valor.toISOString().slice(0, 10);
  if (valor != null && typeof valor === "object" && "toFixed" in valor) return valor.toFixed(2); // Decimal
  return valor ?? null;
}

function iguais(gravado, novo) {
  if (gravado == null) return novo == null;
  if (gravado instanceof Date || novo instanceof Date) return serializar(gravado) === serializar(novo);
  if (typeof gravado === "object" && "toFixed" in gravado) return gravado.toFixed(2) === Number(novo).toFixed(2);
  return gravado === novo;
}
