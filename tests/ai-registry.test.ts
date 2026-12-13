import assert from "node:assert/strict";
import { test } from "node:test";
import { embed, streamText } from "ai";
import {
  createChatLanguageModel,
  createEmbeddingModelInstance,
  validateAssignment,
  validateProviderEndpoint,
} from "../src/lib/ai/registry";

test("provider endpoints keep cloud traffic public and Ollama on its fixed loopback service", () => {
  assert.equal(validateProviderEndpoint("OPENAI_COMPATIBLE", "https://openrouter.ai/api/v1/"),
    "https://openrouter.ai/api/v1");
  assert.throws(() => validateProviderEndpoint("OPENAI_COMPATIBLE"), /base URL/i);
  assert.throws(() => validateProviderEndpoint("OPENAI_COMPATIBLE", "https://localhost/v1"), /public HTTPS/i);
  assert.throws(() => validateProviderEndpoint("GOOGLE", "https://somewhere.example.com"), /fixed/i);
  assert.throws(() => validateProviderEndpoint("OLLAMA", "http://127.0.0.1:3000/v1"), /fixed/i);
  assert.equal(validateProviderEndpoint("OLLAMA"), "http://127.0.0.1:11434/v1");
});

test("assignments require explicit embedding dimensions and reject model path traversal", () => {
  assert.throws(() => validateAssignment({ capability: "EMBEDDING", modelId: "embed" }), /dimensions/i);
  assert.throws(() => validateAssignment({ capability: "CHAT", modelId: "models/../oops" }), /model/i);
  assert.throws(() => validateAssignment({ capability: "EDITOR", modelId: "model", dimensions: 3 }), /dimensions/i);
  assert.equal(validateAssignment({ capability: "CHAT", modelId: "openai/model:free" }).modelId, "openai/model:free");
});

test("compatible embeddings use the configured URL and reject dimension mismatches", async () => {
  const config = { kind: "OPENAI_COMPATIBLE", endpoint: "https://openrouter.ai/api/v1",
    apiKey: "test-key", modelId: "vendor/embed", dimensions: 2 } as const;
  const fetcher: typeof fetch = async (url, init) => {
    assert.equal(String(url), "https://openrouter.ai/api/v1/embeddings");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer test-key");
    return Response.json({ data: [{ index: 0, embedding: [1, 2] }] });
  };
  assert.deepEqual((await embed({ value: "example", maxRetries: 0,
    ...createEmbeddingModelInstance(config, fetcher) })).embedding, [1, 2]);
  await assert.rejects(embed({ value: "example", maxRetries: 0,
    ...createEmbeddingModelInstance({ ...config, dimensions: 3 }, fetcher) }), /dimensions/i);
});

test("Google streaming keeps the SDK query parameter on the guarded Google origin", async () => {
  let called = false;
  const model = createChatLanguageModel({ kind: "GOOGLE", apiKey: "test-key",
    modelId: "gemini-2.5-flash" }, async (url, init) => {
    called = true;
    assert.equal(String(url),
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse");
    assert.equal(init?.redirect, "error");
    assert.equal(new Headers(init?.headers).get("x-goog-api-key"), "test-key");
    return new Response('data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Hello"}]},"finishReason":"STOP","index":0}]}\n\n',
      { headers: { "Content-Type": "text/event-stream" } });
  });
  assert.equal(await streamText({ model, prompt: "Say hello", maxRetries: 0 }).text, "Hello");
  assert.ok(called);
});
