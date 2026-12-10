# Interface de pesquisa

**Registro da Sprint 7 — dezembro de 2026**

A primeira interface do projeto é uma aplicação web para encontrar editais, filtrar os resultados, abrir os detalhes e chegar à publicação oficial. Ela consome a API da Sprint 6, que ganhou duas adições: a situação do prazo em cada edital e as facetas dos filtros ([`API_SPRINT_6.md`](API_SPRINT_6.md#sprint-7-situação-do-prazo-e-facetas)).

## Executar

Com a API rodando (`npm start` em `backend/`, porta 3000), em `frontend/`:

```powershell
npm install
npm run dev          # http://localhost:5173; /api é encaminhado para a porta 3000
npm test             # Vitest + Testing Library, com a API simulada (não precisa de banco)
npm run lint         # ESLint, incluindo regras de acessibilidade (jsx-a11y)
npm run build        # verificação de tipos + build de produção em frontend/dist/
```

Em produção, `VITE_API_URL` indica o endereço público da API (veja [`frontend/.env.example`](../frontend/.env.example)). Em desenvolvimento, `API_PROXY` troca o destino do encaminhamento, se a API estiver em outra porta.

## Stack e organização

**Vite + React 19 + TypeScript + React Router 8**, com **TanStack Query** para cache, cancelamento de requisições antigas, nova tentativa e o "carregar mais". O CSS usa **CSS Modules**, e os design tokens ficam num arquivo só. As fontes (Bricolage Grotesque e Atkinson Hyperlegible) são instaladas pelo npm, sem CDN.

```text
frontend/src/
  estilos/tokens.css     design tokens: cores, tipografia, espaçamentos, raios e sombras
  app/                   rotas, layout, marca (nome e frases) e título da aba
  api/                   cliente HTTP, tipos das respostas e consultas (TanStack Query)
  busca/                 filtros ↔ URL, opções dos filtros (facetas), campo de busca e painéis
  apresentacao/          rótulos e textos: prazo, estado de validação, pendências e histórico
  componentes/           card, selo de validação, prazo, esqueletos, estados vazio/erro e ícones
  paginas/               busca (/), detalhe (/editais/:id) e página não encontrada
```

As regras de exibição ficam em `apresentacao/`, em funções puras testadas à parte: o que mostrar quando o prazo é incerto, como traduzir uma pendência. Os componentes só as aplicam.

## Páginas

- **`/` Busca.**
  - Campo de busca com debounce de 300 ms; Enter busca na hora, e menos de 2 letras mostra uma dica, sem chamar a API.
  - Filtros por instituição, categoria, prazo, situação declarada e conferência das informações.
  - Ordenação, lista de cards e "Carregar mais", 20 por vez.
- **`/editais/:id` Detalhe.**
  - Título e prazo em destaque, estado de validação com explicação e o botão "Ver publicação oficial".
  - Ficha com os campos, descrição, o que ainda precisa ser conferido (pendências), documentos (inclusive os que saíram da página oficial), histórico e aviso de possível duplicata.
  - A URL usa o id do edital, que não muda entre coletas: é estável para compartilhar e, no futuro, indexar ou pré-renderizar. As rotas são objetos do React Router ([`App.tsx`](../frontend/src/app/App.tsx)), formato que serve para migrar ao modo framework ou pré-renderizar.

### Filtros e URL

A URL é a única fonte de verdade da busca ([`busca/filtros.ts`](../frontend/src/busca/filtros.ts)). Os parâmetros têm os mesmos nomes e valores da API, e um link compartilhado abre a mesma pesquisa:

```text
/?q=inovação&instituicao=CNPq&prazo=aberto&ordenar=prazo
```

- Só vai para a URL o que difere do padrão, sempre na mesma ordem.
- Valores inválidos num link editado à mão são descartados, sem erro. Maiúsculas e minúsculas são aceitas, como na API.
- Enquanto a pessoa digita, a URL é substituída, e não empilhada, para o Voltar não passar letra por letra. Ligar um filtro cria uma entrada no histórico.
- A página do "carregar mais" não vai para a URL: o link abre a primeira página.
- As **opções dos filtros vêm de `GET /editais/facetas`**, com a contagem de cada uma. Um filtro sem dados (hoje, a situação declarada para quase todos os editais) não aparece, e um valor já escolhido continua visível mesmo com zero resultados, para poder ser removido.
- **Desktop:** painel lateral com os grupos de chips, mais uma linha de chips removíveis com o que está em uso e "Limpar tudo".
- **Celular:** botão "Filtros" com o contador de filtros ativos, que abre um painel inferior (`<dialog>` nativo: foco preso, Esc fecha e o foco volta ao botão). O painel tem "Limpar filtros" e "Ver N editais".

## Informação incerta

Regra crítica: o que não foi confirmado nunca aparece como fato. Os rótulos vêm dos campos da API e são os mesmos em todas as telas ([`apresentacao/rotulos.ts`](../frontend/src/apresentacao/rotulos.ts) e [`prazo.ts`](../frontend/src/apresentacao/prazo.ts)).

**Estado de validação** (selo com ícone e texto; só `VALIDADO` tem contorno contínuo):

| `estadoValidacao` | Rótulo | Tratamento |
| --- | --- | --- |
| `VALIDADO` | Confirmado | verde, ✓ |
| `PENDENTE` | Coleta automática (até 10/12/2026, "Pendente de revisão") | neutro, sem contorno, ícone de informação: é o caso comum, sem problema detectado |
| `REQUER_REVISAO` | Requer conferência | âmbar, tracejado, ⚠ |
| `INCOMPLETO` | Informação incompleta | neutro, tracejado, círculo incompleto |

**Prazo** (`situacaoPrazo` + `verificacaoPrazo`):

| Caso | Aparece como |
| --- | --- |
| Confirmado por uma pessoa | "Inscrições até 02/03/2027" · "Faltam 82 dias" (fundo limão, contorno contínuo) |
| Confirmado, até 7 dias | … · "Fecha em 3 dias" (selo coral preenchido, com ícone) |
| Confirmado, já passou | "Inscrições encerradas em 08/12/2026" |
| Extraído, não revisado | "Inscrições até 02/03/2027" + "Extraído automaticamente da publicação" (contorno tracejado), com o selo "Coleta automática" e o link da fonte oficial por perto |
| Extraído, até 7 dias | … + "Pode fechar em 3 dias" (coral só no contorno tracejado, em tom condicional) |
| Extraído, já passou | "Provavelmente encerrado" · "A data extraída (04/12/2026) já passou — confira na fonte oficial" |
| Data incerta | "Prazo não confirmado" · "As datas divergem entre as publicações — confira na fonte oficial" (sem data nenhuma) |
| Sem data | "Prazo não confirmado" · "Não encontramos a data na publicação — confira na fonte oficial" |

**Campos do detalhe:**
- Um campo ausente aparece como "Não informado", e no card como "Categoria não informada". Nunca fica vazio nem recebe um valor de exemplo.
- Um campo com evidência `incerto` aparece como "Não confirmado", com o motivo registrado pelo coletor.
- Quando o edital não foi validado, a ficha avisa que os dados foram extraídos automaticamente.
- As pendências do coletor ("campo incerto: data_fim_inscricoes (…)") são reescritas em linguagem simples ("Fim das inscrições: não confirmado — …"). Textos fora desse padrão aparecem como vieram.

**Fonte oficial:** todo detalhe tem o botão "Ver publicação oficial" (`urlOrigem`), que abre em nova aba. Se a URL faltar, a página diz isso e indica o site da instituição. `urlOrigem` é obrigatória no banco, então esse caso não deve ocorrer.

## Estados

| Tela | Carregando | Vazio | Erro |
| --- | --- | --- | --- |
| Busca | Esqueletos no formato dos cards; com novos filtros, a lista anterior fica visível e esmaecida | "Nada por aqui com esses filtros. Que tal tirar algum?" + Limpar filtros (sem filtros: "Ainda não tem edital por aqui" + Atualizar) | "Eita, não conseguimos carregar os editais." + Tentar de novo (e Limpar filtros, se houver) |
| Filtros | Esqueletos de chips | Grupo sem dados não aparece | "Não deu pra carregar os filtros." + Tentar de novo; a lista continua funcionando |
| Carregar mais | Dois esqueletos no fim da lista | — | Mensagem + o botão vira "Tentar de novo"; a lista já carregada fica |
| Detalhe | Esqueleto da página | — | 404: "Esse edital não existe ou saiu do ar." + Buscar outros editais; outros: Tentar de novo |
| Histórico | Linhas de esqueleto | "Nenhuma alteração registrada ainda." | Mensagem + Tentar de novo; o resto do detalhe continua |

As mensagens de erro distinguem queda de conexão (status 0) de erro do servidor. Erros 4xx não são repetidos automaticamente; os demais têm até 2 novas tentativas.

## Direção visual

O público-alvo é jovem. O visual usa violeta elétrico como cor de marca, limão como acento e fundo creme. Os títulos usam Bricolage Grotesque (display, peso 800) e o texto, Atkinson Hyperlegible, escolhida pela legibilidade. Cards e botões têm contorno de 2 px e sombra "dura", deslocada e sem desfoque, que dá personalidade sem animação. As transições se limitam a 150 ms em hover e mudanças de estado, e são desligadas com `prefers-reduced-motion`. O tom dos textos é próximo ("Bora achar seu próximo edital?", "Eita, não conseguimos…"), sem perder a precisão nas informações do edital.

- **Tokens** em [`estilos/tokens.css`](../frontend/src/estilos/tokens.css). Nome e frases da marca em [`app/marca.ts`](../frontend/src/app/marca.ts). Trocar a identidade não exige mexer nos componentes.
- **Cor com significado, sempre com texto ou ícone:**
  - coral para urgência (≤ 7 dias);
  - verde, âmbar e neutro tracejado para a validação;
  - vinho para erro de sistema, separado da urgência.
- **Hierarquia:** no card, instituição e categoria em linha pequena, depois o título (até 4 linhas) e o prazo em destaque. No detalhe, título e prazo primeiro; no celular, o bloco do prazo e o botão da fonte oficial vêm logo abaixo do título.

## Acessibilidade

- **Contraste AA** conferido par a par, com os valores nos comentários de `tokens.css`. O menor par de texto é coral sobre coral claro, com 5,4:1.
- **Teclado e foco:**
  - Navegação completa por teclado e foco visível em azul (`:focus-visible`), com 5,2:1 sobre o fundo.
  - O card é clicável inteiro pelo link do título, e o anel de foco aparece no card.
  - Link "Pular para o conteúdo" no topo.
- **Nomes acessíveis:**
  - Rótulo visível no campo de busca; `role="search"` no formulário.
  - Chips com `aria-pressed` e grupos com nome; a contagem dos chips é lida como "(33 editais)".
  - O botão de filtros diz quantos estão ativos, e cada chip removível diz o que remove ("Remover Instituição: CAPES").
  - Seções do detalhe são regiões com nome. Links externos avisam "(abre em nova aba)".
- **Anúncios para leitores de tela:**
  - Resultados anunciados por uma região `role="status"` ("12 editais encontrados. Mostrando 12.").
  - Erros com `role="alert"`; esqueletos ocultos e áreas carregando com `aria-busy`.
- **Foco depois de ações:**
  - Depois de "Carregar mais", o foco vai para o primeiro edital novo.
  - Ao abrir um edital a partir da busca, o foco vai para o título. Ao abrir a URL direto, o navegador começa do topo.
- **Celular:** alvos de toque com pelo menos 40 px e layout desde 320 px de largura, sem rolagem horizontal.

## Preparado para recomendações

O feed "Para você" e a compatibilidade com o perfil não foram implementados, mas a estrutura está pronta para recebê-los:

- `EditalCard` tem a propriedade opcional `destaque`, um espaço no topo do card para um selo como "92% compatível". Sem conteúdo, o espaço não aparece.
- A lista de resultados só recebe editais de uma consulta. Um feed pode reutilizar o card e os estados com outra fonte de dados.
- Os textos da marca e os tokens estão separados, para uma seção com identidade própria ("Para você") não exigir mudanças nos componentes.

## Verificação

- `npm test` (31 testes):
  - filtros ↔ URL: leitura, gravação, valores inválidos, sigla ou id da instituição;
  - opções vindas das facetas;
  - todas as variações do prazo, incluindo as que não podem mostrar data;
  - pendências e histórico em linguagem simples;
  - na busca: parâmetros enviados à API, chips, debounce (uma só consulta), painel mobile, vazio, erro com nova tentativa, erro só nas facetas e "carregar mais" com foco;
  - no detalhe: campo incerto e ausente, edital sem URL, documentos removidos, 404, erro com nova tentativa, falha só no histórico e foco no título.
- `npm run lint` e `npm run build`: sem erros nem avisos.
- No backend, `npm test` (45 testes) e `npm run typecheck`, sem erros.
- Conferência visual com os dados reais (46 editais) em 390 px e 1366 px:
  - a chamada 31/2026 aparece como "Prazo não confirmado";
  - a 34/2026 (fim em 04/12/2026, não revisado), como "Provavelmente encerrado";
  - a 30/2026 (fim em 11/12/2026), como "Pode fechar amanhã".

## Lacunas da API e pontos em aberto

- **Situação quase vazia.** O coletor não preenche esse campo, então só os dados do seed o têm. A categoria, que tinha o mesmo problema, e as áreas são classificadas desde a Sprint 10 ([`CLASSIFICACAO_SPRINT_10.md`](CLASSIFICACAO_SPRINT_10.md)).
- **33 editais da CAPES sem prazo.** É uma limitação da Sprint 5: o prazo deles aparece como "Prazo não confirmado".
- *(Resolvido na Sprint 8.)* **"Prazo mais próximo" começa pelos encerrados.** `ordenar=prazo` é crescente e põe primeiro as datas que já passaram. Combinado com "Prazo ainda não passou", funciona como esperado. Uma ordenação que comece pelos abertos precisaria de outro critério na API.
- *(Resolvido na Sprint 8: filtro por `situacaoPrazo` e ordenação `prazoProximo`; veja [`PRAZO_PENDENCIAS_SPRINT_8.md`](PRAZO_PENDENCIAS_SPRINT_8.md).)* **O filtro "Prazo ainda não passou" usa só a data** (`prazo=aberto`) e inclui datas incertas, que o card mostra como "Prazo não confirmado". Não há filtro por `situacaoPrazo`; um `prazo=em_breve` ajudaria a destacar o que fecha em até 7 dias.
- **Pendências são texto livre.** A tradução reconhece os dois padrões atuais do coletor. Um campo estruturado (`{ campo, tipo, motivo }`) evitaria depender do texto.
- **Os motivos das evidências trazem URLs longas de PDF.** Aparecem quebradas na ficha; um campo separado para a origem deixaria o texto mais limpo.
- **SEO.** A página é renderizada no navegador, e o título da aba muda em cada edital. Para indexação, falta pré-renderizar os detalhes (React Router em modo framework ou um passo de build), além de meta tags e dados estruturados por edital.
