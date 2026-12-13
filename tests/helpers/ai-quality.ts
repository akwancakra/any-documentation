import type { AiQualityCase } from "../fixtures/ai-quality/cases";

interface AiQualityResult {
  text: string;
  complete: boolean;
}

export async function evaluateAiQualityCase(
  testCase: AiQualityCase,
  result: AiQualityResult
): Promise<{ passed: boolean; failures: string[] }> {
  const failures: string[] = [];
  const text = result.text;

  if (!result.complete) failures.push("Generation is incomplete.");
  if (!text.trim()) failures.push("Output is empty.");
  const trimmedText = text.trim();
  if (/^```(?:md|mdx|markdown)?[ \t]*\r?\n[\s\S]*\r?\n```[ \t]*$/.test(trimmedText)) {
    failures.push("Output must not be wrapped in a Markdown code fence.");
  }

  try {
    const { checkMdx } = await import("../../src/lib/ai/mdx/index");
    checkMdx(testCase.source, text);
  } catch {
    failures.push("Output failed MDX parsing or protected-structure validation.");
  }

  for (const fragment of testCase.mustInclude) {
    if (!text.includes(fragment))
      failures.push(`Required fixture content is missing: ${fragment}`);
  }
  for (const fragment of testCase.mustNotInclude) {
    if (text.includes(fragment))
      failures.push(`Forbidden fixture content is present: ${fragment}`);
  }

  return { passed: failures.length === 0, failures };
}
