# Escopo do MVP e fontes piloto

**Registro da Sprint 1 — dezembro de 2026**

## Recorte inicial

O MVP será um catálogo público de chamadas e editais oficiais brasileiros de pesquisa científica, bolsas e fomento à pesquisa. O primeiro público são estudantes, pesquisadores e equipes de instituições de ensino e pesquisa que precisam localizar oportunidades e consultar os prazos e documentos originais.

Na primeira versão, o sistema deverá cadastrar fontes oficiais, localizar publicações, guardar os dados básicos disponíveis, permitir busca e filtros e exibir a ligação para a fonte oficial. A situação e os prazos só serão apresentados como confirmados quando houver evidência na publicação. Casos incompletos ou ambíguos devem ser marcados para revisão.

### Incluído no MVP

- Chamadas públicas e editais de pesquisa, bolsas e fomento científico.
- Instituições brasileiras de alcance nacional e fundações estaduais de amparo à pesquisa.
- Título, instituição, categoria, datas identificadas, situação, URL oficial e documentos associados, quando disponíveis.
- Consulta pública, busca e filtros básicos após a implementação da API e da interface.

### Fora do MVP

- Oportunidades de emprego, eventos sem chamada de pesquisa, concursos e editais de compras públicas. (Em 10/12/2026, os concursos militares passaram a fazer parte do escopo; ver [`NOVAS_FONTES_SPRINT_11.md`](NOVAS_FONTES_SPRINT_11.md).)
- Recomendação personalizada, contas de usuário e notificações.
- Extração automática com IA como fonte de verdade, OCR obrigatório ou publicação automática de dados ambíguos.
- Cobertura exaustiva de instituições ou garantia de elegibilidade; a fonte oficial permanece determinante.

## Fontes piloto propostas

As três fontes abaixo cobrem páginas de chamadas nacionais, páginas nacionais de editais e uma fundação estadual. Na inspeção inicial, todas são páginas HTML públicas; alguns registros apontam para PDFs, que são documentos de cada publicação, não o mecanismo de acesso à listagem.

| Instituição | Fonte oficial | Acesso inicial | Observações |
| --- | --- | --- | --- |
| Conselho Nacional de Desenvolvimento Científico e Tecnológico (CNPq) | [Chamadas abertas](https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas) | HTML | Página oficial com busca e listagem de chamadas abertas. Validar paginação, estabilidade dos seletores e eventual API antes de implementar o coletor. |
| Coordenação de Aperfeiçoamento de Pessoal de Nível Superior (CAPES) | [Editais e resultados CAPES](https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/) | HTML | Página oficial lista editais abertos e links para páginas ou documentos. Confirmar o escopo de cada item e a forma de identificar encerramentos. |
| Fundação Carlos Chagas Filho de Amparo à Pesquisa do Estado do Rio de Janeiro (FAPERJ) | [Lista de editais](https://www.faperj.br/?id=28.5.7) | HTML | Página oficial de fundação estadual com editais e chamadas. A própria FAPERJ também divulga boletim por assinatura; a coleta piloto deve começar pela lista pública. |

As fontes são uma seleção inicial para validar formatos e fluxo, não um compromisso de cobertura ou uma afirmação de que ofereçam API/feed. Antes da coleta automatizada, revisar termos e condições de acesso, limites de requisição, robots.txt quando aplicável, paginação e mudanças de estrutura. Preferir APIs ou feeds oficiais se forem identificados.

## Decisões técnicas registradas

- Começar por partes, em um repositório único: backend e coletor são preparados nesta sprint; a pasta `frontend/` fica reservada para a sprint de interface.
- Backend de teste em Node.js usando o módulo HTTP nativo, sem framework ou dependências nesta etapa.
- Coletor em Python, também sem dependências nesta etapa. A coleta real começa na Sprint 3.
- `.env.example` documenta a porta local; `.env` e segredos ficam fora do Git.
- Banco de dados, ORM, framework web e estratégia de implantação permanecem em aberto para as sprints seguintes.
- Dados identificados automaticamente não serão tratados como confirmados sem validação adequada.

## Questões para validar

- A prioridade geográfica deve permanecer nacional ou começar por algumas regiões/estados?
- Bolsas individuais e chamadas dirigidas exclusivamente a instituições entram juntas no catálogo?
- Qual evidência e quais campos mínimos serão exigidos antes de publicar um registro?
- Há endpoints estruturados ou feeds oficiais adequados para substituir ou complementar alguma listagem HTML?
- Como representar prazo prorrogado, retificação, suspensão e resultado sem perder o histórico?

## Referências verificadas em dezembro de 2026

- CNPq, [Busca de Chamadas Abertas](https://www.gov.br/cnpq/pt-br/chamadas/Busca_abertas).
- CAPES, [Editais e resultados CAPES](https://www.gov.br/capes/pt-br/assuntos/editais-e-resultados-capes/).
- FAPERJ, [Lista de editais](https://www.faperj.br/?id=28.5.7) e [FAQ sobre divulgação de editais](https://www.faperj.br/FAQ.phtml?id=39.5.2).
