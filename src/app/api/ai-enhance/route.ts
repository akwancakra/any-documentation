import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import {
  handleAiEnhanceGet,
  handleAiEnhancePost,
} from "@/lib/ai-enhance/handler";
import { createPrismaAiEnhanceRateLimiter } from "@/lib/ai-enhance/rate-limit";
import { isAdmin } from "@/lib/auth-utils";
import { streamText } from "ai";
import { getActiveCapabilityConfig } from "@/lib/ai/provider-store";
import { createChatLanguageModel } from "@/lib/ai/registry";
import { gatherContext } from "@/lib/ai-enhance/editor-context";
import { searchKnowledge } from "@/lib/ai/knowledge";
import { readDynamicPage } from "@/lib/dynamic-source";
import { projectPage } from "@/lib/ai/mdx/public";
import type { ProviderId } from "@/lib/ai-enhance/types";
import type { Emit } from "@/lib/ai/stream";

async function editorRuntime() {
  const config = await getActiveCapabilityConfig("EDITOR");
  if (!config) {
    return {
      order: [] as ProviderId[],
      availability: { openai: false, gemini: false, ollama: false },
      async generate(): Promise<{ provider: ProviderId; model: string; text: string; complete: boolean }> {
        throw new Error("Editor AI provider is not configured.");
      },
    };
  }
  const id: ProviderId = config.kind === "GOOGLE" ? "gemini" : config.kind === "OLLAMA" ? "ollama" : "openai";
  return {
    order: [id],
    availability: {openai:id==="openai", gemini:id==="gemini", ollama:id==="ollama"},
    async generate(provider:ProviderId, prompt:string, signal:AbortSignal, emit?:Emit) {
      const result = streamText({
        model:createChatLanguageModel(config), prompt, abortSignal:signal, maxRetries:0,
        temperature:config.temperature ?? 0.1, maxOutputTokens:config.maxTokens ?? 8192,
        onError: () => {},
      });
      let text = "";
      for await (const delta of result.textStream) {
        text += delta;
        emit?.(delta);
      }
      return {provider, model:config.modelId, text, complete:(await result.finishReason) === "stop"};
    },
  };
}

const rateLimiter = createPrismaAiEnhanceRateLimiter(prisma);

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session)) return Response.json({error:"Unauthorized"}, {status:session ? 403 : 401});
  const configuration = await editorRuntime();
  return handleAiEnhanceGet({
    getSession: async () => session,
    getAvailability: () => configuration.availability,
    getOrder: () => configuration.order,
    limiter: rateLimiter,
    generate: configuration.generate,
  });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!isAdmin(session)) return Response.json({error:"Unauthorized"}, {status:session ? 403 : 401});
  const configuration = await editorRuntime();
  return handleAiEnhancePost(request, {
    getSession: async () => session,
    getAvailability: () => configuration.availability,
    getOrder: () => configuration.order,
    limiter: rateLimiter,
    generate: configuration.generate,
    context: (options, source) => gatherContext(options, source, async url => {
      const page = await readDynamicPage(url.slice(6).split("/").filter(Boolean));
      return page && page.url === url ? projectPage(page) : [];
    }, async query => (await searchKnowledge(query, "hybrid", 8)).passages),
    maxContentLength: (await prisma.aiIndexState.findUniqueOrThrow({where:{id:1}})).contentLimit,
  });
}
