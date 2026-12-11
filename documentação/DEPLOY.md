# Publicação: Vercel e Supabase

| Parte | Onde fica |
| --- | --- |
| Interface (`frontend/`) | Vercel, projeto 1 |
| API (`backend/`) | Vercel, projeto 2, do mesmo repositório |
| Banco | Supabase |
| Coletor (`coletor/`) | No computador de sempre, gravando no Supabase |

Siga a ordem: banco, API, interface, coletor. Antes, o código a publicar precisa estar no GitHub, na branch `master`, que é a que a Vercel publica.

## 1. Banco (Supabase)

1. Crie um projeto na região **South America (São Paulo)** e guarde a senha do banco. Uma senha só com letras e números evita ter de codificar caracteres na URL.
2. **Desative a Data API**: nas configurações da Data API do projeto, desligue **Enable Data API**. O projeto não a usa e, ligada, ela pode expor as tabelas por fora da nossa API, inclusive para escrita.
3. Em **Database Settings > SSL Configuration**, baixe o certificado (arquivo `.crt`).
4. Em **Connect**, copie as URLs do **Transaction pooler** (porta 6543) e do **Session pooler** (porta 5432). Copie o host de lá: ele não pode ser deduzido da região.
5. Guarde uma cópia do `.env` atual e preencha o `.env` da raiz:

   ```env
   DATABASE_URL="postgresql://postgres.REF:SENHA@HOST.pooler.supabase.com:6543/postgres"
   DIRECT_URL="postgresql://postgres.REF:SENHA@HOST.pooler.supabase.com:5432/postgres?sslmode=require"
   DATABASE_CA="-----BEGIN CERTIFICATE-----
   (conteúdo do arquivo .crt, sem espaços no início das linhas)
   -----END CERTIFICATE-----"
   ```

   Com `DATABASE_CA`, a API e o importador só se conectam por conexão cifrada e a um servidor com esse certificado. `DIRECT_URL` é usada só pelas migrations; nela a conexão é cifrada, mas o certificado não é conferido.

6. Crie as tabelas, em `backend/`:

   ```powershell
   npm run db:deploy
   ```

   Não rode `npm run db:seed`: ele insere dados de teste.

> **Atenção:** a partir daqui, os comandos do projeto usam o banco publicado. `npm test` grava e apaga registros; rode-o com o banco local:
>
> ```powershell
> $env:DATABASE_URL = "postgresql://postgres:SENHA@localhost:5432/centralizador_editais"
> npm test
> Remove-Item Env:DATABASE_URL
> ```
>
> Para `npm run db:migrate`, trocar só `DATABASE_URL` não basta, porque `DIRECT_URL` tem prioridade: volte ao `.env` local antes.

## 2. API (Vercel)

1. **Add New > Project** e importe o repositório.
2. Em **Root Directory**, escolha `backend`. O restante vem de `backend/vercel.json` (Express, região de São Paulo).
3. Em **Environment Variables**, crie `DATABASE_URL` e `DATABASE_CA` com os mesmos valores do `.env`, sem as aspas. O certificado pode ser colado com as quebras de linha. `DIRECT_URL` não é necessária.
4. Publique e abra `https://ENDERECO-DA-API/health` (a API está no ar) e `/editais` (o banco responde; a lista ainda vem vazia).

## 3. Interface (Vercel)

1. Importe o mesmo repositório em outro projeto, com **Root Directory** `frontend`.
2. Crie a variável `VITE_API_URL` com o endereço da API, por exemplo `https://ENDERECO-DA-API`, sem `/api` no final. Ela é gravada durante o build: se mudar, publique de novo.
3. Publique. Depois da primeira coleta (passo 4), abra um edital e recarregue a página: ela deve abrir de novo, sem erro 404.

## 4. Coletor

O coletor usa o mesmo `.env`, então já grava no Supabase. Faça a primeira coleta na raiz do projeto:

```powershell
python coletor/main.py
```

Não use `--agendado` nessa vez: o histórico local indicaria que as fontes já foram coletadas. A tarefa do Windows continua valendo e só atualiza o site com o computador ligado.

O histórico de alterações e as revisões feitas à mão no banco local não são copiados por essa coleta.

## Se algo der errado

| Sintoma | Causa provável |
| --- | --- |
| Build da API: `No entrypoint found which imports express` | O import de `express` saiu de `backend/src/server.ts` |
| API: `ERR_MODULE_NOT_FOUND` com um arquivo `.ts` | Um arquivo `.js` usado pela API importa um `.ts`. A Vercel converte os `.ts` em `.js`, mas só ajusta os imports dos arquivos `.ts`; converta o importador para `.ts` |
| `/health` funciona e `/editais` dá erro 500 | Conexão com o banco: confira `DATABASE_URL` e `DATABASE_CA` nos logs do projeto na Vercel |
| `self-signed certificate in certificate chain` | `DATABASE_CA` ausente ou incompleta |
| A interface diz que não foi possível conectar à API | `VITE_API_URL` ausente ou errada, ou a interface não foi publicada de novo depois da mudança |

O plano gratuito do Supabase pausa projetos após cerca de uma semana sem uso; nesse caso, reative-o no painel. O plano gratuito da Vercel é só para uso não comercial.
