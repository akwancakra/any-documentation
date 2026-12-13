export interface AiEnhancementCandidate {
  plan?: ReturnType<typeof import("../ai/changes").planChanges>;
  source: string;
  content: string;
  provider: string;
  model: string;
}

export function createCandidate(
  source: string,
  content: string,
  provider: string,
  model: string
): AiEnhancementCandidate {
  return { source, content, provider, model };
}

export function applyCandidate(
  currentSource: string,
  candidate: AiEnhancementCandidate
): string {
  if (currentSource !== candidate.source) {
    throw new Error("The document changed after this candidate was generated.");
  }

  return candidate.content;
}

export function cancelCandidate(currentSource: string): string {
  return currentSource;
}
