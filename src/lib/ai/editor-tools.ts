export type EditorToolAction = "frontmatter" | "translate" | "inline" | "drift";
export type InlinePreset = "summarize" | "to-table" | "code-example" | "mermaid" | "clarify";

export function buildFrontmatterPrompt(content: string) {
  return `Generate concise documentation frontmatter metadata for the MDX document below.
Return ONLY valid JSON with keys: "title" (string, <= 80 chars), "description" (string, 1 sentence, <= 160 chars), "tags" (array of 2-5 short lowercase strings).
Match the document's language. Do not include markdown fences or extra commentary.

Document:
${content.slice(0, 12000)}`;
}

export function buildTranslatePrompt(content: string, targetLang: "id" | "en") {
  const langName = targetLang === "id" ? "Indonesian (Bahasa Indonesia)" : "English";
  return `Translate the following MDX documentation into natural, technical ${langName}.
Strict rules:
- Preserve ALL YAML frontmatter keys (translate only title/description values).
- Preserve ALL fenced code blocks, inline code, URLs, JSX/MDX component tags and attributes identically.
- Do not wrap output in outer code fences or add explanations.
- Return only the raw translated MDX.

Content:
${content}`;
}

export function buildInlinePrompt(
  preset: InlinePreset,
  text: string,
  instruction?: string,
) {
  const taskMap: Record<InlinePreset, string> = {
    summarize: "Summarize the following documentation text into crisp bullet points in the same language.",
    "to-table": "Convert the following information into a clean Markdown table in the same language.",
    "code-example": "Write a clear, minimal, realistic code example (with fenced code block) illustrating the following documentation topic.",
    mermaid: "Create a valid Mermaid diagram (flowchart LR/TD or sequenceDiagram inside a ```mermaid code fence) visualizing the following concept.",
    clarify: "Rewrite the following paragraph to be clearer, more direct, and easier for developers to scan, keeping the same language.",
  };
  const extra = instruction?.trim() ? `\nAdditional instruction: ${instruction.trim().slice(0, 300)}` : "";
  return `${taskMap[preset]}${extra}
Return only the ready-to-insert Markdown/MDX snippet without outer explanations.

Input:
${text.slice(0, 6000)}`;
}

export function parseFrontmatterSuggestion(raw: string): {
  title: string;
  description: string;
  tags: string[];
} | null {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(trimmed.slice(start, end + 1)) as Record<string, unknown>;
    const title = typeof parsed.title === "string" ? parsed.title.trim().slice(0, 120) : "";
    const description = typeof parsed.description === "string" ? parsed.description.trim().slice(0, 240) : "";
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.filter((t): t is string => typeof t === "string" && !!t.trim()).slice(0, 6).map(t => t.trim())
      : [];
    if (!title && !description) return null;
    return { title, description, tags };
  } catch {
    return null;
  }
}

export function applyFrontmatterSuggestion(
  content: string,
  suggestion: { title: string; description: string },
): string {
  const safeQuote = (v: string) => JSON.stringify(v.replace(/\r?\n/g, " ").trim());
  const match = content.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!match) {
    const header = [
      "---",
      suggestion.title ? `title: ${safeQuote(suggestion.title)}` : null,
      suggestion.description ? `description: ${safeQuote(suggestion.description)}` : null,
      "---",
      "",
    ]
      .filter((line): line is string => line !== null)
      .join("\n");
    return `${header}${content}`;
  }
  let yaml = match[1];
  const upsertField = (key: string, value: string) => {
    if (!value) return;
    const line = `${key}: ${safeQuote(value)}`;
    const re = new RegExp(`^${key}:.*$`, "m");
    yaml = re.test(yaml) ? yaml.replace(re, line) : `${yaml.trimEnd()}\n${line}`;
  };
  upsertField("title", suggestion.title);
  upsertField("description", suggestion.description);
  return `---\n${yaml.trim()}\n---\n${content.slice(match[0].length)}`;
}

export function extractDriftTerms(content: string): string[] {
  const terms = new Set<string>();
  // Env vars like DATABASE_URL, AI_RECONCILE_CRON_SECRET
  for (const m of content.matchAll(/\b[A-Z][A-Z0-9_]{4,40}\b/g)) {
    terms.add(m[0]);
  }
  // API routes like /api/ai-chat
  for (const m of content.matchAll(/\/api\/[a-z0-9/_-]{2,50}/gi)) {
    terms.add(m[0]);
  }
  // Inline code identifiers
  for (const m of content.matchAll(/`([a-zA-Z0-9_./-]{4,40})`/g)) {
    terms.add(m[1]);
  }
  return Array.from(terms).slice(0, 6);
}

export function buildTopicStarterMdx(topic: string): string {
  const clean = topic.replace(/\r?\n/g, " ").trim().slice(0, 100);
  return `---
title: ${JSON.stringify(clean)}
description: ${JSON.stringify(`Panduan lengkap mengenai ${clean}.`)}
---

# ${clean}

## Ringkasan

Jelaskan secara singkat apa itu **${clean}** dan kapan digunakan.

## Langkah Konfigurasi

1. Langkah pertama
2. Langkah kedua

## Catatan & Troubleshooting

Tambahkan catatan penting atau solusi masalah umum di sini.
`;
}
