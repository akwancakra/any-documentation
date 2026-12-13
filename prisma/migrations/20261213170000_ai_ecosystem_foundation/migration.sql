BEGIN;

-- CreateEnum
CREATE TYPE "AiCapability" AS ENUM ('EDITOR', 'CHAT', 'EMBEDDING', 'RERANK');

-- CreateEnum
CREATE TYPE "AiProviderKind" AS ENUM ('OPENAI', 'OPENAI_COMPATIBLE', 'GOOGLE', 'OLLAMA');

-- CreateEnum
CREATE TYPE "DocumentVisibility" AS ENUM ('PUBLIC', 'AUTHENTICATED', 'ADMIN_ONLY');

-- CreateEnum
CREATE TYPE "IndexGenerationStatus" AS ENUM ('BUILDING', 'ACTIVE', 'ARCHIVED', 'FAILED');

-- CreateEnum
CREATE TYPE "AiChatMessageRole" AS ENUM ('user', 'assistant');

-- CreateTable
CREATE TABLE "AiProviderConnection" (
    "id" TEXT NOT NULL,
    "kind" "AiProviderKind" NOT NULL,
    "endpoint" TEXT NOT NULL,
    "credential" TEXT,
    "timeoutMs" INTEGER NOT NULL DEFAULT 45000,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiProviderConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiProviderAssignment" (
    "capability" "AiCapability" NOT NULL,
    "providerId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "dimensions" INTEGER,
    "temperature" DOUBLE PRECISION,
    "maxTokens" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiProviderAssignment_pkey" PRIMARY KEY ("capability")
);

-- CreateTable
CREATE TABLE "AiIndexGeneration" (
    "id" TEXT NOT NULL,
    "providerId" TEXT,
    "modelId" TEXT,
    "dimensions" INTEGER,
    "status" "IndexGenerationStatus" NOT NULL DEFAULT 'BUILDING',
    "processedDocs" INTEGER NOT NULL DEFAULT 0,
    "totalDocs" INTEGER NOT NULL DEFAULT 0,
    "lastCursor" TEXT,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),

    CONSTRAINT "AiIndexGeneration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiIndexedPassage" (
    "id" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "docPath" TEXT NOT NULL,
    "docSlug" TEXT NOT NULL,
    "docTitle" TEXT NOT NULL,
    "headingTitle" TEXT,
    "headingAnchor" TEXT,
    "headingBreadcrumb" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "visibility" "DocumentVisibility" NOT NULL DEFAULT 'ADMIN_ONLY',
    "tokenCount" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiIndexedPassage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiPassageEmbedding" (
    "passageId" TEXT NOT NULL,
    "generationId" TEXT NOT NULL,
    "dimensions" INTEGER NOT NULL,
    "embedding" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiPassageEmbedding_pkey" PRIMARY KEY ("passageId")
);

-- CreateTable
CREATE TABLE "AiChatThread" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "pageSlug" TEXT,
    "title" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiChatThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiChatMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "role" "AiChatMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "citations" JSONB,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiResponseCache" (
    "cacheKey" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "citations" JSONB NOT NULL,
    "generationId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiResponseCache_pkey" PRIMARY KEY ("cacheKey")
);

-- CreateIndex
CREATE INDEX "AiProviderAssignment_providerId_idx" ON "AiProviderAssignment"("providerId");

-- CreateIndex
CREATE INDEX "AiIndexGeneration_status_activatedAt_idx" ON "AiIndexGeneration"("status", "activatedAt");

-- CreateIndex
CREATE INDEX "AiIndexGeneration_providerId_idx" ON "AiIndexGeneration"("providerId");

-- CreateIndex
CREATE UNIQUE INDEX "AiIndexGeneration_id_dimensions_key" ON "AiIndexGeneration"("id", "dimensions");

-- CreateIndex
CREATE INDEX "AiIndexedPassage_generationId_visibility_idx" ON "AiIndexedPassage"("generationId", "visibility");

-- CreateIndex
CREATE UNIQUE INDEX "AiIndexedPassage_id_generationId_key" ON "AiIndexedPassage"("id", "generationId");

-- CreateIndex
CREATE UNIQUE INDEX "AiIndexedPassage_generationId_docPath_chunkIndex_key" ON "AiIndexedPassage"("generationId", "docPath", "chunkIndex");

-- CreateIndex
CREATE INDEX "AiPassageEmbedding_generationId_dimensions_idx" ON "AiPassageEmbedding"("generationId", "dimensions");

-- CreateIndex
CREATE UNIQUE INDEX "AiPassageEmbedding_passageId_generationId_key" ON "AiPassageEmbedding"("passageId", "generationId");

-- CreateIndex
CREATE INDEX "AiChatThread_userId_updatedAt_idx" ON "AiChatThread"("userId", "updatedAt");

-- CreateIndex
CREATE INDEX "AiChatMessage_threadId_createdAt_idx" ON "AiChatMessage"("threadId", "createdAt");

-- CreateIndex
CREATE INDEX "AiResponseCache_expiresAt_idx" ON "AiResponseCache"("expiresAt");

-- CreateIndex
CREATE INDEX "AiResponseCache_generationId_idx" ON "AiResponseCache"("generationId");

-- AddForeignKey
ALTER TABLE "AiProviderAssignment" ADD CONSTRAINT "AiProviderAssignment_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "AiProviderConnection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiIndexGeneration" ADD CONSTRAINT "AiIndexGeneration_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "AiProviderConnection"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiIndexedPassage" ADD CONSTRAINT "AiIndexedPassage_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "AiIndexGeneration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiPassageEmbedding" ADD CONSTRAINT "AiPassageEmbedding_passageId_generationId_fkey" FOREIGN KEY ("passageId", "generationId") REFERENCES "AiIndexedPassage"("id", "generationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiPassageEmbedding" ADD CONSTRAINT "AiPassageEmbedding_generationId_dimensions_fkey" FOREIGN KEY ("generationId", "dimensions") REFERENCES "AiIndexGeneration"("id", "dimensions") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiChatThread" ADD CONSTRAINT "AiChatThread_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiChatMessage" ADD CONSTRAINT "AiChatMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "AiChatThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiResponseCache" ADD CONSTRAINT "AiResponseCache_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "AiIndexGeneration"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Lexical indexing works on plain PostgreSQL. Retrieval must use the same expression.
CREATE INDEX "AiIndexedPassage_search_idx" ON "AiIndexedPassage" USING GIN (
    (to_tsvector('simple'::regconfig, "docTitle" || ' ' || coalesce("headingTitle", '') || ' ' || "content"))
);

CREATE UNIQUE INDEX "AiIndexGeneration_single_active"
ON "AiIndexGeneration" ("status") WHERE "status" = 'ACTIVE';

ALTER TABLE "AiProviderAssignment" ADD CONSTRAINT "AiProviderAssignment_dimensions_check" CHECK (
    CASE WHEN "capability" = 'EMBEDDING'
         THEN "dimensions" IS NOT NULL AND "dimensions" BETWEEN 1 AND 16000
         ELSE "dimensions" IS NULL END
);

ALTER TABLE "AiIndexGeneration" ADD CONSTRAINT "AiIndexGeneration_embedding_identity_check" CHECK (
    ("providerId" IS NULL AND "modelId" IS NULL AND "dimensions" IS NULL)
    OR ("providerId" IS NOT NULL AND "modelId" IS NOT NULL
        AND "dimensions" IS NOT NULL AND "dimensions" BETWEEN 1 AND 16000)
);

ALTER TABLE "AiPassageEmbedding" ADD CONSTRAINT "AiPassageEmbedding_dimensions_check" CHECK (
    "embedding" IS NOT NULL AND array_ndims("embedding") = 1
    AND cardinality("embedding") = "dimensions" AND array_position("embedding", NULL) IS NULL
);

COMMIT;
