# AI platform: public assistant and admin editor

Extend the current Next.js application and PostgreSQL database. Keep `/api/ai-enhance` compatible. Share provider adapters and validation, but give public requests their own access policy, quotas and budget. No public endpoint accepts arbitrary model, endpoint, tool, document body or retrieval scope.

## 0. Admin configuration

Use the existing dashboard shell and admin checks on `/dashboard/ai` and every management API. Group settings by provider, connection, model selection, parameters, test results and history. Support OpenAI, Gemini, Ollama and arbitrary OpenAI-compatible public HTTPS endpoints. Expose only supported parameters (including API mode, reasoning effort, temperature and timeout). Discover models or add manually; restrict chat to curated models. Separate connection check from metered streaming test. Show effective settings, source, active version and redacted history.

Store immutable configuration versions and an active pointer with optimistic concurrency. Rollback creates a new version. Encrypt credentials separately using AES-256-GCM, unique nonce, provider and endpoint binding, server-only versioned key. Never return secrets or place them in audit records. Blank retains a key; deletion revokes it across versions. Endpoint changes require new credentials. Allow arbitrary OpenAI-compatible public HTTPS destinations, reject local/private DNS answers and redirects, and permit HTTP only for the explicitly trusted local Ollama default. Bootstrap from environment until first activation; never silently resurrect removed credentials. Log actor, time and changed field names.

## 1. Generation and review

Normalize capabilities, streaming events, cancellation, usage, finish reasons and errors. Explicit selection stays strict; Auto can retry another permitted provider only before visible output. Preserve current quotas, body limits and timeout defaults. Validate structured edits against unique non-overlapping source ranges and a document hash. Parse MDX without evaluation; reject changes to imports, exports, expressions, components, code, frontmatter and link targets. Validate the combined accepted subset again. Allow individual accept/reject, discard, undo and full diff fallback for complete valid documents. Never apply partial streams or save automatically.

## 2. Knowledge engine

Use the dynamic documentation source behind `/docs`, not an unrestricted storage scan as publication authority. Index only published visible text, excluding hidden metadata and executable MDX. Chunk by heading, preserve code boundaries, store source hash, URL, anchor, embedding model and revision. Queue idempotent indexing on writes, moves and deletes with reconciliation and admin rebuild. Combine PostgreSQL text search with pgvector retrieval; degrade visibly to text search when vectors are unavailable. Filter by visibility before ranking and recheck publication and revision before sending context. Skip stale or unavailable sources. Require explicit approval of the embedding destination before external indexing.

## 3. Public assistant

Offer search and streamed Q&A on `/docs` without login. Keep bounded follow-ups in browser memory, support stop, clear, copy and feedback. Treat sources as untrusted data. Validate citation IDs against retrieved passages and construct links server-side. Abstain when evidence is insufficient. No write tools. Public access starts only after a provider, public budget and eligible sources are configured.

Default public limits: 3 requests/minute and 20/day per pseudonymous visitor, 100/day globally. Use signed visitor identity plus trusted ingress limits; never trust arbitrary forwarded headers. Bound input, history, context, concurrency and output. Charge all attempts, including failed calls. Return 429 on exhausted quotas and fail closed if accounting is unavailable.

## 4. Governance and evaluation

Record request and attempt IDs, task, prompt version, model, latency, first token, usage, estimated cost, fallback, status and feedback without raw content. Show filtered admin analytics. Reserve maximum cost atomically before calls, reconcile actual usage and retain conservative charges when unknown. Enforce daily/monthly and provider budgets. Route Auto by task, privacy, capabilities, health and cost; bound retries and circuit-break unhealthy providers.

Version prompts in source. Start fixtures in phase 1. Run deterministic MDX, citation, retrieval, refusal and access regression checks in CI. Keep paid model benchmarks opt-in and distinguish human review from automated scores.

## 5. Documentation audits

Run scheduled and on-demand audits. Check links, headings, frontmatter and syntax deterministically. Use retrieval to surface duplicates, conflicting terminology, possible omissions and outdated passages with supporting evidence. Label subjective scores and uncertainty. Open proposed corrections in the existing review flow; never publish automatically.

## Release checks

Test role boundaries, key rotation/deletion, endpoint restrictions, config races, stream interruption, stale edits, concurrent PostgreSQL quotas and budget reservations, indexing changes and public source isolation. Exercise anonymous and admin flows on desktop and mobile, keyboard and reduced motion. Verify migrations on a disposable database, type-check, test, lint and build. Document deployment prerequisites, recovery and any unverified live integrations.
