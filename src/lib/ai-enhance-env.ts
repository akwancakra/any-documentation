/**
 * Ketersediaan AI enhancement — harus selaras dengan logika di /api/ai-enhance.
 */
export type AiEnhanceAvailability = {
  openai: boolean;
  gemini: boolean;
  ollama: boolean;
};

export function getAiEnhanceAvailability(): AiEnhanceAvailability {
  return {openai:false,gemini:false,ollama:false};
}

export function isAiEnhanceConfigured(
  a: AiEnhanceAvailability = getAiEnhanceAvailability(),
): boolean {
  return a.openai || a.gemini || a.ollama;
}
