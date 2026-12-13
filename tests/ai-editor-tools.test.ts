import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyFrontmatterSuggestion,
  buildFrontmatterPrompt,
  buildInlinePrompt,
  buildTopicStarterMdx,
  buildTranslatePrompt,
  extractDriftTerms,
  parseFrontmatterSuggestion,
} from "../src/lib/ai/editor-tools";

test("frontmatter suggestion parses fenced JSON and updates or prepends YAML cleanly", () => {
  const parsed = parseFrontmatterSuggestion(
    '```json\n{"title":"Panduan AI","description":"Cara setup AI.","tags":["ai","docs"]}\n```',
  );
  assert.deepEqual(parsed, { title: "Panduan AI", description: "Cara setup AI.", tags: ["ai", "docs"] });
  assert.equal(parseFrontmatterSuggestion("not json"), null);

  const created = applyFrontmatterSuggestion("# Hello\n", parsed!);
  assert.match(created, /^---\ntitle: "Panduan AI"\ndescription: "Cara setup AI\."\n---\n# Hello/);

  const updated = applyFrontmatterSuggestion("---\ntitle: \"Old\"\nslug: demo\n---\nBody", parsed!);
  assert.match(updated, /title: "Panduan AI"/);
  assert.match(updated, /slug: demo/);
  assert.match(updated, /description: "Cara setup AI\."/);
});

test("editor prompts, drift term extraction, and topic starter MDX work as expected", () => {
  assert.match(buildFrontmatterPrompt("# Doc"), /ONLY valid JSON/);
  assert.match(buildTranslatePrompt("# Doc", "en"), /English/);
  assert.match(buildTranslatePrompt("# Doc", "id"), /Indonesian/);
  assert.match(buildInlinePrompt("mermaid", "flow", "use LR"), /Mermaid[\s\S]*use LR/);

  const terms = extractDriftTerms(
    "Set `DATABASE_URL` and `AI_RECONCILE_CRON_SECRET`, then call /api/ai/reconcile with `searchKnowledge`.",
  );
  assert.ok(terms.includes("DATABASE_URL"));
  assert.ok(terms.includes("/api/ai/reconcile"));
  assert.ok(terms.includes("searchKnowledge"));

  const starter = buildTopicStarterMdx("Cara Konfigurasi S3");
  assert.match(starter, /title: "Cara Konfigurasi S3"/);
  assert.match(starter, /# Cara Konfigurasi S3/);
});
