import { createProcessor } from "@mdx-js/mdx";
import remarkGfm from "remark-gfm";
import type { Nodes } from "mdast";

export const parser = createProcessor({ format: "mdx", remarkPlugins: [remarkGfm] });

function protectedParts(document: string) {
  const normalized = document.replace(/\r\n/g, "\n");
  const header = normalized.match(/^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/)?.[0] ?? "";
  const body = normalized.slice(header.length);
  const parts: string[] = [header.trim()];
  function visit(node: Nodes) {
    if (node.type.startsWith("mdx") || ["code","inlineCode","html"].includes(node.type)) {
      if (!node.position) throw Error("Missing MDX position");
      parts.push(node.type, body.slice(node.position.start.offset, node.position.end.offset));
      return;
    }
    if ("url" in node) parts.push(node.type, node.url);
    if ("identifier" in node) parts.push(node.type, node.identifier);
    if ("children" in node) node.children.forEach(visit);
  }
  visit(parser.parse(body));
  return JSON.stringify(parts);
}

export function checkMdx(source: string, draft: string) {
  if (protectedParts(source) !== protectedParts(draft)) throw Error("Protected MDX changed");
}
