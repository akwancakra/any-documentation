import { createHash } from "node:crypto";
import type { Nodes } from "mdast";
import { parser } from "./index";

type Page = {url:string;data:{
  title:string;description:string;content:string;frontmatter:Record<string,unknown>;
  toc:{title:string;url:string}[];
}};

export type DocVisibility = "PUBLIC" | "AUTHENTICATED" | "ADMIN_ONLY";

export function isPublicDocument(m:Record<string,unknown>) {
  return !m.draft && !m.hidden && !m.private && !m.unlisted && !m.noindex &&
    (m.status === undefined || m.status === "published") &&
    (m.visibility === undefined || m.visibility === "public") &&
    [m.published,m.public].every(flag => flag === undefined || flag === true);
}

export function documentVisibility(m:Record<string,unknown>): DocVisibility | null {
  if (m.draft || m.hidden || m.noindex || (m.ai !== undefined && m.ai !== true) ||
      (m.status !== undefined && m.status !== "published") || m.published === false) return null;
  if (m.private === true || m.visibility === "admin" || m.visibility === "ADMIN_ONLY") return "ADMIN_ONLY";
  if (m.unlisted === true || m.visibility === "authenticated" || m.visibility === "AUTHENTICATED") return "AUTHENTICATED";
  return isPublicDocument(m) ? "PUBLIC" : null;
}

export function revision(page:Page|null, allowRestricted = false) {
  if (!page || !/^\/docs\/[a-z0-9/_-]*$/.test(page.url)) return null;
  const {title,description,content,frontmatter:m} = page.data;
  const vis = allowRestricted ? documentVisibility(m) : (isPublicDocument(m) && (m.ai === undefined || m.ai === true) ? "PUBLIC" : null);
  if (!vis || typeof title !== "string" || typeof description !== "string" || content.length > 524288) return null;
  return createHash("sha256").update(JSON.stringify([page.url,title,description,content])).digest("hex");
}

function visible(node:Nodes):string {
  if (node.type.startsWith("mdx") || node.type === "html" || node.type === "footnoteDefinition") return "";
  if (node.type === "text" || node.type === "inlineCode" || node.type === "code") return node.value;
  if (!("children" in node)) return "";
  const inline = ["paragraph","heading","emphasis","strong","link","delete","tableCell"].includes(node.type);
  return node.children.map(visible).join(inline ? "" : " ");
}

export function projectPage(page:Page, allowRestricted = false) {
  const hash = revision(page, allowRestricted);
  const visibility = documentVisibility(page.data.frontmatter);
  if (!hash || !visibility) return [];
  const {title,description,content,toc} = page.data;
  const rows: {url:string;hash:string;title:string;anchor:string;body:string;ordinal:number;heading:string;breadcrumb:string;visibility:DocVisibility}[] = [];
  const trail:string[] = [];
  const anchors = new Set<string>();
  let anchor = "";
  let heading = "";
  let pending = "";
  function flush() {
    if (pending.trim()) rows.push({url:page.url,hash:hash!,title,anchor,
      heading,breadcrumb:trail.filter(Boolean).join(" > "),
      body:[heading,pending].filter(Boolean).join("\n"),ordinal:rows.length,visibility:visibility!});
    pending = "";
  }
  function append(text:string) {
    if (pending.length + text.length + 1 > 1500) flush();
    for (let i=0;i<text.length;) {
      if (i) flush();
      let end = Math.min(i+1500,text.length);
      if (end<text.length && /[\uD800-\uDBFF]/.test(text[end-1])) end--;
      pending += (pending ? "\n" : "") + text.slice(i,end);
      i = end;
    }
  }
  append(description);
  for (const node of parser.parse(content).children) {
    const text = visible(node).trim();
    if (node.type === "heading") {
      flush();
      heading = text.slice(0,200);
      trail.length = node.depth - 1;
      trail.push(heading);
      const base = toc.find(item => item.title === text)?.url ??
        "#" + text.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu,"").replace(/ /g,"-");
      anchor = base;
      for (let n=1; anchors.has(anchor); n++) anchor = `${base}-${n}`;
      anchors.add(anchor);
    } else if (text) {
      append(text);
    }
  }
  flush();
  return rows;
}
