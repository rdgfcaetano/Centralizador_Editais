# Prazo, pendências e categoria

**Registro da Sprint 8 — dezembro de 2026**

A sprint tem três itens, entregues nesta ordem e com uma parada entre eles:

1. Filtro e ordenação pela situação do prazo. **Concluído.**
2. Pendências estruturadas. A fazer.
3. Categoria declarada pela fonte. Feito na Sprint 10, com outra regra: [`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md).

## Item 1 — situação do prazo como filtro e ordenação

### Regra de confiança na data

Uma data de fim das inscrições só entra em "fecha em até 7 dias", "fecha em mais de 7 dias" ou "já passou" quando é confiável. A regra é decidida nesta ordem em `verificarPrazo`, em [`formatacao.ts`](../backend/src/api/formatacao.ts):

| Ordem | Situação no banco | `verificacaoPrazo` | Entra em aberto/em breve/encerrado? |
| --- | --- | --- | --- |
| 1 | Sem data | `AUSENTE` | Não |
| 2 | Edital `VALIDADO` | `CONFIRMADO` | Sim (caso C: a validação prevalece, mesmo com evidência incerta) |
| 3 | Evidência do prazo `incerto` | `INCERTO` | Não |
| 4 | A última coleta não achou o prazo, mas o banco guarda a data de antes | `NAO_REENCONTRADO` | Não (caso A) |
| 5 | Data sem evidência do prazo (JSON nulo ou sem a chave) | `SEM_EVIDENCIA` | Não (caso B) |
| 6 | Data `encontrado` na publicação, sem revisão | `NAO_REVISADO` | Sim |

- **Caso A** vem da regra da Sprint 5: um campo ausente não apaga o valor gravado, e a evidência antiga também é mantida. O sinal da ausência é a pendência "campo essencial ausente: data_fim_inscricoes" da última coleta, comparada pelo texto exato que o coletor gera ([`validacao.py`](../coletor/validacao.py)). No item 2, a comparação passa a usar `tipo` e `campo`.
- **Basta `encontrado` na página oficial**, sem exigir a confirmação no PDF: é na página que saem as prorrogações.
- Uma pendência de prazo incerto não precisa de regra própria: na mesma coleta, a evidência do campo também fica `incerto`.

Nos dados reais de 10/12/2026 (46 editais), a situação do prazo fica assim:

| Situação | Editais |
| --- | --- |
| Fecha em até 7 dias | 1 (a 30/2026) |
| Fecha em mais de 7 dias | 9 |
| Prazo já passou | 1 (a 34/2026, na interface "Provavelmente encerrado") |
| Prazo não confirmado | 35 (33 da CAPES sem prazo, a 31/2026 incerta e 1 do seed) |

Nenhum edital real se enquadra hoje nos casos A ou B. A mudança protege as coletas futuras.

### API

- **`situacaoPrazo`** passou a ser filtro de `GET /editais` e de `GET /editais/facetas`. A faceta `situacaoPrazo` foi acrescentada à resposta das facetas.
- **`ordenar=prazoProximo`** ordena assim:
  - primeiro os prazos confiáveis que ainda não passaram, o mais próximo antes;
  - depois os sem prazo confirmado, os publicados mais recentemente antes;
  - por último os encerrados, o que fechou mais recentemente antes.
- **Implementação da ordenação:** a consulta pagina os três grupos em sequência, contando cada um antes.
- **O `NOT` no SQL:** a regra de confiança é escrita por extenso nos dois sentidos, porque o `NOT` de uma comparação com JSON nulo dá `NULL`. Um teste pegou isso: um edital sem a chave do prazo na evidência sumia do filtro "sem prazo confirmado" e das contagens.
- **`verificacaoPrazo`** ganhou dois valores, `NAO_REENCONTRADO` e `SEM_EVIDENCIA`.
- `prazo` e `ordenar=prazo` continuam aceitos e iguais.
- Detalhes em [`API_SPRINT_6.md`](API_SPRINT_6.md#sprint-8-filtro-por-situação-do-prazo-e-ordenação-prazoproximo).

### Interface

- O grupo **Prazo** dos filtros usa a faceta `situacaoPrazo`: "Fecha em até 7 dias", "Fecha em mais de 7 dias", "Prazo já passou" e "Prazo não confirmado", com contagem.
- "Prazo mais próximo" usa `ordenar=prazoProximo`.
- **Links da Sprint 7 continuam funcionando:**
  - `prazo=aberto` vira `situacaoPrazo=ENCERRA_EM_BREVE,ABERTO`;
  - `prazo=encerrado` vira `ENCERRADO`, e `prazo=sem_prazo` vira `SEM_PRAZO_CONFIRMADO`;
  - `ordenar=prazo` vira `prazoProximo`.
  - Com a regra nova, datas incertas deixam de contar como abertas.
- **Mensagens dos novos casos:**
  - Caso A: "Prazo não confirmado — A data não aparece mais na publicação; confira na fonte oficial".
  - Caso B: "Prazo não confirmado — Não há registro de onde a data foi encontrada; confira na fonte oficial".
  - Os motivos da Sprint 7 passaram a usar o mesmo separador ("; confira na fonte oficial").
  - Na ficha do detalhe, a linha "Fim das inscrições" segue a verificação da API e mostra "Não confirmado" com o motivo.
- Data pendente que já passou continua "Provavelmente encerrado — confira na fonte oficial". Data pendente perto de fechar continua em tom condicional ("Pode fechar amanhã"), com o selo "Coleta automática".

### Verificação

- **Backend:** `npm test` (51 testes) e `npm run typecheck`, sem erros. O teste novo, [`test/prazo.test.ts`](../backend/test/prazo.test.ts), cobre:
  - um edital para cada caso da regra, com os campos da resposta;
  - o filtro com a mesma regra dos campos;
  - a faceta somando o total;
  - `prazoProximo`, inclusive a paginação que atravessa os grupos;
  - os erros 400;
  - os casos A, B e C sem banco.
- **Frontend:** `npm test` (36 testes), `npm run lint` e `npm run build`, sem erros. Os testes cobrem:
  - a conversão dos links antigos;
  - o grupo de prazo vindo das facetas;
  - as mensagens dos casos A e B sem nenhuma data;
  - o caso C mostrando a data confirmada;
  - a ficha do detalhe no caso A.
- **Conferência com os dados reais:** a ordenação `prazoProximo` começa pela 30/2026 (fecha em 11/12) e põe a 31/2026 (incerta) no grupo sem prazo confirmado.

## Prazos da CAPES

Feito em 10/12/2026, em [`prazo.py`](../coletor/prazo.py) e [`capes.py`](../coletor/fontes/capes.py).

**Causa.** Nenhum dos 32 editais da CAPES tinha prazo, porque a extração só conhecia o rótulo do CNPq com `DD/MM/AAAA`. A CAPES escreve "Inscrição das propostas [...] Até às 17h do dia 30 de dezembro de 2026", e as prorrogações saem em PDFs de alteração que não eram lidos.

**Regras:**

- **Leitura.** A data precisa vir logo depois de um rótulo conhecido, ligada a ele por "até", "do dia" ou por um período ("De 1 de outubro a 3 de novembro de 2026"). Datas de assinatura, de publicação no DOU, de outro item do cronograma ou de outra cláusula não contam.
- **Alterações.** Todos os PDFs de alteração são lidos e aplicados em ordem de publicação (ou de assinatura, quando o portal não informa a data). O trecho "Onde se lê" é descartado. Numa chamada com várias rodadas, a data nova substitui só a mais próxima.
- **Calendário da página.** Confere o resultado dos PDFs. Se ele ainda mostra uma data que uma alteração já substituiu, vale a alteração. Datas anteriores à publicação do edital são ignoradas.
- **Várias chamadas.** Vale a próxima a fechar; se todas passaram, a última.
- **Fica `incerto`** quando as fontes divergem sem explicação, quando uma alteração não pôde ser lida ou quando a página avisa que as inscrições terminaram antes do prazo.
- **Edital vigente.** Se a página não o declara, vale o publicado por último, quando as datas dos documentos permitem saber qual é. O número fica `encontrado`, com essa explicação na observação.
- **Tipos de documento.** "Edital nº 13/2026 - Lista de Inscritos" deixou de ser lido como o edital, e "Prorrogação" passou a ser `RETIFICACAO`.

**Resultado** (46 editais no banco, 3 deles de teste):

| | Antes | Depois |
| --- | --- | --- |
| Prazo não confirmado | 35 | 4 (2 de teste) |
| Fecha em até 7 dias / em mais de 7 dias | 1 / 9 | 3 / 14 |
| Prazo já passou | 1 | 25 |
| `REQUER_REVISAO` ou `INCOMPLETO` | 36 | 9 |

Sem prazo, de verdade, ficaram dois:

- **Programa AURORA.** O edital prevê ciclos até dezembro de 2027, mas a página avisa que eles foram encerrados por falta de orçamento, e as duas alterações são digitalizadas.
- **Prêmio CAPES de Tese.** A página não tem edital nem data.

**Custo:** a coleta da CAPES passou de cerca de 60 para 120 requisições (2 minutos); os PDFs que não mudaram vêm do cache.

## Pendências registradas

### Item 2 (próximo)

- **Divergência entre página e PDF (CNPq). Feito em 10/12/2026.** Vale a data da página, porque é lá que saem as prorrogações. O campo fica `encontrado`, e o edital recebe a pendência "prazo da página difere do PDF", com as duas datas. A 31/2026 passou a aparecer com o prazo de 15/01/2027. `incerto` ficou reservado à ambiguidade dentro da própria página ou do próprio PDF.
- **Pendências estruturadas** `{ campo, tipo, motivo, origem }`:
  - A `origem` só leva o número da página quando o coletor souber a página; sem página, o link vira "ver no PDF".
  - A interface usa `pendenciasDetalhadas` quando existir e cai no texto de `pendencias` quando não existir.
  - A regra do caso A passa a usar `tipo` e `campo`, em vez do texto.

### Item 3

> Decisão revista na Sprint 10: a categoria também é deduzida do texto, com o trecho como evidência. Veja [`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md).

- **Categoria** só quando declarada pela fonte, com evidência.
  - Valores declarados (por exemplo, o tipo de chamada do CNPq) podem ser traduzidos para as categorias do projeto por uma tabela de mapeamento explícita e documentada.
  - Não classificar por palavra-chave do título: se a fonte não declara, fica "Não informado" e a lacuna é registrada.

### Sprint da tela de revisão

- **Token de administrador no `.env`** para o MVP:
  - no cabeçalho da requisição, nunca na URL;
  - comparação em tempo constante;
  - só HTTPS em produção;
  - limite de tentativas.
  - Login de verdade quando houver mais de um revisor.
- **Trilha de auditoria:** toda alteração de validação registra quando foi feita e o estado anterior.
- **A validação deve ficar atrelada ao valor validado** (consequência do caso C). Hoje um edital `VALIDADO` mantém o prazo `CONFIRMADO` mesmo se uma coleta posterior não encontrar mais a data, porque a ausência não gera evento. Uma data diferente já volta o edital para `REQUER_REVISAO` (Sprint 5). A regra deve passar a ser: se a coleta encontrar outra data ou não encontrar mais a data, o edital volta para revisão em vez de continuar `CONFIRMADO` para sempre.

### Sprints próprias

- ~~**CAPES sem prazo.**~~ Feito; veja [Prazos da CAPES](#prazos-da-capes).
- **SEO e pré-renderização** dos detalhes.
