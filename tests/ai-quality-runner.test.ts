import assert from "node:assert/strict";
import { test } from "node:test";
import { runAiQualityEvaluation } from "../scripts/ai-quality-eval";

const env = {
  AI_LIVE_TESTS: "1",
  AI_LIVE_PROVIDER: "openai",
  AI_LIVE_MODEL: "test-model",
  AI_LIVE_API_KEY: "runner-secret",
};

const fixture = {
  id: "runner-smoke-case",
  type: "improve" as const,
  source: [
    "---",
    "title: Test Guide",
    "---",
    "",
    "# Retry",
    "",
    "Wait two seconds. Read [the guide](/guide).",
  ].join("\n"),
  mustInclude: ["Wait two seconds.", "[the guide](/guide)"],
  mustNotInclude: ["Retry forever."],
};

test("live quality runner writes generated results with pending human review", async () => {
  const savedReports: unknown[] = [];
  const result = await runAiQualityEvaluation({
    env,
    cases: [fixture],
    now: () => new Date("2026-12-13T12:00:00.000Z"),
    saveReport: async (report) => { savedReports.push(report); },
    generate: async (provider, _prompt, _signal, _configuration) => ({
      text: fixture.source,
      complete: true,
      provider,
      model: "test-model",
    }),
  });

  assert.equal(savedReports.length, 1);
  assert.deepEqual(result.summary, { passed: 1, failed: 0 });
  assert.equal(result.cases[0].humanReview.status, "pending");
  assert.equal(result.cases[0].humanReview.taskAdherence, null);
  assert.equal(result.cases[0].humanReview.factualPreservation, null);
  assert.equal(result.cases[0].humanReview.usefulnessReadability, null);
  assert.ok(!JSON.stringify(result).includes("runner-secret"));
});

test("live quality runner records provider failures without exposing secrets", async () => {
  const result = await runAiQualityEvaluation({
    env,
    cases: [fixture],
    saveReport: async () => {},
    generate: async () => { throw new Error("provider echoed runner-secret"); },
  });

  assert.deepEqual(result.summary, { passed: 0, failed: 1 });
  assert.ok(result.cases[0].failures.some((failure) => /provider generation failed/i.test(failure)));
  assert.ok(!JSON.stringify(result).includes("runner-secret"));
});
