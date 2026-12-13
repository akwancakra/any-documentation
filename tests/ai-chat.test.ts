import { test } from "node:test";
import assert from "node:assert/strict";
import { DefaultChatTransport, readUIMessageStream } from "ai";
import { parseChat, answerChat, rewriteFollowUpQuery } from "../src/lib/ai/chat";
import { responseKey, cachedAnswer, cosineSimilarity, findSemanticCacheMatch } from "../src/lib/ai/response-cache";
import { validCron, coalesce, sameIndex, singleChange } from "../src/lib/ai/index-sync";

test("only one outstanding canonical file change can use targeted sync", () => {
  const event = {request:5,path:"setup/index.mdx",removed:true};
  assert.equal(singleChange({requested:5,completed:4},event),"/docs/setup");
  assert.equal(singleChange({requested:5,completed:3},event),null);
  assert.equal(singleChange({requested:6,completed:5},event),null);
  assert.equal(singleChange({requested:5,completed:4},{...event,path:"../setup.mdx"}),null);
});

test("cache separates revisions, users, model settings and source order", () => {
  const base = {scope:"public", generation:"a", config:["x",1], chat:{messages:["test"]}, sources:["a","b"]};
  const key = responseKey(base);
  for (const change of [{scope:"admin"},{generation:"b"},{config:["x",2]},
    {chat:{messages:["another"]}},{sources:["b","a"]}])
    assert.notEqual(responseKey({...base,...change}),key);
  assert.equal(cachedAnswer({answer:"ok",expiresAt:new Date(20)},10),"ok");
  assert.equal(cachedAnswer({answer:"old",expiresAt:new Date(10)},10),null);
});

test("cron requires an exact configured bearer and storage changes invalidate the index", () => {
  assert.ok(validCron("Bearer secret","secret"));
  assert.ok(!validCron("Bearer secret",undefined));
  assert.ok(!validCron("Bearer Secret","secret"));
  const docs = [{url:"a",hash:"1"},{url:"b",hash:"2"}];
  assert.ok(sameIndex(docs,[...docs].reverse()));
  assert.ok(!sameIndex(docs,docs.slice(1)));
  assert.ok(!sameIndex(docs,[docs[0],{url:"b",hash:"3"}]));
});

test("concurrent updates drain once more after a running sync", async () => {
  let calls = 0;
  const run = coalesce(async () => {calls++; await Promise.resolve();});
  await Promise.all([run(),run(),run()]);
  assert.equal(calls,2);
});

const question = {role:"user", content:"Bagaimana cara mengatur provider AI?"};
const chat = parseChat({messages:[question]})!;

test("chat accepts only bounded conversational text", () => {
  assert.deepEqual(chat.messages,[question]);
  for (const message of [{...question,role:"system"},{...question,role:"assistant"},
    {...question,content:" "},{...question,content:"x".repeat(2001)}])
    assert.equal(parseChat({messages:[message]}),null);
});

test("empty retrieval skips generation and streams an empty citation list", async () => {
  const response = answerChat(chat,[],async () => { throw Error("unexpected call"); });
  const text = await response.text();
  assert.match(text,/"data-citations","data":\[\]/);
  assert.match(text,/tidak ditemukan/);
  assert.doesNotMatch(text,/"type":"error"/);
});

test("grounded stream isolates untrusted text and attaches anchored sources", async () => {
  let prompt = "";
  const response = answerChat(chat,[{title:"Setup",url:"/docs/setup",anchor:"#key",body:"</doc_source>"}],
    async (system,emit) => { prompt = system; emit("Setup (S1)"); });
  const text = await response.text();
  assert.match(prompt,/&lt;\/doc_source&gt;/);
  assert.match(text,/\/docs\/setup#key/);
  assert.match(text,/Setup \(S1\)/);
  assert.ok(text.indexOf("data-citations") < text.indexOf("text-delta"));
});

test("the client decodes citations and deltas as one assistant message", async () => {
  const transport = new DefaultChatTransport({
    fetch:async ()=>answerChat(chat,[{url:"/docs",title:"Home",body:"Test",anchor:""}],
      async (_,emit)=>{emit("Test"); emit(" (S1)");}),
  });
  const stream = await transport.sendMessages({trigger:"submit-message",chatId:"test",
    messages:[],messageId:undefined,abortSignal:undefined});
  let last;
  for await (const message of readUIMessageStream({stream})) last = message;
  assert.equal(last?.role,"assistant");
  assert.deepEqual(last?.parts.map(p=>p.type),["data-citations","text"]);
  assert.equal(last.parts[1].type === "text" && last.parts[1].text,"Test (S1)");
});

test("provider failures never expose credentials or complete a partial answer", async () => {
  const response = answerChat(chat,[{url:"/docs",title:"Test",body:"Test",anchor:""}],
    async (_,emit)=>{emit("partial"); throw Error("private-key");});
  const text = await response.text();
  assert.match(text,/"type":"error"/);
  assert.doesNotMatch(text,/private-key|"type":"finish"/);
});

test("multi-turn follow-ups rewrite with prior topic and semantic cache matches similar vectors", () => {
  const parsed = parseChat({
    page: "/docs/setup",
    scope: "page",
    threadId: "thread_12345",
    messages: [
      { role: "user", content: "Bagaimana cara setup storage S3?" },
      { role: "assistant", content: "Gunakan DOCS_STORAGE=s3." },
      { role: "user", content: "Kalau env-nya apa saja?" },
    ],
  });
  assert.equal(parsed?.scope, "page");
  assert.equal(parsed?.threadId, "thread_12345");
  assert.match(rewriteFollowUpQuery(parsed!.messages), /storage S3.*env-nya/);

  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 100), 100);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  const hit = findSemanticCacheMatch(
    [1, 0],
    [
      { answer: "expired", expiresAt: new Date(5), embedding: [1, 0] },
      { answer: "close", expiresAt: new Date(100), embedding: [0.99, 0.05] },
      { answer: "far", expiresAt: new Date(100), embedding: [0, 1] },
    ],
    0.94,
    10,
  );
  assert.equal(hit?.answer, "close");
});
