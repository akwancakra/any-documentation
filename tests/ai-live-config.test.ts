import assert from "node:assert/strict";
import { test } from "node:test";
import { loadAiLiveConfiguration } from "../scripts/ai-live-config";

const enabledEnv = {
  AI_LIVE_TESTS: "1",
  AI_LIVE_PROVIDER: "openai",
  AI_LIVE_MODEL: "gpt-4o-mini",
  AI_LIVE_API_KEY: "test-only-key",
};

test("live configuration requires explicit opt-in", () => {
  assert.throws(() => loadAiLiveConfiguration({}), /AI_LIVE_TESTS=1/);
});

test("live configuration validates provider, model and required API keys", () => {
  assert.throws(
    () => loadAiLiveConfiguration({...enabledEnv, AI_LIVE_PROVIDER:"unknown"}),
    /AI_LIVE_PROVIDER/,
  );
  assert.throws(
    () => loadAiLiveConfiguration({...enabledEnv, AI_LIVE_MODEL:""}),
    /AI_LIVE_MODEL/,
  );
  assert.throws(
    () => loadAiLiveConfiguration({...enabledEnv, AI_LIVE_API_KEY:""}),
    /AI_LIVE_API_KEY/,
  );
});

test("OpenAI-compatible live config accepts only public HTTPS endpoints", () => {
  const config = loadAiLiveConfiguration({
    ...enabledEnv,
    AI_LIVE_BASE_URL:"https://api.groq.com/openai/v1",
  });
  assert.equal(config.provider,"openai");
  assert.equal(config.model,"gpt-4o-mini");
  assert.equal(config.configuration.openai?.endpoint,"https://api.groq.com/openai/v1");
  assert.equal(config.configuration.openai?.apiKey,"test-only-key");
  assert.throws(
    () => loadAiLiveConfiguration({...enabledEnv, AI_LIVE_BASE_URL:"http://localhost:3000"}),
    /public HTTPS/,
  );
});

test("Gemini live config constructs the SDK client without a network call", () => {
  const config = loadAiLiveConfiguration({
    ...enabledEnv,
    AI_LIVE_PROVIDER:"gemini",
    AI_LIVE_MODEL:"gemini-test",
  });
  assert.equal(config.provider,"gemini");
  assert.equal(config.configuration.gemini?.model,"gemini-test");
  assert.ok(config.configuration.gemini?.client);
});

test("Ollama live config permits the local default and requires public HTTPS remotely", () => {
  const local = loadAiLiveConfiguration({
    AI_LIVE_TESTS:"1",
    AI_LIVE_PROVIDER:"ollama",
    AI_LIVE_MODEL:"llama3.2",
  });
  assert.equal(local.configuration.ollama?.endpoint,"http://localhost:11434");
  assert.equal(local.configuration.ollama?.apiKey,undefined);

  const remote = loadAiLiveConfiguration({
    AI_LIVE_TESTS:"1",
    AI_LIVE_PROVIDER:"ollama",
    AI_LIVE_MODEL:"llama3.2",
    AI_LIVE_BASE_URL:"https://ollama.example.net",
  });
  assert.equal(remote.configuration.ollama?.endpoint,"https://ollama.example.net");
  assert.throws(
    () => loadAiLiveConfiguration({
      AI_LIVE_TESTS:"1",
      AI_LIVE_PROVIDER:"ollama",
      AI_LIVE_MODEL:"llama3.2",
      AI_LIVE_BASE_URL:"http://ollama.example.net",
    }),
    /public HTTPS/,
  );
});
