import { createHash } from "node:crypto";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { readBoundedJson } from "@/lib/ai-enhance/handler";
import { createPrismaAiEnhanceRateLimiter } from "@/lib/ai-enhance/rate-limit";

const limiter = createPrismaAiEnhanceRateLimiter(prisma);

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return new Response(null, { status: 415 });
  }
  const parsed = await readBoundedJson(request, 8192);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") {
    return new Response(null, { status: 400 });
  }
  const { query, answerPreview, pageSlug, rating, threadId, messageId } = parsed.value as Record<
    string,
    unknown
  >;
  if (
    typeof query !== "string" ||
    !query.trim() ||
    typeof answerPreview !== "string" ||
    (rating !== "up" && rating !== "down")
  ) {
    return new Response(null, { status: 400 });
  }

  const session = await getServerSession(authOptions);
  const ip = request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0] || "anonymous";
  const identity = session?.user.id || `guest:${createHash("sha256").update(ip.trim()).digest("hex")}`;
  if (!(await limiter.consumeAdminRequest(`feedback:${identity}`))) {
    return new Response(null, { status: 429 });
  }

  const cleanQuery = query.trim().slice(0, 300);
  const cleanPage =
    typeof pageSlug === "string" && /^\/docs(?:\/|$)/.test(pageSlug) ? pageSlug.slice(0, 200) : null;

  await prisma.aiFeedback.create({
    data: {
      query: cleanQuery,
      answerPreview: answerPreview.trim().slice(0, 500),
      pageSlug: cleanPage,
      rating,
      threadId: typeof threadId === "string" ? threadId.slice(0, 64) : null,
      messageId: typeof messageId === "string" ? messageId.slice(0, 64) : null,
    },
  });

  if (rating === "down") {
    await prisma.aiKnowledgeGap
      .create({
        data: { query: cleanQuery, pageSlug: cleanPage, reason: "negative_feedback" },
      })
      .catch(() => {});
  }

  return Response.json({ ok: true }, { status: 201 });
}
