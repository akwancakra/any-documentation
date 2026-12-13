export const AI_PROVIDER_IDS = ["openai", "gemini", "ollama"] as const;

export type ProviderId = (typeof AI_PROVIDER_IDS)[number];
export type EnhancementType = "fix" | "improve" | "format";

export interface ProviderGenerationResult {
  text: string;
  complete: boolean;
  provider: ProviderId;
  model: string;
}

export function isProviderId(value: unknown): value is ProviderId {
  return (
    typeof value === "string" &&
    AI_PROVIDER_IDS.includes(value as ProviderId)
  );
}

export function isEnhancementType(value: unknown): value is EnhancementType {
  return value === "fix" || value === "improve" || value === "format";
}
