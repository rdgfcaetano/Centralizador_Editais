# Primeiro coletor de dados

**Registro da Sprint 3 — dezembro de 2026**

O coletor acessa a página oficial de chamadas abertas do CNPq, identifica as publicações candidatas a edital e grava título, URL de origem e data de publicação em um arquivo JSON para inspeção. Ele ainda não grava no banco de dados. O código está em [`coletor/`](../coletor/) e um resultado real está em [`coletor/exemplos/cnpq.json`](../coletor/exemplos/cnpq.json).

## Escolha da fonte-piloto

As três fontes piloto da Sprint 1 foram inspecionadas manualmente em 10/12/2026:

| Fonte | Estrutura encontrada | Feed ou API | Decisão |
| --- | --- | --- | --- |
| CNPq — [Chamadas abertas](https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas) | Listagem Plone padronizada: um `article` por chamada, com link em `h2.tileHeadline a`. Paginação com 5 itens por página. | Não encontrado (`/RSS` responde 404) | **Fonte-piloto** |
| CAPES — [Editais e resultados](https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/) | Mesma plataforma gov.br, mas a página lista programas permanentes junto com editais, sem data e sem distinção entre eles. | Não encontrado | Segunda fonte, depois de definir como separar programas de editais |
| FAPERJ — [Lista de editais](https://www.faperj.br/?id=28.5.7) | Texto livre editado à mão: um único `div` com títulos em `<strong>`, prazos riscados (`line-through`) substituídos por novas datas, erratas e resultados no mesmo bloco e títulos divididos entre dois links. | `/rss.php` existe, mas traz **notícias**, não editais | Requer extração específica e revisão manual; fica para depois |

O CNPq foi escolhido porque tem a estrutura mais regular e só lista chamadas, de modo que cada item já é uma publicação candidata. O RSS da FAPERJ é um bom exemplo de quando o feed *não* substitui o scraping: ele é estável e tem datas, mas cobre outro tipo de conteúdo.

## Condições de acesso

- **robots.txt:** o de `www.gov.br` não restringe `/cnpq/` para nenhum agente e não define `Crawl-delay`. O coletor lê o robots.txt antes da primeira requisição a cada site e não prossegue se não conseguir obtê-lo.
- **Identificação:** as requisições usam um `User-Agent` próprio com o endereço do repositório, em vez de se passar por navegador.
- **Ritmo:** há no mínimo 1 segundo entre requisições ao mesmo site, ou o `Crawl-delay` do robots.txt, se for maior. Uma coleta completa faz 14 requisições (robots.txt, 3 páginas de listagem e 11 páginas de chamada) e leva cerca de 15 segundos.
- **Não é preciso JavaScript:** a listagem vem pronta no HTML, então Requests e BeautifulSoup bastam; Scrapy e Playwright não foram necessários.

## Funcionamento

1. Lê a listagem ordenada alfabeticamente (`?sort_on=sortable_title`) e segue o link "Próximo" (`a.proximo`) até a última página, com limite de 20 páginas.
2. De cada item, extrai o título (sem espaços repetidos nem caracteres invisíveis) e o link, convertido em URL absoluta sem fragmento.
3. Abre a página de cada chamada e lê a data de "Publicado em" (`.documentPublished .value`). Com `--sem-detalhes`, esta etapa é pulada e a data fica `null`.
4. Grava `coletor/saida/cnpq-<data e hora>.json` e registra o andamento em `coletor/logs/coletor.log`. As duas pastas ficam fora do Git.

### Tratamento de falhas

| Situação | Comportamento |
| --- | --- |
| Timeout, falha de conexão, HTTP 429 ou 5xx | Até 3 tentativas, com espera crescente (2 s e 4 s) |
| Outros HTTP 4xx ou resposta que não é HTML | Erro imediato, sem nova tentativa |
| URL proibida pelo robots.txt | Erro, sem requisição |
| `#results` ausente na listagem | Erro de estrutura: a página provavelmente mudou |
| Listagem vazia, item sem título ou link, chamada repetida, data não encontrada | Aviso no log e no JSON; a coleta continua |
| Falha na página de uma chamada | Erro registrado; a chamada é mantida sem data e a coleta termina como `parcial` |
| Falha na primeira página da listagem | Coleta `falha`; o JSON é gravado mesmo assim e o processo sai com código 1 |

O campo `situacao` do JSON vale `sucesso`, `parcial` ou `falha`, e os campos `erros` e `avisos` listam cada ocorrência.

## Limitações encontradas

- **A ordenação padrão da listagem é instável.** Por relevância, a página 3 repetia a chamada 33/2026 da página 1 e a 31/2026 não aparecia em nenhuma página. A ordenação alfabética retornou as 11 chamadas sem repetição. O coletor também descarta URLs repetidas e registra um aviso, caso o problema volte.
- **A listagem não informa datas.** Por isso o coletor faz uma requisição extra por chamada.
- **`data_publicacao` é a data da página no portal, não do edital.** A chamada 27/2026, por exemplo, aparece como publicada em 04/12/2026, depois da 39/2026. É provável que a página tenha sido recriada. Prazos de inscrição só constam no texto ou no PDF da chamada e ainda não são extraídos.
- **Só chamadas abertas.** Encerradas e resultados ficam em outras páginas do CNPq e não são acompanhados.
- **Os seletores dependem do tema gov.br.** Uma mudança de layout aparece como erro de estrutura ou como aviso de listagem vazia, não como dados errados. Ainda assim, alguém precisa ler o log.
- **Sem integração com o banco.** Comparar com coletas anteriores, evitar duplicatas e gravar nas tabelas `editais` e `documentos` fica para a próxima etapa.
