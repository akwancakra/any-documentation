import { GoogleGenerativeAI } from "@google/generative-ai";
import OpenAI from "openai";
import { readLines, type Emit } from "../ai/stream";
import { createSafeOpenAiFetch } from "../ai/safe-endpoint";
import { getAiEnhanceAvailability } from "../ai-enhance-env";
import type { AiEnhanceAvailability } from "../ai-enhance-env";
import type { ProviderGenerationResult, ProviderId } from "./types";

const DEFAULT_ORDER: ProviderId[] = ["openai", "gemini", "ollama"];
const MAX_OUTPUT_TOKENS = 4096;
const PROVIDER_TIMEOUT_MS = 60_000;

interface ProviderConfiguration {
  timeouts?: Partial<Record<ProviderId, number>>;
  availability: AiEnhanceAvailability;
  order: ProviderId[];
  openai: { apiKey: string; model: string; endpoint?: string; temperature?: number } | null;
  gemini: { client: GoogleGenerativeAI; model: string; temperature?: number } | null;
  ollama: { endpoint: string; model: string; apiKey?: string; temperature?: number };
}

interface OllamaResponse {
  response?: string;
  text?: string;
  done?: boolean;
  done_reason?: string;
}

export function normalizeOpenAICompletion(completion: {
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
}): { text: string; complete: boolean } {
  const choice = completion.choices?.[0];
  const text = choice?.message?.content ?? "";
  return {
    text,
    complete: Boolean(text.trim()) && choice?.finish_reason === "stop",
  };
}

export function normalizeGeminiResponse(
  text: string,
  finishReason: string | undefined
): { text: string; complete: boolean } {
  return {
    text,
    complete: Boolean(text.trim()) && finishReason === "STOP",
  };
}

export function normalizeOllamaResponse(
  result: OllamaResponse
): { text: string; complete: boolean } {
  const text = result.response ?? result.text ?? "";
  const finishReason = result.done_reason?.toLowerCase();
  return {
    text,
    complete:
      Boolean(text.trim()) &&
      result.done === true &&
      finishReason !== "length" &&
      finishReason !== "max_tokens",
  };
}

export function createProviderConfiguration(): ProviderConfiguration {
  return {
    availability: getAiEnhanceAvailability(),
    order: [...DEFAULT_ORDER],
    openai:null,
    gemini:null,
    ollama:{endpoint:"http://localhost:11434",model:"llama3.2"},
  };
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") {
    return true;
  }
  const ipv4 = host.split(".");
  return (
    ipv4.length === 4 &&
    ipv4[0] === "127" &&
    ipv4.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)
  );
}

function getOllamaRequestUrl(endpoint: string, apiKey?: string): string {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("Invalid Ollama endpoint");
  }

  if (
    parsed.protocol !== "http:" &&
    parsed.protocol !== "https:"
  ) {
    throw new Error("Invalid Ollama endpoint protocol");
  }
  if (
    apiKey &&
    parsed.protocol === "http:" &&
    !isLoopbackHostname(parsed.hostname)
  ) {
    throw new Error("API keys require HTTPS for remote Ollama endpoints");
  }
  return `${endpoint.replace(/\/+$/, "")}/api/generate`;
}

export async function generateWithOllama(
  prompt: string,
  config: ProviderConfiguration["ollama"],
  fetcher: typeof fetch = fetch,
  signal: AbortSignal = AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
  emit?: Emit
): Promise<ProviderGenerationResult> {
  const response = await fetcher(
    getOllamaRequestUrl(config.endpoint, config.apiKey),
    {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        ...(config.apiKey
          ? { Authorization: `Bearer ${config.apiKey}` }
          : {}),
      },
      body: JSON.stringify({
        model: config.model,
        prompt,
        stream: Boolean(emit),
        options: {
          temperature: config.temperature ?? 0.1,
          top_p: 0.9,
          num_predict: MAX_OUTPUT_TOKENS,
        },
      }),
      signal,
    }
  );

  if (!response.ok) {
    throw new Error("Ollama request failed");
  }
  if (emit) {
    let text = "";
    for await (const line of readLines(response.body)) {
      const part = JSON.parse(line);
      if (part.error) throw Error("Ollama stream failed");
      const delta = part.response ?? "";
      text += delta;
      emit(delta);
      if (part.done === true) return {
        ...normalizeOllamaResponse({ ...part, response:text }), provider:"ollama", model:config.model,
      };
    }
    throw Error("Incomplete Ollama stream");
  }

  let result: OllamaResponse;
  try {
    result = (await response.json()) as OllamaResponse;
  } catch {
    throw new Error("Ollama returned invalid JSON");
  }
  const normalized = normalizeOllamaResponse(result);
  return { ...normalized, provider: "ollama", model: config.model };
}

export async function generateWithProvider(
  provider: ProviderId,
  prompt: string,
  signal: AbortSignal,
  configuration: ProviderConfiguration = createProviderConfiguration(),
  fetcher: typeof fetch = fetch,
  emit?: Emit
): Promise<ProviderGenerationResult> {
  const timeout = configuration.timeouts?.[provider];
  if (timeout) signal = AbortSignal.any([signal, AbortSignal.timeout(timeout * 1000)]);
  if (provider === "ollama") {
    return generateWithOllama(
      prompt,
      configuration.ollama,
      fetcher,
      signal,
      emit
    );
  }

  if (provider === "openai") {
    if (!configuration.openai) {
      throw new Error("OpenAI is not configured");
    }
    const { apiKey, model } = configuration.openai;
    const safeFetch = createSafeOpenAiFetch(fetcher);
    const client = new OpenAI({
      apiKey,
      baseURL: configuration.openai.endpoint ?? "https://api.openai.com/v1",
      fetch: safeFetch,
      timeout: PROVIDER_TIMEOUT_MS,
      maxRetries: 0,
    });
    const params = {
      model,
      messages: [{ role: "user" as const, content: prompt }],
      temperature: configuration.openai.temperature ?? 0.1,
      max_tokens: MAX_OUTPUT_TOKENS,
    };
    if (emit) {
      const chunks = await client.chat.completions.create({...params, stream:true}, {signal});
      let text = "";
      let complete = false;
      for await (const chunk of chunks) {
        const choice = chunk.choices[0];
        const delta = choice?.delta.content ?? "";
        text += delta;
        emit(delta);
        if (choice?.finish_reason) complete = choice.finish_reason === "stop";
      }
      return { text, complete, provider, model };
    }
    const completion = await client.chat.completions.create(params, { signal });
    return {
      ...normalizeOpenAICompletion(completion),
      provider: "openai",
      model,
    };
  }

  if (!configuration.gemini) {
    throw new Error("Gemini is not configured");
  }
  const { client, model: modelName } = configuration.gemini;
  const model = client.getGenerativeModel({
    model: modelName,
    generationConfig: {
      temperature: configuration.gemini.temperature ?? 0.1,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
    },
  });
  if (emit) {
    const result = await model.generateContentStream(prompt, {timeout:PROVIDER_TIMEOUT_MS, signal});
    void result.response.catch(() => {});
    for await (const part of result.stream) emit(part.text());
    const final = await result.response;
    return { ...normalizeGeminiResponse(final.text(), final.candidates?.[0]?.finishReason), provider, model:modelName };
  }
  const result = await model.generateContent(prompt, {
    timeout: PROVIDER_TIMEOUT_MS,
    signal,
  });
  const response = result.response;
  const normalized = normalizeGeminiResponse(
    response.text(),
    response.candidates?.[0]?.finishReason
  );
  return { ...normalized, provider: "gemini", model: modelName };
}
