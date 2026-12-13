import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapEmbeddingModel, type embed, type EmbeddingModel } from "ai";
import type { AiCapability, AiProviderKind } from "@prisma/client";
import { createSafeOpenAiFetch, isSafeOpenAiEndpoint } from "./safe-endpoint";

const defaultEndpoints = {
  COHERE: "https://api.cohere.com/v2",
  OPENAI: "https://api.openai.com/v1",
  GOOGLE: "https://generativelanguage.googleapis.com/v1beta",
  OLLAMA: "http://127.0.0.1:11434/v1",
} as const;

interface AssignmentInput {
  capability: AiCapability;
  modelId: string;
  dimensions?: number | null;
  temperature?: number | null;
  maxTokens?: number | null;
}

export interface ResolvedProviderConfig {
  kind: AiProviderKind;
  endpoint?: string;
  apiKey?: string;
  modelId: string;
  dimensions?: number | null;
  timeoutMs?: number;
}

export function validateProviderEndpoint(kind: AiProviderKind, endpoint?: string) {
  const candidate = endpoint?.trim().replace(/\/+$/, "");
  if (kind === "OPENAI_COMPATIBLE") {
    if (!candidate) throw new Error("OpenAI-compatible providers require a base URL.");
    if (!isSafeOpenAiEndpoint(candidate)) throw new Error("Provider base URL must use public HTTPS.");
    return new URL(candidate).href.replace(/\/+$/, "");
  }
  if (!Object.hasOwn(defaultEndpoints, kind)) throw new Error("Invalid provider kind.");
  const fixed = defaultEndpoints[kind];
  if (candidate && candidate !== fixed) throw new Error("Provider has a fixed base URL.");
  return fixed;
}

export function validateProviderCapability(kind: AiProviderKind, capability: AiCapability) {
  if (kind === "COHERE" && capability !== "RERANK") throw Error("Incompatible provider capability.");
  if (capability === "RERANK" && kind !== "COHERE" && kind !== "OPENAI_COMPATIBLE") {
    throw Error("Incompatible provider capability.");
  }
}

export function validateAssignment(input: AssignmentInput) {
  const { capability, modelId, dimensions = null, temperature = null, maxTokens = null } = input;
  if (!["EDITOR", "CHAT", "EMBEDDING", "RERANK"].includes(capability)) throw new Error("Invalid AI capability.");
  if (modelId.length > 150 || !/^[\w.-]+(?::[\w.-]+)?(?:\/[\w.-]+(?::[\w.-]+)?)*$/.test(modelId) ||
    modelId.split("/").some(segment => /^\.{1,2}(?::|$)/.test(segment))) {
    throw new Error("Invalid model ID.");
  }
  if (capability === "EMBEDDING") {
    if (dimensions === null || !Number.isInteger(dimensions) || dimensions < 1 || dimensions > 16000) {
      throw new Error("Embedding dimensions must be an integer between 1 and 16000.");
    }
  } else if (dimensions !== null) {
    throw new Error("Dimensions apply only to embedding assignments.");
  }
  if ((temperature !== null || maxTokens !== null) && capability !== "CHAT" && capability !== "EDITOR") {
    throw new Error("Generation options apply only to chat and editor assignments.");
  }
  if (temperature !== null && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
    throw new Error("Invalid temperature.");
  }
  if (maxTokens !== null && (!Number.isSafeInteger(maxTokens) || maxTokens < 1)) {
    throw new Error("Invalid maximum output tokens.");
  }
  return { capability, modelId, dimensions, temperature, maxTokens };
}

function createProvider(config: ResolvedProviderConfig, fetcher: typeof fetch) {
  const { kind, apiKey, timeoutMs = 45_000 } = config;
  if (kind === "COHERE") throw Error("Cohere is reserved for reranking.");
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error("Invalid provider timeout.");
  const baseURL = validateProviderEndpoint(kind, config.endpoint);
  const base = new URL(baseURL);
  const transport = kind === "OLLAMA" ? fetcher : createSafeOpenAiFetch(fetcher, kind === "GOOGLE");
  const request: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== base.origin || !url.pathname.startsWith(`${base.pathname.replace(/\/$/, "")}/`) ||
      url.username || url.password || url.hash || (kind !== "GOOGLE" && url.search)) {
      throw new Error("Provider request is outside its configured base URL.");
    }
    const parentSignal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const timeout = AbortSignal.timeout(timeoutMs);
    return transport(input, {
      ...init,
      cache: "no-store",
      redirect: "error",
      signal: parentSignal ? AbortSignal.any([parentSignal, timeout]) : timeout,
    });
  };

  if (kind !== "OLLAMA" && !apiKey?.trim()) throw new Error("Cloud providers require an API key.");
  const options = { baseURL, apiKey: apiKey ?? "ollama", fetch: request };
  if (kind === "OPENAI") return { client: createOpenAI(options), kind };
  if (kind === "GOOGLE") return { client: createGoogleGenerativeAI(options), kind };
  return { client: createOpenAICompatible({ ...options, name: kind.toLowerCase() }), kind };
}

export function createChatLanguageModel(config: ResolvedProviderConfig, fetcher: typeof fetch = fetch) {
  validateAssignment({ capability: "CHAT", modelId: config.modelId });
  const provider = createProvider(config, fetcher);
  if (provider.kind === "OPENAI") return provider.client.chat(config.modelId);
  return provider.client.languageModel(config.modelId);
}

export function createEmbeddingModelInstance(config: ResolvedProviderConfig, fetcher: typeof fetch = fetch) {
  const { dimensions } = validateAssignment({ capability: "EMBEDDING", modelId: config.modelId, dimensions: config.dimensions });
  if (dimensions === null) throw new Error("Missing embedding dimensions.");
  const provider = createProvider(config, fetcher);
  const model: Exclude<EmbeddingModel, string> = provider.client.embeddingModel(config.modelId);
  let providerOptions: Parameters<typeof embed>[0]["providerOptions"];
  if (provider.kind === "GOOGLE") providerOptions = { google: { outputDimensionality: dimensions } };
  if (provider.kind === "OPENAI" && config.modelId.startsWith("text-embedding-3-")) {
    providerOptions = { openai: { dimensions } };
  }
  return {
    dimensions,
    providerOptions,
    model: wrapEmbeddingModel({
      model,
      middleware: {
        specificationVersion: "v3",
        wrapEmbed: async ({ doEmbed, params }) => {
          const result = await doEmbed();
          if (result.embeddings.length !== params.values.length ||
            result.embeddings.some(vector => vector.length !== dimensions || !vector.every(Number.isFinite))) {
            throw new Error("Provider returned invalid embeddings or unexpected dimensions.");
          }
          return result;
        },
      },
    }),
  };
}
