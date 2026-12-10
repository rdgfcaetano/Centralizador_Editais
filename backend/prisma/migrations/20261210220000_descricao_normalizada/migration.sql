-- Sprint 6: descrição normalizada para a busca por palavra-chave da API, que não diferencia
-- acentos. O importador e o seed a calculam com normalizarTitulo (src/persistencia/normalizacao.js).

-- AlterTable
ALTER TABLE "editais" ADD COLUMN     "descricao_normalizada" TEXT;

-- Preenche os registros existentes com uma aproximação da normalização (sem acentos, minúsculas,
-- sem pontuação). O importador recalcula o valor na próxima coleta de cada edital.
UPDATE "editais" SET "descricao_normalizada" = btrim(regexp_replace(
  lower(translate("descricao",
    'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñºª',
    'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNnoa')),
  '[^a-z0-9/]+', ' ', 'g'))
WHERE "descricao" IS NOT NULL;
