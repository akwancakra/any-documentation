# Demo Seed Data and Content Implementation Plan

> **For agentic workers:** Use this plan task-by-task with checkpoints. Follow TDD: add each test first, run it to observe the expected failure, implement, and rerun. Preserve unrelated worktree changes.

**Goal:** Add 11 Indonesian MDX documentation pages and an opt-in, repeatable synthetic dataset of eight users, 40 login logs, and 30 file-activity logs.

**Architecture:** Keep docs as tracked static content discovered by the existing loader. Separate deterministic fixture generation and opt-in validation from Prisma writes; the seed script will replace only rows identified by the fixture namespace, in a transaction. Add tests for generated rows and the content inventory without connecting to the configured database.

**Tech Stack:** TypeScript, Prisma Client 6/PostgreSQL, bcryptjs, `tsx` with `node:test`, `@mdx-js/mdx`, `gray-matter`, static MDX.

---

## Files and responsibilities

- Create `prisma/demo-seed-data.ts`: pure demo fixture builders, marker constants, and opt-in/password validation.
- Modify `prisma/seed.ts`: preserve the current admin/user flow; optionally upsert demo users and atomically replace only marker-owned log rows.
- Create `tests/demo-seed-data.test.ts`: generator counts, ownership markers, distributions, and opt-in validation.
- Create `tests/docs-content.test.ts`: inventory, frontmatter, MDX compilation, and local documentation-link checks.
- Add 11 pages under `content/docs/`; retain and update `content/docs/index.mdx` as the linked landing page.
- Modify `package.json`: append the two new deterministic test files to both `test` and `test:coverage`, preserving the existing suite list.
- Modify `docs/ENVIRONMENT_VARIABLES.md`: document the explicit demo-seed flag, required password, and safe local invocation.

## Task 1: Pure demo-fixture generator

**Files:**
- Create: `tests/demo-seed-data.test.ts`
- Create: `prisma/demo-seed-data.ts`

- [ ] **Step 1: Write fixture and opt-in tests first**

Use `node:test` and `node:assert/strict`. Start with tests for exact counts, reserved identifiers, and opt-in validation:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildDemoFileActivityLogs,
  buildDemoLoginLogs,
  buildDemoUsers,
  DEMO_SEED_MARKER,
  getDemoSeedPassword,
} from "../prisma/demo-seed-data";

test("builds the approved demo fixture counts with stable ownership markers", () => {
  const users = buildDemoUsers("bcrypt-hash-for-tests");
  const refs = users.map((user, index) => ({
    ...user,
    id: `demo-user-${index + 1}`,
  }));
  const now = new Date("2026-12-13T12:00:00.000Z");
  const loginLogs = buildDemoLoginLogs(refs, now);
  const activityLogs = buildDemoFileActivityLogs(refs, now);

  assert.equal(users.length, 8);
  assert.equal(loginLogs.length, 40);
  assert.equal(activityLogs.length, 30);
  assert.ok(users.every((user) => user.passwordHash === "bcrypt-hash-for-tests"));
  assert.ok(loginLogs.every((log) => log.sessionId.startsWith(`${DEMO_SEED_MARKER}:`)));
  assert.ok(activityLogs.every((log) => log.actorLabel.startsWith(`${DEMO_SEED_MARKER}:`)));
});

test("demo password is required only for explicit opt-in", () => {
  assert.equal(getDemoSeedPassword({}), null);
  assert.equal(getDemoSeedPassword({ SEED_DEMO_DATA: "0" }), null);
  assert.throws(
    () => getDemoSeedPassword({ SEED_DEMO_DATA: "1", SEED_DEMO_PASSWORD: "  " }),
    /SEED_DEMO_PASSWORD/,
  );
  assert.equal(
    getDemoSeedPassword({ SEED_DEMO_DATA: "1", SEED_DEMO_PASSWORD: "local-test-password" }),
    "local-test-password",
  );
});
```

- [ ] **Step 2: Run only the new suite and confirm the missing-module RED**

Run: `npx tsx --test tests/demo-seed-data.test.ts`
Expected: it fails to resolve `../prisma/demo-seed-data`, not because of a test syntax/runtime error.

- [ ] **Step 3: Implement deterministic, database-free builders**

Export these signatures from `prisma/demo-seed-data.ts`:

```ts
export const DEMO_SEED_MARKER = "demo-seed-v1";
export function getDemoSeedPassword(
  env: Pick<NodeJS.ProcessEnv, "SEED_DEMO_DATA" | "SEED_DEMO_PASSWORD">,
): string | null;
export function buildDemoUsers(passwordHash: string): DemoSeedUser[];
export function buildDemoLoginLogs(
  users: readonly DemoSeedUserReference[],
  now: Date,
): DemoLoginLog[];
export function buildDemoFileActivityLogs(
  users: readonly DemoSeedUserReference[],
  now: Date,
): DemoFileActivityLog[];
```

Use eight `demo-seed-XX@example.test` identities, all with role `user`. Give login logs stable `sessionId` markers, `user_login` events, only the configured `credentials` provider, both success and failed outcomes, synthetic metadata, and reserved documentation IPs. Distribute the 30 activities across `create`, `update`, `delete`, `folder_create`, `move`, and `rename`; use actor labels prefixed by the marker. Generate timestamps relative to the supplied `now`, and validate that the builders receive the eight generated users before producing log rows.

- [ ] **Step 4: Expand the pure tests and verify GREEN**

Assert the exact success/failure and action-type distribution, unique session IDs, that every `userId` belongs to the supplied fixture users, timestamps vary, and every synthetic IP is in `192.0.2.0/24`, `198.51.100.0/24`, or `203.0.113.0/24`. Re-run: `npx tsx --test tests/demo-seed-data.test.ts`. Expected: all tests pass without a database.

## Task 2: Opt-in, idempotent Prisma seeding

**Files:**
- Modify: `prisma/seed.ts`
- Test: `tests/demo-seed-data.test.ts`

- [ ] **Step 1: Confirm the opt-in contract is covered before wiring Prisma**

Run `npx tsx --test tests/demo-seed-data.test.ts` and confirm the tests from Task 1 already prove that only the exact value `"1"` enables fixture generation and whitespace-only passwords fail. Do not add duplicate assertions; the remaining work in this task is wiring the tested helper into Prisma.

- [ ] **Step 2: Add preflight validation before database writes**

At the start of `main`, call `getDemoSeedPassword(process.env)`. When it returns `null`, preserve the existing admin/demo-user-only path. When enabled, require the password before the existing `findUnique`/upsert operations begin. Never print the password or its hash.

- [ ] **Step 3: Add fixture replacement to the existing seed flow**

After hashing the required demo password once, use `buildDemoUsers` and upsert only those deterministic demo emails. Inside a Prisma transaction: upsert the eight users; delete login rows whose `sessionId` starts with `${DEMO_SEED_MARKER}:`; delete activity rows whose `actorLabel` starts with `${DEMO_SEED_MARKER}:`; insert exactly the generated login and activity rows with `createMany`. Generate replacement rows using the returned user IDs. Keep the existing admin/user upsert and reset-password behavior unchanged. Log only fixture counts and the opt-in status.

- [ ] **Step 4: Verify safety and types**

Run: `npx tsx --test tests/demo-seed-data.test.ts` and `npm run type-check`. Expected: fixture tests and TypeScript pass. Do not run `npm run db:seed` against the configured database; database mutation is reserved for the user's explicit local invocation.

## Task 3: Add and validate the documentation library

**Files:**
- Create: `tests/docs-content.test.ts`
- Add: `content/docs/getting-started.mdx`
- Add: `content/docs/editor-workflow.mdx`
- Add: `content/docs/markdown-basics.mdx`
- Add: `content/docs/mdx-components.mdx`
- Add: `content/docs/frontmatter.mdx`
- Add: `content/docs/links-and-images.mdx`
- Add: `content/docs/search-navigation.mdx`
- Add: `content/docs/ai-enhancement.mdx`
- Add: `content/docs/ai-provider-configuration.mdx`
- Add: `content/docs/activity-history.mdx`
- Add: `content/docs/troubleshooting.mdx`
- Modify: `content/docs/index.mdx`

- [ ] **Step 1: Write inventory/MDX/link tests first**

Create a test that enumerates only `content/docs/**/*.mdx`, requires the 12 approved filenames, parses frontmatter with `gray-matter`, checks nonempty `title` and `description`, compiles each frontmatter-stripped body with `@mdx-js/mdx`, and verifies every local `/docs/...` link targets a route in the inventory. Run `npx tsx --test tests/docs-content.test.ts` and confirm the expected RED because the 11 pages do not exist yet.

- [ ] **Step 2: Add the 11 practical Indonesian pages**

Keep claims grounded in existing app behavior. Cover the approved topics and include a varied mix of short reference pages and longer walkthroughs. Use valid examples for code, tables, links, image syntax, and only MDX components already registered by `src/mdx-components.tsx` (for example `Steps`, `Accordion`, `Tabs`, or `Banner`). Cross-link pages using `/docs/<slug>` routes represented in the 12-page inventory.

- [ ] **Step 3: Turn the existing index into a content hub**

Keep its existing frontmatter identity and useful overview; add a concise grouped list of links to all 11 new pages. Do not remove or rename the existing route.

- [ ] **Step 4: Run the focused content tests**

Run: `npx tsx --test tests/docs-content.test.ts`. Expected: all 12 files have valid frontmatter and MDX, routes are unique, and internal links resolve.

## Task 4: Wire commands and document safe usage

**Files:**
- Modify: `package.json`
- Modify: `docs/ENVIRONMENT_VARIABLES.md`

- [ ] **Step 1: Add the new tests to existing deterministic scripts**

Append `tests/demo-seed-data.test.ts` and `tests/docs-content.test.ts` to both `test` and `test:coverage`. Preserve all currently listed AI test files and scripts.

- [ ] **Step 2: Document the opt-in variables and command**

Add `SEED_DEMO_DATA` and `SEED_DEMO_PASSWORD` to the environment-variable documentation. State explicitly that the default seed does not create the additional accounts/logs, that the password is required only with `SEED_DEMO_DATA=1`, and that the seeder never writes the static docs to database or remote docs storage. Include a PowerShell invocation using `Read-Host` for a local-only password and a reminder not to use the demo password in production.

- [ ] **Step 3: Verify both scripts include the suites**

Run `npm test` and `npm run test:coverage`. Expected: existing tests remain included and the new fixture/content tests pass.

## Task 5: Final verification and handoff

- [ ] Run `npm test`. Expected: deterministic suites pass without database, network, or provider credentials.
- [ ] Run `npm run type-check`. Expected: no TypeScript errors.
- [ ] Run `npm run lint`. Expected: no lint errors; note existing warnings without unrelated cleanup.
- [ ] Run `git diff --check`. Expected: no whitespace errors.
- [ ] Confirm `content/docs` contains 12 MDX pages and no seeder-generated docs or database artifacts.
- [ ] Do not run a build or invoke the opt-in DB seeder. Report the manual local seeding command and remind the user that it mutates the configured database.

## Acceptance criteria

- The default `npm run db:seed` continues to upsert only the existing admin and demo user; additional fixture writes require exactly `SEED_DEMO_DATA=1` and a nonblank `SEED_DEMO_PASSWORD`.
- Demo fixture reruns replace only records owned by the fixed marker, yielding exactly eight fixture users, 40 login logs, and 30 activity logs.
- No schema or migration changes are required; demo accounts all have the ordinary `user` role.
- `content/docs/index.mdx` plus 11 new tracked MDX pages are valid and connected by working local links.
- `npm test`, type-check, lint, and diff checks pass; no build or automatic database seed is performed.
