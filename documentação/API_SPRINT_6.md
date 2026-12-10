# API de consulta

**Registro da Sprint 6 — dezembro de 2026**

Os editais gravados pelo coletor agora podem ser consultados por uma API REST, sem acesso direto ao banco. A API lista editais com filtros combináveis, paginação e ordenação, mostra os detalhes de um edital com seus documentos de origem e o histórico de alterações e informa o estado das fontes, das coletas e da validação. Ela é somente leitura e pública, sem login.

## Executar

Com o banco configurado e as migrations aplicadas (passos 1 a 3 do [README](../README.md)), em `backend/`:

```powershell
npm start            # http://localhost:3000 (porta em PORT)
npm test             # inclui os testes da API (test/api.test.ts)
npm run typecheck    # verificação de tipos do TypeScript
```

`GET /` lista os endpoints, e `GET /health` responde `{"status": "ok"}`.

## Organização

```text
src/server.ts                  inicia o servidor
src/api/app.ts                 aplicação Express: CORS, rotas, 404 e tratamento de erros
src/api/rotas.ts               endpoints → controllers (outros métodos recebem 405)
src/api/controllers/           validam os parâmetros (Zod) e montam a resposta HTTP
src/api/servicos/              consultas com o Prisma e formato do JSON de cada recurso
src/api/validacao.ts           tipos de parâmetro comuns e conversão de falhas em erro 400
src/api/erros.ts               ErroApi e o tratamento centralizado de erros
src/api/formatacao.ts          datas, valores e situação do prazo
```

Decisões:

- **Express 5**, porque encaminha ao tratamento de erros as exceções de funções `async`, sem `try/catch` em cada controller.
- **TypeScript sem etapa de build.** O Node 24 executa arquivos `.ts` diretamente e remove os tipos ([type stripping](https://nodejs.org/api/typescript.html)). Por isso o código usa apenas sintaxe TypeScript que pode ser removida (sem `enum` nem `namespace`), regra conferida por `erasableSyntaxOnly` no [`tsconfig.json`](../backend/tsconfig.json). A verificação de tipos fica no `npm run typecheck`. O importador e os scripts da Sprint 5 continuam em JavaScript.
- **Sem camada de repositório.** O Prisma Client já isola o SQL, e cada consulta é usada por um único serviço. Uma camada de repositório só repetiria as chamadas do Prisma.
- **Zod** para validar a query string, com as mensagens padrão em português (`z.locales.pt()`) e mensagens próprias para os casos mais comuns.

## Convenções

| Item | Regra |
| --- | --- |
| Envelope | Listas: `{ "dados": [...], "paginacao": {...} }`. Um recurso: `{ "dados": {...} }`. Erros: `{ "erro": {...} }` |
| Nomes | camelCase, como no schema Prisma (`dataFimInscricoes`) |
| Datas do edital | `"2027-03-02"` (colunas `DATE`, sem fuso) |
| Instantes | ISO 8601 em UTC (`"2026-12-10T16:39:04.000Z"`) |
| Valores | Texto com duas casas (`"3000000.00"`), para não perder precisão |
| Ausente | `null`. Um campo que não consta na publicação nunca é presumido |
| Vários valores | Separados por vírgula: `categoria=BOLSA,FOMENTO`. Valores do mesmo filtro são combinados com OU; filtros diferentes, com E |
| Maiúsculas | Valores de enum são aceitos em qualquer caixa (`validacao=pendente`) |
| Parâmetro desconhecido | Erro 400, que lista os parâmetros aceitos, para que um nome errado não seja ignorado sem aviso |
| CORS | `Access-Control-Allow-Origin: *`, porque a consulta é pública e só de leitura |

## Endpoints

| Método e caminho | Retorna |
| --- | --- |
| `GET /editais` | Editais com filtros, paginação e ordenação |
| `GET /editais/facetas` | Quantos editais há para cada valor dos filtros (Sprint 7) |
| `GET /editais/:id` | Um edital, com descrição, pendências, evidências, documentos de origem e possíveis duplicatas |
| `GET /editais/:id/historico` | Eventos registrados pelo importador, em ordem cronológica |
| `GET /instituicoes` | Instituições cadastradas (opções do filtro `instituicao`) |
| `GET /fontes` | Fontes, com a última coleta e a contagem de editais por estado de validação |
| `GET /fontes/:id` | Uma fonte e suas últimas coletas (`?coletas=10`, máximo 100) |
| `GET /duplicatas` | Possíveis duplicatas (`?situacao=PENDENTE` por padrão), paginadas |

### `GET /editais`

| Parâmetro | Exemplo | Efeito |
| --- | --- | --- |
| `q` | `inovação`, `nº 08/2026` | Cada palavra precisa aparecer no título, na descrição ou no número. Não diferencia acentos nem maiúsculas. De 2 a 200 caracteres |
| `instituicao` | `CNPq`, `1,capes` | Sigla ou id da instituição |
| `fonte` | `2` | Id da fonte |
| `categoria` | `BOLSA,FOMENTO` | `PESQUISA`, `BOLSA`, `FOMENTO`, `OUTRA` |
| `area` | `HISTORIA,EDUCACAO` | Editais com ao menos uma das áreas (Sprint 10). Valores em [`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md) |
| `situacao` | `ABERTO` | Situação declarada: `ABERTO`, `ENCERRADO`, `SUSPENSO`, `CANCELADO` |
| `prazo` | `aberto,sem_prazo` | Calculado pelo fim das inscrições: `aberto` (hoje ou depois), `encerrado` (antes de hoje) ou `sem_prazo` (fim não identificado) |
| `prazoDe`, `prazoAte` | `2027-01-31` | Fim das inscrições dentro do período (inclusive) |
| `validacao` | `PENDENTE,VALIDADO` | `PENDENTE`, `VALIDADO`, `REQUER_REVISAO`, `INCOMPLETO` |
| `ordenar` | `prazo`, `-publicacao` | `prazo`, `publicacao`, `verificacao`, `titulo`, `cadastro`; `-` inverte. Padrão: `-publicacao`. Editais sem a data ficam no fim nas duas direções |
| `pagina`, `porPagina` | `2`, `50` | Padrão 1 e 20; no máximo 100 por página |

**Prazo e situação são filtros diferentes.** `situacao` é o valor gravado no banco, que o coletor ainda não preenche (está vazio nos editais reais). `prazo` é calculado a cada consulta pela data de fim das inscrições, comparada com a data de hoje em Brasília. O edital fica aberto até o fim do último dia. Cada item da listagem traz o campo `prazo`.

Exemplo: chamadas do CNPq abertas sobre inovação, pelo prazo mais próximo.

```http
GET /editais?q=inovacao&instituicao=cnpq&prazo=aberto&ordenar=prazo&porPagina=2
```

```json
{
  "dados": [
    {
      "id": 101,
      "titulo": "Chamada Pública CNPq/CAPES Nº 30/2026 – Programa de Mestrado e Doutorado Acadêmico para Inovação – MAI/DAI",
      "numero": "30/2026",
      "categoria": "PESQUISA",
      "areas": ["TECNOLOGIA"],
      "situacao": null,
      "prazo": "aberto",
      "dataPublicacao": "2026-08-19",
      "dataInicioInscricoes": "2026-08-19",
      "dataFimInscricoes": "2026-12-11",
      "valorGlobal": "62440000.00",
      "urlOrigem": "https://www.gov.br/cnpq/pt-br/chamadas/todas-as-chamadas/chamadas-2026/chamada-no-30-2026/chamada-publica-cnpq-N-30-2026",
      "estadoValidacao": "REQUER_REVISAO",
      "ultimaVerificacaoEm": "2026-12-10T16:39:04.000Z",
      "instituicao": { "id": 1, "sigla": "CNPq", "nome": "Conselho Nacional de Desenvolvimento Científico e Tecnológico" },
      "fonte": { "id": 1, "nome": "Chamadas abertas" }
    },
    { "id": 97, "titulo": "Chamada CNPq nº 33/2026 - Bolsas de Produtividade do CNPq", "...": "..." }
  ],
  "paginacao": { "pagina": 1, "porPagina": 2, "total": 7, "totalPaginas": 4 }
}
```

### `GET /editais/:id`

Traz os campos da listagem e mais `descricao`, `pendencias` (motivos de revisão da última coleta), `evidencias` (situação, origem e trecho de cada campo), `documentos`, `possiveisDuplicatas`, `criadoEm` e `atualizadoEm`. Documentos que deixaram de aparecer na fonte continuam na lista, por último, com `removidoEm` preenchido. Os nomes das evidências seguem os campos do edital (`dataFimInscricoes`), não os do JSON do coletor.

```http
GET /editais/96
```

```json
{
  "dados": {
    "id": 96,
    "titulo": "CHAMADA CNPq N° 38/2026 - CIÊNCIA, TECNOLOGIA E INOVAÇÃO PARA ENFRENTAMENTO AO FEMINICÍDIO E ÀS VIOLÊNCIAS DE GÊNERO CONTRA AS MULHERES NO BRASIL",
    "numero": "38/2026",
    "prazo": "aberto",
    "dataFimInscricoes": "2027-03-02",
    "valorGlobal": "3000000.00",
    "estadoValidacao": "PENDENTE",
    "instituicao": { "id": 1, "sigla": "CNPq", "nome": "Conselho Nacional de Desenvolvimento Científico e Tecnológico", "siteUrl": "https://www.gov.br/cnpq/pt-br" },
    "fonte": { "id": 1, "nome": "Chamadas abertas", "url": "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas" },
    "descricao": "O Conselho Nacional de Desenvolvimento Científico e Tecnológico (CNPq) torna pública a presente Chamada, …",
    "pendencias": [],
    "evidencias": {
      "dataFimInscricoes": {
        "origem": "https://www.gov.br/cnpq/pt-br/chamadas/todas-as-chamadas/chamadas-2026/chamada-no-38-2026/chamada-publica-cnpq-N-38-2026",
        "trecho": "Inscrições: 26/11/2026 a 02/03/2027",
        "situacao": "encontrado",
        "observacao": "confirmado no PDF (…/Chamada38_2026.pdf#page=3)"
      }
    },
    "documentos": [
      {
        "id": 241,
        "titulo": "Chamada",
        "tipo": "EDITAL",
        "url": "https://www.gov.br/cnpq/pt-br/chamadas/todas-as-chamadas/chamadas-2026/chamada-no-38-2026/Chamada38_2026.pdf",
        "dataPublicacao": null,
        "sha256": "6bbdd705e08ba90ea06a864dbc98ecde355f47224081013074231292fc42f248",
        "removidoEm": null
      },
      { "id": 242, "titulo": "FAQ", "tipo": "OUTRO", "url": "…/FAQ_38_2026.pdf", "dataPublicacao": null, "sha256": null, "removidoEm": null }
    ],
    "possiveisDuplicatas": [],
    "criadoEm": "2026-12-10T16:15:32.777Z",
    "atualizadoEm": "2026-12-10T16:39:05.115Z"
  }
}
```

(Exemplo abreviado: alguns campos da listagem, evidências e documentos foram omitidos.)

### `GET /editais/:id/historico`

```json
{
  "dados": [
    { "id": 36, "coletaId": 2, "tipo": "CRIADO", "campo": null, "valorAnterior": null,
      "valorNovo": { "numero": "38/2026", "titulo": "CHAMADA CNPq N° 38/2026 - …", "urlOrigem": "https://www.gov.br/…" },
      "criadoEm": "2026-12-10T16:15:32.798Z" }
  ]
}
```

Os tipos de evento são os da Sprint 5 (`CRIADO`, `CAMPO_ALTERADO`, `DOCUMENTO_ADICIONADO`, `DOCUMENTO_ALTERADO`, `DOCUMENTO_REMOVIDO`, `DUPLICATA_SINALIZADA`).

### Sprint 7: situação do prazo e facetas

Duas adições para a interface de pesquisa ([`INTERFACE_SPRINT_7.md`](INTERFACE_SPRINT_7.md)). Nada do contrato anterior mudou: os campos e o endpoint são novos, e `prazo` continua igual.

**Na listagem e no detalhe**, cada edital passou a trazer:

| Campo | Valores | Regra |
| --- | --- | --- |
| `situacaoPrazo` | `ABERTO`, `ENCERRA_EM_BREVE`, `ENCERRADO`, `SEM_PRAZO_CONFIRMADO` | Pelo fim das inscrições, comparado com a data de hoje em Brasília, só quando a data é confiável (`verificacaoPrazo` `CONFIRMADO` ou `NAO_REVISADO`). `ENCERRA_EM_BREVE`: faltam de 0 a 7 dias (hoje inclusive); `ABERTO`: mais de 7. Data não confiável ou ausente: `SEM_PRAZO_CONFIRMADO` |
| `verificacaoPrazo` | `CONFIRMADO`, `NAO_REVISADO`, `INCERTO`, `NAO_REENCONTRADO`, `SEM_EVIDENCIA`, `AUSENTE` | Nesta ordem: `AUSENTE`, sem data. `CONFIRMADO`, edital `VALIDADO` por uma pessoa (prevalece sobre a evidência). `INCERTO`, a evidência de `data_fim_inscricoes` é `incerto` (página e PDF divergem, por exemplo). `NAO_REENCONTRADO` (Sprint 8), a última coleta não encontrou o prazo (pendência "campo essencial ausente: data_fim_inscricoes" ou evidência `ausente`) e o banco guarda a data de uma coleta anterior. `SEM_EVIDENCIA` (Sprint 8), há data, mas nenhuma evidência do prazo. `NAO_REVISADO`, data encontrada na publicação, ainda não revisada |
| `verificacaoDesatualizada` (Sprint 9) | `true`, `false` | `true` quando o edital não é encontrado na fonte há mais de 3 dias (`ultimaVerificacaoEm`) ou nunca foi verificado. Não muda `situacaoPrazo`: avisa que o prazo pode ter sido alterado depois da última leitura |
| `diasRestantes` | inteiro ou `null` | Dias até o fim das inscrições (negativo se já passou); `null` quando `situacaoPrazo` é `SEM_PRAZO_CONFIRMADO` |

O limite de 7 dias fica em `DIAS_EM_BREVE`, e a regra, em `verificarPrazo`, ambos em [`formatacao.ts`](../backend/src/api/formatacao.ts). Basta a data encontrada na página oficial, sem exigir a confirmação no PDF: é na página que saem as prorrogações. A validação humana prevalece sobre a evidência da coleta. A diferença para `prazo` é que este considera só a data: na chamada 31/2026, `prazo` é `aberto`, mas `situacaoPrazo` é `SEM_PRAZO_CONFIRMADO`, porque a página informa 15/01/2027 e o PDF, 08/12/2026.

```json
{ "id": 101, "prazo": "aberto", "situacaoPrazo": "ENCERRA_EM_BREVE", "verificacaoPrazo": "NAO_REVISADO", "diasRestantes": 1, "dataFimInscricoes": "2026-12-11", "...": "..." }
```

**`GET /editais/facetas`** aceita os mesmos filtros da listagem (`q`, `instituicao`, `fonte`, `categoria`, `area`, `situacao`, `prazo`, `situacaoPrazo`, `prazoDe`, `prazoAte`, `validacao`), mas não `ordenar` nem a paginação, e responde com os mesmos erros 400. Cada contagem aplica todos os filtros, menos o seu próprio. Assim, com `instituicao=CNPq`, a faceta de instituição continua mostrando quantos editais a CAPES teria, e as de categoria e prazo contam só os do CNPq. `total` aplica todos os filtros e é igual ao `paginacao.total` da listagem. Só entram valores com ao menos um edital; editais sem categoria ou situação não são contados nessas facetas.

```http
GET /editais/facetas?prazo=aberto
```

```json
{
  "dados": {
    "total": 11,
    "instituicao": [{ "valor": "CNPq", "id": 1, "sigla": "CNPq", "nome": "Conselho Nacional de Desenvolvimento Científico e Tecnológico", "total": 11 }],
    "categoria": [{ "valor": "FOMENTO", "total": 1 }],
    "situacao": [],
    "prazo": [{ "valor": "aberto", "total": 11 }, { "valor": "encerrado", "total": 1 }, { "valor": "sem_prazo", "total": 34 }],
    "validacao": [{ "valor": "PENDENTE", "total": 7 }, { "valor": "REQUER_REVISAO", "total": 3 }, { "valor": "VALIDADO", "total": 1 }]
  }
}
```

Desde a Sprint 8, a resposta também traz `situacaoPrazo`, no mesmo formato (por exemplo `[{ "valor": "ABERTO", "total": 9 }, …]`). Desde a Sprint 10, traz também `area`, com uma consulta a mais por área; um edital com várias áreas conta em cada uma.

`valor` é o que deve ir no filtro correspondente (a sigla da instituição, ou o id quando ela não tem sigla). Banco com os dados reais de 10/12/2026. São doze consultas numa transação (o total, quatro agrupamentos e uma contagem por valor de `prazo` e de `situacaoPrazo`), mais uma para os nomes das instituições. Isso basta para algumas centenas de editais.

### Sprint 8: filtro por situação do prazo e ordenação `prazoProximo`

Adições, sem mudar o contrato anterior ([`PRAZO_PENDENCIAS_SPRINT_8.md`](PRAZO_PENDENCIAS_SPRINT_8.md)):

| Parâmetro | Exemplo | Efeito |
| --- | --- | --- |
| `situacaoPrazo` | `ENCERRA_EM_BREVE,ABERTO` | Os mesmos valores do campo `situacaoPrazo`, sem diferenciar maiúsculas. Data incerta, não reencontrada ou sem evidência só entra em `SEM_PRAZO_CONFIRMADO`. Aceito também em `/editais/facetas` |
| `ordenar=prazoProximo` | — | Primeiro os prazos confiáveis que ainda não passaram (o mais próximo antes), depois os sem prazo confirmado (os publicados mais recentemente antes), por último os encerrados (o que fechou mais recentemente antes). Não tem a forma `-prazoProximo` |

`prazo` e `ordenar=prazo` continuam como antes: consideram só a data. Na consulta, a regra de confiança é escrita por extenso nos dois sentidos (`PRAZO_CONFIAVEL` e `SEM_PRAZO_CONFIAVEL`, em [`servicos/editais.ts`](../backend/src/api/servicos/editais.ts)). Sem a evidência (JSON nulo ou sem a chave do prazo), uma comparação no SQL dá `NULL`, e um `NOT` simples faria esses editais sumirem do filtro e das contagens sem aviso. O teste [`test/prazo.test.ts`](../backend/test/prazo.test.ts) confere que as quatro situações somam o total.

### `GET /fontes`, `GET /fontes/:id` e `GET /duplicatas`

Servem para acompanhar o MVP sem abrir o banco: quando cada fonte foi verificada, como terminou a última coleta e quantos editais aguardam revisão.

```json
{
  "dados": [
    {
      "id": 1,
      "nome": "Chamadas abertas",
      "url": "https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas",
      "tipoAcesso": "HTML",
      "ativa": true,
      "ultimaVerificacaoEm": "2026-12-10T16:39:04.000Z",
      "instituicao": { "id": 1, "sigla": "CNPq", "nome": "Conselho Nacional de Desenvolvimento Científico e Tecnológico" },
      "editais": { "total": 12, "porValidacao": { "REQUER_REVISAO": 3, "PENDENTE": 8, "VALIDADO": 1 } },
      "ultimaColeta": {
        "id": 90, "situacao": "SUCESSO", "situacaoImportacao": "CONCLUIDA", "iniciadaEm": "2026-12-10T16:38:39.000Z", "concluidaEm": "2026-12-10T16:39:04.000Z",
        "arquivo": "cnpq-20261210T133839.json", "comDetalhes": true,
        "total": 11, "novos": 0, "alterados": 0, "inalterados": 11, "duplicatasSinalizadas": 0, "erros": [], "avisos": []
      }
    }
  ]
}
```

`GET /duplicatas` devolve cada par com os critérios (`["numero"]`) e um resumo dos dois editais (`edital` é o registro mais novo; `candidato`, o que já existia).

## Erros

| Status | `codigo` | Quando |
| --- | --- | --- |
| 400 | `PARAMETRO_INVALIDO` | Parâmetro com valor inválido, repetido ou desconhecido; `detalhes` traz um item por problema |
| 400 | `REQUISICAO_INVALIDA` | Caminho que não pôde ser decodificado (`/editais/%E0`) |
| 404 | `EDITAL_NAO_ENCONTRADO`, `FONTE_NAO_ENCONTRADO` | Id válido que não existe |
| 404 | `ROTA_NAO_ENCONTRADA` | Caminho inexistente |
| 405 | `METODO_NAO_PERMITIDO` | Método diferente de GET; o cabeçalho `Allow` informa os aceitos |
| 500 | `ERRO_INTERNO` | Falha inesperada (por exemplo, banco fora do ar). O erro vai para o log; a resposta não expõe detalhes |

Todos os problemas de uma requisição são informados de uma vez:

```http
GET /editais?categoria=bolsas&prazo=hoje&porPagina=500&instituicão=cnpq
```

```json
{
  "erro": {
    "codigo": "PARAMETRO_INVALIDO",
    "mensagem": "Um ou mais parâmetros são inválidos.",
    "detalhes": [
      { "parametro": "categoria", "mensagem": "valor inválido; aceitos: PESQUISA, BOLSA, FOMENTO, OUTRA", "valor": "BOLSAS" },
      { "parametro": "prazo", "mensagem": "valor inválido; aceitos: aberto, encerrado, sem_prazo", "valor": "hoje" },
      { "parametro": "porPagina", "mensagem": "deve ser no máximo 100", "valor": 500 },
      { "parametro": "instituicão", "mensagem": "parâmetro desconhecido; aceitos: q, instituicao, fonte, categoria, situacao, prazo, prazoDe, prazoAte, validacao, ordenar, pagina, porPagina" }
    ]
  }
}
```

Outras mensagens: `prazoDe=01/03/2027` → "deve ser uma data no formato AAAA-MM-DD"; `prazoDe` depois de `prazoAte` → "deve ser anterior ou igual a prazoAte"; `q=a` → "informe ao menos 2 caracteres"; `q=x&q=y` → "informe o parâmetro uma só vez; para vários valores, separe-os por vírgula"; `/editais/abc` → `id` "deve ser um número inteiro positivo".

## Busca por palavra-chave

A busca normaliza o texto como a deduplicação da Sprint 5 (`normalizarTitulo`): sem acentos, em minúsculas e sem pontuação. Assim, `inovação`, `INOVACAO` e `Inovacao` dão o mesmo resultado. Nos testes com os dados reais, a primeira versão comparava a descrição com acentos e encontrava 12 editais para "inovação", mas só 4 para "inovacao". Por isso a migration [`descricao_normalizada`](../backend/prisma/migrations/20261210220000_descricao_normalizada/migration.sql) acrescenta a coluna `editais.descricao_normalizada`:

- O importador e o seed a calculam com `normalizarTitulo`. Por ser uma chave de busca, e não um dado do edital, ela é recalculada sem gerar evento no histórico.
- A migration preenche os registros existentes com uma aproximação em SQL (`translate` dos acentos). A coleta seguinte de cada edital grava o valor exato.

Outros cuidados:

- **Números.** `8/2026` não encontra `38/2026`: uma palavra com a forma `N/AAAA` só casa com o número completo. `nº 08/2026` é tratado como `8/2026` (o "nº" é ignorado e os zeros à esquerda, removidos).
- **Palavras de uma letra** são ignoradas.
- A comparação é por trecho (`LIKE`), suficiente para algumas centenas de editais. Com muito mais registros, convém usar a busca textual do PostgreSQL (`tsvector`) com um índice.

## Teste com os dados reais

Banco local com as coletas do CNPq e da CAPES de 10/12/2026 e os dados de teste do seed (46 editais):

| Requisição | Total | Observação |
| --- | --- | --- |
| `/editais` | 46 | 12 CNPq, 33 CAPES, 1 FAPERJ (seed) |
| `?prazo=aberto` / `encerrado` / `sem_prazo` | 11 / 1 / 34 | Somam 46. Os 33 da CAPES estão sem prazo (limitação da Sprint 5) |
| `?instituicao=capes&prazo=sem_prazo` | 33 | — |
| `?validacao=REQUER_REVISAO` | 34 | — |
| `?q=inovacao` e `?q=inovação` | 12 e 12 | Antes da coluna normalizada: 4 e 12 |
| `?q=inovacao&instituicao=cnpq&prazo=aberto` | 7 | Três filtros combinados |
| `?prazo=aberto&prazoAte=2027-01-31` | 4 | — |
| `?q=8/2026` | 1 | Não traz o 38/2026 |
| `/duplicatas` | 3 | Os três pares da CAPES descritos na Sprint 5 |

Depois da migration, uma nova coleta do CNPq foi importada sem nenhum edital alterado: recalcular a descrição normalizada não gera eventos.

## Verificação

- `npm test`: os testes da API ([`test/api.test.ts`](../backend/test/api.test.ts)) iniciam a aplicação em uma porta livre e fazem chamadas HTTP. Os editais de teste são criados em uma instituição própria (domínio `.invalid`), apagada antes e depois, e as consultas filtram por ela, para que os dados reais não alterem os resultados. Os testes cobrem listagem e paginação sem repetição, ordenação com datas ausentes, busca sem acentos e por número, filtros combinados, detalhe com documentos removidos, duplicatas e histórico, contagem por fonte, erros 400 com detalhes, 404 e 405. O teste do importador confere a descrição normalizada.
- `npm run typecheck`: sem erros.
- Sprint 8: [`test/prazo.test.ts`](../backend/test/prazo.test.ts) cobre cada caso da regra (casos A, B e C da Sprint 8), o filtro `situacaoPrazo` com a mesma regra dos campos, a faceta somando o total e a ordenação `prazoProximo` com a paginação atravessando os grupos.
- Sprint 7: os testes da API também cobrem `situacaoPrazo`/`verificacaoPrazo` (data confirmada, não revisada, incerta e ausente), o limite de 7 dias e as facetas (contagem sem o próprio filtro, com busca e com parâmetros inválidos).

## Limitações e pontos em aberto

- **A API é somente leitura.** Revisar um edital (marcar `VALIDADO`) e resolver uma duplicata continuam sendo feitos no banco, pelo Prisma Studio. Endpoints de escrita precisam de algum controle de acesso, e login ficou fora do foco desta sprint.
- **Mesclar uma duplicata confirmada** continua manual. A API agora mostra os pares (`/duplicatas` e `possiveisDuplicatas` no detalhe), mas mesclar exige mover documentos e eventos e remover um dos registros. Esse trabalho depende da escrita com controle de acesso.
- **Editais que saem da listagem** (encerrados) continuam sem evento; o importador não mudou nesta sprint. O filtro `prazo=encerrado` usa a data de fim das inscrições e não cobre os editais sem prazo, como os da CAPES.
- **Só o PDF principal tem hash.** Uma retificação substituída na mesma URL continua sem ser detectada.
- **`situacao`** existe no modelo e nos filtros, mas o coletor ainda não a preenche. Nos dados reais, o filtro só encontra registros do seed. A categoria é classificada desde a Sprint 10 ([`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md)).
- **Sem cache nem limite de requisições.** Para o MVP local, não são necessários; antes de publicar a API, convém ao menos limitar as requisições por IP.
