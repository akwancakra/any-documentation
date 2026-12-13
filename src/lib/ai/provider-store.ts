import { randomUUID } from "node:crypto";
import { embed, generateText } from "ai";
import type { AiCapability, AiProviderKind } from "@prisma/client";
import { prisma } from "../prisma";
import { openKey, sealKey, serverKeys } from "./credentials";
import {
  createChatLanguageModel,
  createEmbeddingModelInstance,
  validateAssignment,
  validateProviderCapability,
  validateProviderEndpoint,
} from "./registry";
import { createSafeOpenAiFetch } from "./safe-endpoint";

const publicConnection = { id: true, kind: true, endpoint: true, timeoutMs: true } as const;

function credentialTarget(connection: { id: string; kind: AiProviderKind; endpoint: string }) {
  return { provider: `connection:${connection.kind}:${connection.id}`, endpoint: connection.endpoint };
}

export async function createProviderConnection(input: {
  kind: AiProviderKind;
  endpoint?: string;
  apiKey?: string;
  timeoutMs?: number;
}) {
  const { kind, timeoutMs = 45_000 } = input;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120_000) throw new Error("Invalid provider timeout.");
  const endpoint = validateProviderEndpoint(kind, input.endpoint);
  const apiKey = input.apiKey?.trim();
  if (!apiKey && kind !== "OLLAMA") throw new Error("Cloud providers require an API key.");
  const connection = { id: randomUUID(), kind, endpoint, timeoutMs };
  let credential: string | undefined;
  if (apiKey) {
    const { active, keys } = serverKeys(true);
    credential = sealKey(apiKey, credentialTarget(connection), active, keys);
  }
  return prisma.aiProviderConnection.create({ data: { ...connection, credential }, select: publicConnection });
}

export async function setProviderAssignment(input: Parameters<typeof validateAssignment>[0] & { providerId: string }) {
  const { capability, ...options } = validateAssignment(input);
  const provider = await prisma.aiProviderConnection.findUniqueOrThrow({
    where:{id:input.providerId},select:{kind:true},
  });
  validateProviderCapability(provider.kind,capability);
  const assignment = { ...options, providerId: input.providerId };
  return prisma.aiProviderAssignment.upsert({
    where: { capability },
    create: { capability, ...assignment },
    update: assignment,
  });
}

export async function getActiveCapabilityConfig(capability: AiCapability) {
  const assignment = await prisma.aiProviderAssignment.findUnique({
    where: { capability },
    include: { provider: true },
  });
  if (!assignment) return null;
  const { provider, ...settings } = assignment;
  validateProviderCapability(provider.kind,capability);
  const endpoint = validateProviderEndpoint(provider.kind, provider.endpoint);
  const apiKey = provider.credential
    ? openKey(provider.credential, credentialTarget(provider), serverKeys().keys)
    : undefined;
  return { ...settings, kind: provider.kind, endpoint, apiKey, timeoutMs: provider.timeoutMs };
}

export async function getEditorAvailability() {
  try {
    const config = await getActiveCapabilityConfig("EDITOR");
    if (!config) return { openai: false, gemini: false, ollama: false };
    return {
      openai: config.kind === "OPENAI" || config.kind === "OPENAI_COMPATIBLE",
      gemini: config.kind === "GOOGLE",
      ollama: config.kind === "OLLAMA",
    };
  } catch {
    return { openai: false, gemini: false, ollama: false };
  }
}

export async function rotateProviderConnectionKey(id: string, apiKey: string) {
  const trimmed = apiKey.trim();
  const connection = await prisma.aiProviderConnection.findUniqueOrThrow({ where: { id } });
  if (!trimmed && connection.kind !== "OLLAMA") {
    throw new Error("Cloud providers require a non-empty API key.");
  }
  let credential: string | null = null;
  if (trimmed) {
    const { active, keys } = serverKeys(true);
    credential = sealKey(trimmed, credentialTarget(connection), active, keys);
  }
  return prisma.aiProviderConnection.update({
    where: { id },
    data: { credential },
    select: publicConnection,
  });
}

export async function deleteProviderConnection(id: string) {
  const inUse = await prisma.aiProviderAssignment.count({ where: { providerId: id } });
  if (inUse > 0) throw new Error("Unassign this connection from all features before deleting.");
  const activeGen = await prisma.aiIndexGeneration.count({
    where: { providerId: id, status: "ACTIVE" },
  });
  if (activeGen > 0) {
    throw new Error("Rebuild the index with another embedding provider before deleting this connection.");
  }
  await prisma.$transaction(async tx => {
    await tx.aiIndexGeneration.deleteMany({
      where: { providerId: id, status: { not: "ACTIVE" } },
    });
    await tx.aiProviderConnection.delete({ where: { id } });
  });
}

export async function testProviderConnection(
  id: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    const provider = await prisma.aiProviderConnection.findUniqueOrThrow({ where: { id } });
    const endpoint = validateProviderEndpoint(provider.kind, provider.endpoint);
    const apiKey = provider.credential
      ? openKey(provider.credential, credentialTarget(provider), serverKeys().keys)
      : undefined;
    const safeFetch = provider.kind === "OLLAMA" ? fetcher : createSafeOpenAiFetch(fetcher, provider.kind === "GOOGLE");
    const signal = AbortSignal.timeout(6000);
    let url = `${endpoint}/models`;
    const headers: Record<string, string> = {};
    if (provider.kind === "GOOGLE") {
      if (apiKey) headers["x-goog-api-key"] = apiKey;
    } else if (provider.kind === "COHERE") {
      url = "https://api.cohere.com/v1/models";
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    } else if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const res = await safeFetch(url, { method: "GET", headers, signal, cache: "no-store", redirect: "error" });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return { ok: false, latencyMs, message: `HTTP ${res.status}` };
    }
    return { ok: true, latencyMs, message: `Connected · ${latencyMs} ms` };
  } catch {
    return { ok: false, latencyMs: Date.now() - start, message: "Connection failed or timed out" };
  }
}

export async function testCapabilityAssignment(
  input: {
    capability: AiCapability;
    providerId: string;
    modelId: string;
    dimensions?: number | null;
  },
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    if (!input.providerId) {
      return { ok: false, latencyMs: 0, message: "Select a connection first." };
    }
    const { capability, modelId, dimensions } = validateAssignment({
      capability: input.capability,
      modelId: input.modelId,
      dimensions: input.dimensions ?? null,
    });
    const provider = await prisma.aiProviderConnection.findUniqueOrThrow({
      where: { id: input.providerId },
    });
    validateProviderCapability(provider.kind, capability);
    const endpoint = validateProviderEndpoint(provider.kind, provider.endpoint);
    const apiKey = provider.credential
      ? openKey(provider.credential, credentialTarget(provider), serverKeys().keys)
      : undefined;

    if (capability === "CHAT" || capability === "EDITOR") {
      const model = createChatLanguageModel(
        { kind: provider.kind, endpoint, apiKey, modelId, timeoutMs: 12_000 },
        fetcher,
      );
      const res = await generateText({
        model,
        prompt: "Reply with exactly: OK",
        maxOutputTokens: 16,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(12_000),
      });
      const latencyMs = Date.now() - start;
      if (!res.text.trim()) {
        return { ok: false, latencyMs, message: "Model returned an empty response." };
      }
      return { ok: true, latencyMs, message: `OK · ${latencyMs} ms` };
    }

    if (capability === "EMBEDDING") {
      try {
        const { model, providerOptions } = createEmbeddingModelInstance(
          { kind: provider.kind, endpoint, apiKey, modelId, dimensions, timeoutMs: 12_000 },
          fetcher,
        );
        const res = await embed({
          model,
          providerOptions,
          value: "connection test",
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(12_000),
        });
        const latencyMs = Date.now() - start;
        return { ok: true, latencyMs, message: `OK · ${res.embedding.length} dims · ${latencyMs} ms` };
      } catch (err) {
        const msg = err instanceof Error ? err.message : "";
        if (/dimensions/i.test(msg) && (provider.kind === "OPENAI_COMPATIBLE" || provider.kind === "OPENAI" || provider.kind === "OLLAMA")) {
          try {
            const safeFetch = provider.kind === "OLLAMA" ? fetcher : createSafeOpenAiFetch(fetcher);
            const raw = await safeFetch(`${endpoint}/embeddings`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
              },
              body: JSON.stringify({ model: modelId, input: ["connection test"] }),
              signal: AbortSignal.timeout(8_000),
              cache: "no-store",
              redirect: "error",
            });
            if (raw.ok) {
              const json = (await raw.json()) as { data?: { embedding?: unknown[] }[] };
              const actual = json?.data?.[0]?.embedding?.length;
              if (actual) {
                return {
                  ok: false,
                  latencyMs: Date.now() - start,
                  message: `Model returned ${actual} dims (configured: ${dimensions}). Set Dimensions to ${actual}.`,
                };
              }
            }
          } catch {
            // Fall through to generic error
          }
        }
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: /dimensions/i.test(msg)
            ? "Dimension mismatch. Check the model's vector dimensions."
            : "Embedding test failed. Check model ID, API key, or quota.",
        };
      }
    }

    // RERANK
    const safeFetch = createSafeOpenAiFetch(fetcher);
    const res = await safeFetch(`${endpoint}/rerank`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: modelId,
        query: "editor workflow",
        top_n: 2,
        documents: ["Frontmatter metadata", "Editor workflow guide"],
      }),
      signal: AbortSignal.timeout(8_000),
      cache: "no-store",
      redirect: "error",
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      return { ok: false, latencyMs, message: `Rerank HTTP ${res.status}. Check model ID or API key.` };
    }
    const json = (await res.json()) as { results?: unknown[] };
    if (!Array.isArray(json?.results) || json.results.length !== 2) {
      return { ok: false, latencyMs, message: "Unexpected rerank response format." };
    }
    return { ok: true, latencyMs, message: `OK · ${latencyMs} ms` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    const safe =
      /Invalid|Incompatible|dimensions|API key|base URL|Select a connection/i.test(msg)
        ? msg
        : "Test failed or timed out. Check model ID, credentials, and quota.";
    return { ok: false, latencyMs: Date.now() - start, message: safe };
  }
}
