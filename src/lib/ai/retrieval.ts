import { Prisma, type DocumentVisibility } from "@prisma/client";
import { prisma } from "../prisma";
import { readDynamicPage } from "../dynamic-source";
import { matches, vectorsFor } from "./embedding";
import { getActiveCapabilityConfig } from "./provider-store";
import { searchLocalKnowledge } from "./local-index";
import { candidateLimit, rerank } from "./rerank";
import { aiMetric } from "./metrics";

export { matches };
export type SearchMode = "keyword" | "semantic" | "hybrid";
export type AccessRole = "PUBLIC" | "AUTHENTICATED" | "ADMIN";

export interface SearchOptions {
  useRerank?: boolean;
  role?: AccessRole;
  pageBoost?: string | null;
}

export function allowedVisibilities(role: AccessRole = "PUBLIC"): DocumentVisibility[] {
  if (role === "ADMIN") return ["PUBLIC", "AUTHENTICATED", "ADMIN_ONLY"];
  if (role === "AUTHENTICATED") return ["PUBLIC", "AUTHENTICATED"];
  return ["PUBLIC"];
}

export function fuse(...lists:string[][]) {
  const scores = new Map<string,number>();
  for (const list of lists) list.forEach((id,i)=>{
    scores.set(id,(scores.get(id) ?? 0)+1/(61+i));
  });
  return [...scores.keys()].sort((a,b)=>scores.get(b)!-scores.get(a)!);
}

const CONVERSATIONAL_STOPWORDS = new Set([
  // Indonesian conversational filler & question words
  "apa", "apakah", "atau", "bagaimana", "bisa", "buat", "cari", "cariin", "carikan",
  "coba", "dan", "dari", "dengan", "di", "dokumen", "dokumentasi", "dong", "gimana",
  "gue", "gw", "halaman", "ini", "itu", "jelaskan", "kalau", "ke", "kok", "lagi",
  "mana", "mengenai", "nya", "pada", "relevan", "sama", "saya", "sih", "tentang",
  "tolong", "tuh", "untuk", "ya", "yang",
  // English conversational filler & question words
  "about", "all", "and", "any", "are", "can", "doc", "docs", "document", "documentation",
  "does", "find", "for", "from", "help", "how", "info", "information", "into", "is",
  "me", "page", "please", "relevant", "show", "tell", "that", "the", "this", "what",
  "where", "which", "with", "you",
]);

export function buildRelaxedTsQuery(text: string): string | null {
  const tokens = Array.from(
    new Set(
      (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(
        token => token.length >= 2 && !CONVERSATIONAL_STOPWORDS.has(token),
      ),
    ),
  ).slice(0, 12);
  if (!tokens.length) return null;
  return tokens.join(" | ");
}

async function lexical(id:string,text:string,visibilities:DocumentVisibility[],tag?:string|null) {
  const document = Prisma.sql`to_tsvector('simple',"docTitle" || ' ' || coalesce("headingTitle",'') || ' ' || "content")`;
  const query = Prisma.sql`plainto_tsquery('simple',${text})`;
  const visList = Prisma.join(visibilities.map(v => Prisma.sql`${v}::"DocumentVisibility"`));
  const strict = await prisma.$queryRaw<{id:string}[]>`
    SELECT id FROM "AiIndexedPassage"
    WHERE "generationId"=${id} AND visibility IN (${visList})
      ${tag ? Prisma.sql`AND "docPath"=${tag}` : Prisma.empty}
      AND ${document} @@ ${query}
    ORDER BY ts_rank(${document},${query}) DESC,id LIMIT 80`;
  if (strict.length) return strict;

  // Natural conversational queries (e.g. "carikan dokumen mengenai alur kerja editor")
  // fail strict AND matching when filler words do not appear in the docs.
  const relaxed = buildRelaxedTsQuery(text);
  if (!relaxed) return [];
  const orQuery = Prisma.sql`to_tsquery('simple',${relaxed})`;
  return prisma.$queryRaw<{id:string}[]>`
    SELECT id FROM "AiIndexedPassage"
    WHERE "generationId"=${id} AND visibility IN (${visList})
      ${tag ? Prisma.sql`AND "docPath"=${tag}` : Prisma.empty}
      AND ${document} @@ ${orQuery}
    ORDER BY ts_rank(${document},${orQuery}) DESC,id LIMIT 80`;
}

async function semantic(id:string,vector:number[],visibilities:DocumentVisibility[],tag?:string|null) {
  // Exact cosine over Phase 1 arrays also works on installations without pgvector.
  const visList = Prisma.join(visibilities.map(v => Prisma.sql`${v}::"DocumentVisibility"`));
  return prisma.$queryRaw<{id:string}[]>`
    SELECT p.id, score FROM "AiIndexedPassage" p
    JOIN "AiPassageEmbedding" e ON e."passageId"=p.id AND e."generationId"=p."generationId"
    CROSS JOIN LATERAL (
      SELECT sum(x*y)/nullif(sqrt(sum(x*x)*sum(y*y)),0) AS score
      FROM unnest(e.embedding,${vector}::float8[]) AS pair(x,y)
    ) distance
    WHERE p."generationId"=${id} AND p.visibility IN (${visList}) AND e.dimensions=${vector.length}
      ${tag ? Prisma.sql`AND p."docPath"=${tag}` : Prisma.empty}
      AND score > 0.3 ORDER BY score DESC,p.id LIMIT 80`;
}

export async function searchKnowledge(
  query:string,
  mode:SearchMode="hybrid",
  limit=5,
  tag?:string|null,
  optionsOrRerank:boolean | SearchOptions=true,
) {
  const options: SearchOptions = typeof optionsOrRerank === "boolean"
    ? { useRerank: optionsOrRerank }
    : optionsOrRerank;
  const start = Date.now();
  try {
    const result = await retrieve(query,mode,limit,tag,options);
    aiMetric("retrieval",start,result.mode);
    return result;
  } catch (error) {
    aiMetric("retrieval",start,"error");
    throw error;
  }
}

async function retrieve(query:string,mode:SearchMode,limit:number,tag?:string|null,options:SearchOptions={}) {
  const { useRerank = true, role = "PUBLIC", pageBoost = null } = options;
  const visibilities = allowedVisibilities(role);
  const text = query.trim().slice(0,200);
  const state = await prisma.aiIndexState.findUniqueOrThrow({where:{id:1}});
  if (!text) return {mode:"keyword",passages:[]};
  const active = await prisma.aiIndexGeneration.findFirst({where:{status:"ACTIVE"}});
  // Keep serving the previous generation during a rebuild; check each revision below.
  if (!active && state.completed!==state.requested) return {mode:"pending",passages:[]};
  if (!active) return state.embeddingModel ? searchLocalKnowledge(text,mode==="keyword") :
    {mode:"keyword",passages:[]};
  let vectors:{id:string}[] = [];
  let queryVector: number[] | undefined;
  if (mode!=="keyword" && active.providerId) {
    try {
      const config = await getActiveCapabilityConfig("EMBEDDING");
      if (config && matches(active,config)) {
        const [vector] = await vectorsFor(config,[text],true);
        queryVector = vector;
        vectors = await semantic(active.id,vector,visibilities,tag);
      }
    } catch { /* Keyword retrieval remains available. */ }
  }
  const words = mode==="semantic" && vectors.length ? [] : await lexical(active.id,text,visibilities,tag);
  const ids = fuse(words.map(r=>r.id),vectors.map(r=>r.id));
  const ranker = useRerank && mode!=="keyword" && ids.length>1
    ? await getActiveCapabilityConfig("RERANK").catch(()=>{
      aiMetric("rerank",Date.now(),"config-error");
      return null;
    }) : null;
  const rows = await prisma.aiIndexedPassage.findMany({
    where:{generationId:active.id,id:{in:ids},visibility:{in:visibilities}},
  });
  const {revision} = await import("./mdx/public");
  const hashes = new Map<string,string|null>();
  const allowRestricted = role !== "PUBLIC";
  const passages = [];
  for (const id of ids) {
    const row = rows.find(r=>r.id===id);
    if (!row) continue;
    if (!hashes.has(row.docPath)) {
      const page = await readDynamicPage(row.docSlug.split("/").filter(Boolean));
      hashes.set(row.docPath,revision(page, allowRestricted));
    }
    if (hashes.get(row.docPath)!==row.contentHash) continue;
    passages.push({url:row.docPath,title:row.docTitle,hash:row.contentHash,ordinal:row.chunkIndex,
      body:row.content,anchor:row.headingAnchor ?? "",heading:row.headingTitle ?? "",breadcrumb:row.headingBreadcrumb});
    if (passages.length>=(ranker ? Math.max(candidateLimit,limit) : limit)) break;
  }
  // Gently prioritize passages from the currently viewed documentation page when in global scope.
  if (pageBoost && !tag && passages.length > 1) {
    passages.sort((a, b) => Number(b.url === pageBoost) - Number(a.url === pageBoost));
  }
  const ranked = ranker ? await rerank(ranker,text,passages) : passages;
  return {
    mode:vectors.length ? mode : "keyword",
    passages:ranked.slice(0,limit),
    generationId:active.id,
    queryVector,
  };
}
