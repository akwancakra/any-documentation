import { createHash } from "node:crypto";
import { diffLines } from "diff";

const digest = (text:string) => createHash("sha256").update(text).digest("hex");

export function planChanges(source:string, draft:string) {
  const parts = diffLines(source,draft,{maxEditLength:500,timeout:100});
  const edits: {start:number;end:number;text:string}[] = [];
  let offset = 0;
  for (const part of parts ?? []) {
    if (part.added || part.removed) {
      const previous = edits.at(-1);
      const edit = previous?.end === offset ? previous : {start:offset,end:offset,text:""};
      if (edit !== previous) edits.push(edit);
      if (part.added) edit.text += part.value;
      else edit.end += part.value.length;
    }
    if (!part.added) offset += part.value.length;
  }
  return {hash:digest(source), edits:!parts || edits.length > 100
    ? [{start:0,end:source.length,text:draft}] : edits};
}

export function selectChanges(source:string, plan:ReturnType<typeof planChanges>, selected:number[]) {
  if (digest(source) !== plan.hash || plan.edits.length > 100) throw Error("Invalid source");
  const ids = new Set(selected);
  if (ids.size !== selected.length || selected.some(i => !Number.isInteger(i) || !plan.edits[i]))
    throw Error("Invalid selection");
  let cursor = 0;
  let output = "";
  for (const [index,{start,end,text}] of plan.edits.entries()) {
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor ||
        end < start || end > source.length || typeof text !== "string" ||
        (index > 0 && start === cursor)) throw Error("Invalid range");
    output += source.slice(cursor,start) + (ids.has(index) ? text : source.slice(start,end));
    cursor = end;
  }
  return output + source.slice(cursor);
}
