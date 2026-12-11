# Centralizador de Editais Científicos

Projeto para reunir oportunidades científicas publicadas por instituições oficiais, organizar suas informações e manter acesso à publicação de origem. O escopo e as fontes piloto estão em [`documentação/ESCOPO_MVP_SPRINT_1.md`](documentação/ESCOPO_MVP_SPRINT_1.md); o modelo de dados está em [`documentação/MODELO_DADOS_SPRINT_2.md`](documentação/MODELO_DADOS_SPRINT_2.md); o primeiro coletor está descrito em [`documentação/COLETOR_SPRINT_3.md`](documentação/COLETOR_SPRINT_3.md); a extração e a validação dos editais estão em [`documentação/EXTRACAO_SPRINT_4.md`](documentação/EXTRACAO_SPRINT_4.md); a gravação no banco, a deduplicação, o histórico e a segunda fonte (CAPES) estão em [`documentação/PERSISTENCIA_SPRINT_5.md`](documentação/PERSISTENCIA_SPRINT_5.md); a API de consulta está em [`documentação/API_SPRINT_6.md`](documentação/API_SPRINT_6.md); a interface de pesquisa está em [`documentação/INTERFACE_SPRINT_7.md`](documentação/INTERFACE_SPRINT_7.md); o filtro e a ordenação pela situação do prazo estão em [`documentação/PRAZO_PENDENCIAS_SPRINT_8.md`](documentação/PRAZO_PENDENCIAS_SPRINT_8.md); a coleta periódica, os logs e o tratamento de falhas estão em [`documentação/AUTOMACAO_SPRINT_9.md`](documentação/AUTOMACAO_SPRINT_9.md); a classificação por categoria e área está em [`documentação/CLASSIFICACAO_SPRINT_10.md`](documentação/CLASSIFICACAO_SPRINT_10.md); as fontes FAPERJ, FAPESP, PMESP e IME estão em [`documentação/NOVAS_FONTES_SPRINT_11.md`](documentação/NOVAS_FONTES_SPRINT_11.md). Para operar o projeto no dia a dia, acrescentar uma fonte ou investigar uma falha, use [`documentação/OPERACAO.md`](documentação/OPERACAO.md).

## Requisitos

- Node.js 22.18 ou superior (o backend executa TypeScript diretamente, sem etapa de compilação)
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

   `npm install` também gera o Prisma Client em `backend/src/generated/`. `npm test` verifica os relacionamentos e as restrições do banco, a deduplicação, o importador da coleta e a API, sem alterar os dados existentes.

4. Inicie a API (dentro de `backend/`):

   ```powershell
   npm start
   ```

5. Acesse `http://localhost:3000/` para ver a lista de endpoints e, por exemplo, `http://localhost:3000/editais?prazo=aberto&ordenar=prazo` para os editais com inscrições abertas. Os parâmetros, as respostas e os erros estão em [`documentação/API_SPRINT_6.md`](documentação/API_SPRINT_6.md).
O backend lê `PORT`, `DATABASE_URL` e, opcionalmente, `DIRECT_URL` do ambiente (ou de `.env`) e usa `3000` como porta padrão.

6. Com a API rodando, inicie a interface em outro terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

   Acesse `http://localhost:5173/`. Em desenvolvimento, o Vite encaminha `/api` para a porta 3000. Em `frontend/`, `npm test`, `npm run lint` e `npm run build` testam, verificam e geram a versão de produção; os testes da interface não precisam de banco. Detalhes em [`documentação/INTERFACE_SPRINT_7.md`](documentação/INTERFACE_SPRINT_7.md).

## Coletor

O coletor lê as chamadas abertas do CNPq, a seção "Editais Abertos" da CAPES, a lista de editais da FAPERJ, as chamadas abertas da FAPESP e os concursos da Polícia Militar de São Paulo (PMESP) e do Instituto Militar de Engenharia (IME), incluindo a página e o PDF de cada edital, e converte cada um no formato comum descrito na documentação da Sprint 4. Cada campo indica se foi encontrado, está ausente ou é incerto, com o trecho e a URL de origem, e cada edital recebe um estado de validação. O resultado de cada fonte é gravado em JSON e importado no banco pelo backend (Prisma). Editais já gravados são reconhecidos, as alterações ficam no histórico e possíveis duplicatas são sinalizadas para revisão, conforme a documentação da Sprint 5.

O banco precisa estar configurado e com as migrations aplicadas (passos 1 a 3 acima). Na raiz do projeto:

```powershell
python -m pip install -r coletor/requirements.txt
python coletor/main.py
python -m unittest discover -s coletor
```

No Windows, `py -3` pode substituir `python`. Cada execução grava `coletor/saida/<fonte>-<data e hora>.json`, importa o arquivo no banco e registra o andamento em `coletor/logs/`; as duas pastas ficam fora do Git. Executar de novo não cria cópias dos editais, e o mesmo arquivo não é importado duas vezes. O processo termina com código 1 se alguma fonte não puder ser coletada ou importada, e com 3 se já houver outra coleta em andamento. Opções:

| Opção | Uso |
| --- | --- |
| `--fonte cnpq capes` | Coleta só as fontes indicadas (padrão: todas) |
| `--agendado` | Coleta só as fontes cujo intervalo venceu; é o modo da tarefa periódica |
| `--sem-detalhes` | Lê só a listagem, sem abrir cada edital (só título, número e link; os editais novos ficam `INCOMPLETO` e os já gravados não são alterados) |
| `--sem-pdf` | Não baixa o PDF dos editais (sem valor global, sem hash do documento e sem conferência das datas) |
| `--sem-cache` | Baixa todos os PDFs, mesmo os que a fonte informa não terem mudado |
| `--saida PASTA` | Grava o JSON em outra pasta |
| `--sem-banco` | Só grava o JSON; ele pode ser importado depois com `npm run coleta:importar` |

O JSON também traz um `resumo` com quantos editais têm cada campo encontrado, incerto ou ausente. Os testes usam HTML de exemplo, PDFs gerados em memória e um servidor HTTP local; não acessam a internet. Resultados reais estão em [`coletor/exemplos/`](coletor/exemplos/).

### Coleta periódica

No Windows, registre a tarefa no Agendador de Tarefas (não precisa de administrador):

```powershell
powershell -ExecutionPolicy Bypass -File coletor\agendar.ps1            # registra ou atualiza
powershell -ExecutionPolicy Bypass -File coletor\agendar.ps1 -Remover   # remove
python coletor/historico.py                                             # últimas coletas e próximos horários
```

A tarefa roda a cada hora, mas só acessa as fontes cujo intervalo venceu: CNPq a cada 12 h e as demais a cada 24 h. No Linux, use o cron com o mesmo comando (`main.py --agendado`), como descrito em [`documentação/OPERACAO.md`](documentação/OPERACAO.md).

## Banco de dados

O schema fica em [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma) e as migrations versionadas em [`backend/prisma/migrations/`](backend/prisma/migrations/). Comandos disponíveis em `backend/`:

| Comando | Uso |
| --- | --- |
| `npm run db:migrate` | Cria uma nova migration a partir de mudanças no schema e a aplica (desenvolvimento) |
| `npm run db:deploy` | Aplica as migrations pendentes, sem criar novas |
| `npm run db:seed` | Insere os dados de teste; pode ser executado mais de uma vez |
| `npm run db:generate` | Regera o Prisma Client após alterar o schema |
| `npm run db:studio` | Abre o Prisma Studio para consultar os registros e resolver duplicatas |
| `npm run typecheck` | Verifica os tipos do código TypeScript da API |
| `npm run coleta:importar -- ARQUIVO.json` | Importa no banco um JSON gravado pelo coletor (o coletor já faz isso, exceto com `--sem-banco`) |
| `npm run coleta:historico` | Lista as últimas coletas e as possíveis duplicatas pendentes de revisão |
| `npm run coleta:historico -- ID` | Mostra os documentos e o histórico de alterações de um edital |
| `npm run editais:classificar` | Reclassifica os editais por categoria e área (`-- --simular` só mostra; `-- --edital ID --areas ...` corrige um) |

As migrations contêm restrições `CHECK` escritas manualmente, pois o Prisma não as representa no schema. Ao criar novas migrations, mantenha essas restrições. Para testar o importador, `npm test` grava e depois apaga os registros de uma fonte de teste (domínio `.invalid`).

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

### Publicação (Vercel e Supabase)

O passo a passo para publicar a interface e a API na Vercel, com o banco no Supabase, está em [`documentação/DEPLOY.md`](documentação/DEPLOY.md).

## Estrutura

```text
backend/       API REST (Express + TypeScript), importador da coleta, schema Prisma e migrations
coletor/       coletor Python (Requests + BeautifulSoup); um módulo por fonte em fontes/
documentação/  documentação do projeto e decisões do MVP
frontend/      interface de pesquisa (Vite + React + TypeScript), consome a API
```

## Próximos passos

Criar uma forma de revisar editais e resolver as possíveis duplicatas sem acessar o banco, e avaliar uma categoria própria para concursos. As limitações conhecidas estão nos documentos de cada sprint, em [`documentação/`](documentação/).
