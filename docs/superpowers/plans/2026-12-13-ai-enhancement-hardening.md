# AI Enhancement Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Execute inline, task-by-task with tests first. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Secure the AI enhancement endpoint, bound its resource use, prevent incomplete output from replacing a document, and make provider/data-transfer behavior explicit.

**Architecture:** Keep Next.js route handlers thin and extract validation, provider orchestration, and rate-limit policy into focused `src/lib/ai-enhance/` modules. Use atomic PostgreSQL buckets for shared quotas. The editor stores AI output as a candidate and applies it only after an explicit review action.

**Tech Stack:** Next.js App Router, NextAuth, Prisma/PostgreSQL, existing OpenAI/Gemini SDKs, Ollama HTTP API, `tsx` with Node's built-in test runner, Monaco React DiffEditor.

---

## File map

- `src/app/api/ai-enhance/route.ts` — Next.js GET/POST entry points and session lookup.
- `src/lib/ai-enhance/handler.ts` — dependency-injected authorization, bounded request parsing, quota checks, provider routing, and response status mapping.
- `src/lib/ai-enhance/providers.ts` — provider configuration, prompts, provider adapters, timeout handling, output-completion checks, and fallback policy.
- `src/lib/ai-enhance/rate-limit.ts` — atomic per-admin and per-provider PostgreSQL bucket increments and expiry cleanup.
- `src/lib/ai-enhance/editor-candidate.ts` — pure state transitions for candidate creation, apply, and cancel.
- `src/lib/ai-enhance-env.ts` — server-side provider availability, including local Ollama without a key.
- `prisma/schema.prisma` and a new migration — shared AI rate-limit buckets.
- `src/app/editor/_components/use-editor-state.ts` — request orchestration and candidate state.
- `src/app/editor/_components/ai-enhancement-review-dialog.tsx` — diff review, provider disclosure, apply/cancel.
- `src/app/editor/_components/split-view-editor.tsx` — mount the review dialog.
- `src/app/editor/_components/ai-enhancement-controls.tsx` — keep provider selection and disclosure understandable.
- `tests/ai-enhance.test.ts` — pure and dependency-injected behavior tests.
- `package.json` — add the test command using already-installed `tsx`.
- `.env.example`, `env.template`, and `docs/ENVIRONMENT_VARIABLES.md` — document Ollama enablement and AI request limits.
- `docs/superpowers/specs/2026-12-13-ai-enhancement-hardening-design.md` — approved design.

## Task 1: Establish AI behavior tests

**Files:**
- Modify: `package.json`
- Create: `tests/ai-enhance.test.ts`
- Create: `src/lib/ai-enhance/editor-candidate.ts`

- [ ] **Step 1: Add the test command**

Set the `scripts` entry in `package.json` to:

```json
"test": "tsx --test tests/ai-enhance.test.ts"
```

- [ ] **Step 2: Write failing behavior tests**

Start `tests/ai-enhance.test.ts` with:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyCandidate,
  cancelCandidate,
  createCandidate,
} from "../src/lib/ai-enhance/editor-candidate";

test("candidate can be applied without changing the source before approval", () => {
  const source = "# Original";
  const candidate = createCandidate(source, "# Revised", "openai", "gpt-4o-mini");

  assert.equal(source, "# Original");
  assert.deepEqual(applyCandidate(source, candidate), "# Revised");
});

test("canceling a candidate preserves the source", () => {
  const source = "# Original";
  const candidate = createCandidate(source, "# Revised", "openai", "gpt-4o-mini");

  assert.equal(cancelCandidate(source, candidate), source);
});
```

- [ ] **Step 3: Run the tests and confirm the missing-module failure**

Run: `npm test`

Expected: FAIL because `src/lib/ai-enhance/editor-candidate.ts` does not exist yet.

- [ ] **Step 4: Implement candidate state helpers**

Export `AiEnhancementCandidate` with `source`, `content`, `provider`, and `model`; implement `createCandidate`, `applyCandidate`, and `cancelCandidate` as pure functions. `cancelCandidate` returns the unchanged source; neither helper mutates its arguments.

- [ ] **Step 5: Run the candidate tests**

Run: `npm test`

Expected: both candidate tests pass.

## Task 2: Add shared PostgreSQL rate limits

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261213090000_add_ai_enhancement_rate_limit_buckets/migration.sql`
- Create: `src/lib/ai-enhance/rate-limit.ts`
- Modify: `tests/ai-enhance.test.ts`

- [ ] **Step 1: Write tests for the bucket policy**

Test that user scopes are based on the authenticated user ID, provider scopes are distinct per provider, and UTC minute/day windows are stable at their boundaries. Add a fake atomic store to test that the limiter rejects the sixth request in one minute, the sixty-first request in one day, and the 201st provider attempt in one day.

- [ ] **Step 2: Run `npm test` and verify the new policy tests fail**

Run: `npm test`

Expected: FAIL because the rate-limit policy module is not implemented.

- [ ] **Step 3: Add the Prisma bucket model and migration**

Add a model with `scope String`, `bucketStart DateTime`, `count Int`, a unique key on `[scope, bucketStart]`, an index on `bucketStart`, and table name `ai_enhancement_rate_limit_buckets`. The SQL migration must create the same columns, unique constraint, and index.

- [ ] **Step 4: Implement atomic limiter operations**

In `src/lib/ai-enhance/rate-limit.ts`, use a PostgreSQL `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE count < limit RETURNING count` through Prisma's transaction API. In one transaction, claim per-user minute and UTC-day buckets (5/minute and 60/day); return a rate-limited result if either claim returns no row. Before each provider attempt, claim a provider UTC-day bucket (200/day). Delete buckets older than eight days using the indexed timestamp. Store no content, prompts, API keys, or model output.

- [ ] **Step 5: Run policy tests and Prisma generation**

Run: `npm test`

Expected: all rate-limit policy tests pass.

Run: `npm run db:generate`

Expected: Prisma Client generation succeeds.

## Task 3: Harden route validation and provider execution

**Files:**
- Create: `src/lib/ai-enhance/handler.ts`
- Create: `src/lib/ai-enhance/providers.ts`
- Modify: `src/lib/ai-enhance-env.ts`
- Modify: `src/app/api/ai-enhance/route.ts`
- Modify: `tests/ai-enhance.test.ts`
- Modify: `.env.example`, `env.template`, `docs/ENVIRONMENT_VARIABLES.md`

- [ ] **Step 1: Add failing tests for authorization, parsing, and provider routing**

Use injected dependencies in `handler.ts` so tests can provide session, availability, limiter, and generator functions without a live provider. Cover 401 without a session, 403 for a non-admin, successful admin availability, valid request acceptance, malformed/oversized request rejection, invalid type/provider rejection, auto fallback, and no fallback for an explicitly chosen provider.

- [ ] **Step 2: Run `npm test` and confirm the handler tests fail**

Run: `npm test`

Expected: FAIL because the handler/provider modules are not implemented.

- [ ] **Step 3: Implement bounded request reading and role enforcement**

Read no more than 256 KiB from the request stream before parsing JSON. Validate an object body, supported enhancement type, optional supported provider, and a non-empty string no longer than the configurable default of 24,000 characters. The route must authorize `session.user.role === "admin"` for both GET and POST; return 401 without a session and 403 for a signed-in non-admin.

- [ ] **Step 4: Implement shared quotas and predictable fallback**

After validation, consume the per-admin quota before contacting providers. In `auto`, try available providers in configured order, charging the provider quota before each attempt. For an explicitly selected provider, try only that provider. Return 429 for exhausted quota and a sanitized upstream error for provider failures.

- [ ] **Step 5: Implement complete-response provider adapters**

Return normalized `{ text, complete, provider, model }` results. Reject empty text and provider finish reasons indicating truncation. Apply a 60-second abortable timeout, set output caps for OpenAI and Gemini, and use `num_predict: 4096` for Ollama `/api/generate`. Never log prompt or document contents.

- [ ] **Step 6: Support local Ollama without a dummy API key**

Treat an explicit Ollama endpoint or `OLLAMA_ENABLED=true` as configured even without `OLLAMA_API_KEY`. Send `Authorization: Bearer ...` only when the key exists. If a key is configured, reject a non-local `http:` endpoint; permit HTTPS remote endpoints and loopback HTTP endpoints.

- [ ] **Step 7: Document the configuration**

Document `OLLAMA_ENABLED`, the 24,000-character request limit, 256-KiB body limit, 5/minute and 60/day per-admin limits, 200/day per-provider limit, and 60-second timeout in `.env.example`, `env.template`, and `docs/ENVIRONMENT_VARIABLES.md`.

- [ ] **Step 8: Run the complete AI test suite**

Run: `npm test`

Expected: all validation, authorization, fallback, truncation, and adapter tests pass.

## Task 4: Review AI output before applying it

**Files:**
- Modify: `src/app/editor/_components/use-editor-state.ts`
- Create: `src/app/editor/_components/ai-enhancement-review-dialog.tsx`
- Modify: `src/app/editor/_components/split-view-editor.tsx`
- Modify: `src/app/editor/_components/ai-enhancement-controls.tsx`
- Modify: `tests/ai-enhance.test.ts`

- [ ] **Step 1: Write failing candidate-state tests**

Verify that starting a generation does not change source content, a failed or incomplete response creates no candidate, applying the candidate changes source exactly once, and canceling leaves source unchanged.

- [ ] **Step 2: Run `npm test` and confirm the UI-state tests fail**

Run: `npm test`

Expected: FAIL because the hook does not expose candidate state yet.

- [ ] **Step 3: Change the hook to hold a candidate**

On successful complete generation, call `createCandidate` and store it separately. Do not call `setMdxContent` during generation. On failure, preserve the document and clear loading state. Return apply/cancel actions from the hook.

- [ ] **Step 4: Add an accessible review dialog**

Use the existing dialog primitives and Monaco `DiffEditor` to compare source and candidate. Display the actual provider/model and a concise disclosure that the document content is sent to that provider. Include explicit Apply and Cancel buttons, an accessible dialog title, and disabled controls while no candidate exists. Reuse existing project tokens and dialog behavior; do not add an animation dependency.

- [ ] **Step 5: Mount the dialog and wire apply/cancel**

Mount the dialog in `split-view-editor.tsx`. Apply updates `mdxContent` once and closes the dialog; cancel closes it without changing the editor. The UI must not save the document automatically.

- [ ] **Step 6: Run tests and type-check**

Run: `npm test`

Expected: all candidate and server tests pass.

Run: `npm run type-check`

Expected: `tsc --noEmit` exits successfully.

## Task 5: Final verification

**Files:**
- Review: all files listed above.

- [ ] **Step 1: Run formatting/lint checks**

Run: `npm run lint`

Expected: no lint errors in changed files.

- [ ] **Step 2: Run production build**

Run: `npm run build`

Expected: Prisma generation and Next.js production build complete successfully.

- [ ] **Step 3: Inspect the final diff**

Run: `git diff --check`

Expected: no whitespace errors. Confirm the diff contains no credentials, prompt/document logging, unrelated changes, or generated build output.
