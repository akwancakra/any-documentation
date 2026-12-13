import { embedMany } from "ai";
import { aiMetric } from "./metrics";
import { createEmbeddingModelInstance, type ResolvedProviderConfig } from "./registry";

type Identity = {providerId:string|null;modelId:string|null;dimensions:number|null};
export function matches(a:Identity,b:Identity) {
  return !!a.providerId && a.providerId === b.providerId &&
    a.modelId === b.modelId && a.dimensions === b.dimensions;
}

export async function vectorsFor(config:ResolvedProviderConfig, values:string[], query=false) {
  const {model,providerOptions} = createEmbeddingModelInstance(config);
  const start = Date.now();
  const {embeddings,usage} = await embedMany({
    model,providerOptions,values,maxRetries:query ? 0 : 3,
    abortSignal:AbortSignal.timeout(Math.min(config.timeoutMs ?? 30000,query ? 3500 : 60000)),
  }).catch(error=>{
    aiMetric("embedding",start,"error");
    throw error;
  });
  aiMetric("embedding",start,query ? "query" : "index",{inputTokens:usage.tokens});
  if (embeddings.some(v=>!v.some(Boolean))) throw Error("Empty embedding vector");
  return embeddings;
}
