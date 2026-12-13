import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createProviderConfiguration,
  generateWithProvider,
} from "../src/lib/ai-enhance/providers";

test("OpenAI adapter sends the expected non-streaming chat request", async () => {
  const configuration = createProviderConfiguration();
  configuration.openai = {
    apiKey: "test-only-key",
    endpoint: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    temperature: 0.2,
  };
  let requestUrl = "";
  let requestHeaders: Headers | undefined;
  let requestBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({
      choices: [{ message: { content: "# Updated" }, finish_reason: "stop" }],
    });
  };

  const result = await generateWithProvider(
    "openai",
    "Rewrite this MDX",
    AbortSignal.timeout(5_000),
    configuration,
    fetcher,
  );

  assert.equal(requestUrl, "https://api.openai.com/v1/chat/completions");
  assert.equal(requestHeaders?.get("authorization"), "Bearer test-only-key");
  assert.deepEqual(requestBody, {
    model: "gpt-4o-mini",
    messages: [{ role: "user", content: "Rewrite this MDX" }],
    temperature: 0.2,
    max_tokens: 4096,
  });
  assert.deepEqual(result, {
    text: "# Updated",
    complete: true,
    provider: "openai",
    model: "gpt-4o-mini",
  });
});

test("OpenAI adapter streams deltas and completes only on stop", async () => {
  const configuration = createProviderConfiguration();
  configuration.openai = {
    apiKey: "test-only-key",
    endpoint: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    temperature: 0.2,
  };
  const emitted: string[] = [];
  let requestBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const frames = [
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: null }] })}\n\n`,
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
      "data: [DONE]\n\n",
    ];
    return new Response(frames.join(""), { headers: { "content-type": "text/event-stream" } });
  };

  const result = await generateWithProvider(
    "openai",
    "Say hello",
    AbortSignal.timeout(5_000),
    configuration,
    fetcher,
    (text) => emitted.push(text),
  );

  assert.equal(requestBody?.stream, true);
  assert.equal(emitted.join(""), "Hello");
  assert.equal(result.complete, true);
  assert.equal(result.text, "Hello");
});

test("OpenAI adapter marks length-limited streams incomplete", async () => {
  const configuration = createProviderConfiguration();
  configuration.openai = {
    apiKey: "test-only-key",
    endpoint: "https://api.openai.com/v1",
    model: "gpt-4o-mini",
    temperature: 0.2,
  };
  const fetcher: typeof fetch = async () => new Response([
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Partial" }, finish_reason: null }] })}\n\n`,
    `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "length" }] })}\n\n`,
    "data: [DONE]\n\n",
  ].join(""), { headers: { "content-type": "text/event-stream" } });

  const result = await generateWithProvider(
    "openai", "Write more", AbortSignal.timeout(5_000), configuration, fetcher, () => {},
  );

  assert.equal(result.text, "Partial");
  assert.equal(result.complete, false);
});

test("OpenAI adapter surfaces provider errors without exposing API keys", async () => {
  for (const status of [401, 429]) {
    const configuration = createProviderConfiguration();
    configuration.openai = {
      apiKey: "do-not-leak-this-key",
      endpoint: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      temperature: 0.2,
    };
    const fetcher: typeof fetch = async () => Response.json(
      { error: { message: "Provider request failed" } },
      { status },
    );

    await assert.rejects(
      generateWithProvider("openai", "Prompt", AbortSignal.timeout(5_000), configuration, fetcher),
      (error: unknown) => {
        assert.ok(error instanceof Error);
        assert.ok(!error.message.includes("do-not-leak-this-key"));
        return true;
      },
    );
  }
});

test("Gemini adapter sends model parameters and normalizes a complete response", async () => {
  const configuration = createProviderConfiguration();
  let modelOptions: Record<string, unknown> | undefined;
  let promptSeen = "";
  const fakeModel = {
    generateContent: async (prompt: string) => {
      promptSeen = prompt;
      return { response: { text: () => "Gemini result", candidates: [{ finishReason: "STOP" }] } };
    },
    generateContentStream: async () => {
      throw new Error("Unexpected streaming call");
    },
  };
  const fakeClient = {
    getGenerativeModel: (options: Record<string, unknown>) => {
      modelOptions = options;
      return fakeModel;
    },
  };
  configuration.gemini = {
    client: fakeClient as unknown as NonNullable<typeof configuration.gemini>["client"],
    model: "gemini-contract-model",
    temperature: 0.35,
  };

  const result = await generateWithProvider(
    "gemini", "Improve this", AbortSignal.timeout(5_000), configuration,
  );

  assert.equal(promptSeen, "Improve this");
  assert.equal(modelOptions?.model, "gemini-contract-model");
  assert.deepEqual(modelOptions?.generationConfig, { temperature: 0.35, maxOutputTokens: 4096 });
  assert.deepEqual(result, {
    text: "Gemini result", complete: true, provider: "gemini", model: "gemini-contract-model",
  });
});

test("Gemini adapter emits stream chunks and marks non-STOP completion incomplete", async () => {
  const configuration = createProviderConfiguration();
  let finishReason = "STOP";
  const fakeModel = {
    generateContent: async () => {
      throw new Error("Unexpected non-streaming call");
    },
    generateContentStream: async () => ({
      stream: (async function* () {
        yield { text: () => "Gemini " };
        yield { text: () => "stream" };
      })(),
      response: Promise.resolve({
        text: () => "Gemini stream",
        candidates: [{ finishReason }],
      }),
    }),
  };
  const fakeClient = { getGenerativeModel: () => fakeModel };
  configuration.gemini = {
    client: fakeClient as unknown as NonNullable<typeof configuration.gemini>["client"],
    model: "gemini-contract-model",
    temperature: 0.1,
  };
  const emitted: string[] = [];

  const complete = await generateWithProvider(
    "gemini", "Stream this", AbortSignal.timeout(5_000), configuration, fetch, (text) => emitted.push(text),
  );

  assert.deepEqual(emitted, ["Gemini ", "stream"]);
  assert.equal(complete.complete, true);
  finishReason = "MAX_TOKENS";
  const incomplete = await generateWithProvider(
    "gemini", "Stream this", AbortSignal.timeout(5_000), configuration, fetch, () => {},
  );
  assert.equal(incomplete.complete, false);
});

test("Ollama adapter sends its JSON request contract", async () => {
  const { generateWithOllama } = await import("../src/lib/ai-enhance/providers");
  let requestUrl = "";
  let requestHeaders: Headers | undefined;
  let requestBody: Record<string, unknown> | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestUrl = String(input);
    requestHeaders = new Headers(init?.headers);
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return Response.json({ response: "Ollama result", done: true, done_reason: "stop" });
  };
  const result = await generateWithOllama(
    "Ollama prompt",
    { endpoint: "http://localhost:11434", model: "qwen-test", apiKey: "test-key", temperature: 0.4 },
    fetcher,
    AbortSignal.timeout(5_000),
  );

  assert.equal(requestUrl, "http://localhost:11434/api/generate");
  assert.equal(requestHeaders?.get("authorization"), "Bearer test-key");
  assert.deepEqual(requestBody, {
    model: "qwen-test",
    prompt: "Ollama prompt",
    stream: false,
    options: { temperature: 0.4, top_p: 0.9, num_predict: 4096 },
  });
  assert.deepEqual(result, {
    text: "Ollama result", complete: true, provider: "ollama", model: "qwen-test",
  });
});

test("Ollama adapter rejects non-success and malformed NDJSON responses", async () => {
  const { generateWithOllama } = await import("../src/lib/ai-enhance/providers");
  const configuration = { endpoint: "http://localhost:11434", model: "qwen-test" };
  await assert.rejects(generateWithOllama(
    "Prompt", configuration, async () => new Response("unavailable", { status: 503 }),
  ), /Ollama request failed/);
  await assert.rejects(generateWithOllama(
    "Prompt", configuration,
    async () => new Response("not-json\n", { headers: { "content-type": "application/x-ndjson" } }),
    AbortSignal.timeout(5_000),
    () => {},
  ));
});

test("Ollama adapter rejects a stream that ends before the done marker", async () => {
  const { generateWithOllama } = await import("../src/lib/ai-enhance/providers");
  await assert.rejects(generateWithOllama(
    "Prompt",
    { endpoint: "http://localhost:11434", model: "qwen-test" },
    async () => new Response('{"response":"partial","done":false}\n', {
      headers: { "content-type": "application/x-ndjson" },
    }),
    AbortSignal.timeout(5_000),
    () => {},
  ), /Incomplete Ollama stream/);
});
