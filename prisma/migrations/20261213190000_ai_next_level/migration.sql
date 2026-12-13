BEGIN;

ALTER TABLE "AiResponseCache"
  ADD COLUMN IF NOT EXISTS "scope" TEXT NOT NULL DEFAULT 'public',
  ADD COLUMN IF NOT EXISTS "embedding" DOUBLE PRECISION[] NOT NULL DEFAULT ARRAY[]::DOUBLE PRECISION[];

CREATE INDEX IF NOT EXISTS "AiResponseCache_generationId_scope_idx"
  ON "AiResponseCache"("generationId", "scope");

CREATE TABLE IF NOT EXISTS "AiMetricEvent" (
  "id" TEXT NOT NULL,
  "stage" TEXT NOT NULL,
  "outcome" TEXT NOT NULL,
  "latencyMs" INTEGER NOT NULL,
  "inputTokens" INTEGER,
  "outputTokens" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AiMetricEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AiMetricEvent_createdAt_idx"
  ON "AiMetricEvent"("createdAt" DESC);

CREATE INDEX IF NOT EXISTS "AiMetricEvent_stage_createdAt_idx"
  ON "AiMetricEvent"("stage", "createdAt" DESC);

CREATE TABLE IF NOT EXISTS "AiFeedback" (
  "id" TEXT NOT NULL,
  "threadId" TEXT,
  "messageId" TEXT,
  "query" TEXT NOT NULL,
  "answerPreview" TEXT NOT NULL,
  "pageSlug" TEXT,
  "rating" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AiFeedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AiFeedback_createdAt_idx"
  ON "AiFeedback"("createdAt" DESC);

CREATE INDEX IF NOT EXISTS "AiFeedback_rating_idx"
  ON "AiFeedback"("rating");

CREATE TABLE IF NOT EXISTS "AiKnowledgeGap" (
  "id" TEXT NOT NULL,
  "query" TEXT NOT NULL,
  "pageSlug" TEXT,
  "reason" TEXT NOT NULL,
  "resolved" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "AiKnowledgeGap_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AiKnowledgeGap_resolved_createdAt_idx"
  ON "AiKnowledgeGap"("resolved", "createdAt" DESC);

COMMIT;
