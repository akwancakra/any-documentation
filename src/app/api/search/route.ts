import { getAllMDXFiles, pickSearchExcerpt, searchMDXFiles } from "@/lib/mdx-utils";
import { searchKnowledge, type SearchMode } from "@/lib/ai/retrieval";

const buckets = new Map<string,number>();
let minute = 0;
function allowSearch(req:Request) {
  const now = Math.floor(Date.now()/60000);
  if (minute !== now) {
    minute = now;
    buckets.clear();
  }
  const key = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "anonymous";
  const count = buckets.get(key) ?? 0;
  if (count >= 40 || (!count && buckets.size >= 5000)) return false;
  buckets.set(key,count+1);
  return true;
}

export async function GET(req:Request) {
  const params = new URL(req.url).searchParams;
  const query = (params.get("query") ?? params.get("q") ?? "").trim().slice(0,200);
  const tag = params.get("tag");
  const requested = params.get("mode");
  const mode:SearchMode = requested==="keyword" || requested==="semantic" ? requested : "hybrid";
  const limit = Number(params.get("limit") ?? params.get("topK"));
  const cap = Number.isInteger(limit) && limit>0 ? Math.min(limit,20) : undefined;
  const headers = new Headers({"Cache-Control":"private, no-store"});
  if (query && !allowSearch(req)) {
    headers.set("Retry-After","60");
    return Response.json({error:"Too many searches"},{status:429,headers});
  }
  try {
    const {isPublicDocument,revision} = await import("@/lib/ai/mdx/public");
    const files = (await getAllMDXFiles()).filter(f=>isPublicDocument(f.data) && (!tag || f.url===tag));
    const pages = new Map(files.map(f=>[f.url,f]));
    const ranked = new Map<string,string>();
    let used = "keyword";
    const useRerank = params.get("rerank") === "1";
    if (query.length>=2 && files.length) {
      try {
        const result = await searchKnowledge(query,mode,80,tag,useRerank);
        for (const row of result.passages) {
          const file = pages.get(row.url);
          if (!file || ranked.has(row.url)) continue;
          const hash = revision({url:file.url,data:{...file.data,frontmatter:file.data,content:file.content,toc:[]}});
          if (hash===row.hash) ranked.set(row.url,row.body);
        }
        if (ranked.size) used = result.mode;
      } catch { /* Search can run from storage before database setup. */ }
    }
    if (!ranked.size || mode!=="semantic" || used!=="semantic") {
      const matches = query ? await searchMDXFiles(query,files) : files;
      for (const file of matches) if (!ranked.has(file.url)) ranked.set(file.url,file.content);
    }
    headers.set("X-Search-Mode",used);
    const results = Array.from(ranked).slice(0,cap).map(([url,body])=>{
      const {title,description} = pages.get(url)!.data;
      return {id:url,type:"page",content:title,url,title,description:description?.trim() || undefined,
        excerpt:pickSearchExcerpt(query,description || "",body),tag:url};
    });
    return Response.json(results,{headers});
  } catch {
    return Response.json({error:"Failed to perform search"},{status:500,headers});
  }
}
