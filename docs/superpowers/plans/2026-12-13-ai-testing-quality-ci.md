# AI Provider Testing, Quality Evaluation, and CI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add deterministic provider contract tests, explicitly opt-in live smoke/quality evaluations, and a focused coverage-reporting CI pipeline for the AI features.

**Architecture:** Keep the existing `node:test` + `tsx` stack and split new tests into provider-contract, quality-evaluator, and opt-in live-test files. Use mocks for regular CI; use a manual, protected workflow for real provider calls. Measure coverage only for critical AI modules, then enforce thresholds derived from the measured baseline rather than applying an arbitrary repository-wide target.

**Tech Stack:** Node.js 20, `node:test`, `tsx`, OpenAI SDK, Google Generative AI SDK, `c8`, GitHub Actions.

---

## Scope and Decisions

- This plan covers three linked capabilities:
  1. Deterministic tests of OpenAI-compatible, Gemini, and Ollama adapter contracts, plus a real provider smoke test that cannot run without explicit opt-in.
  2. A small synthetic MDX quality corpus for `fix`, `format`, and `improve`, checked with machine-verifiable structural constraints and a human review rubric for semantic quality.
  3. Focused coverage reports and pull-request CI for tests, type-checking, and lint.
- Regular `npm test` and pull-request CI must not require network access, provider keys, a database, or incur model cost.
- Real-provider tests are manual/local opt-in only. GitHub live runs use a protected `ai-live` environment and an explicit cost-confirmation input.
- Do not assert exact model-generated prose. Assert request contracts, completion state, parseability, and fixture-specific preservation requirements.
- Do not change or rename `.github/workflows/deploy.txt`. It contains privileged deployment steps and is inactive because it is not a workflow YAML file.
- Keep CI on Node 20, matching the documented deploy environment. Use explicit test file paths rather than test-runner glob discovery.
- The AI quality report is an evaluation aid, not proof that semantic quality can be fully scored automatically. Structural gates can fail the run; semantic quality still requires human review.
- No production build is part of this plan.

## File Map

| File | Responsibility |
|---|---|
| `tests/ai-enhance.providers.test.ts` | Deterministic provider adapter request, response, streaming, and error contracts |
| `tests/ai-enhance.quality.test.ts` | Offline tests of quality fixtures and the quality evaluator |
| `tests/ai-enhance.live.test.ts` | One explicitly opted-in live adapter smoke call; excluded from default test script |
| `tests/fixtures/ai-quality/cases.ts` | Synthetic MDX cases and per-case hard constraints |
| `tests/helpers/ai-quality.ts` | Pure, reusable checks for completion, parseability, structure, and fixture requirements |
| `scripts/ai-quality-eval.ts` | Opt-in live evaluation across the fixture corpus; writes a redacted JSON report |
| `package.json`, `package-lock.json` | Explicit deterministic test suite, live/evaluation scripts, and `c8` dev dependency |
| `.c8rc.json` | Focused TypeScript coverage scope, report formats, and baseline-derived thresholds |
| `.github/workflows/ci.yml` | Secretless pull-request/push CI for lint, type-check, tests, and coverage artifact |
| `.github/workflows/ai-live.yml` | Manual-only, protected live provider smoke/quality run |
| `docs/AI_TESTING.md` | Local commands, environment setup, costs/secrets, quality rubric, CI behavior |
| `.gitignore` | Ignore generated coverage and live evaluation reports |

## Task 1: Add Deterministic Provider Contract Tests

**Files:**
- Create: `tests/ai-enhance.providers.test.ts`
- Test existing implementation: `src/lib/ai-enhance/providers.ts`

- [ ] **Step 1: Add the failing OpenAI-compatible request contract test**

Use `createProviderConfiguration()` to populate an OpenAI config and inject a fake `fetcher`; do not instantiate a network-backed key or call a real provider.

```ts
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
    const request = new Request(input, init);
    requestUrl = request.url;
    requestHeaders = request.headers;
    requestBody = await request.json() as Record<string, unknown>;
    return Response.json({
      choices: [{ message: { content: "# Updated" }, finish_reason: "stop" }],
    });
  };

  const result = await generateWithProvider(
    "openai", "Rewrite this MDX", AbortSignal.timeout(5_000),
    configuration, fetcher,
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
    text: "# Updated", complete: true, provider: "openai", model: "gpt-4o-mini",
  });
});
```

- [ ] **Step 2: Run the characterization test against the existing OpenAI adapter**

Run: `npx tsx --test tests/ai-enhance.providers.test.ts`

Expected: the test passes against the existing adapter using only the injected fake fetcher. This is a characterization test, not a production behavior change. If an assertion exposes an actual adapter defect, add a focused failing regression test before changing production code.

- [ ] **Step 3: Add OpenAI streaming and failure contract tests**

The streaming fake returns a standards-shaped SSE `Response` with a text delta, `finish_reason: "stop"`, then `[DONE]`. Assert `stream: true`, concatenated emitted text, and `complete === true`. Add a second case with `finish_reason: "length"` and assert the adapter reports incomplete output. Add mocked 401 and 429 responses; assert they reject without exposing the test key in the error string.

```ts
const streamBody = [
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: null }] })}\n\n`,
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`,
  "data: [DONE]\n\n",
].join("");
```

- [ ] **Step 4: Add Gemini SDK-boundary contract tests**

Inject a small fake `client` implementing only the methods used by `generateWithProvider`: `getGenerativeModel`, `generateContent`, and `generateContentStream`. Assert the selected model, temperature, max output tokens, returned text, `STOP` completion handling, streamed delta emission, and incomplete finish reasons. Cast the fake at the test boundary to the SDK client type; do not replace the SDK in production code.

- [ ] **Step 5: Extend Ollama contract coverage**

Retain the existing success/auth test in `tests/ai-enhance.test.ts`. Add deterministic cases for the JSON request body and headers, non-2xx response, malformed NDJSON, and a stream that ends before `done: true`. Verify incomplete streams reject or return `complete: false` according to the adapter’s existing contract; do not silently accept partial output.

- [ ] **Step 6: Run the provider contract file and the existing suite**

Run: `npx tsx --test tests/ai-enhance.providers.test.ts`

Expected: all new adapter contract tests pass with injected fakes and no external network calls.

Run: `npm test`

Expected: existing tests remain green; the default suite still has no live provider dependencies.

## Task 2: Create a Curated Offline Quality Corpus and Evaluator

**Files:**
- Create: `tests/fixtures/ai-quality/cases.ts`
- Create: `tests/helpers/ai-quality.ts`
- Create: `tests/ai-enhance.quality.test.ts`
- Reuse: `src/lib/ai-enhance/prompt.ts`
- Reuse: `src/lib/ai/mdx/index.ts`

- [ ] **Step 1: Define a typed fixture format and at least nine synthetic cases**

Create at least three sanitized cases per enhancement type (`fix`, `format`, and `improve`). Use synthetic documentation, never copied user documents. Each case has a stable ID, source MDX, type, required facts/fragments, and forbidden additions.

```ts
import type { EnhancementType } from "../../../src/lib/ai-enhance/types";

export interface AiQualityCase {
  id: string;
  type: EnhancementType;
  source: string;
  mustInclude: string[];
  mustNotInclude: string[];
}

export const aiQualityCases: AiQualityCase[] = [
  {
    id: "format-preserves-frontmatter-link-and-code",
    type: "format",
    source: [
      "---",
      "title: Setup Guide",
      "---",
      "",
      "## setup",
      "",
      "Read [the guide](/guide).",
      "",
      "```ts",
      "const retries = 2",
      "```",
    ].join("\n"),
    mustInclude: ["title: Setup Guide", "[the guide](/guide)", "const retries = 2"],
    mustNotInclude: ["invented-retry-policy"],
  },
];
```

Expand the fixture array to cover:
- `fix`: parseable MDX with repairable syntax/formatting issues, preserving links, frontmatter and code.
- `format`: inconsistent heading/spacing examples with the same protected fragments.
- `improve`: weak synthetic prose with explicit facts that must remain and plausible unsupported facts that must not be introduced.

Keep all `source` documents parseable if the evaluator uses `checkMdx(source, output)`. If a future case intentionally starts with invalid MDX, mark it as a separate repair case and check only that the output parses plus its explicit invariants; do not call `checkMdx` on an invalid source.

- [ ] **Step 2: Write evaluator tests before implementing the evaluator**

In `tests/ai-enhance.quality.test.ts`, test the pure helper with:
1. A complete valid output satisfying constraints passes.
2. Empty/incomplete output fails.
3. Output that changes protected MDX fragments fails.
4. Missing `mustInclude` and present `mustNotInclude` fragments each fail.
5. An unparseable output fails.

Use fixed candidate strings for these tests. They test that the evaluator enforces its rubric, not that a particular model always writes the same prose.

- [ ] **Step 3: Implement the pure evaluator**

In `tests/helpers/ai-quality.ts`, export `evaluateAiQualityCase(testCase, result)` where `result` contains `text` and `complete`. Return `{ passed: boolean, failures: string[] }`. It must:
1. Fail if `complete` is false or `text.trim()` is empty.
2. Fail if output is wrapped in a Markdown code fence instead of raw MDX.
3. Call `checkMdx(testCase.source, text)` and record a structural/parse failure.
4. Require every `mustInclude` fragment and reject every `mustNotInclude` fragment.
5. Return every failure as a short, actionable message without including keys or request headers.

- [ ] **Step 4: Run focused evaluator tests**

Run: `npx tsx --test tests/ai-enhance.quality.test.ts`

Expected: each valid canned candidate passes, and every deliberately invalid candidate is rejected for its corresponding rule.

- [ ] **Step 5: Review the corpus against the three task instructions**

Verify each case exercises the right prompt type, the suite contains at least three cases per type, and all text/facts are synthetic. Avoid exact-output snapshots and do not describe machine checks as semantic truthfulness scoring.

After a live report is generated, a human reviewer scores each fixture on these three dimensions from 1 (poor) to 5 (excellent):

| Dimension | Review question |
|---|---|
| Task adherence | Did the output follow the selected `fix`, `format`, or `improve` instruction? |
| Factual preservation | Did it preserve the source facts without adding unsupported claims? |
| Usefulness and readability | Is the result clear and useful for its intended documentation reader? |

A fixture passes human review only when every score is at least 4 and the reviewer finds no unsupported fact or structural violation. Otherwise mark it failed and add a concise note explaining why. A corpus run is human-approved only when every fixture has a completed passing review; distinguish this from the machine hard-gate result.

## Task 3: Add Explicitly Opt-In Live Smoke and Quality Runs

**Files:**
- Create: `tests/ai-enhance.live.test.ts`
- Create: `scripts/ai-quality-eval.ts`
- Modify: `package.json`
- Modify: `.gitignore`
- Reuse: `src/lib/ai-enhance/providers.ts`, `src/lib/ai-enhance/prompt.ts`, `tests/fixtures/ai-quality/cases.ts`, `tests/helpers/ai-quality.ts`

- [ ] **Step 1: Write the live smoke test with a default skip gate**

The live test is a separate test file and is never included in the default `test` script. It may call one small prompt only if both explicit opt-in and provider/model credentials are present:

```ts
const optedIn = process.env.AI_LIVE_TESTS === "1";
const liveTest = optedIn ? test : test.skip;

liveTest("configured provider completes a live smoke prompt", async () => {
  const provider = process.env.AI_LIVE_PROVIDER;
  const model = process.env.AI_LIVE_MODEL;
  if (!provider || !model) throw new Error("Set AI_LIVE_PROVIDER and AI_LIVE_MODEL");
  // Build only the selected provider configuration, send one short prompt,
  // then assert complete === true and non-empty text.
});
```

Use this environment contract consistently in the local test, quality runner, documentation, and manual workflow:

- `AI_LIVE_TESTS=1` is the only opt-in switch.
- `AI_LIVE_PROVIDER` is exactly one of `openai`, `gemini`, or `ollama`; never fall back to another provider.
- `AI_LIVE_MODEL` selects the model for that provider.
- `AI_LIVE_API_KEY` is the selected provider's key; required for OpenAI/Gemini and optional for Ollama.
- `AI_LIVE_BASE_URL` is an optional endpoint override. Default OpenAI to `https://api.openai.com/v1`, Gemini to its SDK default, and Ollama to `http://localhost:11434`.

When `AI_LIVE_TESTS !== "1"`, the test must make zero network calls. When opted in but provider/model/required key are missing, fail with a configuration message rather than silently skip. Never print API keys or full authorization headers.

- [ ] **Step 2: Add a minimal local smoke-test script**

Add this script to `package.json`:

```json
"test:live": "tsx --test tests/ai-enhance.live.test.ts"
```

Document PowerShell setup without adding a cross-platform env-assignment dependency:

```powershell
$env:AI_LIVE_TESTS = "1"
$env:AI_LIVE_PROVIDER = "openai"
$env:AI_LIVE_MODEL = "gpt-4o-mini"
$env:AI_LIVE_API_KEY = "<set locally; do not commit>"
# Optional OpenAI-compatible endpoint; must pass the public-HTTPS validation.
$env:AI_LIVE_BASE_URL = "https://api.openai.com/v1"
npm run test:live
```

Support all three providers using only the environment contract above. For OpenAI-compatible endpoints, validate `AI_LIVE_BASE_URL` through the existing public-HTTPS endpoint check and use the existing DNS-pinned safe fetch; reject local/private targets and redirects. Ollama may use its localhost default for a developer-invoked local run.

- [ ] **Step 3: Add an opt-in corpus evaluation runner**

Create `scripts/ai-quality-eval.ts`. It selects exactly one provider from `AI_LIVE_PROVIDER`, creates that provider's config from environment variables, runs each quality fixture through `buildEnhancementPrompt` and `generateWithProvider`, then evaluates with `evaluateAiQualityCase`.

The runner writes `artifacts/ai-quality/latest.json` with:
- run timestamp, provider, model, fixture ID/type;
- pass/fail and hard-gate failure messages;
- generated candidate output for human review;
- a `humanReview` object initialized to `{ status: "pending", reviewer: null, reviewedAt: null, taskAdherence: null, factualPreservation: null, usefulnessReadability: null, notes: null }` for each fixture; the runner must not invent or prefill human scores;
- no API key, authorization header, or raw request options.

Exit nonzero if any hard gate fails. Print only aggregate counts and the report path to stdout. The corpus must contain synthetic content only because the report contains generated output.

- [ ] **Step 4: Add the explicit quality-evaluation command and ignore generated artifacts**

Add to `package.json`:

```json
"ai:quality:live": "tsx scripts/ai-quality-eval.ts"
```

Add the generated output directories to `.gitignore`:

```gitignore
/coverage/
/artifacts/ai-quality/
```

- [ ] **Step 5: Exercise both safety paths without provider credentials**

Run: `npm run test:live`

Expected: one skipped test and zero network calls.

Run: `npm run ai:quality:live`

Expected: clear nonzero setup error when explicit provider/model/key settings are absent; no fallback to a real provider and no secret value in the error.

## Task 4: Add Focused Coverage Reporting

**Files:**
- Modify: `package.json`
- Modify: `package-lock.json`
- Create: `.c8rc.json`
- Modify: `.gitignore`

- [ ] **Step 1: Add `c8` as a dev dependency**

Run: `npm install --save-dev c8`

Expected: `c8` is listed only under `devDependencies`; `package-lock.json` changes consistently. Do not migrate to Vitest.

- [ ] **Step 2: Configure focused V8 coverage reports without thresholds**

Create `.c8rc.json`:

```json
{
  "all": true,
  "extension": [".ts"],
  "include": [
    "src/lib/ai-enhance/**/*.ts",
    "src/lib/ai/mdx/**/*.ts",
    "src/lib/ai/stream.ts"
  ],
  "exclude": ["**/*.d.ts", "**/*.test.ts"],
  "reporter": ["text-summary", "lcov", "html"],
  "reportsDir": "coverage",
  "checkCoverage": false
}
```

Source maps from `tsx` must report TypeScript source paths rather than only transpiled output. Inspect the generated report and remove any unintended non-AI files from scope.

- [ ] **Step 3: Add a deterministic coverage command**

Set the default `test` script to the explicit offline test files only:

```json
"test": "tsx --test tests/ai-enhance.test.ts tests/ai-enhance.providers.test.ts tests/ai-enhance.quality.test.ts",
"test:coverage": "c8 tsx --test tests/ai-enhance.test.ts tests/ai-enhance.providers.test.ts tests/ai-enhance.quality.test.ts"
```

Do not include `tests/ai-enhance.live.test.ts` in either command.

- [ ] **Step 4: Capture the focused baseline and derive initial no-regression thresholds**

After Tasks 1 and 2 are complete, run `npm run test:coverage` while `.c8rc.json` still has `"checkCoverage": false`. Record line, branch, function, and statement percentages for `src/lib/ai-enhance/**/*.ts`, `src/lib/ai/mdx/**/*.ts`, and `src/lib/ai/stream.ts`. Exclude generated files, declarations, routes, UI, and test files. Inspect the HTML report to confirm source maps point to TypeScript sources and remove unintended non-AI files from the report.

- [ ] **Step 5: Enable measured baseline thresholds**

Set `"checkCoverage": true` and add `lines`, `branches`, `functions`, and `statements` thresholds to `.c8rc.json`, each no higher than the measured baseline and rounded down to the nearest 5 percentage points. Record the measured and enforced values in `docs/AI_TESTING.md`. This is an initial no-regression floor, not an aspirational target; raise it only alongside tests that demonstrate the increase.

- [ ] **Step 6: Verify coverage locally**

Run: `npm run test:coverage`

Expected: all deterministic tests pass; text summary, `coverage/lcov.info`, and `coverage/index.html` exist; configured critical-module thresholds pass.

## Task 5: Add Secretless Pull-Request CI and Separate Manual Live Workflow

**Files:**
- Create: `.github/workflows/ci.yml`
- Create: `.github/workflows/ai-live.yml`
- Do not modify: `.github/workflows/deploy.txt`

- [ ] **Step 1: Add least-privilege pull-request/push CI**

Create `.github/workflows/ci.yml`. Use Node 20 to match the documented deploy environment, explicit offline test paths, no database/network/API secrets, a job timeout, and a concurrency group that cancels outdated runs for the same ref. This concrete skeleton keeps it separate from deployment:

```yaml
name: AI deterministic CI

on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: ai-ci-${{ github.ref }}
  cancel-in-progress: true

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run type-check
      - run: npm run test:coverage
      - uses: actions/upload-artifact@v4
        if: always() && hashFiles('coverage/lcov.info') != ''
        with:
          name: ai-coverage-${{ github.sha }}
          path: |
            coverage/lcov.info
            coverage/index.html
          retention-days: 14
          if-no-files-found: error
```

The upload runs after a coverage attempt even when the test/threshold step fails, but skips cleanly if coverage output was never created. It does not mask the original test failure.

- [ ] **Step 2: Validate the coverage artifact behavior**

Review the uploader from Step 1; do not add a second upload step. Confirm it uploads `coverage/lcov.info` and `coverage/index.html` only when the coverage file exists, retains the artifact for 14 days, errors if the expected file is missing after the condition is met, and runs after a coverage-threshold failure without changing the test step's failure result.

- [ ] **Step 3: Add a protected manual-only live workflow**

Create `.github/workflows/ai-live.yml` with only `workflow_dispatch`; inputs select provider (`openai`, `gemini`, or `ollama`), model, suite (`smoke` or `quality`), and a required `confirm_live_call` boolean defaulting to false. Run only on the protected `main` ref and only when confirmation is true. Use a GitHub Environment named `ai-live` configured in repository settings with required reviewers, allowed deployment branch `main`, provider secrets, and endpoint variables. A hosted GitHub runner cannot reach local Ollama on localhost: the Ollama live workflow therefore requires `AI_LIVE_OLLAMA_BASE_URL` to be explicitly configured as a reachable public HTTPS endpoint (and pass the existing public-address checks); local `npm run test:live` may use the localhost default. Never run for `pull_request`, and never use `pull_request_target`.

- [ ] **Step 4: Route only the selected provider's secret to a live step**

Use separate provider-gated steps so a run receives only the selected provider's API secret. Map protected environment secrets to the runner's common `AI_LIVE_API_KEY`; map only configured, non-secret endpoint variables to `AI_LIVE_BASE_URL`. The complete workflow has one step per provider, with the same smoke/quality dispatch:

```yaml
name: AI live evaluation

on:
  workflow_dispatch:
    inputs:
      provider:
        type: choice
        required: true
        options: [openai, gemini, ollama]
      model:
        type: string
        required: true
      suite:
        type: choice
        required: true
        options: [smoke, quality]
      confirm_live_call:
        type: boolean
        required: true
        default: false

permissions:
  contents: read

jobs:
  live:
    if: github.ref == 'refs/heads/main' && inputs.confirm_live_call == true
    runs-on: ubuntu-latest
    environment:
      name: ai-live
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - name: Run OpenAI live suite
        if: inputs.provider == 'openai'
        env:
          AI_LIVE_TESTS: "1"
          AI_LIVE_PROVIDER: openai
          AI_LIVE_MODEL: ${{ inputs.model }}
          AI_LIVE_SUITE: ${{ inputs.suite }}
          AI_LIVE_API_KEY: ${{ secrets.AI_LIVE_OPENAI_API_KEY }}
          AI_LIVE_BASE_URL: ${{ vars.AI_LIVE_OPENAI_BASE_URL }}
        run: |
          if [ "$AI_LIVE_SUITE" = "smoke" ]; then npm run test:live; else npm run ai:quality:live; fi
      - name: Run Gemini live suite
        if: inputs.provider == 'gemini'
        env:
          AI_LIVE_TESTS: "1"
          AI_LIVE_PROVIDER: gemini
          AI_LIVE_MODEL: ${{ inputs.model }}
          AI_LIVE_SUITE: ${{ inputs.suite }}
          AI_LIVE_API_KEY: ${{ secrets.AI_LIVE_GEMINI_API_KEY }}
        run: |
          if [ "$AI_LIVE_SUITE" = "smoke" ]; then npm run test:live; else npm run ai:quality:live; fi
      - name: Run remote Ollama live suite
        if: inputs.provider == 'ollama'
        env:
          AI_LIVE_TESTS: "1"
          AI_LIVE_PROVIDER: ollama
          AI_LIVE_MODEL: ${{ inputs.model }}
          AI_LIVE_SUITE: ${{ inputs.suite }}
          AI_LIVE_API_KEY: ${{ secrets.AI_LIVE_OLLAMA_API_KEY }}
          AI_LIVE_BASE_URL: ${{ vars.AI_LIVE_OLLAMA_BASE_URL }}
        run: |
          test -n "$AI_LIVE_BASE_URL" || { echo "Configure AI_LIVE_OLLAMA_BASE_URL in the protected environment"; exit 1; }
          if [ "$AI_LIVE_SUITE" = "smoke" ]; then npm run test:live; else npm run ai:quality:live; fi
      - uses: actions/upload-artifact@v4
        if: always() && inputs.suite == 'quality' && hashFiles('artifacts/ai-quality/latest.json') != ''
        with:
          name: ai-quality-${{ github.sha }}
          path: artifacts/ai-quality/latest.json
          retention-days: 14
          if-no-files-found: error
```

Store `AI_LIVE_OPENAI_API_KEY`, `AI_LIVE_GEMINI_API_KEY`, and optional `AI_LIVE_OLLAMA_API_KEY` as `ai-live` environment secrets. Store optional `AI_LIVE_OPENAI_BASE_URL` and required hosted `AI_LIVE_OLLAMA_BASE_URL` as environment variables; the latter must resolve only to public IPs. Keep `AI_LIVE_API_KEY` and `AI_LIVE_BASE_URL` as the local runner's generic names. Do not echo environment variables. The live workflow must stay separate from PR status checks and cannot run from an untrusted branch.

- [ ] **Step 5: Review workflow safety**

Check that:
- `ci.yml` has no secrets and no deploy steps.
- `ai-live.yml` has no automatic push/PR trigger, requires both protected environment approval and explicit cost confirmation, and limits execution to `main`.
- Each provider-gated live step exposes only its selected provider key; the hosted Ollama step fails before any request if its public `AI_LIVE_OLLAMA_BASE_URL` is missing.
- `.github/workflows/deploy.txt` remains unchanged.
- Review YAML indentation, `${{ ... }}` expressions, `if` conditions and shell quoting locally; use `actionlint` only if already installed, without adding a dependency solely for validation. After the branch is pushed, confirm GitHub lists both workflow files and accepts the CI run. Never activate or rename `deploy.txt`.

## Task 6: Document Test Usage, Evaluation Limits, and CI Behavior

**Files:**
- Create: `docs/AI_TESTING.md`

- [ ] **Step 1: Document deterministic commands**

Document `npm test`, `npm run test:coverage`, `npm run type-check`, and `npm run lint`; explain that the default suite uses mocks and does not call vendors or require credentials.

- [ ] **Step 2: Document local live opt-in**

List `AI_LIVE_TESTS`, `AI_LIVE_PROVIDER`, `AI_LIVE_MODEL`, `AI_LIVE_API_KEY`, optional `AI_LIVE_BASE_URL`, and how to run smoke versus corpus evaluation from PowerShell. State clearly that live calls may incur provider costs, require intentionally setting opt-in, use synthetic fixtures only, and must never commit keys or reports. Explain that the hosted Ollama workflow needs a public reachable `AI_LIVE_OLLAMA_BASE_URL`, while local opt-in tests may use localhost.

- [ ] **Step 3: Document quality rubric and interpretation**

Explain machine-enforced hard gates (complete/nonempty output, valid MDX, protected structure, required/forbidden fixture content) and the per-fixture human rubric: score task adherence, factual preservation, and usefulness/readability from 1–5. A fixture passes human review only when every score is at least 4 and there are no unsupported factual additions or structural violations; the corpus passes only when every fixture passes. Explain that generated reports initialize human-review scores and notes as null/pending; reviewers fill them after examining each output. Passing machine hard gates alone does not establish semantic correctness.

- [ ] **Step 4: Document CI artifact and workflow boundaries**

Explain that pull-request CI is secretless and deterministic, coverage scope is the critical AI libraries rather than the whole app, live tests use the protected manual workflow, generated reports are temporary artifacts, and the deployment `.txt` file is intentionally not part of CI.

- [ ] **Step 5: Review and validate documentation references**

Run `git diff --check`; verify all command names match `package.json`, workflow names match the new YAML files, and documented environment variables match the live test and runner.

## Final Verification and Acceptance Criteria

The implementation is ready when all of these are true:

1. `npm test` passes on Node 20 without provider keys, network, or DB.
2. OpenAI-compatible, Gemini, and Ollama contract tests cover request shape, success, streaming/completion, and representative provider errors using fakes.
3. The explicit live test skips without opt-in; with opt-in it makes exactly one smoke generation for the selected provider, and incomplete/missing config fails clearly.
4. The synthetic corpus has at least three cases for each of `fix`, `format`, and `improve`; quality checks assert structural and fixture-specific constraints instead of exact model prose.
5. The manual quality runner creates a report with no secrets and fails the run on hard-gate failures; human semantic review remains documented.
6. Focused coverage reports map to TypeScript modules, are uploaded in CI, and have thresholds derived from the measured baseline.
7. Pull-request CI runs `lint`, `type-check`, deterministic tests, and coverage with no secrets or deployment access.
8. Live workflow is manual-only, protected, branch-gated, and requires explicit cost confirmation.
9. `.github/workflows/deploy.txt` and unrelated existing work remain untouched.
10. `npm run lint`, `npm run type-check`, `npm test`, `npm run test:coverage`, and `git diff --check` pass. Workflow YAML is reviewed locally and GitHub registers the workflows after push; run `actionlint` only if already installed. Do not run a build.

## Suggested Commit Boundaries During Execution

1. `test: add deterministic AI provider contracts`
2. `test: add curated AI quality evaluation cases`
3. `test: gate live AI smoke and quality runs`
4. `ci: report focused AI coverage`
5. `docs: document AI testing and evaluation`
