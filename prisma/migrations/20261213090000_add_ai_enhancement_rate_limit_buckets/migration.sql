CREATE TABLE "ai_enhancement_rate_limit_buckets" (
    "scope" TEXT NOT NULL,
    "bucket_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ai_enhancement_rate_limit_buckets_pkey" PRIMARY KEY ("scope", "bucket_start")
);

CREATE INDEX "ai_enhancement_rate_limit_buckets_bucket_start_idx"
ON "ai_enhancement_rate_limit_buckets"("bucket_start");
