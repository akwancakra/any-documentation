import { Prisma } from "@prisma/client";
import { prisma } from "../prisma";
import { readDynamicPage } from "../dynamic-source";
import { sameIndex } from "./index-sync";
import type { projectPage } from "./mdx/public";

type Passage = ReturnType<typeof projectPage>[number];
const current = (url:string) => readDynamicPage(url.slice(6).split("/").filter(Boolean));

async function embeddingModel(model:string|null) {
  if (!model) return null;
  const [row] = await prisma.$queryRaw<{installed:boolean}[]>`
    SELECT EXISTS(SELECT FROM pg_extension WHERE extname='vector') AS installed`;
  return row.installed ? model : null;
}

async function embed(model:string,input:string[]) {
  const res = await fetch("http://127.0.0.1:11434/api/embed",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({model,input,truncate:false}),
  });
  if (!res.ok) throw Error("Embedding failed");
  const {embeddings} = await res.json();
  if (!Array.isArray(embeddings) || embeddings.length !== input.length ||
      embeddings.some(v => !Array.isArray(v) || !v.length || v.length > 16000 ||
        !v.every(Number.isFinite) || !v.some(Boolean))) throw Error("Invalid embeddings");
  return embeddings.map(v => JSON.stringify(v));
}

export async function queueIndex() {
  const state = await prisma.aiIndexState.update({where:{id:1},data:{requested:{increment:1}}});
  return state.requested;
}

export async function reconcileLocalIndex(state:{requested:number;completed:number;embeddingModel:string|null},
  rows:Passage[], mode?:"incremental"|"blue-green") {
  const {revision} = await import("./mdx/public");
  const idle = state.completed === state.requested;
  let model = await embeddingModel(state.embeddingModel);
  if (idle && mode === "incremental" && !await prisma.aiIndexGeneration.count({where:{status:"ACTIVE"}})) {
    const stored = await prisma.aiPassage.findMany({select:{url:true,hash:true,model:true}});
    if (stored.every(row=>row.model===model) && sameIndex(rows,stored)) return;
  }
  const vectors:string[] = [];
  if (model) {
    try {
      for (let i=0;i<rows.length;i+=16) {
        const batch = rows.slice(i,i+16);
        for (const row of batch) {
          if (revision(await current(row.url)) !== row.hash) throw Error("Stale page");
        }
        vectors.push(...await embed(model,batch.map(row => `${row.title}\n${row.body}`)));
      }
    } catch { model = null; }
  }
  await prisma.$transaction(async tx => {
    const claim = await tx.aiIndexState.updateMany({
      where:{id:1,requested:state.requested,completed:state.completed},
      data:{requested:state.requested+Number(idle),completed:state.requested+Number(idle),
        updated:new Date(),mode:!rows.length ? "empty" : model ? "hybrid" : "text"},
    });
    if (!claim.count) return;
    await tx.aiPassage.deleteMany();
    await tx.aiIndexGeneration.updateMany({where:{status:"ACTIVE"},data:{status:"ARCHIVED"}});
    await tx.aiPassage.createMany({data:rows.map(({url,hash,title,anchor,body,ordinal},i)=>({
      url,hash,title,anchor,body,ordinal,model,embedding:model ? vectors[i] : null
    }))});
  },{timeout:30000});
}

export async function searchLocalKnowledge(query:string,keywordOnly=false) {
  const {revision} = await import("./mdx/public");
  const text = query.trim().slice(0,500);
  const state = await prisma.aiIndexState.findUniqueOrThrow({where:{id:1}});
  if (!text || state.requested !== state.completed) return {mode:"pending",passages:[]};
  const rank = (vector:string|null,model:string|null) => {
    const similarity = vector ? Prisma.sql`CASE WHEN model=${model} THEN
      1-(embedding::vector <=> ${vector}::vector) ELSE 0 END` : Prisma.sql`0`;
    return prisma.$queryRaw<Passage[]>`
      WITH scores AS (
        SELECT url,ordinal,hash,title,anchor,body,
          ts_rank(to_tsvector('simple',title || ' ' || body),plainto_tsquery('simple',${text})) AS lexical,
          ${similarity} AS semantic
        FROM "AiPassage"
      ) SELECT url,ordinal,hash,title,anchor,body FROM scores
      WHERE lexical>0 OR semantic>0.65 ORDER BY lexical*4+semantic DESC,url,ordinal LIMIT 20`;
  };
  let results:Passage[]|undefined;
  if (!keywordOnly && state.mode === "hybrid") {
    try {
      const model = await embeddingModel(state.embeddingModel);
      if (model) results = await rank((await embed(model,[text]))[0],model);
    } catch { /* use lexical results */ }
  }
  const mode = results ? "hybrid" : "text";
  const passages:Passage[] = [];
  for (const row of results ?? await rank(null,null)) {
    const page = await current(row.url);
    if (page?.url === row.url && revision(page) === row.hash) passages.push(row);
    if (passages.length === 5) break;
  }
  return {mode,passages};
}

