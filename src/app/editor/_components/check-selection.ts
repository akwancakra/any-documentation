"use server";

import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { isAdmin } from "@/lib/auth-utils";
import { selectChanges } from "@/lib/ai/changes";
import { checkMdx } from "@/lib/ai/mdx/index";

export async function checkSelection(source:string, plan:Parameters<typeof selectChanges>[1], ids:number[]) {
  if (!isAdmin(await getServerSession(authOptions))) throw Error("Forbidden");
  try {
    const draft = selectChanges(source,plan,ids);
    if (!draft.trim() || draft.length > 262144) return null;
    checkMdx(source,draft);
    return draft;
  } catch {
    return null;
  }
}
