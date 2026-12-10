-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "TipoAcessoFonte" AS ENUM ('HTML', 'API', 'FEED');

-- CreateEnum
CREATE TYPE "CategoriaEdital" AS ENUM ('PESQUISA', 'BOLSA', 'FOMENTO', 'OUTRA');

-- CreateEnum
CREATE TYPE "SituacaoEdital" AS ENUM ('ABERTO', 'ENCERRADO', 'SUSPENSO', 'CANCELADO');

-- CreateEnum
CREATE TYPE "EstadoValidacao" AS ENUM ('PENDENTE', 'VALIDADO', 'REQUER_REVISAO');

-- CreateEnum
CREATE TYPE "TipoDocumento" AS ENUM ('EDITAL', 'RETIFICACAO', 'ANEXO', 'RESULTADO', 'OUTRO');

-- CreateTable
CREATE TABLE "instituicoes" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "sigla" TEXT,
    "uf" CHAR(2),
    "site_url" TEXT,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "instituicoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fontes" (
    "id" SERIAL NOT NULL,
    "instituicao_id" INTEGER NOT NULL,
    "nome" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "tipo_acesso" "TipoAcessoFonte" NOT NULL DEFAULT 'HTML',
    "ativa" BOOLEAN NOT NULL DEFAULT true,
    "observacoes" TEXT,
    "ultima_verificacao_em" TIMESTAMP(3),
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fontes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "editais" (
    "id" SERIAL NOT NULL,
    "fonte_id" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT,
    "categoria" "CategoriaEdital",
    "situacao" "SituacaoEdital",
    "data_publicacao" DATE,
    "data_inicio_inscricoes" DATE,
    "data_fim_inscricoes" DATE,
    "url_origem" TEXT NOT NULL,
    "ultima_verificacao_em" TIMESTAMP(3),
    "estado_validacao" "EstadoValidacao" NOT NULL DEFAULT 'PENDENTE',
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "editais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documentos" (
    "id" SERIAL NOT NULL,
    "edital_id" INTEGER NOT NULL,
    "titulo" TEXT,
    "tipo" "TipoDocumento",
    "url" TEXT NOT NULL,
    "data_publicacao" DATE,
    "criado_em" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "documentos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "instituicoes_nome_key" ON "instituicoes"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "instituicoes_sigla_key" ON "instituicoes"("sigla");

-- CreateIndex
CREATE UNIQUE INDEX "fontes_url_key" ON "fontes"("url");

-- CreateIndex
CREATE INDEX "fontes_instituicao_id_idx" ON "fontes"("instituicao_id");

-- CreateIndex
CREATE INDEX "editais_fonte_id_idx" ON "editais"("fonte_id");

-- CreateIndex
CREATE INDEX "editais_situacao_idx" ON "editais"("situacao");

-- CreateIndex
CREATE INDEX "editais_data_fim_inscricoes_idx" ON "editais"("data_fim_inscricoes");

-- CreateIndex
CREATE UNIQUE INDEX "documentos_edital_id_url_key" ON "documentos"("edital_id", "url");

-- AddForeignKey
ALTER TABLE "fontes" ADD CONSTRAINT "fontes_instituicao_id_fkey" FOREIGN KEY ("instituicao_id") REFERENCES "instituicoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "editais" ADD CONSTRAINT "editais_fonte_id_fkey" FOREIGN KEY ("fonte_id") REFERENCES "fontes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_edital_id_fkey" FOREIGN KEY ("edital_id") REFERENCES "editais"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Restrições que o schema Prisma não expressa (adicionadas manualmente).
-- Valores NULL satisfazem os CHECKs, de modo que campos desconhecidos podem ficar ausentes.

-- AddCheckConstraint
ALTER TABLE "instituicoes" ADD CONSTRAINT "instituicoes_nome_check" CHECK (btrim("nome") <> '');
ALTER TABLE "instituicoes" ADD CONSTRAINT "instituicoes_uf_check" CHECK ("uf" ~ '^[A-Z]{2}$');
ALTER TABLE "instituicoes" ADD CONSTRAINT "instituicoes_site_url_check" CHECK ("site_url" ~* '^https?://');

-- AddCheckConstraint
ALTER TABLE "fontes" ADD CONSTRAINT "fontes_nome_check" CHECK (btrim("nome") <> '');
ALTER TABLE "fontes" ADD CONSTRAINT "fontes_url_check" CHECK ("url" ~* '^https?://');

-- AddCheckConstraint
ALTER TABLE "editais" ADD CONSTRAINT "editais_titulo_check" CHECK (btrim("titulo") <> '');
ALTER TABLE "editais" ADD CONSTRAINT "editais_url_origem_check" CHECK ("url_origem" ~* '^https?://');
ALTER TABLE "editais" ADD CONSTRAINT "editais_periodo_inscricoes_check" CHECK ("data_fim_inscricoes" >= "data_inicio_inscricoes");

-- AddCheckConstraint
ALTER TABLE "documentos" ADD CONSTRAINT "documentos_url_check" CHECK ("url" ~* '^https?://');
