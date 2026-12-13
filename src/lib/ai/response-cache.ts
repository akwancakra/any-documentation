import { createHash } from "node:crypto";

export const cacheLifetime = 6 * 60 * 60 * 1000;

export function responseKey({scope, generation, config, chat, sources}: {
  scope:string; generation:string; config:unknown[]; chat:object; sources:unknown[];
}) {
  // Bump when grounding instructions or the citation format changes.
  const payload = JSON.stringify(["docs-chat-v1",scope,generation,config,chat,sources]);
  return createHash("sha256").update(payload).digest("hex");
}

export function cachedAnswer(row:{answer:string; expiresAt:Date} | null, now = Date.now()) {
  return row && row.expiresAt.getTime() > now && row.answer.trim() ? row.answer : null;
}

export function cosineSimilarity(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA * normB);
  return denom ? dot / denom : 0;
}

export function findSemanticCacheMatch<T extends { answer: string; expiresAt: Date; embedding: number[] }>(
  queryVector: number[],
  candidates: T[],
  threshold = 0.94,
  now = Date.now(),
): T | null {
  if (!queryVector.length) return null;
  let best: T | null = null;
  let bestScore = threshold;
  for (const row of candidates) {
    if (!cachedAnswer(row, now) || row.embedding.length !== queryVector.length) continue;
    const score = cosineSimilarity(queryVector, row.embedding);
    if (score >= bestScore) {
      bestScore = score;
      best = row;
    }
  }
  return best;
}
