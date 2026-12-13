import type { ProviderId } from "../ai-enhance/types";
import { validateSettings } from "./settings";
import { createSafeOpenAiFetch } from "./safe-endpoint";

export async function discoverModels(provider: ProviderId, endpoint: string, key: string, request: typeof fetch = fetch) {
  validateSettings({ provider, endpoint, model:"probe", temperature:0, enabled:true });
  const paths = { openai:"/models", gemini:"/v1beta/openai/models", ollama:"/api/tags" };
  const base = new URL(endpoint);
  base.pathname = `${base.pathname.replace(/\/+$/,"")}${paths[provider]}`;
  const fetcher = provider === "openai" ? createSafeOpenAiFetch(request) : request;
  const response = await fetcher(base, {
    headers: key ? { Authorization:`Bearer ${key}` } : {},
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw Error(`Provider rejected the API key (HTTP ${response.status}).`);
    throw Error(`Provider returned HTTP ${response.status} while listing models.`);
  }
  let result: {data?:unknown;models?:unknown};
  try {
    result = await response.json();
  } catch {
    throw Error("Provider returned an invalid model-list response.");
  }
  const rows = result.data ?? result.models;
  if (!Array.isArray(rows)) throw Error("Missing model list");
  const names = new Set<string>();
  for (const row of rows) {
    const name = row?.id ?? row?.name;
    if (typeof name === "string" && /^[\w./:-]{1,150}$/.test(name) && name !== key)
      names.add(provider === "gemini" ? name.replace(/^models\//,"") : name);
  }
  return [...names].sort().slice(0,500);
}
