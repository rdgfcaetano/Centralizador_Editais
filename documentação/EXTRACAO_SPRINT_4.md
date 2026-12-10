# Extração, normalização e validação

**Registro da Sprint 4: dezembro de 2026**

O coletor agora converte cada chamada do CNPq em um registro de edital com formato comum a todas as fontes. Ele lê a página da chamada e o PDF do edital, normaliza datas, valores e textos, e indica para cada campo se o valor foi encontrado, está ausente ou é incerto. O registro recebe então um estado de validação. A extração é determinística (regras e expressões regulares) e não usa OCR nem IA. Um resultado real está em [`coletor/exemplos/cnpq.json`](../coletor/exemplos/cnpq.json).

## Formato comum do edital

Definido em [`coletor/modelos.py`](../coletor/modelos.py). Os campos de conteúdo são do tipo `Campo`:

| Atributo de `Campo` | Conteúdo |
| --- | --- |
| `valor` | Valor normalizado: texto, data (`AAAA-MM-DD`) ou valor em reais (`"3000000.00"`) |
| `situacao` | `encontrado`, `ausente` (a fonte não informa ou a regra não reconheceu) ou `incerto` (há indício, mas o valor diverge ou é ambíguo) |
| `origem` | URL lida. Em PDFs, inclui a página (`...pdf#page=3`), que os navegadores abrem diretamente |
| `trecho` | Texto da fonte que justifica o valor, por exemplo `Data limite para submissão das propostas 02/03/2027` |
| `observacao` | Contexto: confirmação no PDF, divergência encontrada ou ressalva sobre o dado |

| Campo do edital | Obrigatoriedade | Onde é obtido (CNPq) |
| --- | --- | --- |
| `titulo` | Obrigatório | Título da página (`h1`), com o da listagem como alternativa |
| `data_fim_inscricoes` | Essencial | Linha "Inscrições: … a …" da página, conferida com "Data limite para submissão das propostas" do cronograma do PDF |
| `instituicao` | Opcional | Cadastro da fonte (não é extraída do texto) |
| `numero` | Opcional | "nº 33/2026" no título, normalizado para `33/2026`; "no" sem ponto não conta, por ser a preposição ("Bolsas no 2026/2027") |
| `descricao` | Opcional | Parágrafos de apresentação no início da página, até a lista de documentos |
| `data_publicacao` | Opcional | "Lançamento da Chamada no Diário Oficial da União" no PDF; sem PDF, a data "Publicado em" da página |
| `data_inicio_inscricoes` | Opcional | Linha "Inscrições" da página, conferida com "Data de início do período de submissão" do PDF, quando houver |
| `valor_global` | Opcional | "valor global de R$ …" ou "totalizam até R$ …" no PDF |

O registro também traz `url_origem`, a lista de `documentos` (URL, título e tipo `EDITAL`, `RETIFICACAO`, `ANEXO`, `RESULTADO` ou `OUTRO`, os mesmos do banco), `pdf_lido` (URL, SHA-256, páginas e caracteres do PDF lido), `estado_validacao` e `pendencias`. O hash permite saber se o PDF consultado ainda é o mesmo publicado, caso a fonte substitua o arquivo.

## Estados de validação

Implementados em [`coletor/validacao.py`](../coletor/validacao.py). O valor `INCOMPLETO` foi incluído no enum `EstadoValidacao` do banco pela migration [`estado_incompleto`](../backend/prisma/migrations/20261210180000_estado_incompleto/migration.sql).

| Estado | Quando |
| --- | --- |
| `REQUER_REVISAO` | Título, instituição, número, início ou fim das inscrições incerto, datas inconsistentes (fim antes do início ou da publicação), prazo da página anterior ao do PDF, página ou PDF que não pôde ser lido ou interpretado |
| `INCOMPLETO` | Falta campo obrigatório ou essencial (título ou fim das inscrições) |
| `PENDENTE` | Nenhum problema nos dados essenciais; ainda não conferido por uma pessoa |
| `VALIDADO` | Atribuído somente por uma pessoa, nunca pelo coletor |

`REQUER_REVISAO` prevalece sobre `INCOMPLETO`. Campos opcionais ausentes não geram pendência. Cada motivo fica registrado em `pendencias`.

**Revisto em 10/12/2026.** Dois casos continuam nas `pendencias`, mas deixaram de levar a `REQUER_REVISAO`, porque não atrapalham o uso do edital:

- descrição, data de publicação ou valor global incerto (o campo aparece como "Não confirmado" na interface);
- prazo da página **posterior** ao do PDF, que é uma prorrogação normal.

As tabelas de resultados abaixo são da regra anterior.

## Regras de extração e normalização

- **Rótulo junto do valor.** As expressões regulares exigem o rótulo e o valor lado a lado. "até a data limite para submissão da proposta" aparece em todos os editais nos critérios de elegibilidade, mas só a linha do cronograma, seguida de uma data, é aceita como prazo. Sem o rótulo, o campo fica ausente em vez de ser deduzido.
- **Página × PDF.** A página da chamada é atualizada com as retificações, e o PDF é a versão original. Por isso o valor da página é mantido. Se os dois divergirem, o campo continua `encontrado`, a observação registra as duas versões e, no prazo, o edital recebe uma pendência (regra revista em dezembro de 2026; antes o campo ficava `incerto`).
- **Datas diferentes para o mesmo rótulo.** Se a página repete a linha "Inscrições" com outra data (uma prorrogação na errata, por exemplo) ou o PDF traz datas diferentes no cronograma, o campo fica `incerto` com todas as datas na observação. Um campo incerto na página não é confirmado pelo PDF, mesmo que o PDF repita uma das datas.
- **Vários valores para o mesmo rótulo.** Se o PDF cita valores globais diferentes (um por linha de financiamento, por exemplo), o campo fica `incerto` e **sem valor**: nenhum deles é o total e a soma seria uma inferência.
- **Datas:** `DD/MM/AAAA`, com validação do calendário (31/02 é rejeitado). Datas por extenso ("Março de 2027", "10 dias após o resultado") não são convertidas aqui; o prazo dos editais da CAPES, escrito por extenso, tem regras próprias em [`PRAZO_PENDENCIAS_SPRINT_8.md`](PRAZO_PENDENCIAS_SPRINT_8.md#prazos-da-capes).
- **Valores:** somente o formato brasileiro com centavos (`3.000.000,00`), convertido em `Decimal`.
- **Textos:** espaços e quebras repetidos são reduzidos, os parágrafos da descrição são preservados e caracteres invisíveis são removidos. Também são desfeitas as ligaduras (`ﬁ` → `fi`) e os glifos trocados de PDFs gerados com a fonte Calibri: `Ɵ` → `ti` e `ơ` → `tí` ("Cienơfico" → "Científico"). Esses caracteres não existem em português, então a troca não altera texto legítimo.
- **URLs:** absolutas e sem fragmento. Só links para arquivos (`.pdf`, `.docx`, `.xls` etc.) entram em `documentos`; links seguidos para o mesmo arquivo, como "Anexo III - Lista de" + "Territórios Priorizados", têm o título unido; um texto repetido ("Chamada" + "Chamada") não é acrescentado.
- **PDF digital:** extraído com PyMuPDF. Menos de 200 caracteres por página indica PDF digitalizado (só imagem); arquivos sem cabeçalho `%PDF`, corrompidos, truncados (sem páginas, ou com pouco texto depois do reparo automático do PyMuPDF) ou protegidos por senha também são sinalizados para revisão, com o diagnóstico de arquivo inválido em vez de digitalizado.

## Resultado com documentos reais

Coleta de 10/12/2026: 11 chamadas abertas, 11 páginas e 11 PDFs lidos (26 requisições, 25 segundos), sem erros.

| Campo | Encontrado | Incerto | Ausente |
| --- | --- | --- | --- |
| `titulo`, `instituicao`, `numero`, `descricao`, `data_publicacao` | 11 | 0 | 0 |
| `data_inicio_inscricoes` | 10 | 1 | 0 |
| `data_fim_inscricoes` | 10 | 1 | 0 |
| `valor_global` | 9 | 1 | 1 |

O prazo de 10 chamadas foi confirmado no PDF. Oito ficaram `PENDENTE` e três `REQUER_REVISAO`:

| Chamada | Sinalização | Causa verificada |
| --- | --- | --- |
| 31/2026 | Fim das inscrições: página 15/01/2027, PDF 08/12/2026 | A Retificação nº 01 prorrogou o prazo para 15/01/2027. A página estava certa, mas só a leitura da retificação comprova isso |
| 30/2026 | Início das inscrições: página 19/08/2026, PDF 20/08/2026 | O PDF separa o lançamento (19/08) do início da submissão (20/08), e a página informa a data do lançamento |
| 33/2026 | Valor global incerto | O PDF informa um valor por linha de bolsa (R$ 23.525.040,00 e R$ 425.438.160,00), sem total |

Na chamada 32/2026 (CNPq/ANR), o valor global ficou ausente. O PDF informa só a parte do CNPq ("recursos de até R$ 6.000.000,00"), e a regra não a aceita como valor global.

## Limitações

- **Retificações não são lidas.** Só o PDF principal é interpretado. Divergências como a da chamada 31 são detectadas, mas a pessoa que revisa precisa abrir a retificação para resolvê-las.
- **A instituição vem do cadastro da fonte.** Parceiros citados no título (CNPq/MIR, CNPq/Petrobras) não são separados.
- **Categoria e situação não são extraídas pelo coletor** (desde a Sprint 10, a categoria é classificada na importação: [`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md)). O banco tem esses campos, mas o texto não traz uma indicação direta e confiável de nenhum dos dois. A situação "aberta" é só implícita na listagem.
- **Datas por extenso e prazos relativos** ("Março de 2027", "10 dias corridos após o resultado") ficam fora. Hoje eles só aparecem em etapas posteriores ao prazo de inscrição.
- **O valor global não existe no banco.** Ele está no formato comum, mas `editais` ainda não tem coluna para ele. (A coluna `valor_global` foi criada na Sprint 5.)
- **As regras do PDF seguem o modelo de edital do CNPq.** Outras fontes tendem a usar rótulos diferentes. As funções de [`coletor/extracao.py`](../coletor/extracao.py) são genéricas, mas os padrões precisarão ser ampliados para cada nova fonte.
- **A descrição depende da ordem da página.** Se a apresentação vier depois da lista de documentos, a descrição fica ausente.
- **Anexos `.docx` e `.xls` não são lidos.**

## OCR e IA

Os 11 PDFs da fonte-piloto são digitais, então OCR não foi necessário. PDFs digitalizados são reconhecidos e marcados para revisão em vez de passarem por OCR. Integrar OCR (por exemplo, Tesseract) faria sentido se fontes estaduais publicarem editais escaneados, mas os erros de reconhecimento de dígitos exigiriam a mesma conferência humana das datas.

Um modelo de linguagem resolveria bem os casos em que as regras falham, como somar valores por linha ou interpretar uma retificação. Porém, pode produzir datas e valores plausíveis que não estão no texto, e o resultado varia entre execuções. Se for adotado, deve propor valores sempre acompanhados de trecho e página de origem, verificados pelas mesmas regras, sem substituir a extração determinística, e nunca deve dispensar a revisão humana. Hoje, os três registros que pedem revisão são poucos o bastante para conferir à mão.
