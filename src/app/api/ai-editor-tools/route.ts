import { generateText } from "ai";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { readBoundedJson } from "@/lib/ai-enhance/handler";
import { createPrismaAiEnhanceRateLimiter } from "@/lib/ai-enhance/rate-limit";
import { getActiveCapabilityConfig } from "@/lib/ai/provider-store";
import { createChatLanguageModel } from "@/lib/ai/registry";
import { aiMetric } from "@/lib/ai/metrics";
import { searchKnowledge } from "@/lib/ai/retrieval";
import {
  applyFrontmatterSuggestion,
  buildFrontmatterPrompt,
  buildInlinePrompt,
  buildTranslatePrompt,
  extractDriftTerms,
  parseFrontmatterSuggestion,
  type InlinePreset,
} from "@/lib/ai/editor-tools";

export const maxDuration = 60;
const limiter = createPrismaAiEnhanceRateLimiter(prisma);

export async function POST(request: Request) {
  const start = Date.now();
  const session = await getServerSession(authOptions);
  if (!session?.user.id || !isAdmin(session)) {
    return Response.json({ error: "Unauthorized" }, { status: session ? 403 : 401 });
  }
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    return Response.json({ error: "Unsupported media type" }, { status: 415 });
  }
  const parsed = await readBoundedJson(request, 262144);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object") {
    return Response.json({ error: "Invalid request payload" }, { status: 400 });
  }
  const body = parsed.value as Record<string, unknown>;
  const action = body.action;

  if (action === "drift") {
    const content = typeof body.content === "string" ? body.content : "";
    const currentPath = typeof body.currentPath === "string" ? body.currentPath : "";
    const terms = extractDriftTerms(content);
    const matches: { url: string; title: string; heading: string; excerpt: string; term: string }[] = [];
    const seenUrls = new Set<string>();
    for (const term of terms) {
      const res = await searchKnowledge(term, "keyword", 5, null, { role: "ADMIN", useRerank: false }).catch(() => ({
        passages: [],
      }));
      for (const p of res.passages) {
        if ((currentPath && p.url === currentPath) || seenUrls.has(`${p.url}:${term}`)) continue;
        seenUrls.add(`${p.url}:${term}`);
        matches.push({
          url: p.url,
          title: p.title,
          heading: p.heading,
          excerpt: p.body.slice(0, 180),
          term,
        });
      }
    }
    aiMetric("editor", start, "drift-ok");
    return Response.json({ terms, matches: matches.slice(0, 12) });
  }

  if (!(await limiter.consumeAdminRequest(`editor-tools:${session.user.id}`))) {
    return Response.json({ error: "Rate limit exceeded" }, { status: 429 });
  }

  const config = await getActiveCapabilityConfig("EDITOR");
  if (!config) {
    return Response.json({ error: "Editor AI provider is not configured." }, { status: 503 });
  }

  try {
    if (action === "frontmatter") {
      const content = typeof body.content === "string" ? body.content : "";
      if (!content.trim()) return Response.json({ error: "Document is empty" }, { status: 400 });
      const { text, usage } = await generateText({
        model: createChatLanguageModel(config),
        prompt: buildFrontmatterPrompt(content),
        temperature: 0.1,
        maxOutputTokens: 300,
        abortSignal: AbortSignal.timeout(30000),
      });
      const suggestion = parseFrontmatterSuggestion(text);
      if (!suggestion) {
        aiMetric("editor", start, "frontmatter-invalid", usage);
        return Response.json({ error: "Could not parse frontmatter suggestion." }, { status: 502 });
      }
      aiMetric("editor", start, "frontmatter-ok", usage);
      return Response.json({
        ...suggestion,
        updatedContent: applyFrontmatterSuggestion(content, suggestion),
      });
    }

    if (action === "translate") {
      const content = typeof body.content === "string" ? body.content : "";
      const targetLang = body.targetLang === "en" ? "en" : "id";
      if (!content.trim()) return Response.json({ error: "Document is empty" }, { status: 400 });
      const { text, usage } = await generateText({
        model: createChatLanguageModel(config),
        prompt: buildTranslatePrompt(content, targetLang),
        temperature: 0.1,
        maxOutputTokens: Math.min(config.maxTokens ?? 4096, 8192),
        abortSignal: AbortSignal.timeout(55000),
      });
      const cleaned = text.trim();
      if (!cleaned) return Response.json({ error: "Empty translation" }, { status: 502 });
      const { checkMdx } = await import("@/lib/ai/mdx/index");
      let mdxPreserved = true;
      try {
        checkMdx(content, cleaned);
      } catch {
        mdxPreserved = false;
      }
      aiMetric("editor", start, mdxPreserved ? "translate-ok" : "translate-mdx-warn", usage);
      return Response.json({ content: cleaned, mdxPreserved });
    }

    if (action === "inline") {
      const preset = body.preset as InlinePreset;
      const validPresets: InlinePreset[] = ["summarize", "to-table", "code-example", "mermaid", "clarify"];
      const selection = typeof body.selection === "string" ? body.selection.trim() : "";
      const instruction = typeof body.instruction === "string" ? body.instruction : undefined;
      if (!validPresets.includes(preset) || !selection) {
        return Response.json({ error: "Invalid preset or empty input" }, { status: 400 });
      }
      const { text, usage } = await generateText({
        model: createChatLanguageModel(config),
        prompt: buildInlinePrompt(preset, selection, instruction),
        temperature: 0.2,
        maxOutputTokens: 1500,
        abortSignal: AbortSignal.timeout(40000),
      });
      aiMetric("editor", start, "inline-ok", usage);
      return Response.json({ snippet: text.trim() });
    }

    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch {
    aiMetric("editor", start, "error");
    return Response.json({ error: "AI tool request failed. Check provider configuration." }, { status: 502 });
  }
}
