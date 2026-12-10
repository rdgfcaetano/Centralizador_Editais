# Operação e manutenção

Guia do dia a dia: conferir se as coletas estão funcionando, investigar uma falha e acrescentar uma fonte. As decisões por trás estão em [`AUTOMACAO_SPRINT_9.md`](AUTOMACAO_SPRINT_9.md). Os comandos partem da raiz do projeto.

## Checklist

### Ao instalar em um computador

- [ ] `.env` configurado e migrations aplicadas (`npm run db:deploy` em `backend/`).
- [ ] `python -m pip install -r coletor/requirements.txt`.
- [ ] Uma coleta manual terminou sem erro: `python coletor/main.py`.
- [ ] Tarefa registrada: `powershell -ExecutionPolicy Bypass -File coletor\agendar.ps1`.
- [ ] A tarefa funciona: `Start-ScheduledTask -TaskName 'Centralizador de Editais - coleta'` e, depois, `python coletor/historico.py`.
- [ ] O PostgreSQL inicia junto com o sistema.

No Linux, em vez da tarefa, acrescente ao `crontab -e`:

```cron
5 * * * * cd /caminho/do/projeto && /caminho/do/python coletor/main.py --agendado >/dev/null 2>&1
```

O cron usa um `PATH` reduzido: confira se o `node` está nele, ou defina `PATH=` no início do crontab.

### Toda semana

- [ ] `python coletor/historico.py`: há uma coleta recente de cada fonte?
- [ ] `python coletor/historico.py --falhas`: há falhas repetidas ou alertas?
- [ ] `npm run coleta:historico` (em `backend/`): há possíveis duplicatas novas para revisar?
- [ ] Por amostragem, o prazo de um edital na interface confere com a publicação oficial?

### Todo mês

- [ ] Backup do banco: `pg_dump -Fc -f backup.dump centralizador_editais`.
- [ ] Tamanho de `coletor/saida/`. Os JSON já importados podem ser apagados; mantenha ao menos o último de cada fonte.

### Antes de mudar o coletor ou atualizar dependências

- [ ] `python -m unittest discover -s coletor` e, em `backend/`, `npm test`.
- [ ] Uma coleta real sem gravar no banco: `python coletor/main.py --fonte NOME --sem-banco`.

## Onde olhar

| O quê | Onde |
| --- | --- |
| Últimas coletas, erros, alertas e próximos horários | `python coletor/historico.py` |
| Log de uma execução | `python coletor/historico.py ID` (o ID é a primeira coluna da lista) |
| O que foi extraído | `coletor/saida/<fonte>-<data>.json`, com os campos, trechos, `erros` e `avisos` |
| O que mudou no banco | `npm run coleta:historico` ou `GET /fontes/:id` |
| A tarefa do Windows rodou? | `Get-ScheduledTaskInfo 'Centralizador de Editais - coleta'` |

Resultado da tarefa (`LastTaskResult`): `0`, tudo certo, inclusive quando nenhuma fonte estava no horário; `1`, alguma fonte falhou na coleta ou na importação; `3`, já havia outra coleta em andamento.

## Investigar uma coleta com falha

1. Encontre a execução: `python coletor/historico.py --falhas`.
2. Veja o que deu errado: `python coletor/historico.py ID --nivel WARNING`.
3. Procure a mensagem:

| Mensagem | Causa provável | O que fazer |
| --- | --- | --- |
| `tempo limite esgotado`, `falha de conexão`, `HTTP 5xx`, `indisponível nesta coleta` | Site ou internet fora do ar | Nada: a coleta é repetida em 3 h. Se durar mais de um dia, abra o site no navegador |
| `HTTP 429`, `o site pediu para esperar` | Requisições demais para o site | Não force novas coletas. Se repetir, aumente `INTERVALO_HORAS` ou `INTERVALO_MINIMO` |
| `robots.txt não permite` | O site mudou as regras | Pare de coletar a fonte e avalie outra forma de acesso. Não contorne a regra |
| `falha de conexão (SSLError)` | O servidor não envia o certificado intermediário, ou o certificado venceu | Veja "Erro de certificado" abaixo. Não desligue a verificação |
| `HTTP 404` na listagem | A página mudou de endereço | Encontre o endereço novo e atualize `URL_LISTAGEM`. Não mude `CADASTRO.url`: ela identifica a fonte no banco |
| `HTTP 404` em um item | Link quebrado na fonte | Confira no navegador; o edital fica com pendência |
| `estrutura inesperada em ...`, ou alerta de queda ou de nenhum edital | A página mudou | Veja "Quando a página muda" abaixo |
| `PDF inválido`, `PDF sem texto suficiente` | Arquivo corrompido ou digitalizado | Leia o PDF e revise o edital à mão |
| `erro inesperado` | Caso que o código não trata | O log traz o traceback. Corrija e acrescente um teste com esse caso |
| `IMPORTAÇÃO FALHOU` com `ECONNREFUSED` | PostgreSQL parado | Inicie o serviço. O JSON é importado de novo em 3 h, ou agora com `npm run coleta:importar -- ../coletor/saida/ARQUIVO.json` |
| `não importado: ...` | Um edital foi recusado pelo banco | Os demais foram gravados. Veja o motivo e corrija a extração |
| `limite de ... requisições` | Laço na paginação ou fonte muito maior | Confira as URLs no log antes de aumentar `MAX_REQUISICOES` |

4. Depois de corrigir, colete só essa fonte: `python coletor/main.py --fonte NOME`.

Sem nenhuma execução nova no histórico, o problema é a tarefa: verifique `Get-ScheduledTaskInfo`, se a sessão do usuário estava aberta e se o Python ou o projeto mudaram de pasta (rode `agendar.ps1` de novo).

Não reimporte um JSON antigo depois de uma coleta mais nova: os valores antigos voltariam ao banco, com eventos no histórico.

### Quando a página muda

1. Salve o HTML atual da página e compare com a estrutura descrita no início do módulo em `coletor/fontes/`.
2. Reproduza a mudança em um trecho de HTML em `coletor/tests/test_<fonte>.py` e veja o teste falhar.
3. Ajuste os seletores e atualize a descrição da estrutura.
4. Confira com `python coletor/main.py --fonte NOME --sem-banco` antes de gravar no banco.

Enquanto isso, os dados do banco não são apagados: um campo não encontrado mantém o valor, e o prazo passa a "não confirmado" na interface.

### Erro de certificado

Os sites da PMESP e do IME não enviam o certificado intermediário da cadeia. O navegador o baixa sozinho, mas o Python não, então ele fica em [`coletor/certificados/intermediarios.pem`](../coletor/certificados/intermediarios.pem). Quando um site troca de certificado, o intermediário pode mudar:

1. Veja no navegador se o certificado está válido. Se venceu, só resta esperar o site corrigir.
2. Encontre o endereço do intermediário, em "CA Issuers": `openssl s_client -connect SITE:443 -servername SITE </dev/null | openssl x509 -noout -ext authorityInfoAccess`.
3. Baixe-o e converta-o: `openssl x509 -inform DER -in arquivo.crt -out intermediario.pem`.
4. Confira que ele termina em uma raiz conhecida: `openssl verify -CAfile <caminho de certifi.where()> intermediario.pem` deve responder `OK`. Sem isso, não o use.
5. Acrescente-o ao arquivo e colete a fonte de novo.

O certificado do IME vence em 12/12/2026, e o da PMESP, em 09/01/2027.

## Adicionar uma fonte

1. **Verifique se pode e se vale a pena.** A fonte é oficial? O `robots.txt` permite? Há API ou feed? Os editais têm página ou PDF próprio?
2. **Crie `coletor/fontes/<nome>.py`**, usando [`cnpq.py`](../coletor/fontes/cnpq.py) (listagem paginada) ou [`capes.py`](../coletor/fontes/capes.py) (lista editada à mão) como modelo. O módulo precisa de:
   - `NOME`, `URL_LISTAGEM` e `CADASTRO` (a fonte e a instituição são criadas no banco na primeira importação);
   - `INTERVALO_HORAS`, conforme a frequência de publicação e o número de requisições. Na dúvida, 24;
   - `coletar(cliente, detalhes=True, ler_pdf=True) -> ResultadoColeta`.
3. **Siga as regras das outras fontes:**
   - acesse a rede só por `cliente.obter_html` e `cliente.obter_pdf`, que aplicam robots.txt, limites e repetições;
   - lance `ErroColeta` se a estrutura da listagem não for reconhecida e marque `resultado.falhou`; uma lista vazia sem erro esconde a mudança;
   - leia os itens com `processar_itens` e registre problemas com `resultado.registrar_falha`;
   - não deduza valores: use `Campo` com `incerto` ou `ausente`, sempre com a origem;
   - não trate a presença na lista como prova de que o edital está aberto;
   - chame `validacao.validar` em cada edital.
4. **Registre o módulo** em [`fontes/__init__.py`](../coletor/fontes/__init__.py). O agendamento, a opção `--fonte` e o histórico passam a incluí-lo.
5. **Escreva os testes** em `coletor/tests/test_<nome>.py`, com HTML reduzido da página real: caminho principal, estrutura alterada, item sem dados, PDF inválido, item repetido e falha na listagem.
6. **Colete sem o banco** (`--fonte <nome> --sem-banco`) e compare alguns editais do JSON com a publicação.
7. **Importe duas vezes.** Na segunda, todos devem vir como inalterados; se não, a URL ou o título varia entre acessos.
8. **Documente** a estrutura observada, com a data, no início do módulo.
