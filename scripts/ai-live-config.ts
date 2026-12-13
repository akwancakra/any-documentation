import { GoogleGenerativeAI } from "@google/generative-ai";
import { createProviderConfiguration } from "../src/lib/ai-enhance/providers";
import { defaults, validateSettings } from "../src/lib/ai/settings";
import type { ProviderId } from "../src/lib/ai-enhance/types";

type AiLiveEnvironment = Record<string, string | undefined>;

const providers: readonly ProviderId[] = ["openai", "gemini", "ollama"];

export function loadAiLiveConfiguration(
  env: AiLiveEnvironment = process.env,
): {
  provider: ProviderId;
  model: string;
  configuration: ReturnType<typeof createProviderConfiguration>;
} {
  if (env.AI_LIVE_TESTS !== "1") {
    throw new Error("Set AI_LIVE_TESTS=1 to explicitly enable live AI calls.");
  }

  const providerValue = env.AI_LIVE_PROVIDER;
  if (!providerValue || !providers.includes(providerValue as ProviderId)) {
    throw new Error("Set AI_LIVE_PROVIDER to openai, gemini, or ollama.");
  }

  const provider = providerValue as ProviderId;
  const model = env.AI_LIVE_MODEL?.trim();
  if (!model || !/^[\w./:-]{1,150}$/.test(model) || model.includes("..")) {
    throw new Error("Set AI_LIVE_MODEL to a valid model name.");
  }

  const apiKey = env.AI_LIVE_API_KEY?.trim() ?? "";
  const endpoint = env.AI_LIVE_BASE_URL?.trim();
  const configuration = createProviderConfiguration();

  if (provider === "openai") {
    if (!apiKey) throw new Error("Set AI_LIVE_API_KEY for the OpenAI-compatible provider.");
    const baseURL = endpoint || defaults.openai[0];
    try {
      validateSettings({
        provider, endpoint: baseURL, model, temperature: 0.1, enabled: true,
      });
    } catch {
      throw new Error("AI_LIVE_BASE_URL must be a public HTTPS endpoint.");
    }
    configuration.openai = { apiKey, endpoint: baseURL, model, temperature: 0.1 };
  } else if (provider === "gemini") {
    if (!apiKey) throw new Error("Set AI_LIVE_API_KEY for Gemini.");
    if (endpoint) throw new Error("AI_LIVE_BASE_URL is not supported for Gemini.");
    configuration.gemini = {
      client: new GoogleGenerativeAI(apiKey),
      model,
      temperature: 0.1,
    };
  } else {
    const baseURL = endpoint || defaults.ollama[0];
    try {
      validateSettings({
        provider, endpoint: baseURL, model, temperature: 0.1, enabled: true,
      });
    } catch {
      throw new Error("AI_LIVE_BASE_URL must be the local Ollama default or a public HTTPS endpoint.");
    }
    configuration.ollama = {
      endpoint: baseURL,
      model,
      ...(apiKey && { apiKey }),
      temperature: 0.1,
    };
  }

  return { provider, model, configuration };
}
