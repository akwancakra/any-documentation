import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  FilePlus2,
  KeyRound,
  ListFilter,
  MessageSquare,
  Plug,
  RefreshCw,
  Sliders,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createProviderConnection,
  deleteProviderConnection,
  rotateProviderConnectionKey,
  setProviderAssignment,
  testCapabilityAssignment,
  testProviderConnection,
} from "@/lib/ai/provider-store";
import type { AiProviderKind } from "@prisma/client";
import { AiConfigTabs, type AiTabId } from "./ai-config-tabs";
import { TestConnectionButton } from "./connection-actions";
import {
  AiStatusToast,
  ConfirmDeleteButton,
  ConfirmResolveButton,
  SubmitButton,
  TestFeatureButton,
} from "./form-controls";
import { queueIndex, reconcileIndex } from "@/lib/ai/knowledge";
import { parseAiEnhanceMaxContentLength } from "@/lib/ai-enhance/config";

async function admin() {
  const session = await getServerSession(authOptions);
  if (!session?.user.id || !isAdmin(session)) redirect("/dashboard");
  return session.user.id;
}

async function testConnectionAction(id: string) {
  "use server";
  await admin();
  return testProviderConnection(id);
}

async function testFeatureAction(data: FormData) {
  "use server";
  await admin();
  const field = (key: string) => String(data.get(key) ?? "").trim();
  const capability = field("capability") as FeatureKey;
  return testCapabilityAssignment({
    capability,
    providerId: field("providerId"),
    modelId: field("model"),
    dimensions: field("dimensions") ? Number(field("dimensions")) : null,
  });
}

async function rotateKeyAction(data: FormData) {
  "use server";
  await admin();
  try {
    await rotateProviderConnectionKey(
      String(data.get("id") ?? "").trim(),
      String(data.get("key") ?? ""),
    );
  } catch {
    redirect("/dashboard/ai?tab=connections&status=failed");
  }
  redirect("/dashboard/ai?tab=connections&status=saved");
}

async function deleteConnectionAction(data: FormData) {
  "use server";
  await admin();
  try {
    await deleteProviderConnection(String(data.get("id") ?? "").trim());
  } catch {
    redirect("/dashboard/ai?tab=connections&status=failed");
  }
  redirect("/dashboard/ai?tab=connections&status=saved");
}

async function resolveGapAction(data: FormData) {
  "use server";
  await admin();
  const id = String(data.get("id") ?? "").trim();
  if (id) {
    await prisma.aiKnowledgeGap.updateMany({ where: { id }, data: { resolved: true } });
  }
  redirect("/dashboard/ai?tab=insights&status=saved");
}

async function preferences(data: FormData) {
  "use server";
  await admin();
  const embeddingModel = data.has("approve") ? String(data.get("embedding") ?? "").trim() : null;
  if (embeddingModel !== null && !/^[\w./:-]{1,150}$/.test(embeddingModel))
    redirect("/dashboard/ai?tab=index&status=failed");
  await prisma.aiIndexState.update({
    where: { id: 1 },
    data: {
      contentLimit: parseAiEnhanceMaxContentLength(String(data.get("limit"))),
      embeddingModel,
      requested: { increment: 1 },
    },
  });
  await reconcileIndex();
  redirect("/dashboard/ai?tab=index&status=saved");
}

const features = {
  CHAT: "Ask AI",
  EMBEDDING: "Embedding",
  EDITOR: "Editor",
  RERANK: "Reranking",
} as const;

type FeatureKey = keyof typeof features;

const featureMeta: Record<
  FeatureKey,
  {
    description: string;
    modelPlaceholder: string;
    icon: typeof MessageSquare;
  }
> = {
  CHAT: {
    description: "Answers documentation questions with streaming responses and grounded citations.",
    modelPlaceholder: "e.g. gemini-2.5-flash or gpt-4o-mini",
    icon: MessageSquare,
  },
  EMBEDDING: {
    description: "Powers semantic hybrid search. Saving rebuilds the index and sends published pages to this provider.",
    modelPlaceholder: "e.g. gemini-embedding-001 or text-embedding-3-small",
    icon: Database,
  },
  EDITOR: {
    description: "Powers AI draft enhancements, translation, auto-frontmatter, and inline commands in the editor.",
    modelPlaceholder: "e.g. gemini-2.5-flash or llama-3.3-70b-versatile",
    icon: Sparkles,
  },
  RERANK: {
    description: "Optional reranker for Ask AI retrieval using Cohere or OpenAI-compatible endpoints (e.g. OpenRouter).",
    modelPlaceholder: "e.g. rerank-v3.5 or cohere/rerank-v3.5",
    icon: ListFilter,
  },
};

const providerLabels: Record<AiProviderKind, string> = {
  OPENAI_COMPATIBLE: "OpenAI-compatible",
  OPENAI: "OpenAI",
  GOOGLE: "Google Gemini",
  OLLAMA: "Local Ollama",
  COHERE: "Cohere",
};

async function configure(data: FormData) {
  "use server";
  await admin();
  const field = (key: string) => String(data.get(key) ?? "").trim();
  const capability = field("capability") as FeatureKey | "";
  const targetTab: AiTabId = capability ? "features" : "connections";
  let status = "saved";
  try {
    if (!capability) {
      await createProviderConnection({
        kind: field("kind") as AiProviderKind,
        endpoint: field("endpoint"),
        apiKey: field("key"),
      });
    } else {
      if (!Object.hasOwn(features, capability)) throw Error("Invalid capability");
      const providerId = field("providerId");
      if (!providerId) {
        await prisma.aiProviderAssignment.deleteMany({ where: { capability } });
      } else {
        await setProviderAssignment({
          capability,
          providerId,
          modelId: field("model"),
          dimensions: field("dimensions") ? Number(field("dimensions")) : null,
          temperature: field("temperature") ? Number(field("temperature")) : null,
          maxTokens: field("tokens") ? Number(field("tokens")) : null,
        });
      }
      if (capability === "EMBEDDING") {
        status = "pending";
        await queueIndex();
        await reconcileIndex();
        const latestState = await prisma.aiIndexState.findUnique({
          where: { id: 1 },
          select: { mode: true },
        });
        status = providerId && latestState?.mode !== "hybrid" ? "fallback" : "rebuilt";
      }
    }
  } catch {
    if (status !== "pending") status = "failed";
  }
  redirect(`/dashboard/ai?tab=${targetTab}&status=${status}`);
}

async function rebuild() {
  "use server";
  await admin();
  try {
    await queueIndex();
    await reconcileIndex();
    const [latestState, embeddingAssigned] = await Promise.all([
      prisma.aiIndexState.findUnique({ where: { id: 1 }, select: { mode: true } }),
      prisma.aiProviderAssignment.findUnique({ where: { capability: "EMBEDDING" }, select: { providerId: true } }),
    ]);
    if (embeddingAssigned && latestState?.mode !== "hybrid") {
      redirect("/dashboard/ai?tab=index&status=fallback");
    }
  } catch (error) {
    if (error && typeof error === "object" && "digest" in error) throw error;
    redirect("/dashboard/ai?tab=index&status=failed");
  }
  redirect("/dashboard/ai?tab=index&status=rebuilt");
}

export default async function AiPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; tab?: string }>;
}) {
  await admin();
  const { status, tab } = await searchParams;
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [connections, assignments, index, metrics, openGaps, recentFeedback] = await Promise.all([
    prisma.aiProviderConnection.findMany({
      select: { id: true, kind: true, endpoint: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.aiProviderAssignment.findMany(),
    prisma.aiIndexState.findUniqueOrThrow({ where: { id: 1 } }),
    prisma.aiMetricEvent.findMany({
      where: { createdAt: { gte: sevenDaysAgo } },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.aiKnowledgeGap.findMany({
      where: { resolved: false },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.aiFeedback.findMany({
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  const input =
    "mt-1.5 block h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  const indexPending = index.completed !== index.requested;
  const indexLabel = indexPending
    ? "Update pending"
    : index.mode === "hybrid"
      ? "Hybrid (Text + Vector)"
      : index.mode === "text"
        ? "Text only"
        : "Not indexed";

  const initialTab: AiTabId =
    tab === "features" || tab === "connections" || tab === "index" || tab === "insights"
      ? tab
      : connections.length > 0
        ? "features"
        : "connections";

  // Aggregate 7-day metrics
  const chatMetrics = metrics.filter(m => m.stage === "chat");
  const cacheHits = chatMetrics.filter(m => m.outcome === "cache-hit" || m.outcome === "semantic-cache-hit").length;
  const cacheRate = chatMetrics.length ? Math.round((cacheHits / chatMetrics.length) * 100) : 0;
  const avgLatency = metrics.length
    ? Math.round(metrics.reduce((sum, m) => sum + m.latencyMs, 0) / metrics.length)
    : 0;
  const totalTokens = metrics.reduce(
    (sum, m) => sum + (m.inputTokens ?? 0) + (m.outputTokens ?? 0),
    0,
  );
  const errorCount = metrics.filter(m => m.outcome === "error" || m.outcome === "fallback").length;

  const byStage = new Map<string, { count: number; totalMs: number; errors: number; tokens: number }>();
  for (const m of metrics) {
    const entry = byStage.get(m.stage) ?? { count: 0, totalMs: 0, errors: 0, tokens: 0 };
    entry.count++;
    entry.totalMs += m.latencyMs;
    if (m.outcome === "error" || m.outcome === "fallback") entry.errors++;
    entry.tokens += (m.inputTokens ?? 0) + (m.outputTokens ?? 0);
    byStage.set(m.stage, entry);
  }

  const upCount = recentFeedback.filter(f => f.rating === "up").length;
  const downCount = recentFeedback.filter(f => f.rating === "down").length;

  const featuresPanel = (
    <>
      {connections.length === 0 && (
        <Card className="border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/40">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm">
            <div>
              <p className="font-medium text-amber-950 dark:text-amber-100">
                No provider connections yet
              </p>
              <p className="text-amber-900/80 dark:text-amber-200/80">
                Add at least one provider connection first, then assign it to Ask AI, Embedding, Editor, or Reranking.
              </p>
            </div>
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/ai?tab=connections">Add connection</Link>
            </Button>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-5 md:grid-cols-2">
        {(Object.keys(features) as FeatureKey[]).map(capability => {
          const row = assignments.find(item => item.capability === capability);
          const embedding = capability === "EMBEDDING";
          const ranking = capability === "RERANK";
          const eligible = connections.filter(c =>
            ranking ? c.kind === "COHERE" || c.kind === "OPENAI_COMPATIBLE" : c.kind !== "COHERE",
          );
          const fallback = embedding
            ? index.embeddingModel
              ? "Local embedding"
              : "Text only"
            : "Disabled";
          const MetaIcon = featureMeta[capability].icon;
          return (
            <Card
              key={`${capability}:${row?.providerId}:${row?.modelId}`}
              className={row ? "border-green-200/90 dark:border-green-900" : ""}
            >
              <form action={configure} aria-labelledby={`feature-${capability}`} className="flex h-full flex-col">
                <input type="hidden" name="capability" value={capability} />
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <MetaIcon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                      <CardTitle id={`feature-${capability}`} className="text-base">
                        {features[capability]}
                      </CardTitle>
                    </div>
                    <Badge
                      variant={row ? "outline" : "secondary"}
                      className={
                        row
                          ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
                          : ""
                      }
                    >
                      {row ? "Assigned" : fallback}
                    </Badge>
                  </div>
                  <CardDescription>{featureMeta[capability].description}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                  <fieldset className="space-y-3" disabled={!eligible.length && !row}>
                    <label className="block text-sm font-medium">
                      Connection
                      <select
                        className={input}
                        name="providerId"
                        defaultValue={row?.providerId ?? ""}
                      >
                        <option value="">{fallback}</option>
                        {eligible.map(c => (
                          <option key={c.id} value={c.id}>
                            {providerLabels[c.kind]} · {c.endpoint} ({c.id.slice(0, 8)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-sm font-medium">
                      Model ID
                      <input
                        className={input}
                        name="model"
                        maxLength={150}
                        placeholder={featureMeta[capability].modelPlaceholder}
                        defaultValue={row?.modelId}
                      />
                    </label>
                    {embedding ? (
                      <label className="block text-sm font-medium">
                        Dimensions
                        <input
                          className={input}
                          name="dimensions"
                          type="number"
                          min={1}
                          max={16000}
                          placeholder="768 or 1536"
                          defaultValue={row?.dimensions ?? ""}
                        />
                      </label>
                    ) : (
                      !ranking && (
                        <div className="grid gap-3 sm:grid-cols-2">
                          <label className="block text-sm font-medium">
                            Temperature
                            <input
                              className={input}
                              name="temperature"
                              type="number"
                              min={0}
                              max={2}
                              step="any"
                              placeholder="0.1"
                              defaultValue={row?.temperature ?? ""}
                            />
                          </label>
                          <label className="block text-sm font-medium">
                            Max output tokens
                            <input
                              className={input}
                              name="tokens"
                              type="number"
                              min={1}
                              max={capability === "CHAT" ? 2048 : 65536}
                              placeholder={capability === "CHAT" ? "1024" : "4096"}
                              defaultValue={row?.maxTokens ?? ""}
                            />
                          </label>
                        </div>
                      )
                    )}
                    {!eligible.length && !row && (
                      <p className="text-xs text-muted-foreground">
                        {ranking
                          ? "Add a Cohere or OpenAI-compatible connection in the Connections tab to enable reranking."
                          : "Add a provider connection in the Connections tab first."}
                      </p>
                    )}
                  </fieldset>
                  <div className="flex flex-wrap items-start gap-2 pt-1">
                    <SubmitButton
                      size="sm"
                      disabled={!eligible.length && !row}
                      pendingLabel={embedding ? "Saving & rebuilding…" : "Saving…"}
                    >
                      {embedding ? "Save & rebuild index" : `Save ${features[capability]}`}
                    </SubmitButton>
                    <TestFeatureButton
                      disabled={!eligible.length && !row}
                      onTest={testFeatureAction}
                    />
                  </div>
                </CardContent>
              </form>
            </Card>
          );
        })}
      </div>
    </>
  );

  const connectionsPanel = (
    <div className="grid gap-5 lg:grid-cols-5">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle id="add-connection" className="flex items-center gap-2 text-base">
            <Plug className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            Add provider connection
          </CardTitle>
          <CardDescription>
            Credentials are encrypted on the server using <code>.local/keys/credentials.json</code>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={configure} aria-labelledby="add-connection" className="space-y-4">
            <label className="block text-sm font-medium">
              Provider
              <select name="kind" className={input}>
                <option value="GOOGLE">Google Gemini</option>
                <option value="OPENAI">OpenAI</option>
                <option value="OPENAI_COMPATIBLE">OpenAI-compatible (Groq, OpenRouter, etc.)</option>
                <option value="OLLAMA">Local Ollama (127.0.0.1:11434)</option>
                <option value="COHERE">Cohere (reranking only)</option>
              </select>
            </label>
            <label className="block text-sm font-medium">
              Public HTTPS base URL
              <input
                name="endpoint"
                type="url"
                className={input}
                placeholder="https://openrouter.ai/api/v1"
              />
              <span className="mt-1 block text-xs font-normal text-muted-foreground">
                Required only for OpenAI-compatible. Leave blank for Google, OpenAI, Ollama, and Cohere.
              </span>
            </label>
            <label className="block text-sm font-medium">
              API key
              <input
                name="key"
                type="password"
                autoComplete="new-password"
                className={input}
                placeholder="Optional for Local Ollama"
              />
            </label>
            <SubmitButton className="w-full sm:w-auto" pendingLabel="Adding…">
              Add connection
            </SubmitButton>
          </form>
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle className="text-base">Saved connections ({connections.length})</CardTitle>
          <CardDescription>
            Test connectivity, rotate API keys, or remove unused connections.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {connections.length === 0 ? (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              No connections saved yet. Add your first provider on the left.
            </div>
          ) : (
            <ul className="divide-y rounded-lg border">
              {connections.map(connection => {
                const usedBy = assignments
                  .filter(a => a.providerId === connection.id)
                  .map(a => features[a.capability as FeatureKey]);
                const inUse = usedBy.length > 0;
                return (
                  <li key={connection.id} className="space-y-3 p-3.5 text-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{providerLabels[connection.kind]}</span>
                          <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">
                            {connection.id.slice(0, 8)}
                          </code>
                        </div>
                        <p className="truncate text-xs text-muted-foreground">{connection.endpoint}</p>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {inUse ? (
                          usedBy.map(label => (
                            <Badge
                              key={label}
                              variant="outline"
                              className="border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
                            >
                              {label}
                            </Badge>
                          ))
                        ) : (
                          <Badge variant="secondary">Unused</Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <TestConnectionButton
                        connectionId={connection.id}
                        onTest={testConnectionAction}
                      />

                      <details className="inline-block">
                        <summary className="inline-flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs font-medium hover:bg-accent">
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          Rotate key
                        </summary>
                        <form
                          action={rotateKeyAction}
                          aria-label={`Rotate API key for ${providerLabels[connection.kind]}`}
                          className="mt-2 flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2.5"
                        >
                          <input type="hidden" name="id" value={connection.id} />
                          <input
                            name="key"
                            type="password"
                            autoComplete="new-password"
                            required={connection.kind !== "OLLAMA"}
                            placeholder="New API key"
                            className="h-8 min-w-44 flex-1 rounded-md border border-input bg-background px-2.5 text-xs"
                          />
                          <SubmitButton size="sm" pendingLabel="Saving…">
                            Save key
                          </SubmitButton>
                        </form>
                      </details>

                      <ConfirmDeleteButton
                        id={connection.id}
                        label={`${providerLabels[connection.kind]} (${connection.id.slice(0, 8)})`}
                        description="This permanently removes the saved connection and its encrypted credential."
                        disabled={inUse}
                        disabledTitle="Unassign from all features before deleting"
                        action={deleteConnectionAction}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );

  const indexPanel = (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card>
        <form action={rebuild} aria-labelledby="documentation-index">
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <CardTitle id="documentation-index" className="flex items-center gap-2 text-base">
                <RefreshCw className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                Documentation index
              </CardTitle>
              <Badge variant={index.mode === "hybrid" && !indexPending ? "default" : "secondary"}>
                {indexLabel}
              </Badge>
            </div>
            <CardDescription>
              Re-scans published documentation pages and updates lexical and vector search generations.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-lg bg-muted/50 p-3.5 text-sm">
              <p role="status" className="font-medium">
                {indexPending
                  ? "Index update pending"
                  : index.mode === "hybrid"
                    ? "Text and vector search active"
                    : index.mode === "text"
                      ? "Text only · vectors unavailable or disabled"
                      : "No indexed pages yet"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {index.updated
                  ? `Last updated: ${index.updated.toISOString()}`
                  : "Run a rebuild after initial setup or external file edits."}
              </p>
            </div>
            <SubmitButton variant="outline" pendingLabel="Rebuilding index…">
              Rebuild index
            </SubmitButton>
          </CardContent>
        </form>
      </Card>

      <Card>
        <form action={preferences} aria-label="Editor limit and local embedding preferences">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Sliders className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Editor limit &amp; local embedding fallback
            </CardTitle>
            <CardDescription>
              Configure maximum draft size for AI enhancement and optional local Ollama embeddings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <label className="block text-sm font-medium">
              Editor character limit
              <input
                className={input}
                type="number"
                name="limit"
                required
                min="1"
                max="262144"
                defaultValue={index.contentLimit}
              />
            </label>
            <label className="block text-sm font-medium">
              Local embedding model (used only when Embedding has no assignment)
              <input
                className={input}
                name="embedding"
                maxLength={150}
                placeholder="e.g. nomic-embed-text"
                defaultValue={index.embeddingModel ?? ""}
              />
            </label>
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                name="approve"
                className="mt-1"
                defaultChecked={!!index.embeddingModel}
              />
              <span>Allow sending published text and search queries to Ollama at 127.0.0.1:11434</span>
            </label>
            <SubmitButton pendingLabel="Saving & rebuilding…">Save preferences &amp; rebuild</SubmitButton>
          </CardContent>
        </form>
      </Card>
    </div>
  );

  const insightsPanel = (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>AI calls (7d)</CardDescription>
            <CardTitle className="text-2xl">{metrics.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {errorCount} errors / fallbacks
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Avg latency</CardDescription>
            <CardTitle className="text-2xl">{avgLatency} ms</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Across all AI stages
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Chat cache hit rate</CardDescription>
            <CardTitle className="text-2xl">{cacheRate}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {cacheHits} / {chatMetrics.length} Ask AI calls
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tokens used (7d)</CardDescription>
            <CardTitle className="text-2xl">{totalTokens.toLocaleString()}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Input + output tokens
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FilePlus2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Knowledge gaps ({openGaps.length})
            </CardTitle>
            <CardDescription>
              Questions from Ask AI with missing documentation or negative feedback. Create a draft directly from any gap.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {openGaps.length === 0 ? (
              <p className="rounded-lg border border-dashed p-5 text-center text-sm text-muted-foreground">
                No unanswered questions recorded yet.
              </p>
            ) : (
              <ul className="divide-y rounded-lg border">
                {openGaps.map(gap => (
                  <li key={gap.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-sm">
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="font-medium break-words">{gap.query}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        <Badge variant="outline" className="text-[11px]">
                          {gap.reason.replaceAll("_", " ")}
                        </Badge>
                        {gap.pageSlug && <span>from {gap.pageSlug}</span>}
                        <span>{gap.createdAt.toLocaleDateString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/editor/create?topic=${encodeURIComponent(gap.query)}`}>
                          Create doc
                        </Link>
                      </Button>
                      <ConfirmResolveButton
                        id={gap.id}
                        query={gap.query}
                        action={resolveGapAction}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                Stage breakdown (7d)
              </CardTitle>
            </CardHeader>
            <CardContent>
              {byStage.size === 0 ? (
                <p className="text-sm text-muted-foreground">No AI activity yet.</p>
              ) : (
                <ul className="divide-y text-sm">
                  {Array.from(byStage.entries()).map(([stage, stats]) => (
                    <li key={stage} className="flex items-center justify-between py-2">
                      <span className="font-medium capitalize">{stage}</span>
                      <span className="text-xs text-muted-foreground">
                        {stats.count} calls · {Math.round(stats.totalMs / stats.count)} ms
                        {stats.errors > 0 && ` · ${stats.errors} err`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="space-y-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">Ask AI feedback</CardTitle>
                <div className="flex items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
                    <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" /> {upCount}
                  </span>
                  <span className="inline-flex items-center gap-1 text-destructive">
                    <ThumbsDown className="h-3.5 w-3.5" aria-hidden="true" /> {downCount}
                  </span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
                  <a href="/api/ai/insights/export?format=golden" download>
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Golden dataset
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
                  <a href="/api/ai/insights/export?format=csv" download>
                    <Download className="h-3 w-3" aria-hidden="true" />
                    CSV
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline" className="h-7 gap-1 px-2 text-xs">
                  <a href="/api/ai/insights/export?format=json" download>
                    <Download className="h-3 w-3" aria-hidden="true" />
                    JSON
                  </a>
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {recentFeedback.length === 0 ? (
                <p className="text-sm text-muted-foreground">No feedback submitted yet.</p>
              ) : (
                <ul className="divide-y text-xs">
                  {recentFeedback.slice(0, 6).map(item => (
                    <li key={item.id} className="space-y-1 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{item.query}</span>
                        <Badge variant={item.rating === "up" ? "outline" : "destructive"}>
                          {item.rating}
                        </Badge>
                      </div>
                      <p className="line-clamp-2 text-muted-foreground">{item.answerPreview}</p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );

  return (
    <main className="ds-page-shell max-w-5xl space-y-6 py-8">
      <AiStatusToast />
      <div className="space-y-3">
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard">
            <ArrowLeft aria-hidden="true" />
            Dashboard
          </Link>
        </Button>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">AI Configuration</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Add provider connections once, assign them to AI features, and track usage &amp; knowledge gaps.
          </p>
        </div>
      </div>

      {(status === "saved" || status === "rebuilt") && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900 dark:border-green-900 dark:bg-green-950/60 dark:text-green-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{status === "rebuilt" ? "Settings saved and documentation index rebuilt." : "Settings saved."}</span>
        </div>
      )}
      {status === "fallback" && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Embedding provider failed — index fell back to text-only. Check your Embedding model ID, dimensions, or API key.
          </span>
        </div>
      )}
      {status === "failed" && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Could not save. Check the URL, credentials, model, or unassign the connection first.</span>
        </div>
      )}
      {status === "pending" && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Embedding settings saved. Retry rebuilding the index in the Index &amp; Limits tab.</span>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Connections</CardDescription>
            <CardTitle className="text-2xl">{connections.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Saved provider credentials
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Assigned features</CardDescription>
            <CardTitle className="text-2xl">{assignments.length} / 4</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Ask AI, Embedding, Editor, Rerank
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Search index</CardDescription>
            <CardTitle className="text-lg">{indexLabel}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {index.updated ? `Updated ${index.updated.toLocaleDateString()}` : "Not built yet"}
          </CardContent>
        </Card>
      </div>

      <AiConfigTabs
        initialTab={initialTab}
        counts={{
          assignedFeatures: assignments.length,
          connections: connections.length,
          openGaps: openGaps.length,
        }}
        featuresPanel={featuresPanel}
        connectionsPanel={connectionsPanel}
        indexPanel={indexPanel}
        insightsPanel={insightsPanel}
      />
    </main>
  );
}
