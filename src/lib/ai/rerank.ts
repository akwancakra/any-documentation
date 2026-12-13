import { validateProviderEndpoint, type ResolvedProviderConfig } from "./registry";
import { createSafeOpenAiFetch } from "./safe-endpoint";
import { aiMetric } from "./metrics";

export const candidateLimit = 20;

export async function rerank<T extends {title:string;body:string}>(
  config:ResolvedProviderConfig, query:string, rows:T[], fetcher:typeof fetch=fetch,
) {
  if (rows.length < 2 || (config.kind !== "COHERE" && config.kind !== "OPENAI_COMPATIBLE") || !config.apiKey) return rows;
  const start = Date.now();
  try {
    const base = validateProviderEndpoint(config.kind,config.endpoint);
    const candidates = rows.slice(0,candidateLimit);
    const response = await createSafeOpenAiFetch(fetcher)(`${base}/rerank`,{
      method:"POST",signal:AbortSignal.timeout(Math.min(config.timeoutMs ?? 3000,3000)),
      headers:{"Content-Type":"application/json",Authorization:`Bearer ${config.apiKey}`},
      body:JSON.stringify({model:config.modelId,query,top_n:candidates.length,
        documents:candidates.map(row=>`${row.title}\n${row.body}`.slice(0,2400))}),
    });
    if (!response.ok) throw Error("Reranking unavailable");
    const {results} = await response.json();
    if (!Array.isArray(results) || results.length!==candidates.length) throw Error("Incomplete ranking");
    const order = results.map(r=>r.index);
    if (new Set(order).size!==order.length ||
      order.some(i=>!Number.isInteger(i) || i<0 || i>=candidates.length)) throw Error("Invalid ranking");
    aiMetric("rerank",start,"ok");
    return [...order.map(i=>candidates[i]),...rows.slice(candidateLimit)];
  } catch {
    aiMetric("rerank",start,"fallback");
    return rows;
  }
}
