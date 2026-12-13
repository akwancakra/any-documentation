const DEFAULT_MAX_CONTENT_LENGTH = 24_000;
const MAX_REQUEST_BYTES = 256 * 1024;

export function parseAiEnhanceMaxContentLength(
  value: string | undefined
): number {
  if (!value?.trim() || !/^\d+$/.test(value.trim())) {
    return DEFAULT_MAX_CONTENT_LENGTH;
  }

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return DEFAULT_MAX_CONTENT_LENGTH;
  }

  return Math.min(parsed, MAX_REQUEST_BYTES);
}
