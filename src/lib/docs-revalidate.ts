import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { queueIndex, reconcileIndex } from "./ai/knowledge";
import { coalesce, type FileChange } from "./ai/index-sync";

let latest: FileChange | undefined;
const drainIndex = coalesce(() => reconcileIndex(undefined, latest));

/**
 * Invalidate cached RSC output for docs after MDX or tree changes.
 */
export async function revalidateDocsContent(options?: {
  /** Relative MDX path e.g. `guide/page.mdx` */
  mdxRelPath?: string;
  /** When renaming/moving, also invalidate the old public URL */
  previousMdxRelPath?: string;
  removed?: boolean;
}) {
  try {
    const request = await queueIndex();
    latest = options?.mdxRelPath && (!options.previousMdxRelPath || options.previousMdxRelPath === options.mdxRelPath)
      ? {request,path:options.mdxRelPath,removed:!!options.removed} : undefined;
    after(async () => {
      try { await drainIndex(); } catch { console.warn("AI index pending"); }
    });
  } catch { console.warn("AI index unavailable; rebuild required"); }
  revalidatePath("/docs", "layout");
  revalidatePath("/docs", "page");
  revalidateTag("docs-content");

  const paths = new Set<string>();
  if (options?.mdxRelPath) {
    const slug = options.mdxRelPath.replace(/\.mdx$/, "");
    paths.add(`/docs/${slug}`);
  }
  if (options?.previousMdxRelPath) {
    const slug = options.previousMdxRelPath.replace(/\.mdx$/, "");
    paths.add(`/docs/${slug}`);
  }
  for (const p of paths) {
    revalidatePath(p);
  }

  if (options?.mdxRelPath === "index.mdx") {
    revalidatePath("/docs");
  }
  if (options?.previousMdxRelPath === "index.mdx") {
    revalidatePath("/docs");
  }
}
