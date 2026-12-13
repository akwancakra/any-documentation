import { timingSafeEqual } from "node:crypto";

export function validCron(header:string|null, secret:string|undefined) {
  if (!secret?.trim() || !header) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  return expected.length === actual.length && timingSafeEqual(expected,actual);
}

type Revision = {url:string; hash:string};
export type FileChange = {request:number; path:string; removed:boolean};

export function singleChange(state:{requested:number;completed:number}, change?:FileChange) {
  if (!change || state.requested !== change.request || state.completed + 1 !== change.request ||
      !/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.mdx$/.test(change.path) || change.path.includes("--")) return null;
  const slug = change.path.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "");
  if (slug.split("/").some(part=>part.startsWith("-") || part.endsWith("-"))) return null;
  return "/docs/" + slug;
}
export function sameIndex(current:Revision[], stored:Revision[]) {
  const signature = (rows:Revision[]) => rows.map(r=>JSON.stringify([r.url,r.hash])).sort();
  if (current.length !== stored.length) return false;
  const previous = signature(stored);
  return signature(current).every((value,i)=>value===previous[i]);
}

// Persist requests before scheduling. Changes arriving mid-scan need one more pass.
export function coalesce(sync:()=>Promise<void>) {
  let running:Promise<void> | undefined;
  let dirty = false;
  async function drain() {
    try {
      do {
        dirty = false;
        await sync();
      } while (dirty);
    } finally {
      running = undefined;
    }
  }
  return () => {
    dirty = true;
    return running ??= drain();
  };
}
