import { createHash } from "node:crypto";
import { streamText } from "ai";
import { aiMetric } from "@/lib/ai/metrics";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { readBoundedJson } from "@/lib/ai-enhance/handler";
import { createPrismaAiEnhanceRateLimiter } from "@/lib/ai-enhance/rate-limit";
import { getActiveCapabilityConfig } from "@/lib/ai/provider-store";
import { createChatLanguageModel } from "@/lib/ai/registry";
import { searchKnowledge, type AccessRole } from "@/lib/ai/retrieval";
import { answerChat, parseChat, rewriteFollowUpQuery } from "@/lib/ai/chat";
import { cacheLifetime, cachedAnswer, findSemanticCacheMatch, responseKey } from "@/lib/ai/response-cache";

export const maxDuration = 60;
const limiter = createPrismaAiEnhanceRateLimiter(prisma);

async function resolveSessionUserId(session: { user?: { id?: string; email?: string | null } } | null) {
  if (!session?.user) return null;
  if (session.user.id) {
    const byId = await prisma.user.findUnique({ where: { id: session.user.id }, select: { id: true } });
    if (byId) return byId.id;
  }
  if (session.user.email) {
    const byEmail = await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } });
    if (byEmail) return byEmail.id;
  }
  return null;
}

async function persistChatTurn(params: {
  userId: string | null;
  threadId?: string;
  page: string;
  question: string;
  answer: string;
  citations: { refId: string; title: string; section: string; url: string }[];
  usage?: { inputTokens?: number; outputTokens?: number };
}) {
  if (!params.userId || !params.answer.trim()) return;
  try {
    const existing = params.threadId
      ? await prisma.aiChatThread.findFirst({
          where: { id: params.threadId, userId: params.userId },
          select: { id: true },
        })
      : null;
    const thread = existing
      ? await prisma.aiChatThread.update({
          where: { id: existing.id },
          data: { updatedAt: new Date() },
          select: { id: true },
        })
      : await prisma.aiChatThread.create({
          data: {
            userId: params.userId,
            pageSlug: params.page || null,
            title: params.question.slice(0, 120),
          },
          select: { id: true },
        });
    await prisma.aiChatMessage.createMany({
      data: [
        { threadId: thread.id, role: "user", content: params.question },
        {
          threadId: thread.id,
          role: "assistant",
          content: params.answer,
          citations: params.citations,
          inputTokens: params.usage?.inputTokens ?? null,
          outputTokens: params.usage?.outputTokens ?? null,
        },
      ],
    });
  } catch (error) {
    console.warn("Chat thread persistence failed:", error instanceof Error ? error.message : "unknown");
  }
}

export async function POST(request: Request) {
  const start = Date.now();
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    return new Response(null, { status: 415 });
  const body = await readBoundedJson(request, 65536);
  const chat = body.ok && parseChat(body.value);
  if (!chat) return new Response(null, { status: 400 });
  try {
    const session = await getServerSession(authOptions);
    const dbUserId = await resolveSessionUserId(session);
    const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "anonymous";
    const identity = dbUserId || session?.user.id || `guest:${createHash("sha256").update(ip.trim()).digest("hex")}`;
    if (!(await limiter.consumeAdminRequest(`chat:${identity}`))) return new Response(null, { status: 429 });
    const config = await getActiveCapabilityConfig("CHAT");
    if (!config) return new Response(null, { status: 503 });

    const accessRole: AccessRole = isAdmin(session)
      ? "ADMIN"
      : session?.user.id
        ? "AUTHENTICATED"
        : "PUBLIC";

    const rawQuestion = chat.messages.at(-1)!.content;
    const searchQuery = rewriteFollowUpQuery(chat.messages);
    const scopeTag = chat.scope === "page" ? chat.page : null;
    const searchOptions = {
      role: accessRole,
      useRerank: true,
      pageBoost: chat.scope === "all" ? chat.page || null : null,
    };

    let retrieval = await searchKnowledge(searchQuery, "hybrid", 5, scopeTag, searchOptions);
    // The simple FTS dictionary requires every word, including question words.
    const keywords = searchQuery
      .replace(/\b(bagaimana|cara|apa|itu|yang|untuk|saya|di|how|do|i|the|to|is|what|a)\b/gi, " ")
      .trim();
    if (!retrieval.passages.length && keywords && keywords !== searchQuery)
      retrieval = await searchKnowledge(keywords, "keyword", 5, scopeTag, searchOptions);

    const { passages } = retrieval;
    if (!passages.length) {
      void prisma.aiKnowledgeGap
        .create({ data: { query: rawQuestion.slice(0, 300), pageSlug: chat.page || null, reason: "no_passages" } })
        .catch(() => {});
    }

    const generationId = "generationId" in retrieval ? retrieval.generationId : null;
    const queryVector = "queryVector" in retrieval ? retrieval.queryVector : undefined;
    const scopeKey = `${accessRole.toLowerCase()}:${chat.scope}:${chat.scope === "page" ? chat.page : "all"}`;
    const cacheKey =
      generationId &&
      passages.length &&
      chat.messages.length === 1 &&
      responseKey({
        scope: session?.user.id ? `${scopeKey}:${identity}` : scopeKey,
        generation: generationId,
        chat: { messages: chat.messages, page: chat.page, scope: chat.scope },
        sources: passages,
        config: [config.providerId, config.modelId, config.temperature, config.maxTokens, config.updatedAt],
      });

    if (cacheKey) {
      const exactAnswer = cachedAnswer(
        await prisma.aiResponseCache
          .findUnique({ where: { cacheKey }, select: { answer: true, expiresAt: true } })
          .catch(() => null),
      );
      if (exactAnswer) {
        aiMetric("chat", start, "cache-hit", { inputTokens: 0, outputTokens: 0 });
        return answerChat(chat, passages, async (_, emit, citations) => {
          emit(exactAnswer);
          await persistChatTurn({
            userId: dbUserId,
            threadId: chat.threadId,
            page: chat.page,
            question: rawQuestion,
            answer: exactAnswer,
            citations,
            usage: { inputTokens: 0, outputTokens: 0 },
          });
        });
      }

      if (queryVector?.length && generationId) {
        const candidates = await prisma.aiResponseCache
          .findMany({
            where: { generationId, scope: scopeKey, expiresAt: { gt: new Date() } },
            select: { answer: true, expiresAt: true, embedding: true },
            orderBy: { createdAt: "desc" },
            take: 60,
          })
          .catch(() => []);
        const semanticMatch = findSemanticCacheMatch(queryVector, candidates, 0.94);
        if (semanticMatch) {
          aiMetric("chat", start, "semantic-cache-hit", { inputTokens: 0, outputTokens: 0 });
          return answerChat(chat, passages, async (_, emit, citations) => {
            emit(semanticMatch.answer);
            await persistChatTurn({
              userId: dbUserId,
              threadId: chat.threadId,
              page: chat.page,
              question: rawQuestion,
              answer: semanticMatch.answer,
              citations,
              usage: { inputTokens: 0, outputTokens: 0 },
            });
          });
        }
      }
    }

    if (passages.length && !(await limiter.consumeProviderAttempt("docs-chat")))
      return new Response(null, { status: 429 });

    return answerChat(chat, passages, async (system, emit, citations) => {
      let usageTokens: { inputTokens?: number; outputTokens?: number } | undefined;
      const result = streamText({
        model: createChatLanguageModel(config),
        system,
        messages: chat.messages,
        temperature: config.temperature ?? 0.1,
        maxOutputTokens: Math.min(config.maxTokens ?? 1024, 2048),
        abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(55000)]),
        maxRetries: 0,
        onError: () => aiMetric("chat", start, "error"),
        onAbort: () => aiMetric("chat", start, "aborted"),
        onFinish: ({ totalUsage, finishReason }) => {
          usageTokens = totalUsage;
          aiMetric("chat", start, finishReason, totalUsage);
        },
      });
      let answer = "";
      for await (const delta of result.textStream) {
        answer += delta;
        emit(delta);
      }
      if (!answer.trim() || (await result.finishReason) !== "stop") throw Error("Incomplete response");

      if (/informasi (yang relevan )?tidak (tersedia|ditemukan)/i.test(answer)) {
        void prisma.aiKnowledgeGap
          .create({ data: { query: rawQuestion.slice(0, 300), pageSlug: chat.page || null, reason: "unanswered" } })
          .catch(() => {});
      }

      if (generationId && cacheKey && !request.signal.aborted && answer.length <= 32000) {
        const data = {
          answer,
          citations,
          generationId,
          scope: scopeKey,
          embedding: queryVector ?? [],
          expiresAt: new Date(Date.now() + cacheLifetime),
        };
        await prisma.aiResponseCache
          .upsert({ where: { cacheKey }, create: { cacheKey, ...data }, update: data })
          .catch(() => console.warn("Chat cache unavailable"));
      }

      // Persist thread history for logged-in users (best-effort, non-blocking for stream).
      if (!request.signal.aborted) {
        await persistChatTurn({
          userId: dbUserId,
          threadId: chat.threadId,
          page: chat.page,
          question: rawQuestion,
          answer,
          citations,
          usage: usageTokens,
        });
      }
    });
  } catch {
    aiMetric("chat", start, "error");
    return new Response(null, { status: 502 });
  }
}
