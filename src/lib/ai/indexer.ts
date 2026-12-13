import { randomUUID } from "node:crypto";
import { prisma } from "../prisma";
import { readDynamicPage } from "../dynamic-source";
import { scanMDXRelKeys, parseMDXRelKey } from "../mdx-utils";
import { getActiveCapabilityConfig } from "./provider-store";
import { matches, vectorsFor } from "./embedding";
import { reconcileLocalIndex } from "./local-index";
import type { projectPage } from "./mdx/public";
import { sameIndex, singleChange, type FileChange } from "./index-sync";

type Chunk = ReturnType<typeof projectPage>[number];
const input = (title:string, breadcrumb:string, body:string) => JSON.stringify([title,breadcrumb,body]);

async function incrementalVectors(rows:Chunk[], config:NonNullable<Awaited<ReturnType<typeof getActiveCapabilityConfig>>>) {
  const active = await prisma.aiIndexGeneration.findFirst({where:{status:"ACTIVE"}});
  const cache = new Map<string,number[]>();
  if (active && matches(active,config)) {
    const previous = await prisma.aiIndexedPassage.findMany({
      where:{generationId:active.id,visibility:"PUBLIC"},include:{embedding:true},
    });
    for (const row of previous) {
      if (row.embedding) cache.set(input(row.docTitle,row.headingBreadcrumb,row.content),row.embedding.embedding);
    }
  }
  const {revision} = await import("./mdx/public");
  const keys = rows.map(r=>input(r.title,r.breadcrumb,r.body));
  for (let i=0;i<rows.length;i+=32) {
    const batch = rows.slice(i,i+32).filter((_,j)=>!cache.has(keys[i+j]));
    if (!batch.length) continue;
    for (const [url,hash] of new Map(batch.map(r=>[r.url,r.hash]))) {
      const page = await readDynamicPage(url.slice(6).split("/").filter(Boolean));
      if (revision(page, true)!==hash) throw Error("Stale page");
    }
    const values = batch.map(r=>input(r.title,r.breadcrumb,r.body));
    const vectors = await vectorsFor(config,values);
    values.forEach((value,j)=>cache.set(value,vectors[j]));
  }
  return keys.map(key=>cache.get(key)!);
}

export async function reconcileIndex(mode?: "incremental" | "blue-green", change?:FileChange) {
  const state = await prisma.aiIndexState.findUniqueOrThrow({where:{id:1}});
  const idle = state.completed === state.requested;
  if (idle && !mode) return;
  const config = await getActiveCapabilityConfig("EMBEDDING");
  const {projectPage} = await import("./mdx/public");
  const rows:Chunk[] = [];
  const seen = new Set<string>();
  const url = singleChange(state,change);
  const active = await prisma.aiIndexGeneration.findFirst({where:{status:"ACTIVE"}});
  const compatible = active && (config ? matches(active,config) : !active.providerId && !state.embeddingModel);
  // Copy unaffected chunks into the next snapshot only for one known mutation.
  // A missing event, folder operation, or provider change requires a full scan.
  if (url && active && compatible && change && !mode) {
    const previous = await prisma.aiIndexedPassage.findMany({
      where:{generationId:active.id,docPath:{not:url}},
    });
    for (const p of previous) {
      seen.add(p.docPath);
      rows.push({url:p.docPath,hash:p.contentHash,title:p.docTitle,anchor:p.headingAnchor ?? "",
        heading:p.headingTitle ?? "",breadcrumb:p.headingBreadcrumb,ordinal:p.chunkIndex,body:p.content,
        visibility:p.visibility});
    }
    const page = await readDynamicPage(url.slice(6).split("/").filter(Boolean));
    if (page) {
      seen.add(page.url);
      rows.push(...projectPage(page, true));
    } else if (!change.removed) throw Error("Saved document unavailable");
  } else for (const path of await scanMDXRelKeys()) {
    const file = await parseMDXRelKey(path);
    if (!file) throw Error("Incomplete document scan");
    const page = await readDynamicPage(file.slug);
    if (!page) throw Error("Document unavailable during indexing");
    if (seen.has(page.url)) continue;
    seen.add(page.url);
    rows.push(...projectPage(page, true));
  }
  if (!config && state.embeddingModel) return reconcileLocalIndex(state,rows,mode);
  if (idle && mode === "incremental") {
    if (active && compatible) {
      const stored = await prisma.aiIndexedPassage.findMany({
        where:{generationId:active.id},select:{docPath:true,contentHash:true},
      });
      if (sameIndex(rows,stored.map(p=>({url:p.docPath,hash:p.contentHash})))) return;
    }
  }
  let vectors:number[][] | null = null;
  if (config && rows.length) {
    try { vectors = await incrementalVectors(rows,config); }
    catch { console.warn("Embedding unavailable; publishing a text index."); }
  }
  const identity = vectors && config ?
    {providerId:config.providerId,modelId:config.modelId,dimensions:config.dimensions} : {};
  await prisma.$transaction(async tx=>{
    const claim = await tx.aiIndexState.updateMany({
      where:{id:1,requested:state.requested,completed:state.completed},
      data:{requested:state.requested+Number(idle),completed:state.requested+Number(idle),
        updated:new Date(),mode:!rows.length?"empty":vectors?"hybrid":"text"},
    });
    if (!claim.count) return;
    const generation = await tx.aiIndexGeneration.create({
      data:{...identity,totalDocs:seen.size,processedDocs:seen.size},
    });
    const generationId = generation.id;
    for (let i=0;i<rows.length;i+=128) {
      const data = rows.slice(i,i+128).map(r=>({
        id:randomUUID(),generationId,docPath:r.url,docSlug:r.url.slice(6),docTitle:r.title,
        headingTitle:r.heading || null,headingAnchor:r.anchor || null,headingBreadcrumb:r.breadcrumb,
        content:r.body,contentHash:r.hash,chunkIndex:r.ordinal,visibility:r.visibility,
        tokenCount:Math.ceil(r.body.length/4),
      }));
      await tx.aiIndexedPassage.createMany({data});
      if (vectors) await tx.aiPassageEmbedding.createMany({data:data.map(({id},j)=>({
        passageId:id,generationId,dimensions:vectors[i+j].length,embedding:vectors[i+j],
      }))});
    }
    await tx.aiIndexGeneration.deleteMany({where:{status:"ARCHIVED"}});
    await tx.aiIndexGeneration.updateMany({where:{status:"ACTIVE"},data:{status:"ARCHIVED"}});
    await tx.aiIndexGeneration.update({where:{id:generationId},data:{status:"ACTIVE",activatedAt:new Date()}});
  },{timeout:30000});
}
