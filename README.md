# Centralizador de Editais Científicos

Projeto para reunir oportunidades científicas publicadas por instituições oficiais, organizar suas informações e manter acesso à publicação de origem. O escopo e as fontes piloto estão em [`documentação/ESCOPO_MVP_SPRINT_1.md`](documentação/ESCOPO_MVP_SPRINT_1.md).

## Requisitos

- Node.js 18 ou superior
- Python 3.10 ou superior
- Git

O protótipo da Sprint 1 não exige instalação de dependências externas.

## Executar localmente

1. Copie `.env.example` para `.env` na raiz do projeto, se desejar personalizar a porta.
2. Inicie a API de teste:

   ```powershell
   node backend/src/server.js
   ```

3. Acesse `http://localhost:3000/` no navegador. Para verificar o endpoint de saúde, acesse `http://localhost:3000/health`.
4. Em outro terminal, execute o script do coletor:

   ```powershell
   python coletor/main.py
   ```

   No Windows, `py -3 coletor/main.py` também pode ser usado.

O backend lê `PORT` do ambiente (ou de `.env`) e usa `3000` como padrão. O script Python apenas valida a execução do ambiente; ele ainda não coleta fontes.

## Estrutura

```text
backend/       API HTTP mínima em Node.js
coletor/       ponto de entrada inicial em Python
documentação/  documentação do projeto e decisões do MVP
frontend/      reservado para a sprint de interface
```

O frontend foi registrado como etapa posterior; esta sprint valida somente a execução local do backend e do coletor.

## Git

Para iniciar o versionamento local, caso ainda não exista repositório:

```powershell
git init
git add .
git commit -m "chore: prepara fundação técnica do MVP"
```

## Próximos passos

As decisões de escopo, público, fontes piloto e pontos ainda em aberto estão em [`documentação/ESCOPO_MVP_SPRINT_1.md`](documentação/ESCOPO_MVP_SPRINT_1.md). A coleta real e a persistência pertencem às sprints seguintes.
