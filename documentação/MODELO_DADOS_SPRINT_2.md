# Modelo de dados inicial

**Registro da Sprint 2 — dezembro de 2026**

O banco inicial representa somente o necessário para catalogar editais e manter o vínculo com a publicação oficial: instituições, as fontes que elas mantêm, os editais encontrados nessas fontes e os documentos de cada edital. A implementação está em [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma) e na migration [`modelo_inicial`](../backend/prisma/migrations/20261210120000_modelo_inicial/migration.sql).

## Diagrama entidade-relacionamento

```mermaid
erDiagram
    INSTITUICAO ||--o{ FONTE : "mantém"
    FONTE ||--o{ EDITAL : "publica"
    EDITAL ||--o{ DOCUMENTO : "possui"

    INSTITUICAO {
        int id PK
        text nome UK "obrigatório"
        text sigla UK
        char2 uf "somente instituições estaduais"
        text site_url
    }

    FONTE {
        int id PK
        int instituicao_id FK "obrigatório"
        text nome "obrigatório"
        text url UK "obrigatório"
        enum tipo_acesso "HTML | API | FEED"
        bool ativa
        text observacoes
        timestamp ultima_verificacao_em
    }

    EDITAL {
        int id PK
        int fonte_id FK "obrigatório"
        text titulo "obrigatório"
        text descricao
        enum categoria "PESQUISA | BOLSA | FOMENTO | OUTRA"
        enum situacao "ABERTO | ENCERRADO | SUSPENSO | CANCELADO"
        date data_publicacao
        date data_inicio_inscricoes
        date data_fim_inscricoes
        text url_origem "obrigatório"
        timestamp ultima_verificacao_em
        enum estado_validacao "PENDENTE | VALIDADO | REQUER_REVISAO"
    }

    DOCUMENTO {
        int id PK
        int edital_id FK "obrigatório"
        text titulo
        enum tipo "EDITAL | RETIFICACAO | ANEXO | RESULTADO | OUTRO"
        text url "obrigatório, único por edital"
        date data_publicacao
    }
```

Todas as tabelas têm também `criado_em` e `atualizado_em`, omitidos do diagrama.

## Decisões

- **Campos desconhecidos ficam ausentes.** Somente identificação e rastreabilidade são obrigatórias: nome da instituição, URL da fonte, título e URL de origem do edital e URL do documento. Categoria, situação e datas são opcionais e não têm valor padrão, para que o sistema nunca apresente uma informação que não constava na publicação. A exceção é `estado_validacao`, que descreve o processo interno e começa como `PENDENTE`.
- **A instituição do edital vem da fonte.** O edital referencia apenas a fonte em que foi encontrado; a instituição é obtida por `edital → fonte → instituição`, sem duplicar a chave e sem risco de as duas divergirem.
- **Exclusões protegem o histórico.** Não é possível excluir uma instituição que ainda tenha fontes nem uma fonte que ainda tenha editais (`ON DELETE RESTRICT`). Documentos pertencem ao edital e são excluídos com ele (`ON DELETE CASCADE`).
- **Datas sem horário.** As datas do edital usam o tipo `DATE`, porque as publicações nem sempre informam horário. `ultima_verificacao_em` registra o momento exato da verificação.
- **Restrições no banco.** Além das chaves e dos valores únicos, a migration acrescenta restrições `CHECK` que o Prisma não expressa: textos obrigatórios não podem ser vazios, URLs devem começar com `http://` ou `https://`, a UF deve ter duas letras maiúsculas e o fim das inscrições não pode ser anterior ao início. Valores ausentes satisfazem essas regras.
- **Sem relações N:N por enquanto.** Nenhum requisito do MVP exige que um edital pertença a várias fontes ou categorias. Caso isso se confirme, a mudança será feita por uma tabela associativa em nova migration.

## Fora do modelo inicial

Usuários, perfis, alertas e preferências não fazem parte do MVP e não foram modelados. Também ficaram para quando a coleta real estiver em andamento (os três itens abaixo foram implementados na Sprint 5; ver [`PERSISTENCIA_SPRINT_5.md`](PERSISTENCIA_SPRINT_5.md)):

- identificação de duplicatas entre coletas (por exemplo, por número oficial do edital ou por `url_origem` dentro da fonte);
- histórico de alterações de prazo, retificação e situação, que hoje é representado apenas pelos documentos do tipo `RETIFICACAO` e `RESULTADO`;
- registro de cada execução do coletor.

## Dados de teste

O seed ([`backend/prisma/seed.js`](../backend/prisma/seed.js)) cadastra as três fontes piloto da Sprint 1 (CNPq, CAPES e FAPERJ) e três editais fictícios, identificados pelo prefixo `[Teste]` e por URLs no domínio reservado `.invalid`:

| Edital | Caso representado |
| --- | --- |
| Chamada de apoio a projetos de pesquisa (CNPq) | Registro completo e validado, com edital, anexo e retificação |
| Edital de bolsas de doutorado sanduíche (CAPES) | Registro parcial: sem situação e sem período de inscrições |
| Programa estadual de apoio à pesquisa (FAPERJ) | Registro mínimo marcado para revisão, com documento sem tipo nem título |

Os testes em [`backend/test/modelo.test.js`](../backend/test/modelo.test.js) verificam os critérios de conclusão da sprint diretamente no banco, cada um em uma transação desfeita ao final.
