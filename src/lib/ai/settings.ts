import type { ProviderId } from "../ai-enhance/types";
import { isSafeOpenAiEndpoint } from "./safe-endpoint";

export type AiConfigurationState = "not-configured" | "saved-disabled" | "active";

export function getAiConfigurationState(version: number, enabled: boolean): AiConfigurationState {
  if (version === 0) return "not-configured";
  return enabled ? "active" : "saved-disabled";
}

export function canTest(target:{enabled:boolean;model:string;models?:string[]}, model:string) {
  return target.enabled && (target.model === model || !!target.models?.includes(model));
}

export const defaults = {
  openai: ["https://api.openai.com/v1", "gpt-4o-mini"],
  gemini: ["https://generativelanguage.googleapis.com", "gemini-2.5-flash"],
  ollama: ["http://localhost:11434", "llama3.2"],
};

export function validateSettings(input: {
  provider: string; endpoint: string; model: string; temperature: number; enabled: boolean;
  timeout?: number; priority?: number; models?: string[];
}) {
  const { provider, endpoint, model, temperature, enabled } = input;
  if (!Object.hasOwn(defaults, provider)) throw Error("Invalid provider");
  const id = provider as ProviderId;
  if (
    (id === "openai" && !isSafeOpenAiEndpoint(endpoint)) ||
    (id === "gemini" && endpoint !== defaults.gemini[0]) ||
    (id === "ollama" && endpoint !== defaults.ollama[0] && !isSafeOpenAiEndpoint(endpoint))
  ) throw Error("Endpoint not approved");
  if (!/^[\w./:-]{1,150}$/.test(model) || model.includes("..") ||
      !Number.isFinite(temperature) || temperature < 0 || temperature > 2)
    throw Error("Invalid generation parameters");
  const {timeout, priority, models} = input;
  if (timeout !== undefined && (!Number.isInteger(timeout) || timeout < 1 || timeout > 60))
    throw Error("Invalid timeout");
  if (priority !== undefined && (!Number.isInteger(priority) || priority < 1 || priority > 99))
    throw Error("Invalid priority");
  if (models && (models.length > 30 || models.some(name => !/^[\w./:-]{1,150}$/.test(name) || name.includes(".."))))
    throw Error("Invalid model list");
  return { provider:id, endpoint, model, temperature, enabled,
    ...(timeout && {timeout}), ...(priority && {priority}), ...(models && {models:[...new Set(models)]}) };
}
