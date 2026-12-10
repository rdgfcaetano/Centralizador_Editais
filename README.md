# Centralizador de Editais Científicos

Projeto para reunir oportunidades científicas publicadas por instituições oficiais, organizar suas informações e manter acesso à publicação de origem. O escopo e as fontes piloto estão em [`documentação/ESCOPO_MVP_SPRINT_1.md`](documentação/ESCOPO_MVP_SPRINT_1.md); o modelo de dados está em [`documentação/MODELO_DADOS_SPRINT_2.md`](documentação/MODELO_DADOS_SPRINT_2.md); o primeiro coletor está descrito em [`documentação/COLETOR_SPRINT_3.md`](documentação/COLETOR_SPRINT_3.md); a extração e a validação dos editais estão em [`documentação/EXTRACAO_SPRINT_4.md`](documentação/EXTRACAO_SPRINT_4.md).

## Requisitos

- Node.js 22.18 ou superior (o backend importa o Prisma Client gerado em TypeScript sem etapa de compilação)
- PostgreSQL 15 ou superior
- Python 3.10 ou superior
- Git

## Executar localmente

1. Copie `.env.example` para `.env` na raiz do projeto e ajuste `DATABASE_URL` com o usuário, a senha e a porta do seu PostgreSQL.
2. Crie o banco indicado em `DATABASE_URL` (por padrão, `centralizador_editais`):

   ```powershell
   psql -U postgres -c "CREATE DATABASE centralizador_editais"
   ```

3. Instale as dependências do backend, aplique as migrations e insira os dados de teste:

   ```powershell
   cd backend
   npm install
   npm run db:deploy
   npm run db:seed
   npm test
   ```

   `npm install` também gera o Prisma Client em `backend/src/generated/`. `npm test` verifica os relacionamentos e as restrições do banco sem alterar os dados.

4. Inicie a API de teste (dentro de `backend/`):

   ```powershell
   npm start
   ```

5. Acesse `http://localhost:3000/` no navegador. Para verificar o endpoint de saúde, acesse `http://localhost:3000/health`.
O backend lê `PORT`, `DATABASE_URL` e, opcionalmente, `DIRECT_URL` do ambiente (ou de `.env`) e usa `3000` como porta padrão.

## Coletor

O coletor acessa a página de chamadas abertas do CNPq, lê a página e o PDF de cada chamada e grava os editais em JSON, no formato comum descrito na documentação da Sprint 4. Cada campo indica se foi encontrado, está ausente ou é incerto, com o trecho e a URL de origem, e cada edital recebe um estado de validação. Ele é independente do backend e ainda não usa o banco. Na raiz do projeto:

```powershell
python -m pip install -r coletor/requirements.txt
python coletor/main.py
python -m unittest discover -s coletor
```

No Windows, `py -3` pode substituir `python`. Cada execução grava `coletor/saida/cnpq-<data e hora>.json` e acrescenta o andamento a `coletor/logs/coletor.log`; as duas pastas ficam fora do Git. O processo termina com código 1 se a fonte não puder ser coletada. Opções:

| Opção | Uso |
| --- | --- |
| `--sem-detalhes` | Lê só a listagem, sem abrir cada chamada (só título, número e link; os editais ficam `INCOMPLETO`) |
| `--sem-pdf` | Não baixa o PDF das chamadas (sem valor global e sem conferência das datas) |
| `--saida PASTA` | Grava o JSON em outra pasta |

O JSON também traz um `resumo` com quantos editais têm cada campo encontrado, incerto ou ausente. Os testes usam HTML de exemplo e PDFs gerados em memória e não acessam a rede. Um resultado real está em [`coletor/exemplos/cnpq.json`](coletor/exemplos/cnpq.json).

## Banco de dados

O schema fica em [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma) e as migrations versionadas em [`backend/prisma/migrations/`](backend/prisma/migrations/). Comandos disponíveis em `backend/`:

| Comando | Uso |
| --- | --- |
| `npm run db:migrate` | Cria uma nova migration a partir de mudanças no schema e a aplica (desenvolvimento) |
| `npm run db:deploy` | Aplica as migrations pendentes, sem criar novas |
| `npm run db:seed` | Insere os dados de teste; pode ser executado mais de uma vez |
| `npm run db:generate` | Regera o Prisma Client após alterar o schema |
| `npm run db:studio` | Abre o Prisma Studio para consultar os registros |

A migration inicial contém restrições `CHECK` escritas manualmente, pois o Prisma não as representa no schema. Ao criar novas migrations, mantenha essas restrições.

### Banco na nuvem (Neon)

O backend funciona com qualquer PostgreSQL gerenciado. O [Neon](https://neon.tech) tem plano gratuito suficiente para o MVP (os editais guardam metadados e links, não os PDFs).

1. Crie uma conta e um projeto no Neon (região mais próxima: `AWS São Paulo`, se disponível).
2. No painel, em **Connect**, copie duas connection strings:
   - **com** "Connection pooling" ativado (host contém `-pooler`) → `DATABASE_URL`, usada pela API e pelo coletor;
   - **sem** "Connection pooling" → `DIRECT_URL`, usada apenas pelas migrations.
3. No `.env`, preencha as duas variáveis. Troque o final `?sslmode=require&channel_binding=require` por `?sslmode=verify-full`, que é o modo aceito pelo driver `pg` sem avisos:

   ```env
   DATABASE_URL="postgresql://USUARIO:SENHA@ep-xxxx-pooler.sa-east-1.aws.neon.tech/neondb?sslmode=verify-full"
   DIRECT_URL="postgresql://USUARIO:SENHA@ep-xxxx.sa-east-1.aws.neon.tech/neondb?sslmode=verify-full"
   ```

4. Em `backend/`, aplique o schema e, se quiser, os dados de teste:

   ```powershell
   npm run db:deploy
   npm run db:seed
   ```

No plano gratuito o banco é suspenso após alguns minutos sem uso e volta sozinho na próxima conexão; a primeira consulta depois disso demora um pouco mais. Nunca versione o `.env` com essas credenciais; em serviços de hospedagem, configure `DATABASE_URL` e `DIRECT_URL` como variáveis de ambiente.

## Estrutura

```text
backend/       API HTTP mínima em Node.js, schema Prisma e migrations
coletor/       coletor Python (Requests + BeautifulSoup); um módulo por fonte em fontes/
documentação/  documentação do projeto e decisões do MVP
frontend/      reservado para a sprint de interface
```

## Próximos passos

Gravar as publicações coletadas no banco, evitando duplicatas, e acrescentar as demais fontes piloto. As limitações conhecidas do coletor estão em [`documentação/COLETOR_SPRINT_3.md`](documentação/COLETOR_SPRINT_3.md) e os pontos em aberto do modelo de dados em [`documentação/MODELO_DADOS_SPRINT_2.md`](documentação/MODELO_DADOS_SPRINT_2.md).
