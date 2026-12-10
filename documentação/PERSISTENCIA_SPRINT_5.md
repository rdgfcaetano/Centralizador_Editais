# Persistência, deduplicação e histórico

**Registro da Sprint 5 — dezembro de 2026**

O coletor agora grava os editais no PostgreSQL. Uma nova execução reconhece os editais já gravados, registra o que mudou sem sobrescrever a versão anterior e sinaliza para revisão os casos em que não há certeza de que dois registros sejam o mesmo edital. A CAPES entrou como segunda fonte.

## Fluxo

```text
coletor/main.py                                   backend/ (Prisma)
coleta → extração → validação → JSON  ──────────▶  scripts/importar-coleta.js
          (por fonte, em fontes/)     coletor/saida/  → src/persistencia/importar.js → PostgreSQL
```

`python coletor/main.py` coleta todas as fontes (ou as indicadas em `--fonte`), grava o JSON de cada uma e chama o importador do backend. Com `--sem-banco`, só o JSON é gravado; ele pode ser importado depois com `npm run coleta:importar -- <arquivo.json>`. Coletas que falharam por completo não eram importadas; desde a Sprint 9, entram em `coletas` com a situação `FALHA` e os erros, sem alterar editais (ver [`AUTOMACAO_SPRINT_9.md`](AUTOMACAO_SPRINT_9.md)).

O importador é escrito em Node.js e usa o Prisma, em vez de o coletor Python acessar o banco diretamente. Assim o schema, as restrições e as consultas ficam em um só lugar, e o JSON continua sendo o contrato entre as duas partes, como já era para inspeção.

## Mudanças no modelo de dados

Migration [`persistencia_historico`](../backend/prisma/migrations/20261210200000_persistencia_historico/migration.sql):

```mermaid
erDiagram
    FONTE ||--o{ COLETA : "é verificada em"
    EDITAL ||--o{ EVENTO_EDITAL : "tem histórico"
    COLETA |o--o{ EVENTO_EDITAL : "registrou"
    EDITAL ||--o{ POSSIVEL_DUPLICATA : "sinalizado"
    EDITAL ||--o{ POSSIVEL_DUPLICATA : "candidato"

    EDITAL {
        text numero "8/2026, sem zeros à esquerda"
        decimal valor_global
        text_array pendencias "motivos de revisão da última coleta"
        jsonb evidencias "situação, origem e trecho de cada campo"
        text url_origem_normalizada "única por fonte"
        text titulo_normalizado
    }
    DOCUMENTO {
        text url_normalizada
        text sha256 "quando o coletor baixou o arquivo"
        timestamp removido_em "deixou de aparecer na fonte"
    }
    COLETA {
        enum situacao "SUCESSO | PARCIAL | FALHA"
        enum situacao_importacao "EM_ANDAMENTO | CONCLUIDA | COM_FALHAS"
        timestamp iniciada_em "única por fonte"
        bool com_detalhes
        int novos_alterados_inalterados
        text_array erros_avisos
    }
    EVENTO_EDITAL {
        enum tipo
        text campo "campo ou URL do documento"
        jsonb valor_anterior
        jsonb valor_novo
    }
    POSSIVEL_DUPLICATA {
        int edital_id FK "o registro mais novo"
        int candidato_id FK "o registro existente"
        text_array criterios
        enum situacao "PENDENTE | CONFIRMADA | DESCARTADA"
    }
```

Os registros que já existiam (dados de teste) receberam as chaves normalizadas na própria migration. Restrições `CHECK` novas: chaves normalizadas não vazias e com `http(s)`, valor global não negativo, SHA-256 com 64 dígitos hexadecimais, coleta concluída depois de iniciada, contagens não negativas e duplicata sem o edital apontando para si mesmo.

## Estratégia de deduplicação

Implementada em [`backend/src/persistencia/deduplicacao.js`](../backend/src/persistencia/deduplicacao.js). Cada edital coletado é comparado com os editais de **todas as fontes da mesma instituição**. Números de edital só se repetem dentro de uma instituição, e comparar entre instituições geraria falsos positivos ("Chamada nº 5/2026" existe no CNPq e na CAPES).

| Situação | Decisão | Por quê |
| --- | --- | --- |
| Mesma fonte e mesma URL normalizada | Mesmo edital: atualiza | A URL de origem é o identificador mais estável; a restrição `UNIQUE (fonte_id, url_origem_normalizada)` garante isso no banco |
| Mesma fonte, mesmo número e mesmo título normalizado, outra URL | Mesmo edital, que mudou de endereço: atualiza e registra a URL anterior no histórico | Dois critérios independentes coincidem. Só vale se apenas um edital atender à regra e se ele ainda não tiver aparecido em sua URL original na mesma coleta |
| Qualquer critério parcial em comum | Edital **novo**, `REQUER_REVISAO`, e um registro em `possiveis_duplicatas` com os critérios | Não há confiança suficiente para mesclar |
| Nenhum critério em comum | Edital novo | — |

Critérios parciais, registrados nesta forma em `possiveis_duplicatas.criterios`:

- `numero`: mesmo número oficial normalizado (`08/2026` = `8/2026`). **Sozinho, não vale quando os títulos não têm nenhuma palavra própria em comum** (regra de 10/12/2026), porque a CAPES repete números entre programas diferentes. Um título só com o número ("Edital nº 5/2026") mantém a suspeita;
- `titulo_igual`: mesmo título normalizado;
- `titulo_semelhante:0.86`: semelhança de Jaccard entre as palavras dos títulos de pelo menos 0,8, ignorando palavras genéricas ("chamada", "edital", "de", "para"). **Não é aplicado quando os dois números existem e são diferentes**, porque séries como "Bolsas de Produtividade 30/2026" e "31/2026" têm títulos quase iguais;
- `hash_documento`: o PDF principal tem o mesmo SHA-256 de um documento já gravado;
- `url`: mesma URL normalizada em outra fonte da instituição.

Uma duplicata sinalizada continua `PENDENTE` até uma pessoa mudar a situação para `CONFIRMADA` ou `DESCARTADA`. Enquanto isso, o edital fica em `REQUER_REVISAO` nas coletas seguintes, e a sinalização não é repetida. A exceção são as suspeitas antigas que a regra do número acima não sinalizaria mais: a coleta seguinte as muda para `DESCARTADA`.

### Normalização

Em [`backend/src/persistencia/normalizacao.js`](../backend/src/persistencia/normalizacao.js). As formas normalizadas só servem para comparação; o banco guarda também o título e a URL publicados.

- **URL:** `https`, host em minúsculas, sem porta padrão, fragmento, barra final e parâmetros de rastreamento (`utm_*`, `fbclid`, `gclid`), com os parâmetros em ordem alfabética. Também remove os sufixos com que o Plone serve o mesmo arquivo (`/@@display-file/file`, `/@@download/file`, `/view`). O caminho mantém maiúsculas e minúsculas, porque servidores podem distingui-las.
- **Título:** sem acentos, em minúsculas, sem pontuação e com `nº`, `N°` e `No.` reduzidos a `n`. Zeros à esquerda são removidos: "Chamada CNPq Nº 08/2026" e "chamada cnpq no. 8/2026" resultam em `chamada cnpq n 8/2026`.
- **Número:** `08/2026` vira `8/2026`.

### Hash dos documentos

O coletor calcula o SHA-256 do PDF principal que lê (`pdf_lido`), e o importador o grava em `documentos.sha256`. O hash tem dois usos: indicar a mesma publicação em URLs diferentes (critério `hash_documento`) e detectar quando a fonte troca o arquivo sem mudar a URL (evento `DOCUMENTO_ALTERADO`). Anexos e retificações não são baixados, para não multiplicar as requisições, e ficam sem hash.

## Histórico e verificações

Implementado em [`backend/src/persistencia/importar.js`](../backend/src/persistencia/importar.js). Cada edital é gravado em uma transação, com seus documentos e eventos. Se um edital falhar, os demais são gravados e a falha fica em `coletas.erros`.

| Evento | Quando |
| --- | --- |
| `CRIADO` | Primeira vez que o edital é gravado |
| `CAMPO_ALTERADO` | Título, número, descrição, datas, valor global, URL de origem ou estado de validação mudaram; guarda o valor anterior e o novo |
| `DOCUMENTO_ADICIONADO` | Documento novo na página (uma retificação, por exemplo) ou que voltou a aparecer |
| `DOCUMENTO_ALTERADO` | Título, tipo, data ou hash de um documento já gravado mudaram |
| `DOCUMENTO_REMOVIDO` | O documento deixou de aparecer; ele é mantido, com `removido_em` preenchido |
| `DUPLICATA_SINALIZADA` | O edital foi gravado como possível duplicata de outro |

Regras para não apagar informação:

- **Ausente não apaga.** Um campo ausente na coleta (página fora do ar, PDF ilegível) mantém o valor gravado. A evidência anterior desse campo também é mantida.
- **Lista de documentos vazia não remove nada**, porque indica que a página não foi lida.
- **Coleta `--sem-detalhes`** só lê a listagem; ela cria editais novos e atualiza `ultima_verificacao_em`, mas não altera campos, documentos nem o estado dos já gravados.
- **Validação humana é preservada com cuidado.** Um edital `VALIDADO` continua validado se só a descrição mudar. Se mudar um campo relevante ou um documento, ele volta para `REQUER_REVISAO`, com a pendência "dados alterados na fonte depois da validação".
- **Fim antes do início.** O banco rejeita esse período. Quando a coleta traz essa inconsistência (já sinalizada pela validação), o início não é gravado e o valor anterior fica no histórico.

Cada execução importada gera uma linha em `coletas`, com as contagens de editais novos, alterados e inalterados, as duplicatas sinalizadas, os erros e os avisos. A fonte e cada edital encontrado recebem `ultima_verificacao_em`. A restrição `UNIQUE (fonte_id, iniciada_em)` liga cada JSON a uma única coleta.

`situacao_importacao` diz se a gravação terminou. A coleta começa `EM_ANDAMENTO`, termina `CONCLUIDA` quando todos os editais foram gravados e `COM_FALHAS` quando algum não foi. Só uma importação `CONCLUIDA` faz o importador responder "já importado". Nos outros casos, reimportar o mesmo JSON retoma a mesma coleta e reprocessa todos os editais: os já gravados são reencontrados pela URL (a mesma chave da restrição `UNIQUE (fonte_id, url_origem_normalizada)`) e voltam como inalterados, sem eventos novos, e os que faltavam são gravados. Assim, editais que falharam porque a conexão caiu, ou que nem foram processados porque o processo foi interrompido, entram na reimportação. Os editais novos e alterados são contados na mesma transação em que são gravados, para que as contagens da coleta correspondam ao que ficou no banco mesmo depois de uma interrupção. Os erros de importação de uma execução anterior são substituídos pelos da nova. Um edital que sempre falha (sem título, por exemplo) mantém a coleta `COM_FALHAS`, e reimportá-la só repete a tentativa.

Duas alternativas foram descartadas. Gravar a coleta inteira numa transação só, com um savepoint por edital, exigiria uma transação de vários minutos com bancos remotos (cada edital já tem 30 s de limite) e savepoints escritos à mão, que o Prisma não oferece. Uma opção `--forcar` só teria efeito numa coleta concluída, que por definição não tem nada a recuperar.

Consulta: `npm run coleta:historico` lista as últimas coletas e as duplicatas pendentes, e `npm run coleta:historico -- <id>` mostra os documentos e o histórico de um edital. O Prisma Studio (`npm run db:studio`) permite consultar e editar as tabelas, inclusive para resolver duplicatas.

## Segunda fonte: CAPES

Coletor em [`coletor/fontes/capes.py`](../coletor/fontes/capes.py), sobre a seção "Editais Abertos" da página [Editais e resultados CAPES](https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes). A Sprint 3 havia adiado a CAPES porque a página mistura programas permanentes e editais. A inspeção de 10/12/2026 mostrou:

- **A listagem é uma lista de links editada à mão**, sem datas, dentro de `#page-document`, entre o título "Editais Abertos" e o seguinte. O portal é o novo gov.br (Volto), que também expõe uma API JSON (`/++api++/`). Ela foi testada, mas traz a mesma lista como texto rico, então a coleta usa o HTML.
- **31 dos 34 links levam à página permanente de um programa** (Probral, PAEP, AURORA), que acumula os editais de todos os anos. A página do Probral tem cerca de 130 documentos, de 2009 a 2026. Os outros 3 links são PDFs: o Edital nº 20/2026 e duas alterações dele, publicadas como itens separados.
- **Os documentos ficam em tabelas** com as colunas "Publicação na WEB" e "Nome do documento". A legenda (`caption`) da tabela costuma trazer o número do edital. Os arquivos são servidos em `.../arquivo.pdf/@@display-file/file`.
- **Prazos são escritos por extenso** ("Até às 17h do dia 28 de maio de 2026").

Regras específicas da fonte:

| Problema | Regra |
| --- | --- |
| Alterações listadas como itens separados | Um PDF cujo título indica alteração é anexado como `RETIFICACAO` ao item da listagem com o mesmo número. Sem esse item, fica como registro próprio, com pendência |
| Página de programa com editais de vários anos | O edital é o da página com título "Edital vigente: Edital nº 25/2026" (número `encontrado`). Sem esse título, usa o número mais recente citado depois da palavra "Edital", marcado como `incerto`. Se houver mais de um número no ano mais recente, o número fica sem valor |
| Documentos de edições anteriores na mesma página | Só entram os arquivos cujo título cita o número do edital, ou cuja tabela tem esse número na legenda. A legenda só vale para títulos que não citam outro número: na página do AURORA, a tabela de portarias tem por engano a legenda do edital |
| Data de publicação | A coluna "Publicação na WEB" da linha do edital |
| "Portaria nº 129" ou "Ato nº 3" na página | O número só é aceito depois da palavra "Edital" |

Reaproveitados sem mudança: o formato comum (`Edital`, `Campo`, `Documento`), o cliente HTTP (robots.txt, intervalo e novas tentativas), a leitura de PDF, a validação e as regras genéricas de PDF (valor global). Foram acrescentados ao formato comum o cadastro da fonte (`CadastroFonte`, usado pelo importador para encontrar a fonte no banco), a data de publicação de cada documento e as opções da coleta. "Alteração" passou a ser classificada como `RETIFICACAO` também no CNPq.

## Resultado com as fontes reais

Coletas de 10/12/2026 importadas em um banco com apenas os dados de teste:

| Execução | CNPq | CAPES |
| --- | --- | --- |
| 1ª | 11 novos | 32 novos, 3 possíveis duplicatas sinalizadas |
| 2ª | 11 inalterados | 32 inalterados |
| Reimportar o mesmo JSON | "já importado"; nada alterado | — |
| Reimportar o mesmo JSON depois de falhas | coleta retomada; só os editais que faltavam são gravados | — |

Na CAPES, 26 dos 32 itens tiveram o número do edital identificado: 2 declarados (o Edital nº 20/2026 e o PAEP) e 24 inferidos. Foram associados 201 documentos e lidos 25 PDFs. Um deles é digitalizado (OBEDUC-EI, 24 páginas sem texto) e foi sinalizado. Seis páginas de programa ficaram sem número: AMSUD, Prêmio CAPES de Tese e outras que citam vários editais do mesmo ano, ou nenhum. Os estados ficaram assim: 30 `REQUER_REVISAO`, quase todos por número inferido, e 2 `INCOMPLETO`. Nenhum prazo foi encontrado, porque nenhum dos 25 PDFs traz o rótulo de cronograma usado pelo CNPq.

As 3 duplicatas sinalizadas são falsos positivos e mostram por que o número sozinho não justifica uma mesclagem:

| Editais | Critério | Causa verificada |
| --- | --- | --- |
| OBEDUC-EI × CAPES/PURDUE | `numero` 5/2026 | O OBEDUC usa "Edital **Conjunto** nº 5/2026", outra série de numeração |
| CAPES/CNJ × Rede Amazônia Legal | `numero` 6/2026 | Idem: "Edital Conjunto nº 6/2026" × "Edital nº 06/2026" |
| PARFOR × PDAI | `numero` 23/2026 | Os dois documentos dizem "Edital nº 23/2026"; as diretorias da CAPES parecem numerar de forma independente |

## Verificação

- `npm test` (em `backend/`): além dos testes do modelo, testa a normalização e os critérios de deduplicação sem banco ([`test/deduplicacao.test.js`](../backend/test/deduplicacao.test.js)) e importa coletas fictícias no banco ([`test/importacao.test.js`](../backend/test/importacao.test.js)). Os testes de importação cobrem: repetição sem cópias, alteração com valor anterior, campo ausente preservado, documento acrescentado, substituído e removido, validação humana invalidada, duplicata sinalizada, mudança de endereço e coleta sem detalhes. Como o importador abre as próprias transações, esses testes gravam em uma fonte de teste (domínio `.invalid`) que é apagada antes e depois.
- `python -m unittest discover -s coletor`: inclui os testes do coletor da CAPES com HTML de exemplo.

## Limitações e próximos passos

- **Duplicatas são resolvidas à mão, no banco.** Ainda não há interface nem rotina que mescle um par confirmado. Mesclar significa mover documentos e eventos e remover um dos registros, o que fica para a sprint da API.
- **Séries de numeração da CAPES.** Guardar a série junto com o número ("Edital Conjunto") eliminaria dois dos três falsos positivos. A mudança é específica da fonte e ficou para quando houver mais exemplos.
- **Editais que saem da listagem** (encerrados) não geram evento. Isso exige comparar a coleta com os editais ativos da fonte, e só deve ser feito em coletas completas, para não confundir falha de acesso com encerramento.
- ~~**Prazos da CAPES** ficam ausentes.~~ Resolvido: veja [`PRAZO_PENDENCIAS_SPRINT_8.md`](PRAZO_PENDENCIAS_SPRINT_8.md#prazos-da-capes), que também revê a regra do edital vigente.
- **Só o PDF principal tem hash.** Uma retificação substituída na mesma URL não é detectada.
- **O valor anterior de evidências** (trecho e origem) não entra no histórico; apenas o valor do campo.
- **FAPERJ** continua fora: a página é texto livre editado à mão (ver a Sprint 3) e precisa de extração própria.
