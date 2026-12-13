import type { EnhancementType } from "./types";

export function buildEnhancementPrompt(
  content: string,
  type: EnhancementType
): string {
  const sharedRules = `
- Do not wrap the response in code fences or add an explanation.
- Return only the raw MDX content.
- Keep YAML frontmatter, fenced code blocks, inline code, URLs, and existing JSX/MDX components identical.
- Do not add, remove, or rename JSX/MDX component tags or inline code spans.
- Preserve the original language.`;

  if (type === "fix") {
    return `You are an expert assistant specializing in MDX and Markdown. Fix prose grammar, spelling, heading hierarchy, lists, tables, spacing, and emphasis where needed.

Rules:
- Do not change the original meaning, language, or facts.
- Preserve all existing information, frontmatter, code blocks, inline code, links, and JSX components exactly.
${sharedRules}

Content to fix:
${content}`;
  }

  if (type === "improve") {
    return `You are an expert assistant specializing in technical documentation writing. Improve heading clarity, prose flow, readability, lists, tables, and spacing where appropriate.

Rules:
- Preserve all original information; do not remove content.
- Improve presentation without changing the language.
${sharedRules}

Content to improve:
${content}`;
  }

  return `You are an expert assistant specializing in MDX and Markdown formatting. Clean up spacing, indentation, emphasis, tables, heading hierarchy, lists, code fences, line breaks, quotes, and frontmatter without changing content.

Rules:
- Do not change any content, information, links, or data.
- Only clean up formatting and spacing.
${sharedRules}

Content to format:
${content}`;
}
