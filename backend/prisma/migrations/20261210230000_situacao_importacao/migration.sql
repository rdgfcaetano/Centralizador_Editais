-- Andamento da importação de cada coleta. Até aqui, existir uma linha em "coletas" bastava para
-- o importador responder "já importado", e os editais que falharam não podiam ser importados de
-- novo. Agora só uma importação CONCLUIDA impede repetir o mesmo JSON; as outras são retomadas.

-- CreateEnum
CREATE TYPE "SituacaoImportacao" AS ENUM ('EM_ANDAMENTO', 'CONCLUIDA', 'COM_FALHAS');

-- AlterTable
ALTER TABLE "coletas" ADD COLUMN     "situacao_importacao" "SituacaoImportacao" NOT NULL DEFAULT 'EM_ANDAMENTO';

-- Coletas já importadas: com falhas se o importador registrou algum edital não gravado
-- (mensagens "importação: ..." em erros), concluídas nos demais casos. Antes desta migration o
-- importador não deixava registro de uma execução interrompida, então nenhuma fica EM_ANDAMENTO.
UPDATE "coletas"
SET "situacao_importacao" = CASE
  WHEN EXISTS (SELECT 1 FROM unnest("erros") AS erro WHERE erro LIKE 'importação: %') THEN 'COM_FALHAS'::"SituacaoImportacao"
  ELSE 'CONCLUIDA'::"SituacaoImportacao"
END;
