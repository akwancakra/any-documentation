import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateAiQualityCase } from "./helpers/ai-quality";

const testCase = {
  id: "setup-guide",
  type: "improve" as const,
  source: [
    "---",
    "title: Setup Guide",
    "---",
    "",
    "# Setup",
    "",
    "Two retries are allowed.",
    "",
    "Read [the guide](/guide).",
    "",
    "```ts",
    "const retries = 2;",
    "```",
  ].join("\n"),
  mustInclude: ["You may retry twice.", "[the guide](/guide)", "const retries = 2;"],
  mustNotInclude: ["Retry forever."],
};

test("quality evaluator accepts complete output with required content and preserved MDX", async () => {
  const result = await evaluateAiQualityCase(testCase, {
    text: [
      "---",
      "title: Setup Guide",
      "---",
      "",
      "# Setup",
      "",
      "You may retry twice.",
      "",
      "Read [the guide](/guide).",
      "",
      "```ts",
      "const retries = 2;",
      "```",
    ].join("\n"),
    complete: true,
  });

  assert.deepEqual(result, { passed: true, failures: [] });
});

test("quality evaluator rejects incomplete and empty results", async () => {
  const result = await evaluateAiQualityCase(testCase, { text: "  ", complete: false });

  assert.equal(result.passed, false);
  assert.ok(result.failures.some((failure) => /incomplete/i.test(failure)));
  assert.ok(result.failures.some((failure) => /empty/i.test(failure)));
});

test("quality evaluator rejects code-fenced and unparsable output", async () => {
  const fenced = await evaluateAiQualityCase(testCase, {
    text: "```mdx\n# Setup\n```",
    complete: true,
  });
  assert.ok(fenced.failures.some((failure) => /code fence/i.test(failure)));

  const invalid = await evaluateAiQualityCase(testCase, {
    text: "# Setup\n\n{",
    complete: true,
  });
  assert.ok(invalid.failures.some((failure) => /parse|structure/i.test(failure)));
});

test("quality evaluator rejects changed structure and fixture constraint violations", async () => {
  const changedLink = await evaluateAiQualityCase(testCase, {
    text: [
      "---",
      "title: Setup Guide",
      "---",
      "",
      "# Setup",
      "",
      "You may retry twice.",
      "",
      "Read [the guide](/other).",
      "",
      "```ts",
      "const retries = 2;",
      "```",
    ].join("\n"),
    complete: true,
  });
  assert.ok(changedLink.failures.some((failure) => /structure|preserv/i.test(failure)));

  const constraints = await evaluateAiQualityCase(testCase, {
    text: [
      "---",
      "title: Setup Guide",
      "---",
      "",
      "# Setup",
      "",
      "Retry forever.",
      "",
      "Read [the guide](/guide).",
      "",
      "```ts",
      "const retries = 2;",
      "```",
    ].join("\n"),
    complete: true,
  });
  assert.ok(constraints.failures.some((failure) => /required/i.test(failure)));
  assert.ok(constraints.failures.some((failure) => /forbidden/i.test(failure)));
});

test("quality corpus has at least three cases for every enhancement type", async () => {
  const {aiQualityCases} = await import("./fixtures/ai-quality/cases");
  const ids = aiQualityCases.map(testCase => testCase.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const type of ["fix", "format", "improve"] as const) {
    assert.ok(
      aiQualityCases.filter(testCase => testCase.type === type).length >= 3,
      `expected at least three ${type} cases`,
    );
  }
  for (const testCase of aiQualityCases) {
    const result = await evaluateAiQualityCase(testCase, {text:testCase.source,complete:true});
    assert.deepEqual(result, {passed:true,failures:[]}, `fixture ${testCase.id} should validate against itself`);
  }
});
