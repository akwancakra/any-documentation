import { getServerSession } from "next-auth";
import { revalidatePath, revalidateTag } from "next/cache";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { prisma } from "@/lib/prisma";
import { validCron } from "@/lib/ai/index-sync";
import { reconcileIndex } from "@/lib/ai/indexer";
import { readBoundedJson } from "@/lib/ai-enhance/handler";

export const maxDuration = 300;

async function authorized(request:Request) {
  if (validCron(request.headers.get("authorization"), process.env.AI_RECONCILE_CRON_SECRET)) return true;
  if (request.method === "POST" && request.headers.get("origin") !== new URL(request.url).origin) return false;
  return isAdmin(await getServerSession(authOptions));
}

async function status() {
  const [state,generations] = await Promise.all([
    prisma.aiIndexState.findUniqueOrThrow({where:{id:1},select:{requested:true,completed:true,updated:true,mode:true}}),
    prisma.aiIndexGeneration.findMany({orderBy:{createdAt:"desc"},take:10,select:{
      id:true,status:true,modelId:true,dimensions:true,totalDocs:true,processedDocs:true,createdAt:true,activatedAt:true,
    }}),
  ]);
  return {state,generations};
}

export async function GET(request:Request) {
  if (!await authorized(request)) return new Response(null,{status:403});
  return Response.json(await status(),{headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(request:Request) {
  if (!await authorized(request)) return new Response(null,{status:403});
  const parsed = request.body ? await readBoundedJson(request,2048) : {ok:true as const,value:{}};
  if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value))
    return new Response(null,{status:400});
  const {mode="incremental",purgeCache=true} = parsed.value as Record<string,unknown>;
  if ((mode !== "incremental" && mode !== "blue-green") || typeof purgeCache !== "boolean")
    return new Response(null,{status:400});
  try {
    const before = await status();
    await reconcileIndex(mode);
    const after = await status();
    const changed = before.state.completed !== after.state.completed;
    if (changed) {
      revalidatePath("/docs","layout");
      revalidateTag("docs-content");
    }
    const purged = purgeCache ? await prisma.aiResponseCache.deleteMany({
      where:{OR:[{expiresAt:{lte:new Date()}},{generation:{status:"ARCHIVED"}}]},
    }) : {count:0};
    return Response.json({...after,changed,purgedCacheEntries:purged.count});
  } catch {
    return Response.json({error:"Reconciliation failed. Check index status and retry."},{status:503});
  }
}
