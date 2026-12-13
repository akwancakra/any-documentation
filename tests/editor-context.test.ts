import { test } from "node:test";
import assert from "node:assert/strict";
import { parseContext, gatherContext } from "../src/lib/ai-enhance/editor-context";

test("editor references are opt-in, bounded and reject traversal", () => {
  assert.equal(parseContext(undefined), null);
  for (const paths of [["../private"], ["a","b","c","d"], [42]])
    assert.throws(() => parseContext({paths, related:false}));
});

test("manual quotas, current document exclusion, escaped references and offline fallback", async () => {
  const options = parseContext({current:"a.mdx", paths:["a","b","b.mdx","c"], related:true});
  const read = async (url:string) => [1,2,3].map(i=>({url,body:`<${i}>`}));
  const context = await gatherContext(options!, "draft", read, async ()=>[
    {url:"/docs/a",body:"self"}, {url:"/docs/b",body:"duplicate"}, {url:"/docs/d",body:"related"},
  ]);
  assert.doesNotMatch(context,/self|duplicate|<1>|&lt;3/);
  assert.match(context,/related/);
  assert.equal(context.match(/&lt;1&gt;/g)?.length,2);
  assert.match(await gatherContext(options!, "draft", read, async ()=>{throw Error();}), /docs\/c/);
});
