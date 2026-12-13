import { prisma } from "../src/lib/prisma";
import { reconcileIndex } from "../src/lib/ai/indexer";
import { searchKnowledge } from "../src/lib/ai/retrieval";

const cases = {
  id:[
    ["teks alternatif","links-and-images"],["blok kode","markdown-basics"],
    ["aktivitas berkas","activity-history"],["pratinjau dokumen","editor-workflow"],
    ["pencarian navigasi","search-navigation"],["akun awal","getting-started"],
    ["rute dokumen","frontmatter"],["masalah database","troubleshooting"],
  ],
  en:[
    ["login logs","activity-history"],["improve content","ai-enhancement"],
    ["tidy format","ai-enhancement"],["test connection","ai-provider-configuration"],
    ["base URL","ai-provider-configuration"],["accordion tabs","mdx-components"],
    ["fix syntax","ai-enhancement"],["frontmatter slug","frontmatter"],
  ],
};

async function evaluate() {
  const url = new URL(process.env.DATABASE_URL ?? "");
  if (!["127.0.0.1","localhost"].includes(url.hostname) || !/^\/retrieval_eval(_\d+)?$/.test(url.pathname)
      || process.env.DOCS_STORAGE !== "fs" || await prisma.aiIndexGeneration.count()
      || await prisma.aiProviderAssignment.count() || (await prisma.aiIndexState.findUniqueOrThrow({where:{id:1}})).embeddingModel)
    throw Error("Use a fresh local retrieval_eval database and DOCS_STORAGE=fs");
  await reconcileIndex("blue-green");
  const row = await prisma.aiIndexedPassage.findFirstOrThrow({where:{visibility:"PUBLIC"}});
  // A real public URL and current hash ensure revision checks alone cannot hide ACL failures.
  const marker = "restrictedcanary";
  await prisma.aiIndexedPassage.create({data:{
    ...row,id:undefined,chunkIndex:99999,visibility:"ADMIN_ONLY",content:marker,
  }});
  let violations = 0;
  for (const mode of ["keyword","hybrid"] as const) {
    const result = await searchKnowledge(marker,mode);
    violations += result.passages.filter(p=>p.body.includes(marker)).length;
  }
  for (const [language,queries] of Object.entries(cases)) {
    let hits = 0, reciprocal = 0;
    for (const [query,slug] of queries) {
      const {passages} = await searchKnowledge(query,"hybrid",5);
      violations += passages.filter(p=>p.body.includes(marker)).length;
      const rank = passages.findIndex(p=>p.url===`/docs/${slug}`)+1;
      if (rank) { hits++; reciprocal += 1/rank; }
      else console.warn("Miss:",query);
    }
    const recall = hits/queries.length, mrr = reciprocal/queries.length;
    console.log({language,recallAt5:recall,mrr});
    if (recall<0.85 || mrr<0.70) process.exitCode = 1;
  }
  console.log({aclViolations:violations});
  if (violations) process.exitCode = 1;
}

evaluate().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>prisma.$disconnect());
