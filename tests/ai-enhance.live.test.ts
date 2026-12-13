import assert from "node:assert/strict";
import { test } from "node:test";
import { loadAiLiveConfiguration } from "../scripts/ai-live-config";
import { generateWithProvider } from "../src/lib/ai-enhance/providers";

const liveTest = process.env.AI_LIVE_TESTS === "1" ? test : test.skip;

liveTest("configured provider completes one live smoke prompt", async () => {
  const { provider, model, configuration } = loadAiLiveConfiguration();
  const result = await generateWithProvider(
    provider,
    "Reply only with the word OK.",
    AbortSignal.timeout(20_000),
    configuration,
  );

  assert.equal(result.provider, provider);
  assert.equal(result.model, model);
  assert.equal(result.complete, true);
  assert.ok(result.text.trim().length > 0);
});
