# Novas fontes: FAPERJ, FAPESP, PMESP e IME

## Objetivo

Ampliar o catálogo com quatro fontes públicas, duas delas de concursos militares. Com isso, concursos militares passam a fazer parte do escopo; o documento da Sprint 1 os deixava de fora.

| Fonte (`--fonte`) | O que é coletado | Editais em 10/12/2026 |
| --- | --- | --- |
| `faperj` | [Lista de editais](https://www.faperj.br/?id=28.5.7): os do ano e os anteriores ainda abertos | 37 |
| `fapesp` | [Chamadas abertas](https://fapesp.br/chamadas/) | 19 |
| `pmesp` | [Concursos da Polícia Militar de São Paulo](https://concursos.policiamilitar.sp.gov.br/portfolio_category/abertos/), categoria "Abertos" | 6 |
| `ime` | Concursos de admissão ao Instituto Militar de Engenharia, do Exército: CFG (ensino médio) e CFrm (engenheiros) | 3 |

As quatro têm `robots.txt` que permite o acesso e são coletadas a cada 24 h. A estrutura de cada página está descrita no início do módulo, em [`coletor/fontes/`](../coletor/fontes/).

## Fontes avaliadas e não incluídas

| Fonte | Motivo |
| --- | --- |
| Marinha e Força Aérea | Respondem HTTP 403 a acessos automatizados, inclusive ao `robots.txt`. O bloqueio não deve ser contornado |
| EsPCEx (Exército) | O servidor não respondeu em cerca de metade dos acessos. O texto do edital já é reconhecido pelas regras usadas no IME |
| ESA (Exército) | O edital publicado no site traz o prazo original (04/05/2026), e o manual retificado, outro (18/05/2026). Exige ler o calendário do manual |
| Finep | A listagem só aparece com JavaScript |

## Decisões

### Prazo

- **FAPERJ:** as datas prorrogadas continuam na página, riscadas, e são descartadas antes da leitura. Um edital com mais de uma etapa (Centelha) fica com a data da primeira, incerta.
- **FAPESP:** "fluxo contínuo" não tem prazo: o campo fica ausente, com a explicação nas pendências. "Fim de março de 2027" fica incerto, sem data.
- **PMESP:** quando a página e o edital divergem, vale o edital se ele disser que foi atualizado, com um aviso na página do edital. Sem essa indicação, o prazo fica incerto, com a data mais próxima. O caso é real: no concurso DP-4/321/26, a página informava 22/12/2026 e o edital atualizado em 27/11, 07/01/2027.
- **IME:** o prazo só existe no PDF. Um aditamento que não pode ser lido deixa o prazo incerto, porque pode tê-lo prorrogado. É o que acontece hoje com o CFrm, cujo aditamento é uma imagem.

### Classificação

- Concursos recebem a categoria **Outra** e a área **Militar**. Não há categoria própria para concursos: criá-la exige uma migration e mudanças na API e na interface.
- "Áreas" e "Modalidade", que a FAPESP declara na listagem, entram na descrição e valem como dado declarado pela fonte.

### Certificados

Os servidores da PMESP e do IME não enviam o certificado intermediário, e o Python recusa a conexão. Os dois intermediários foram incluídos no projeto depois de conferidos com as raízes do `certifi`. A verificação continua ligada, e certificados vencidos, de outro site ou sem raiz conhecida são recusados. A manutenção está em [`OPERACAO.md`](OPERACAO.md#erro-de-certificado).

## Limitações

- **A seção 2 da FAPERJ** ("Outros programas e chamadas – Cooperação") não é coletada: cada item tem um formato.
- **A maioria dos editais da FAPERJ já encerrou.** Eles entram para consulta; use o filtro de prazo para ver só os abertos.
- **Só um concurso militar está com inscrições abertas** em 10/12/2026 (Soldado PM, até 07/01/2027). Os do IME costumam abrir em maio.
- **Algumas descrições da FAPERJ** vêm de editais de emenda parlamentar e citam a emenda, não o assunto; cinco editais ficaram sem descrição.
- **O concurso CG do IME** não é coletado, por ser só para oficiais formados pela AMAN.
