export function aiMetric(
  stage: "chat" | "embedding" | "retrieval" | "rerank" | "editor",
  start: number,
  outcome: string,
  usage?: { inputTokens?: number; outputTokens?: number },
) {
  const latencyMs = Math.max(0, Date.now() - start);
  const record = {
    event: "ai.metric",
    ts: new Date().toISOString(),
    stage,
    outcome,
    latencyMs,
    inputTokens: usage?.inputTokens,
    outputTokens: usage?.outputTokens,
  };
  process.stdout.write(JSON.stringify(record) + "\n");
  if (process.env.DATABASE_URL && process.env.NODE_ENV !== "test") {
    void import("../prisma")
      .then(({ prisma }) =>
        prisma.aiMetricEvent.create({
          data: {
            stage,
            outcome: outcome.slice(0, 64),
            latencyMs,
            inputTokens: usage?.inputTokens ?? null,
            outputTokens: usage?.outputTokens ?? null,
          },
        }),
      )
      .catch(() => {});
  }
}
