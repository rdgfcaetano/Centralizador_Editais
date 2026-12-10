-- Sprint 5: persistência da coleta, deduplicação e histórico de alterações.
-- CreateEnum
CREATE TYPE "SituacaoColeta" AS ENUM ('SUCESSO', 'PARCIAL', 'FALHA');

-- CreateEnum
CREATE TYPE "TipoEvento" AS ENUM ('CRIADO', 'CAMPO_ALTERADO', 'DOCUMENTO_ADICIONADO', 'DOCUMENTO_ALTERADO', 'DOCUMENTO_REMOVIDO', 'DUPLICATA_SINALIZADA');

-- CreateEnum
CREATE TYPE "SituacaoDuplicata" AS ENUM ('PENDENTE', 'CONFIRMADA', 'DESCARTADA');

-- AlterTable
ALTER TABLE "documentos" ADD COLUMN     "removido_em" TIMESTAMP(3),
ADD COLUMN     "sha256" TEXT,
ADD COLUMN     "url_normalizada" TEXT;

-- AlterTable
ALTER TABLE "editais" ADD COLUMN     "evidencias" JSONB,
ADD COLUMN     "numero" TEXT,
ADD COLUMN     "pendencias" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "titulo_normalizado" TEXT,
ADD COLUMN     "url_origem_normalizada" TEXT,
ADD COLUMN     "valor_global" DECIMAL(15,2);

-- Preenche as chaves dos registros existentes (dados de teste) antes de torná-las obrigatórias.
-- É uma aproximação da normalização do importador; registros criados pelo importador usam a dele.
UPDATE "editais" SET
  "titulo_normalizado" = lower(regexp_replace(btrim("titulo"), '\s+', ' ', 'g')),
  "url_origem_normalizada" = lower(regexp_replace("url_origem", '#.*$', ''));
ALTER TABLE "editais" ALTER COLUMN "titulo_normalizado" SET NOT NULL,
ALTER COLUMN "url_origem_normalizada" SET NOT NULL;

-- CreateTable
CREATE TABLE "coletas" (
    "id" SERIAL NOT NULL,
    "fonte_id" INTEGER NOT NULL,
    "situacao" "SituacaoColeta" NOT NULL,
    "iniciada_em" TIMESTAMP(3) NOT NULL,
    "concluida_em" TIMESTAMP(3) NOT NULL,
    "importada_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "arquivo" TEXT,
    "com_detalhes" BOOLEAN NOT NULL,
    "total" INTEGER NOT NULL,
    "novos" INTEGER NOT NULL DEFAULT 0,
    "alterados" INTEGER NOT NULL DEFAULT 0,
    "inalterados" INTEGER NOT NULL DEFAULT 0,
    "duplicatas_sinalizadas" INTEGER NOT NULL DEFAULT 0,
    "erros" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "avisos" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "coletas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_edital" (
    "id" SERIAL NOT NULL,
    "edital_id" INTEGER NOT NULL,
    "coleta_id" INTEGER,
    "tipo" "TipoEvento" NOT NULL,
    "campo" TEXT,
    "valor_anterior" JSONB,
    "valor_novo" JSONB,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_edital_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "possiveis_duplicatas" (
    "id" SERIAL NOT NULL,
    "edital_id" INTEGER NOT NULL,
    "candidato_id" INTEGER NOT NULL,
    "criterios" TEXT[],
    "situacao" "SituacaoDuplicata" NOT NULL DEFAULT 'PENDENTE',
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvido_em" TIMESTAMP(3),

    CONSTRAINT "possiveis_duplicatas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "coletas_fonte_id_iniciada_em_key" ON "coletas"("fonte_id", "iniciada_em");

-- CreateIndex
CREATE INDEX "eventos_edital_edital_id_criado_em_idx" ON "eventos_edital"("edital_id", "criado_em");

-- CreateIndex
CREATE INDEX "possiveis_duplicatas_situacao_idx" ON "possiveis_duplicatas"("situacao");

-- CreateIndex
CREATE UNIQUE INDEX "possiveis_duplicatas_edital_id_candidato_id_key" ON "possiveis_duplicatas"("edital_id", "candidato_id");

-- CreateIndex
CREATE INDEX "documentos_sha256_idx" ON "documentos"("sha256");

-- CreateIndex
CREATE INDEX "editais_numero_idx" ON "editais"("numero");

-- CreateIndex
CREATE UNIQUE INDEX "editais_fonte_id_url_origem_normalizada_key" ON "editais"("fonte_id", "url_origem_normalizada");

-- AddForeignKey
ALTER TABLE "coletas" ADD CONSTRAINT "coletas_fonte_id_fkey" FOREIGN KEY ("fonte_id") REFERENCES "fontes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_edital" ADD CONSTRAINT "eventos_edital_edital_id_fkey" FOREIGN KEY ("edital_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_edital" ADD CONSTRAINT "eventos_edital_coleta_id_fkey" FOREIGN KEY ("coleta_id") REFERENCES "coletas"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "possiveis_duplicatas" ADD CONSTRAINT "possiveis_duplicatas_edital_id_fkey" FOREIGN KEY ("edital_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "possiveis_duplicatas" ADD CONSTRAINT "possiveis_duplicatas_candidato_id_fkey" FOREIGN KEY ("candidato_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Restrições que o schema Prisma não expressa (adicionadas manualmente).

-- AddCheckConstraint
ALTER TABLE "editais" ADD CONSTRAINT "editais_titulo_normalizado_check" CHECK (btrim("titulo_normalizado") <> '');
ALTER TABLE "editais" ADD CONSTRAINT "editais_url_origem_normalizada_check" CHECK ("url_origem_normalizada" ~* '^https?://');
ALTER TABLE "editais" ADD CONSTRAINT "editais_valor_global_check" CHECK ("valor_global" >= 0);

-- AddCheckConstraint
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_sha256_check" CHECK ("sha256" ~ '^[0-9a-f]{64}$');

-- AddCheckConstraint
ALTER TABLE "coletas" ADD CONSTRAINT "coletas_periodo_check" CHECK ("concluida_em" >= "iniciada_em");
ALTER TABLE "coletas" ADD CONSTRAINT "coletas_contagens_check" CHECK (
  "total" >= 0 AND "novos" >= 0 AND "alterados" >= 0 AND "inalterados" >= 0 AND "duplicatas_sinalizadas" >= 0
);

-- AddCheckConstraint
ALTER TABLE "possiveis_duplicatas" ADD CONSTRAINT "possiveis_duplicatas_par_check" CHECK ("edital_id" <> "candidato_id");
