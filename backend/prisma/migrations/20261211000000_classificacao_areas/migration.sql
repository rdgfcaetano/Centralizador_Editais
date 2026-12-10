-- Sprint 10: áreas do edital e campos de classificação definidos por uma pessoa.
-- Os editais existentes são classificados por: npm run editais:classificar

-- CreateEnum
CREATE TYPE "AreaEdital" AS ENUM ('ARTES', 'DIREITO', 'EDUCACAO', 'EXATAS_ENGENHARIAS', 'HISTORIA', 'HUMANAS_SOCIAIS', 'MEIO_AMBIENTE', 'MILITAR', 'SAUDE', 'TECNOLOGIA', 'TODAS');

-- AlterTable
ALTER TABLE "editais" ADD COLUMN     "areas" "AreaEdital"[] DEFAULT ARRAY[]::"AreaEdital"[],
ADD COLUMN     "classificacao_manual" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateIndex
CREATE INDEX "editais_areas_idx" ON "editais" USING GIN ("areas");

