# Automação, testes e confiabilidade

**Registro da Sprint 9 — dezembro de 2026** (no planejamento inicial, "Sprint 8 — Automação, testes e confiabilidade")

A coleta passou a rodar sozinha, com a frequência de cada fonte, e cada execução deixa um resumo e um log que permitem investigar o que aconteceu. O uso no dia a dia está em [`OPERACAO.md`](OPERACAO.md); este documento registra as decisões.

## Agendamento

```text
Agendador de Tarefas / cron (a cada hora)
  └─ main.py --agendado
       ├─ lê logs/execucoes.jsonl e decide, por fonte: coletar, importar de novo ou nada
       ├─ coleta uma fonte por vez → saida/<fonte>-<data>.json → importador → PostgreSQL
       └─ grava o resumo em logs/execucoes.jsonl e os eventos em logs/coletor.jsonl
```

A tarefa é horária, mas a frequência pertence à fonte (`INTERVALO_HORAS` no módulo dela):

| Fonte | Intervalo | Motivo |
| --- | --- | --- |
| CNPq | 12 h | Chamadas e prorrogações podem sair em qualquer dia útil; cerca de 25 requisições por coleta |
| CAPES | 24 h | Página editada à mão, com poucas mudanças por semana; cerca de 60 requisições por coleta |

Regras, em [`execucoes.py`](../coletor/execucoes.py):

- **Coleta que falhou** é repetida depois de 3 h, sem esperar o intervalo inteiro. Uma coleta `parcial` (alguns itens com erro) espera o intervalo normal, para que um link quebrado não multiplique os acessos.
- **Importação que falhou** (banco fora do ar) é repetida depois de 3 h com o JSON já gravado, sem acessar a fonte de novo. Só o JSON da última coleta é reimportado, porque um mais antigo reverteria dados mais novos.
- **Coletas de teste** (`--sem-banco`, `--sem-detalhes`, `--sem-pdf`) não adiam a agendada.
- **Computador desligado:** a coleta vencida acontece na primeira hora em que a tarefa rodar.
- **Uma coleta por vez:** uma trava do sistema operacional ([`trava.py`](../coletor/trava.py)) recusa a segunda com código 3. Ela some com o processo, então uma interrupção não bloqueia as próximas.

Não foi adotada uma fila nem um processo residente: são duas fontes, menos de dois minutos por dia, e o agendador do sistema resolve.

## Registro das execuções

- **`logs/execucoes.jsonl`**: uma linha por fonte e execução, com início, fim, duração, situação, itens encontrados, processados e com falha, editais com prazo, uso da rede (requisições, repetições, respostas 304, bytes), primeiros erros, resultado da importação e alertas.
- **`logs/coletor.jsonl`**: um evento por linha, com nível, execução, fonte e, em erros não previstos, o traceback. Gira em 5 MB e mantém 5 arquivos antigos. Substitui o `coletor.log` em texto; o terminal continua em texto.
- **Banco:** uma coleta que falhou por completo agora também é importada. Ela aparece em `coletas` e em `GET /fontes` com a situação `FALHA` e os erros, sem alterar editais nem a data de verificação da fonte.
- **[`historico.py`](../coletor/historico.py)** lista as execuções e mostra o log de uma delas.

| Contagem | Significado |
| --- | --- |
| Encontrados | Editais obtidos da listagem |
| Com falha | Página ou PDF que não pôde ser obtido, página com estrutura diferente ou erro não previsto no item |
| Processados | Encontrados menos os com falha |

Um PDF baixado mas ilegível (digitalizado, corrompido na fonte) não conta como falha: vira aviso e pendência do edital, porque repetir a coleta não resolve.

### Alertas

Uma página alterada pode não gerar erro nenhum: a lista só fica menor. Por isso cada coleta é comparada com a última que encontrou editais, e o resumo traz um alerta quando:

- nenhum edital foi encontrado;
- os editais encontrados, ou os que têm prazo extraído, caíram para menos da metade (a partir de 4);
- três ou mais coletas seguidas falharam.

## Falhas e limites de rede

Em [`rede.py`](../coletor/rede.py):

| Proteção | Valor |
| --- | --- |
| Conexão / intervalo sem receber dados / download inteiro | 10 s / 30 s / 120 s |
| Tentativas por URL, com espera crescente (2 s, 4 s) | 3, só para timeout, queda de conexão, 429 e 5xx |
| `Retry-After` | Respeitado até 120 s; acima disso, o site não é mais acessado na coleta |
| URLs seguidas sem resposta até desistir do site | 3 |
| Requisições por fonte | 400 |
| Intervalo entre requisições ao mesmo site | 1 s, ou o `Crawl-delay` do robots.txt |

O `robots.txt` também passou a ser repetido: antes, uma oscilação nesse único pedido derrubava a coleta inteira.

Uma falha fica restrita ao menor escopo possível:

- **No item:** um erro não previsto em um edital vira falha e pendência dele, e os demais continuam.
- **Na fonte:** um erro não previsto no coletor vira uma coleta com `falha`, e a fonte seguinte roda com contadores zerados.
- **Na importação:** há um limite de 15 minutos, e uma importação interrompida é retomada (Sprint 5).

Mudança de comportamento: uma página de edital sem o contêiner esperado era só um aviso, e a coleta terminava como `sucesso`. Agora é uma falha do item e a coleta fica `parcial`.

## ETag e Last-Modified

Medição de 10/12/2026 com as fontes reais:

| Recurso | Validador | Resultado |
| --- | --- | --- |
| CNPq: páginas e PDFs | Nenhum | Sempre baixados |
| CAPES: páginas HTML | ETag que muda a cada resposta | Nunca dá 304 |
| CAPES: PDFs | ETag | Dá 304, com a ressalva abaixo |

O portal acrescenta ao ETag um sufixo do agente de monitoramento (`:dtagent...`), e em geral não reconhece o próprio valor alterado. O cliente remove o sufixo antes de guardar. Mesmo assim, o servidor responde ora 304, ora 200 ao mesmo ETag; em duas coletas seguidas, 15 e 13 dos 26 PDFs vieram como 304. Um 200 desnecessário só custa o download.

O cache ([`cache.py`](../coletor/cache.py)) fica em `coletor/cache/` (15 MB hoje), vale só para PDFs e é conferido por SHA-256 a cada leitura. Arquivos sem uso há 90 dias são apagados. `Last-Modified` também é suportado, mas nenhuma das duas fontes o envia.

O número de requisições não diminui, só o volume baixado. O ganho de tempo também é pequeno, porque o intervalo de 1 s entre requisições domina a duração.

## Revisão dos prazos e situações

| Verificado | Conclusão |
| --- | --- |
| O coletor deduz "aberto" por o edital estar na página "Chamadas abertas" ou na seção "Editais Abertos"? | Não. `situacao` fica vazia, e a interface mostra "Não informado" |
| Data sem revisão humana aparece como fato? | Não. Traz a nota "Extraído automaticamente da publicação" e textos condicionais (Sprints 7 e 8) |
| Página fora do ar ou alterada apaga ou inventa prazo? | Não. O valor é mantido no banco e apresentado como "Prazo não confirmado" |
| Edital que saiu da listagem, ou fonte fora do ar há dias | **Lacuna corrigida.** "Inscrições até X" continuava sem ressalva por tempo indeterminado |

Correção: a API informa `verificacaoDesatualizada` quando o edital não é encontrado há mais de 3 dias, e a interface mostra "Não encontrado na fonte desde 05/12/2026; confira na fonte oficial" junto do prazo, inclusive em editais validados. O edital não é marcado como encerrado, porque sair da lista também não prova isso.

## Verificação

- **Coletor** (`python -m unittest discover -s coletor`): 118 testes (eram 82).
- **Backend** (`npm test`): 59 testes (eram 56), e `npm run typecheck`.
- **Interface:** 41 testes (eram 40), `npm run lint` e `npm run build`.

| Cenário | Onde |
| --- | --- |
| Indisponibilidade (503, timeout, servidor desligado, download interrompido, `Retry-After`) | `test_rede.py`, `test_rede_servidor.py` (servidor HTTP local) |
| Página alterada (listagem, itens, queda brusca) | `test_cnpq.py`, `test_capes.py`, `test_execucoes.py` |
| PDF inválido, truncado, digitalizado ou protegido | `test_pdf.py`, `test_cnpq.py` |
| Dados incompletos | `test_validacao.py`, `importacao.test.js` |
| Duplicidade | `test_cnpq.py`, `deduplicacao.test.js`, `importacao.test.js` |
| Falha em uma fonte sem impedir as demais; importação repetida; duas coletas ao mesmo tempo | `test_main.py` |

Com as fontes reais, em 10/12/2026:

- **Pela tarefa do Windows:** CAPES (32 editais, 63 s) e CNPq (11 editais, 24 s), resultado 0, nenhum edital novo ou alterado.
- **Coleta manual durante a agendada:** recusada com código 3.
- **Falha simulada:** com o CNPq respondendo 404 e o banco desligado, a CAPES foi coletada, as duas falhas ficaram registradas e a execução seguinte importou o JSON da CAPES sem acessar o site. Essa simulação revelou que o erro do importador saía sem o motivo; agora ele traz o código (`ECONNREFUSED`).

## Melhorias após o MVP, por prioridade

| # | Melhoria | Por quê |
| --- | --- | --- |
| 1 | Tela de revisão com controle de acesso (validar editais e resolver duplicatas) | Sem ela, quase nenhum prazo chega a "Confirmado"; a coleta recorrente só aumenta a fila |
| 2 | Prazos da CAPES (datas por extenso, edital vigente de cada programa) | **Feito** em 10/12/2026: 30 dos 32 editais têm prazo ([regras](PRAZO_PENDENCIAS_SPRINT_8.md#prazos-da-capes)) |
| 3 | Aviso ativo de falhas (e-mail ou mensagem a partir de `alertas` e `situacao`) | Hoje alguém precisa abrir o histórico para saber |
| 4 | Rodar em um servidor, com backup do banco | A tarefa depende deste computador ligado e com a sessão aberta |
| 5 | Pendências estruturadas e divergência página × PDF (item 2 da [Sprint 8](PRAZO_PENDENCIAS_SPRINT_8.md)) | Também corrige o motivo "a data não aparece mais na publicação", mostrado quando a página só estava fora do ar |
| 6 | Evento para editais que saem da listagem | Hoje só há o aviso de verificação antiga |
| 7 | Integração contínua (testes a cada push) | Os testes dependem de alguém executá-los |
| 8 | Recusar a importação de um JSON mais antigo que a última coleta | Uma reimportação manual errada pode reverter dados |
| 9 | FAPERJ e outras fontes | Melhor depois que as atuais estiverem estáveis |
| 10 | Categoria declarada pela fonte (item 3 da Sprint 8) | Feito na Sprint 10: [`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md) |
| 11 | Filas (Redis, Celery) e coleta em paralelo | Só se volume, duração ou concorrência exigirem |
