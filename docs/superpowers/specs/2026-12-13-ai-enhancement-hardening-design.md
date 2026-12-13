# AI Enhancement Hardening Design

## Goal

Make the editor AI endpoint safe for production use without silently losing document content, allowing non-admin use, or unexpectedly forwarding content between providers.

## Scope

- Protect both `/api/ai-enhance` methods with admin authorization.
- Validate request shape and content size; enforce shared rate limits backed by the existing PostgreSQL database.
- Keep provider selection predictable: automatic mode may fall through the configured order; an explicitly selected provider must not silently fall through.
- Normalize provider results and treat incomplete output as a failed generation.
- Use Ollama's supported output-limit option and allow local Ollama without requiring an API key.
- Present generated content as a candidate in the editor, with review and explicit apply/cancel.
- Explain in the editor that document content is sent to the selected AI provider.
- Add automated tests for access control, validation, rate limiting, provider failures, and editor result handling.

## Server design

The route authenticates with the existing NextAuth session and authorizes the `admin` role on both GET and POST. Unauthenticated requests receive 401; authenticated non-admin requests receive 403. Provider availability is returned only to admins.

POST reads at most 256 KiB from the request stream, then validates that the body is a JSON object, the enhancement type and provider are supported, and content is a non-empty string within a configurable default limit of 24,000 characters. Oversized bodies are rejected before JSON parsing or provider use.

Use PostgreSQL-backed rate-limit buckets so limits work across application instances. Store only user/provider scope, time bucket, and count; never store prompt or document content. Enforce limits atomically: at most 5 requests per minute and 60 requests per day per admin, plus 200 provider attempts per provider per day across the deployment. Count validated requests before contacting a provider, including provider failures. Remove expired buckets older than 8 days during normal limiter operations.

Provider selection rules:

- `auto`: try available providers in configured order and report the provider actually used.
- explicit provider: try only that provider; on failure return an error without forwarding the document to another vendor.

Provider adapters return normalized output metadata, including text and whether generation completed. Reject empty or incomplete results. Set provider-specific output limits; for Ollama `/api/generate`, use `num_predict`. Add a 60-second timeout to provider calls and return sanitized errors without logging document content or credentials.

For Ollama, availability is controlled independently from authentication. Support a local endpoint without an API key; only attach a bearer header when a key is configured. Reject unsafe non-local HTTP endpoints when sending a configured key.

## Editor design

AI generation must not mutate the current document. Store the response as a separate candidate, display a source/result comparison, and allow the admin to apply or discard it. Disable duplicate submissions while a request is active. Applying a candidate updates editor state once; canceling leaves the original content untouched.

Display the selected/actual provider, disclose that document content is sent to that provider, and show actionable errors. Incomplete output is not offered as an applicable candidate. The editor must not automatically save AI output.

## Verification

Automated tests cover:

- no session, user role, and admin role for both route methods;
- invalid JSON shape, invalid type/provider, empty content, and over-limit content;
- per-user short-window and daily rate limits, including concurrent requests;
- automatic fallback versus explicit-provider no-fallback;
- each adapter's empty/incomplete response handling and Ollama output options;
- editor candidate apply/cancel behavior and preservation of original content on request failure.

Run the repository type-check and lint/build checks available in the environment. No test or type-check failure may be hidden by weakening assertions or skipping the affected case.

## Acceptance criteria

1. Only admins can read provider availability or invoke generation.
2. Request size and usage are bounded across application instances without persisting document content.
3. A manually selected provider never forwards content to a different provider.
4. Incomplete output cannot overwrite editor state.
5. AI output is applied only after explicit review and confirmation.
6. Standard local Ollama configuration works without a dummy API key, and its output limit is applied.
7. Automated tests cover the listed authorization, safety, provider, and editor behaviors.
