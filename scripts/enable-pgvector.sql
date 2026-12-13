-- Optional pgvector + Partial HNSW Index Upgrade Script
-- Run manually on production PostgreSQL instances with pgvector installed
-- when indexed passages exceed ~10,000 chunks.
-- Plain PostgreSQL installations (including CI) continue using DOUBLE PRECISION[]
-- without requiring this extension.

CREATE EXTENSION IF NOT EXISTS vector;

-- Add a generated/synced vector column or cast index per active embedding dimension.
-- Example for 768-dimensional embeddings (e.g. Gemini Embedding / Ollama nomic-embed-text):
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ai_passage_embedding_hnsw_768
--   ON "AiPassageEmbedding"
--   USING hnsw (("embedding"::vector(768)) vector_cosine_ops)
--   WHERE "dimensions" = 768;

-- Example for 1536-dimensional embeddings (e.g. OpenAI text-embedding-3-small):
-- CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_ai_passage_embedding_hnsw_1536
--   ON "AiPassageEmbedding"
--   USING hnsw (("embedding"::vector(1536)) vector_cosine_ops)
--   WHERE "dimensions" = 1536;
