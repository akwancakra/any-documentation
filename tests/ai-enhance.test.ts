import assert from "node:assert/strict";
test("public passages exclude executable MDX and hidden fields; revisions expire", async () => {
  const {projectPage,revision} = await import("../src/lib/ai/mdx/public");
  const page = {url:"/docs/demo",data:{title:"Demo",description:"Guide",
    content:"## Setup\n\nUse [this](secret) {secret}\n\n<Hidden>secret</Hidden>\n\n```ts\nconst x = 1\n```",
    frontmatter:{token:"secret"},toc:[{title:"Setup",url:"#setup",depth:2}]}};
  const rows = projectPage(page);
  assert.ok(rows.length);
  assert.doesNotMatch(JSON.stringify(rows),/secret/);
  assert.ok(rows.some(row=>row.anchor==="#setup" && row.body.includes("const x = 1")));
  const hash = revision(page);
  page.data.content += "updated";
  assert.notEqual(revision(page),hash);
  for (const flags of [{draft:true},{hidden:true},{published:false},{visibility:"private"},{ai:false}])
    assert.deepEqual(projectPage({...page,data:{...page.data,frontmatter:flags}}),[]);
  assert.equal(revision(null),null);
});
test("line review handles repeated text, mixed selections, stale hashes and overlap", async () => {
  const {planChanges,selectChanges} = await import("../src/lib/ai/changes");
  const source = "same\r\nmiddle\r\nsame";
  const plan = planChanges(source,"first\r\nmiddle\r\nlast");
  assert.equal(plan.edits.length,2);
  assert.equal(selectChanges(source,plan,[1]),"same\r\nmiddle\r\nlast");
  assert.equal(selectChanges(source,plan,[0,1]),"first\r\nmiddle\r\nlast");
  assert.throws(() => selectChanges("new",plan,[0]));
  assert.throws(() => selectChanges(source,{...plan,edits:[plan.edits[0],plan.edits[0]]},[0,1]));
});
import { readDraft, readLines } from "../src/lib/ai/stream";

test("stream parser preserves split unicode and rejects missing final event", async () => {
  const bytes = new TextEncoder().encode('{"delta":"📝"}\n');
  const body = new ReadableStream({start(c) {
    c.enqueue(bytes.slice(0,12)); c.enqueue(bytes.slice(12)); c.close();
  }});
  const lines = [];
  for await (const line of readLines(body)) lines.push(line);
  assert.deepEqual(lines,['{"delta":"📝"}']);
  await assert.rejects(readDraft(new Response(bytes), () => {}));
});

test("a partial stream cannot trigger cross-provider fallback", async () => {
  let calls = 0;
  const response = await handleAiEnhancePost(new Request("http://localhost",{
    method:"POST", headers:{"content-type":"application/json",accept:"application/x-ndjson"},
    body:JSON.stringify({content:"hello"}),
  }), createHandlerDependencies({
    generate: async (_provider, _prompt, _signal, emit) => {
      calls++;
      emit?.("partial");
      throw Error("private");
    },
  }));
  const text = await response.text();
  assert.equal(calls,1);
  assert.match(text,/partial/);
  assert.doesNotMatch(text,/private/);
});
import { discoverModels } from "../src/lib/ai/discovery";

test("discovery normalizes Gemini model names and refuses redirects", async () => {
  const models = await discoverModels("gemini","https://generativelanguage.googleapis.com","dummy", async (url, options) => {
    assert.equal(options?.redirect,"error");
    assert.ok(!String(url).includes("dummy"));
    return Response.json({models:[{name:"models/gemini-test"},{name:"models/gemini-test"}]});
  });
  assert.deepEqual(models,["gemini-test"]);
});
import { getAiConfigurationState, validateSettings } from "../src/lib/ai/settings";
test("AI configuration state reflects the latest saved revision", () => {
  assert.equal(getAiConfigurationState(0, false), "not-configured");
  assert.equal(getAiConfigurationState(1, false), "saved-disabled");
  assert.equal(getAiConfigurationState(1, true), "active");
});

test("test chat accepts only enabled curated models", async () => {
  const {canTest} = await import("../src/lib/ai/settings");
  const target = {enabled:true, model:"first", models:["second"]};
  assert.ok(canTest(target,"second"));
  assert.ok(!canTest(target,"other"));
  assert.ok(!canTest({...target,enabled:false},"first"));
});

test("provider settings reject unapproved destinations and invalid parameters", () => {
  const input = { provider:"openai", endpoint:"https://api.openai.com/v1", model:"gpt-4o-mini", temperature:0, enabled:true };
  assert.deepEqual(validateSettings(input), input);
  assert.throws(() => validateSettings({...input, endpoint:"http://api.openai.com/v1"}));
  assert.throws(() => validateSettings({...input, endpoint:"https://localhost/v1"}));
  assert.throws(() => validateSettings({...input, endpoint:"https://127.0.0.1/v1"}));
  assert.throws(() => validateSettings({...input, endpoint:"https://api.openai.com/v1?token=secret"}));
  assert.throws(() => validateSettings({...input, temperature:3}));
  assert.throws(() => validateSettings({...input, timeout:61}));
  assert.throws(() => validateSettings({...input, priority:-1}));
  assert.throws(() => validateSettings({...input, models:["../secret"]}));
});
test("provider settings accept any OpenAI-compatible HTTPS base URL", () => {
  for (const endpoint of [
    "https://api.groq.com/openai/v1",
    "https://openrouter.ai/api/v1",
    "https://api.deepseek.com/v1",
    "https://llm.example.net/custom/v1",
  ]) {
    assert.equal(validateSettings({
      provider:"openai", endpoint, model:"provider-model", temperature:0.1, enabled:true,
    }).endpoint,endpoint);
  }
});

test("outbound DNS accepts public IPs but blocks private and mixed answers", async () => {
  const {ensurePublicDns,isPublicAddress} = await import("../src/lib/ai/safe-endpoint");
  assert.ok(isPublicAddress("::ffff:8.8.8.8"));
  assert.ok(!isPublicAddress("::ffff:127.0.0.1"));
  const resolver = async (_host:string) => [{address:"93.184.216.34",family:4}];
  assert.deepEqual(await ensurePublicDns("api.example.com",resolver),await resolver("api.example.com"));
  for (const address of ["127.0.0.1","10.2.3.4","169.254.169.254","::1","fd00::1","fe80::1"]) {
    await assert.rejects(ensurePublicDns("api.example.com",async()=>[
      {address:"93.184.216.34",family:4},{address,family:address.includes(":")?6:4},
    ]));
  }
});

test("MDX guard preserves executable syntax, destinations and metadata", async () => {
  const {checkMdx} = await import("../src/lib/ai/mdx/index");
  const source = "---\ntitle: Hello\n---\n\n# Title\n\n<Card /> {x} `sample` [label](/docs)";
  checkMdx(source, source.replace("Title","New title"));
  for (const token of ["Hello","Card","x","sample","/docs"]) {
    assert.throws(() => checkMdx(source,source.replace(token,"changed")));
  }
  assert.throws(() => checkMdx("Hello","Hello {"));
});
import { test } from "node:test";
import {
  applyCandidate,
  cancelCandidate,
  createCandidate,
} from "../src/lib/ai-enhance/editor-candidate";
import { createAiEnhanceRateLimiter } from "../src/lib/ai-enhance/rate-limit";
import {
  handleAiEnhanceGet,
  handleAiEnhancePost,
} from "../src/lib/ai-enhance/handler";
import { parseAiEnhanceMaxContentLength } from "../src/lib/ai-enhance/config";
import {
  generateWithOllama,
  normalizeGeminiResponse,
  normalizeOllamaResponse,
  normalizeOpenAICompletion,
} from "../src/lib/ai-enhance/providers";
import { getAiEnhanceAvailability } from "../src/lib/ai-enhance-env";
import type { ProviderId } from "../src/lib/ai-enhance/types";

test("candidate can be applied without changing the source before approval", () => {
  const source = "# Original";
  const candidate = createCandidate(source, "# Revised", "openai", "gpt-4o-mini");

  assert.equal(source, "# Original");
  assert.equal(applyCandidate(source, candidate), "# Revised");
});

test("canceling a candidate preserves the source", () => {
  const source = "# Original";

  assert.equal(cancelCandidate(source), source);
});

test("a stale candidate cannot replace edits made after generation", () => {
  const candidate = createCandidate(
    "# Original",
    "# Revised",
    "openai",
    "gpt-4o-mini"
  );

  assert.throws(
    () => applyCandidate("# Newer edit", candidate),
    /document changed/i
  );
});

class InMemoryAtomicBucketStore {
  readonly counts = new Map<string, number>();
  readonly cleanupDates: Date[] = [];

  async consumeMany(
    claims: Array<{ scope: string; bucketStart: Date; limit: number }>
  ) {
    const keys = claims.map(
      ({ scope, bucketStart }) => `${scope}:${bucketStart.toISOString()}`
    );
    if (
      claims.some(
        ({ limit }, index) => (this.counts.get(keys[index]) ?? 0) >= limit
      )
    ) {
      return false;
    }
    for (const key of keys) this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    return true;
  }

  async cleanupBefore(instant: Date) {
    this.cleanupDates.push(instant);
  }
}

test("admin requests share a five-per-minute bucket and include a daily bucket", async () => {
  const store = new InMemoryAtomicBucketStore();
  const limiter = createAiEnhanceRateLimiter(store);
  const now = new Date("2026-12-13T10:15:42.000Z");

  const results = await Promise.all(
    Array.from({ length: 6 }, () => limiter.consumeAdminRequest("admin-1", now))
  );

  assert.equal(results.filter(Boolean).length, 5);
  assert.ok(
    [...store.counts.keys()].some((key) => key.startsWith("user:admin-1:minute:"))
  );
  assert.ok(
    [...store.counts.keys()].some((key) => key.startsWith("user:admin-1:day:"))
  );
});

test("admin daily quota allows sixty requests and rejects the sixty-first", async () => {
  const limiter = createAiEnhanceRateLimiter(new InMemoryAtomicBucketStore());
  const now = new Date("2026-12-13T00:00:00.000Z");
  const results = await Promise.all(
    Array.from({ length: 61 }, (_, index) =>
      limiter.consumeAdminRequest(
        "admin-2",
        new Date(now.getTime() + index * 60_000)
      )
    )
  );

  assert.equal(results.filter(Boolean).length, 60);
});

test("provider quota is global per provider and expires at the UTC day boundary", async () => {
  const store = new InMemoryAtomicBucketStore();
  const limiter = createAiEnhanceRateLimiter(store);
  const start = new Date("2026-12-13T23:59:59.000Z");
  const results = await Promise.all(
    Array.from({ length: 201 }, () => limiter.consumeProviderAttempt("openai", start))
  );

  assert.equal(results.filter(Boolean).length, 200);
  assert.equal(
    await limiter.consumeProviderAttempt("openai", new Date("2026-12-14T00:00:00.000Z")),
    true
  );
  assert.equal(
    await limiter.consumeProviderAttempt("gemini", new Date("2026-12-13T12:00:00.000Z")),
    true
  );
  assert.ok(
    store.cleanupDates.some(
      (date) => date.toISOString() === "2026-12-05T23:59:59.000Z"
    )
  );
});

function createHandlerDependencies(
  overrides: Partial<Parameters<typeof handleAiEnhanceGet>[0]> = {}
) {
  const dependencies = {
    getSession: async () => ({
      user: { id: "admin-1", role: "admin" },
    }),
    getAvailability: () => ({
      openai: true,
      gemini: true,
      ollama: false,
    }),
    getOrder: (): ProviderId[] => ["openai", "gemini"],
    limiter: {
      consumeAdminRequest: async () => true,
      consumeProviderAttempt: async () => true,
    },
    generate: async (
      provider: "openai" | "gemini" | "ollama",
      _prompt: string,
      _signal: AbortSignal
    ) => ({
      text: `# generated by ${provider}`,
      complete: true,
      provider,
      model: "test-model",
    }),
    ...overrides,
  };
  return dependencies;
}

test("cancelling generation prevents fallback", async () => {
  const controller = new AbortController();
  const request = new Request("http://localhost", {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({content:"draft"}), signal:controller.signal,
  });
  let calls = 0;
  const response = await handleAiEnhancePost(request, createHandlerDependencies({
    generate: async () => {
      calls++;
      controller.abort();
      throw Error("stopped");
    },
  }));
  assert.equal(calls,1);
  assert.equal(response.status,499);
});

test("GET availability is restricted to authenticated admins", async () => {
  const unauthenticated = await handleAiEnhanceGet(
    createHandlerDependencies({ getSession: async () => null })
  );
  const regularUser = await handleAiEnhanceGet(
    createHandlerDependencies({
      getSession: async () => ({ user: { id: "user-1", role: "user" } }),
    })
  );
  const admin = await handleAiEnhanceGet(createHandlerDependencies());

  assert.equal(unauthenticated.status, 401);
  assert.equal(regularUser.status, 403);
  assert.equal(admin.status, 200);
  assert.deepEqual((await admin.json()).available, {
    openai: true,
    gemini: true,
    ollama: false,
  });
});

test("POST rejects unauthenticated users and authenticated non-admins", async () => {
  const unauthenticated = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      body: JSON.stringify({ content: "# hi" }),
    }),
    createHandlerDependencies({ getSession: async () => null })
  );
  const regularUser = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      body: JSON.stringify({ content: "# hi" }),
    }),
    createHandlerDependencies({
      getSession: async () => ({ user: { id: "user-1", role: "user" } }),
    })
  );

  assert.equal(unauthenticated.status, 401);
  assert.equal(regularUser.status, 403);
});

test("POST validates JSON shape, enhancement type, provider, and content length", async () => {
  const dependencies = createHandlerDependencies();
  const inputs = [
    "{",
    JSON.stringify([]),
    JSON.stringify({ content: "# hi", type: "translate" }),
    JSON.stringify({ content: "# hi", provider: "unknown" }),
    JSON.stringify({ content: "   " }),
    JSON.stringify({ content: "x".repeat(24_001) }),
  ];

  for (const body of inputs) {
    const response = await handleAiEnhancePost(
      new Request("http://local/api/ai-enhance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
      dependencies
    );
    assert.equal(response.status, 400);
  }
});

test("POST accepts only the application/json media type", async () => {
  const response = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/jsonp" },
      body: JSON.stringify({ content: "# Source" }),
    }),
    createHandlerDependencies()
  );

  assert.equal(response.status, 400);
});

test("POST rejects a body over 256 KiB before provider use", async () => {
  let called = false;
  const dependencies = createHandlerDependencies({
    generate: async () => {
      called = true;
      return { text: "unexpected", complete: true, provider: "openai", model: "x" };
    },
  });
  const response = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "x".repeat(300_000) }),
    }),
    dependencies
  );

  assert.equal(response.status, 413);
  assert.equal(called, false);
});

test("max content length configuration rejects invalid values and stays within body limit", () => {
  assert.equal(parseAiEnhanceMaxContentLength(undefined), 24_000);
  assert.equal(parseAiEnhanceMaxContentLength("12000"), 12_000);
  assert.equal(parseAiEnhanceMaxContentLength("invalid"), 24_000);
  assert.equal(parseAiEnhanceMaxContentLength("12chars"), 24_000);
  assert.equal(parseAiEnhanceMaxContentLength("0"), 24_000);
  assert.equal(parseAiEnhanceMaxContentLength("-1"), 24_000);
  assert.equal(parseAiEnhanceMaxContentLength("999999"), 256 * 1024);
});

test("auto mode may fall back, but explicit provider selection never does", async () => {
  const attempted: string[] = [];
  const dependencies = createHandlerDependencies({
    generate: async (provider, _prompt, _signal) => {
      attempted.push(provider);
      if (provider === "openai") throw new Error("upstream failure");
      return { text: "# Gemini result", complete: true, provider, model: "gemini-test" };
    },
  });
  const automatic = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "# Source" }),
    }),
    dependencies
  );

  assert.equal(automatic.status, 200);
  assert.deepEqual(attempted, ["openai", "gemini"]);
  assert.equal((await automatic.json()).provider, "gemini");

  attempted.length = 0;
  const explicit = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "# Source", provider: "openai" }),
    }),
    dependencies
  );

  assert.equal(explicit.status, 502);
  assert.deepEqual(attempted, ["openai"]);
});

test("POST rejects incomplete provider output and enforces quotas", async () => {
  const incomplete = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "# Source" }),
    }),
    createHandlerDependencies({
      generate: async () => ({
        text: "# Partial",
        complete: false,
        provider: "openai",
        model: "test",
      }),
    })
  );
  const rateLimited = await handleAiEnhancePost(
    new Request("http://local/api/ai-enhance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "# Source" }),
    }),
    createHandlerDependencies({
      limiter: {
        consumeAdminRequest: async () => false,
        consumeProviderAttempt: async () => true,
      },
    })
  );

  assert.equal(incomplete.status, 502);
  assert.equal(rateLimited.status, 429);
});

test("provider adapters mark empty and truncated responses incomplete", () => {
  assert.deepEqual(
    normalizeOpenAICompletion({
      choices: [{ message: { content: "done" }, finish_reason: "stop" }],
    }),
    { text: "done", complete: true }
  );
  assert.equal(
    normalizeOpenAICompletion({
      choices: [{ message: { content: "partial" }, finish_reason: "length" }],
    }).complete,
    false
  );
  assert.equal(
    normalizeOpenAICompletion({
      choices: [{ message: { content: "" }, finish_reason: "stop" }],
    }).complete,
    false
  );

  assert.deepEqual(normalizeGeminiResponse("done", "STOP"), {
    text: "done",
    complete: true,
  });
  assert.equal(normalizeGeminiResponse("partial", "MAX_TOKENS").complete, false);
  assert.equal(normalizeGeminiResponse("", "STOP").complete, false);

  assert.deepEqual(
    normalizeOllamaResponse({ response: "done", done: true }),
    { text: "done", complete: true }
  );
  assert.equal(
    normalizeOllamaResponse({ response: "partial", done: false }).complete,
    false
  );
});

test("Ollama uses num_predict and omits bearer auth when no key is configured", async () => {
  let requestHeaders: Headers | undefined;
  let requestBody: Record<string, unknown> | undefined;
  const result = await generateWithOllama(
    "private document",
    {
      endpoint: "http://localhost:11434/",
      model: "llama3.2",
      apiKey: undefined,
    },
    async (_url, init) => {
      requestHeaders = new Headers(init?.headers);
      requestBody = JSON.parse(String(init?.body));
      return Response.json({ response: "# Result", done: true });
    }
  );

  assert.equal(result.text, "# Result");
  assert.equal(requestHeaders?.has("authorization"), false);
  assert.deepEqual(requestBody?.options, {
    temperature: 0.1,
    top_p: 0.9,
    num_predict: 4096,
  });
});

test("Ollama refuses to send a configured key over remote plain HTTP", async () => {
  let fetchCalled = false;
  await assert.rejects(
    () =>
      generateWithOllama(
        "document",
        {
          endpoint: "http://ai.example.com:11434",
          model: "llama3.2",
          apiKey: "secret",
        },
        async () => {
          fetchCalled = true;
          return Response.json({ response: "unexpected", done: true });
        }
      ),
    /HTTPS/
  );
  assert.equal(fetchCalled, false);
});

test("legacy environment variables cannot activate providers", () => {
  const keys = ["OLLAMA_ENABLED", "OLLAMA_API_ENDPOINT", "OLLAMA_API_KEY"] as const;
  const previous = Object.fromEntries(
    keys.map((key) => [key, process.env[key]])
  );
  try {
    delete process.env.OLLAMA_API_KEY;
    process.env.OLLAMA_API_ENDPOINT = "http://localhost:11434";
    delete process.env.OLLAMA_ENABLED;

    assert.equal(getAiEnhanceAvailability().ollama, false);
  } finally {
    for (const key of keys) {
      const value = previous[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
import { sealKey, openKey } from "../src/lib/ai/credentials";

test("credentials stay bound to provider and destination through key rotation", () => {
  const keys = { v1: Buffer.alloc(32, 1).toString("base64") };
  const target = { provider: "openai", endpoint: "https://api.openai.com/v1" };
  const encrypted = sealKey("secret-value", target, "v1", keys);
  assert.notEqual(encrypted, sealKey("secret-value", target, "v1", keys));
  assert.ok(!encrypted.includes("secret-value"));
  assert.equal(openKey(encrypted, target, { ...keys, v2: Buffer.alloc(32, 2).toString("base64") }), "secret-value");
  assert.throws(() => openKey(encrypted, { ...target, provider: "other" }, keys));
  assert.throws(() => openKey(encrypted, { ...target, endpoint: "https://example.org" }, keys));
  assert.throws(() => openKey(encrypted, target, {}));
  assert.throws(() => openKey(encrypted.slice(0, -4) + "AAAA", target, keys));
});
