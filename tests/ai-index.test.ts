import test from "node:test";
import assert from "node:assert/strict";

test("Cohere reorders only supplied passages and fails back to original order", async () => {
  const {rerank} = await import("../src/lib/ai/rerank");
  const config = {kind:"COHERE" as const,modelId:"rerank-v3.5",apiKey:"fixture"};
  const rows = ["a","b"].map(body=>({title:"Doc",body}));
  let request;
  const ranked = await rerank(config,"topic",rows,async (url,init)=>{
    request = [String(url),init?.redirect,JSON.parse(String(init?.body)).documents];
    return Response.json({results:[{index:1},{index:0}]});
  });
  assert.deepEqual(request,["https://api.cohere.com/v2/rerank","error",["Doc\na","Doc\nb"]]);
  assert.deepEqual(ranked,[rows[1],rows[0]]);
  for (const indices of [[1,1],[2,0],[1],[]]) {
    assert.deepEqual(await rerank(config,"topic",rows,async ()=>
      Response.json({results:indices.map(index=>({index}))})),rows);
  }
  assert.deepEqual(await rerank(config,"topic",rows,async ()=>{throw Error("timeout")}),rows);
});

test("reranking supports Cohere and OpenAI-compatible endpoints while blocking misuse", async () => {
  const {validateProviderEndpoint,validateProviderCapability} = await import("../src/lib/ai/registry");
  const {rerank} = await import("../src/lib/ai/rerank");
  assert.equal(validateProviderEndpoint("COHERE"),"https://api.cohere.com/v2");
  assert.throws(()=>validateProviderEndpoint("COHERE","https://other.example.org"));
  assert.throws(()=>validateProviderCapability("COHERE","CHAT"));
  assert.throws(()=>validateProviderCapability("OPENAI","RERANK"));
  assert.doesNotThrow(()=>validateProviderCapability("OPENAI_COMPATIBLE","RERANK"));
  const rows = ["a","b"].map(body=>({title:"Doc",body}));
  let targetUrl = "";
  const ranked = await rerank(
    {kind:"OPENAI_COMPATIBLE",endpoint:"https://openrouter.ai/api/v1",modelId:"cohere/rerank-v3.5",apiKey:"fixture"},
    "topic",
    rows,
    async (url,init)=>{
      targetUrl = String(url);
      assert.equal(init?.redirect,"error");
      return Response.json({results:[{index:1},{index:0}]});
    },
  );
  assert.equal(targetUrl,"https://openrouter.ai/api/v1/rerank");
  assert.deepEqual(ranked,[rows[1],rows[0]]);
});

test("MDX chunks preserve inline spacing, repeated headings and long code without exposing expressions", async () => {
  const {projectPage} = await import("../src/lib/ai/mdx/public");
  const rows = projectPage({url:"/docs/demo",data:{title:"Demo",description:"",frontmatter:{},toc:[],
    content:"## A\n\nHello **world**! {secret}\n\n### A\n\n```js\n"+"x".repeat(3200)+"\n```"}});
  assert.match(rows[0].body,/Hello world!/);
  assert.equal(rows[1].anchor,"#a-1");
  assert.equal(rows[1].breadcrumb,"A > A");
  assert.equal(rows.map(r=>r.body).join("").match(/x/g)?.length,3200);
  assert.doesNotMatch(JSON.stringify(rows),/secret/);
});

test("RRF promotes agreement; matching dimensions alone cannot authorize vector reuse", async () => {
  const {fuse, matches, allowedVisibilities, buildRelaxedTsQuery} = await import("../src/lib/ai/retrieval");
  const {documentVisibility} = await import("../src/lib/ai/mdx/public");
  assert.deepEqual(fuse(["a","b"],["c","b"]),["b","a","c"]);
  const config = {providerId:"one",modelId:"m",dimensions:3};
  assert.ok(matches(config,config));
  for (const change of [{providerId:"two"},{modelId:"n"},{dimensions:4}])
    assert.ok(!matches(config,{...config,...change}));
  assert.equal(documentVisibility({}), "PUBLIC");
  assert.equal(documentVisibility({visibility:"authenticated"}), "AUTHENTICATED");
  assert.equal(documentVisibility({private:true}), "ADMIN_ONLY");
  assert.equal(documentVisibility({draft:true}), null);
  assert.deepEqual(allowedVisibilities("PUBLIC"), ["PUBLIC"]);
  assert.deepEqual(allowedVisibilities("AUTHENTICATED"), ["PUBLIC","AUTHENTICATED"]);
  assert.deepEqual(allowedVisibilities("ADMIN"), ["PUBLIC","AUTHENTICATED","ADMIN_ONLY"]);
  assert.equal(buildRelaxedTsQuery("carikan dokumen mengenai alur kerja editor"), "alur | kerja | editor");
  assert.equal(buildRelaxedTsQuery("alur kerja editor tuh gimana, coba cariin yang relevan"), "alur | kerja | editor");
});
