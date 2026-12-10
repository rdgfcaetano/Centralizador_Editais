# Categoria e áreas dos editais

## Objetivo

Separar os editais também pelo assunto ("Educação", "Tecnologia", "História"...) e preencher a categoria, que nos 43 editais reais aparecia como "Categoria não informada" porque o coletor nunca a preencheu.

| Campo | Responde a | Valores |
| --- | --- | --- |
| `categoria` (um) | Que tipo de apoio é? | `BOLSA`, `PESQUISA`, `FOMENTO`, `OUTRA` |
| `areas` (nenhum, um ou vários) | Sobre o que é? | `ARTES`, `DIREITO`, `EDUCACAO`, `EXATAS_ENGENHARIAS`, `HISTORIA`, `HUMANAS_SOCIAIS`, `MEIO_AMBIENTE`, `MILITAR`, `SAUDE`, `TECNOLOGIA`, `TODAS` |

Critério da categoria:

- **Bolsa:** apoio a uma pessoa (bolsa, cátedra, professor visitante, doutorado sanduíche).
- **Pesquisa:** apoio a projetos ou redes de pesquisa.
- **Fomento:** apoio a eventos, cursos, turmas, formação e intercâmbio.
- **Outra:** prêmios, propostas de curso novo, novação, estudos.

## Mudança de decisão

A Sprint 8 tinha decidido não classificar a categoria por palavra-chave, só quando a fonte a declarasse. Na prática, só a CAPES declara ("Tipo de programa"), e só em parte das páginas. A pedido do responsável pelo projeto, em 10/12/2026, a classificação passou a usar também o texto. Os cuidados da decisão anterior foram mantidos:

- o que a fonte declara vale mais que a dedução;
- toda classificação guarda, em `evidencias`, o trecho que a justifica e se foi declarada ou deduzida, e a página do edital mostra esse trecho;
- sem indício no texto, o campo fica vazio. Não há valor padrão.

## Regras

Ficam em [`classificacao.js`](../backend/src/persistencia/classificacao.js) e usam só o título, a descrição e os títulos dos documentos gravados, sem acessar a fonte.

1. **Categoria:** vale o primeiro indício, nesta ordem: tipo declarado, título, descrição, títulos dos documentos.
2. **Áreas:** todas as que tiverem indício no título ou na descrição.
3. **`TODAS`:** só quando o texto diz isso ("todas as áreas de conhecimento") e não há um assunto específico.

As expressões são específicas de propósito. "Tecnologia", "educação", "direito" e "militar" sozinhos aparecem em "ciência, tecnologia e inovação", "Ministério da Educação", "instituições de direito público" e "quitação com o serviço militar". Os testes cobrem esses casos.

## Quando roda

- **Na importação de cada coleta**, para editais novos e existentes. Uma mudança gera um evento no histórico, mas não conta como edital alterado, porque a fonte pode não ter mudado.
- **Pelo comando**, depois de mudar as regras. Em `backend/`:

```bash
npm run editais:classificar -- --simular   # mostra o que mudaria, sem gravar
npm run editais:classificar
```

## Correção manual

```bash
npm run editais:classificar -- --edital 12 --areas HISTORIA,EDUCACAO --categoria BOLSA
npm run editais:classificar -- --edital 12 --areas NENHUMA
npm run editais:classificar -- --edital 12 --automatico   # volta à classificação automática
```

Os campos corrigidos ficam em `classificacao_manual` e não são alterados pelas próximas coletas. Um valor editado direto no Prisma Studio não recebe essa marca e será recalculado. Editais `VALIDADO` também não são reclassificados.

## API e interface

- Cada edital traz `areas`; `GET /editais` e `GET /editais/facetas` aceitam `area=HISTORIA,EDUCACAO` (combinados com OU).
- A faceta `area` conta um edital em cada uma de suas áreas, então a soma pode passar do total.
- A interface tem o filtro "Área" e mostra as áreas no card e na página do edital. Áreas sem editais não aparecem no filtro.

## Resultado em 10/12/2026 (46 editais, 3 deles de teste)

| Área | Editais | Categoria | Editais |
| --- | --- | --- | --- |
| Educação | 7 | Pesquisa | 20 |
| Meio Ambiente | 4 | Fomento | 12 |
| Todas as áreas | 4 | Bolsa | 9 |
| Exatas e Engenharias | 3 | Outra | 4 |
| Humanas e Sociais | 3 | Sem categoria | 1 |
| Tecnologia e Inovação | 3 | | |
| Direito, História, Saúde | 1 cada | | |
| Sem área identificada | 22 | | |

## Limitações

- **22 editais sem área** (19 reais). Em geral são programas de cooperação ou de bolsas que não citam um assunto nem dizem que aceitam todos. O texto do PDF pode trazer essa informação, mas hoje ele não é gravado.
- **1 edital sem categoria:** "Programa Capes/MES/Cuba - Docentes", cuja página só traz um aviso sobre o ORCID e documentos sem título.
- **Artes e Militar estão vazias**, e História tem 1 edital: CNPq e CAPES não têm hoje chamadas específicas dessas áreas. Depende de novas fontes.
- **Filtrar por uma área não inclui os de "Todas as áreas".** Para ver os dois, marque ambas.
- As regras foram conferidas com os textos do CNPq e da CAPES. Uma fonte nova pode exigir outras expressões.
