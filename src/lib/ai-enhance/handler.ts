import type { AiEnhanceAvailability } from "../ai-enhance-env";
import { buildEnhancementPrompt } from "./prompt";
import { parseContext, type EditorContext } from "./editor-context";
import { planChanges } from "../ai/changes";
import { streamDraft, streamType, type Emit } from "../ai/stream";
import {
  isEnhancementType,
  isProviderId,
  type EnhancementType,
  type ProviderGenerationResult,
  type ProviderId,
} from "./types";

const MAX_REQUEST_BYTES = 256 * 1024;
const DEFAULT_MAX_CONTENT_LENGTH = 24_000;

interface AiEnhanceSession {
  user: {
    id?: string;
    role?: string;
  };
}

interface AiEnhanceHandlerDependencies {
  getSession: () => Promise<AiEnhanceSession | null>;
  getAvailability: () => AiEnhanceAvailability;
  getOrder: () => ProviderId[];
  limiter: {
    consumeAdminRequest: (userId: string) => Promise<boolean>;
    consumeProviderAttempt: (provider: ProviderId) => Promise<boolean>;
  };
  generate: (
    provider: ProviderId,
    prompt: string,
    signal: AbortSignal,
    emit?: Emit
  ) => Promise<ProviderGenerationResult>;
  maxContentLength?: number;
  context?: (options: EditorContext, source: string) => Promise<string>;
}

type ParsedBody =
  | { ok: true; value: unknown }
  | { ok: false; tooLarge: boolean };

export async function readBoundedJson(
  request: Request,
  maxBytes: number
): Promise<ParsedBody> {
  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, tooLarge: true };
  }
  if (!request.body) {
    return { ok: false, tooLarge: false };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, tooLarge: true };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bodyBytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bodyBytes)) };
  } catch {
    return { ok: false, tooLarge: false };
  }
}

function jsonError(error: string, status: number): Response {
  return Response.json({ error }, { status });
}

async function authorizeAdmin(
  dependencies: AiEnhanceHandlerDependencies
): Promise<{ response: Response } | { userId: string }> {
  const session = await dependencies.getSession();
  if (!session) {
    return { response: jsonError("Unauthorized", 401) };
  }
  if (session.user.role !== "admin") {
    return { response: jsonError("Forbidden", 403) };
  }
  if (!session.user.id) {
    return { response: jsonError("Unauthorized", 401) };
  }
  return { userId: session.user.id };
}

export async function handleAiEnhanceGet(
  dependencies: AiEnhanceHandlerDependencies
): Promise<Response> {
  const authorization = await authorizeAdmin(dependencies);
  if ("response" in authorization) return authorization.response;

  return Response.json({
    available: dependencies.getAvailability(),
    order: dependencies.getOrder(),
  });
}

export async function handleAiEnhancePost(
  request: Request,
  dependencies: AiEnhanceHandlerDependencies
): Promise<Response> {
  const authorization = await authorizeAdmin(dependencies);
  if ("response" in authorization) return authorization.response;

  const mediaType = request.headers
    .get("content-type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (mediaType !== "application/json") {
    return jsonError("Content-Type must be application/json", 400);
  }

  const parsed = await readBoundedJson(request, MAX_REQUEST_BYTES);
  if (!parsed.ok) {
    return parsed.tooLarge
      ? jsonError("Request body exceeds the 256 KiB limit", 413)
      : jsonError("Invalid JSON request", 400);
  }

  if (
    typeof parsed.value !== "object" ||
    parsed.value === null ||
    Array.isArray(parsed.value)
  ) {
    return jsonError("Request body must be a JSON object", 400);
  }

  const body = parsed.value as Record<string, unknown>;
  const content = body.content;
  const typeValue = body.type === undefined ? "fix" : body.type;
  const providerValue = body.provider;
  let options: EditorContext | null;
  try { options = parseContext(body.context); }
  catch { return jsonError("Use up to three valid document slugs for AI context", 400); }
  const maxContentLength =
    dependencies.maxContentLength ?? DEFAULT_MAX_CONTENT_LENGTH;

  if (!isEnhancementType(typeValue)) {
    return jsonError("Invalid enhancement type", 400);
  }
  if (
    providerValue !== undefined &&
    providerValue !== "auto" &&
    !isProviderId(providerValue)
  ) {
    return jsonError("Invalid AI provider", 400);
  }
  if (
    typeof content !== "string" ||
    content.trim().length === 0 ||
    content.length > maxContentLength
  ) {
    return jsonError(
      `Content must be a non-empty string no longer than ${maxContentLength} characters`,
      400
    );
  }

  if (!(await dependencies.limiter.consumeAdminRequest(authorization.userId))) {
    return jsonError("AI enhancement request limit reached", 429);
  }

  const availability = dependencies.getAvailability();
  const requestedProvider = isProviderId(providerValue)
    ? providerValue
    : undefined;
  const tryOrder = requestedProvider
    ? availability[requestedProvider]
      ? [requestedProvider]
      : []
    : dependencies.getOrder().filter((provider) => availability[provider]);

  if (tryOrder.length === 0) {
    return jsonError("No selected AI provider is available", 503);
  }

  const source = content;
  const draftPrompt = buildEnhancementPrompt(source, typeValue as EnhancementType);
  let prompt: string | undefined;
  if (request.headers.get("accept") === streamType) {
    return streamDraft((emit, signal) => generate(AbortSignal.any([signal, request.signal]), emit));
  }
  return generate(request.signal);
  async function generate(signal: AbortSignal, emit?: Emit) {
  let visible = false;
  let length = 0;
  let providerQuotaReached = false;

  for (const provider of tryOrder) {
    if (signal.aborted) return jsonError("Cancelled", 499);
    if (!(await dependencies.limiter.consumeProviderAttempt(provider))) {
      providerQuotaReached = true;
      if (requestedProvider) {
        return jsonError("AI provider daily request limit reached", 429);
      }
      continue;
    }

    try {
      prompt ??= (options && dependencies.context ? await dependencies.context(options, source) : "") + draftPrompt;
      const generation = await dependencies.generate(
        provider,
        prompt,
        AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
        emit ? delta => {
          if (!delta) return;
          visible = true;
          length += delta.length;
          if (length > 262144) throw Error("Output too large");
          emit(delta);
        } : undefined
      );
      if (signal.aborted) return jsonError("Cancelled", 499);
      const enhancedContent = cleanGeneratedContent(generation.text);
      if (
        !generation.complete ||
        !enhancedContent ||
        generation.provider !== provider
      ) {
        throw new Error("Incomplete provider output");
      }

      const {checkMdx} = await import("../ai/mdx/index");
      checkMdx(source, enhancedContent);
      return Response.json({
        enhancedContent,
        plan: planChanges(source, enhancedContent),
        originalLength: source.length,
        enhancedLength: enhancedContent.length,
        provider,
        model: generation.model,
      });
    } catch (error) {
      // Do not log provider errors: SDK errors can include request data or credentials.
      if (signal.aborted) return jsonError("Cancelled", 499);
      const message = error instanceof Error ? error.message : "";
      if (requestedProvider || visible) {
        if (message === "Protected MDX changed") {
          return jsonError(
            "AI output modified protected frontmatter, code, links, or MDX components. Please try again.",
            502,
          );
        }
        if (message === "Incomplete provider output") {
          return jsonError(
            "AI response was truncated before finishing. Increase Max output tokens in AI Configuration.",
            502,
          );
        }
        return jsonError("The selected AI provider failed to complete the request", 502);
      }
    }
  }

  return providerQuotaReached
    ? jsonError("AI provider daily request limit reached", 429)
    : jsonError("All available AI providers failed to complete the request", 502);
  }
}

function cleanGeneratedContent(text: string): string {
  return text
    .replace(/^```(?:mdx|markdown|md)?\s*\r?\n/i, "")
    .replace(/\r?\n```\s*$/, "")
    .trim();
}
