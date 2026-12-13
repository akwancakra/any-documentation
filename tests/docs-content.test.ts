import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import matter from "gray-matter";
import { test } from "node:test";

const docsDirectory = path.join(process.cwd(), "content", "docs");
const expectedFiles = [
  "activity-history.mdx",
  "ai-enhancement.mdx",
  "ai-provider-configuration.mdx",
  "editor-workflow.mdx",
  "frontmatter.mdx",
  "getting-started.mdx",
  "index.mdx",
  "links-and-images.mdx",
  "markdown-basics.mdx",
  "mdx-components.mdx",
  "search-navigation.mdx",
  "troubleshooting.mdx",
];

test("documentation inventory has valid MDX, metadata, unique routes, and internal links", async () => {
  const files = (await readdir(docsDirectory))
    .filter((file) => file.endsWith(".mdx"))
    .sort();
  assert.deepEqual(files, expectedFiles);

  const routes = new Set(
    files.map((file) => file === "index.mdx" ? "/docs" : `/docs/${file.slice(0, -4)}`),
  );
  assert.equal(routes.size, 12);

  const { compile } = await import("@mdx-js/mdx");
  for (const file of files) {
    const raw = await readFile(path.join(docsDirectory, file), "utf8");
    const parsed = matter(raw);
    assert.equal(typeof parsed.data.title, "string", `${file} needs a title`);
    assert.ok(parsed.data.title.trim(), `${file} needs a nonempty title`);
    assert.equal(typeof parsed.data.description, "string", `${file} needs a description`);
    assert.ok(parsed.data.description.trim(), `${file} needs a nonempty description`);
    await compile(parsed.content);

    const localDocLinks = parsed.content.matchAll(
      /\[[^\]]+\]\((\/docs(?:\/[a-z0-9-]+)*)(?:#[^)]+)?\)/g,
    );
    for (const [, route] of localDocLinks) {
      assert.ok(routes.has(route), `${file} links to missing docs route ${route}`);
    }
  }
});
