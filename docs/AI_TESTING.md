# AI testing and evaluation

## Deterministic checks

Run these on Node 20 or newer:

```bash
npm test
npm run test:coverage
npm run type-check
npm run lint
```

`npm test` runs local tests with fake provider responses. It does not call OpenAI-compatible, Gemini, or Ollama services and does not require API keys, a database, or network access. Provider contract tests verify request payloads, auth headers, success/error responses, streaming, and completion handling. Quality tests use synthetic MDX fixtures and check parseability, protected structure, required/forbidden content, and complete non-empty output.

`npm run test:coverage` runs the same deterministic suites with c8. Coverage is intentionally limited to `src/lib/ai-enhance/**/*.ts`, `src/lib/ai/mdx/**/*.ts`, and `src/lib/ai/stream.ts`; it is not a whole-application coverage score. The initial floors are 90% lines, statements, and functions, and 80% branches. Reports are written to the ignored `coverage/` directory (`index.html`, `lcov.info`, and a text summary).

## Opt-in live checks

Live calls can consume quota or incur provider charges. The live smoke test makes one short generation request; the quality command makes one generation request per fixture. Neither command is included in the default `npm test` or pull-request CI. A live call is only allowed after explicitly setting `AI_LIVE_TESTS=1`; with opt-in enabled, missing or invalid configuration fails rather than silently skipping.

### OpenAI-compatible provider

PowerShell example:

```powershell
$env:AI_LIVE_TESTS = "1"
$env:AI_LIVE_PROVIDER = "openai"
$env:AI_LIVE_MODEL = "gpt-4o-mini"
$env:AI_LIVE_API_KEY = "<set locally; do not commit>"
# Optional; omit to use the OpenAI default.
$env:AI_LIVE_BASE_URL = "https://api.groq.com/openai/v1"

npm run test:live
npm run ai:quality:live
```

`AI_LIVE_BASE_URL` must be a public HTTPS endpoint. Local/private addresses, non-public DNS results, and redirects are rejected by the same endpoint protections used by the application. The API key is sent in the authorization header, not in the URL.

### Gemini

Set `AI_LIVE_PROVIDER` to `gemini`, `AI_LIVE_MODEL` to a supported model, and `AI_LIVE_API_KEY` to the Gemini API key. Do not set `AI_LIVE_BASE_URL`; the SDK uses its default endpoint.

### Ollama

For local Ollama, set `AI_LIVE_PROVIDER=ollama` and `AI_LIVE_MODEL`, then leave `AI_LIVE_BASE_URL` unset to use `http://localhost:11434`. `AI_LIVE_API_KEY` is optional. For a remote endpoint, use a public HTTPS URL; private and local targets are blocked.

The smoke test skips when the opt-in flag is unset. The quality command exits with a setup error if opt-in or required configuration is missing. Do not paste live keys into source, command history, workflow logs, or reports.

## Quality evaluation

The offline corpus in `tests/fixtures/ai-quality/cases.ts` contains at least three synthetic cases for each task: `fix`, `format`, and `improve`. It must not contain user documents or confidential content.

The runner writes generated candidate text and machine results to `artifacts/ai-quality/latest.json`. The report excludes API keys and request headers. Structural hard gates require complete, non-empty raw MDX; valid parsing; preserved protected structure; all required fragments; and no forbidden fragments. A hard-gate failure makes the quality command exit nonzero.

Human review is separate from those automated gates. Each fixture starts with `humanReview.status: "pending"` and score/note fields set to `null`; the runner does not invent reviewer results. For each fixture, score these dimensions from 1 to 5:

1. **Task adherence** — did the output follow the selected enhancement instruction?
2. **Factual preservation** — did it preserve the source's facts and avoid unsupported additions?
3. **Usefulness/readability** — is the result clear and useful without changing the source's intent?

A fixture passes human review only when all three scores are at least 4 and there are no unsupported factual additions or structural violations. The corpus passes only when every fixture passes. Record the reviewer, review date, scores, and concise notes in the report after review. A passing machine check alone is not evidence of semantic correctness.

## CI and manual live workflow

`.github/workflows/ci.yml` runs lint, type-check, deterministic tests, and focused coverage on pull requests, pushes to `main`, and manual dispatch. It uses read-only repository permissions and no provider, database, or deployment secrets. Coverage is uploaded as a short-lived artifact.

`.github/workflows/ai-live.yml` is manual-only and requires a confirmed live call from `main`, plus approval through the protected GitHub Environment named `ai-live`. Configure required reviewers for that environment and add only the provider credentials needed:

- Secrets: `AI_LIVE_OPENAI_API_KEY`, `AI_LIVE_GEMINI_API_KEY`; optionally `AI_LIVE_OLLAMA_API_KEY`.
- Variables: optional `AI_LIVE_OPENAI_BASE_URL`; `AI_LIVE_OLLAMA_BASE_URL` for hosted Ollama must be a reachable public HTTPS endpoint.

The workflow maps only the selected provider's key to `AI_LIVE_API_KEY`. A GitHub-hosted runner cannot reach a developer's local Ollama at `localhost`; use the local PowerShell flow for local Ollama. The live workflow's Ollama option requires the public endpoint variable.

Both generated output directories, `coverage/` and `artifacts/ai-quality/`, are ignored by Git. `.github/workflows/deploy.txt` is not an active GitHub Actions workflow and is intentionally unchanged.
