# AI Configuration Status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make each AI provider's persisted configuration state obvious on `/dashboard/ai`.

**Architecture:** Add a small pure helper that maps the latest revision and its enabled flag to one of three display states. The server-rendered provider card will use that state for a text badge and, for active providers only, a subtle green border; saving and provider behavior remain unchanged.

**Tech Stack:** Next.js server component, existing `Badge`, Tailwind CSS classes, Node test runner through `tsx`.

---

## Files

- Modify `src/lib/ai/settings.ts` to export the pure configuration-state helper.
- Modify `tests/ai-enhance.test.ts` to cover all three state mappings.
- Modify `src/app/dashboard/ai/page.tsx` to render the status badge and active-card border.

### Task 1: Derive and test persisted configuration state

**Files:**
- Modify: `tests/ai-enhance.test.ts`
- Modify: `src/lib/ai/settings.ts`

- [ ] **Step 1: Add the failing state test**

Import `getAiConfigurationState` from `../src/lib/ai/settings` and add:

```ts
test("AI configuration state reflects the latest saved revision", () => {
  assert.equal(getAiConfigurationState(0, false), "not-configured");
  assert.equal(getAiConfigurationState(1, false), "saved-disabled");
  assert.equal(getAiConfigurationState(1, true), "active");
});
```

- [ ] **Step 2: Run the test and confirm it fails because the helper is missing**

Run: `npm test`

Expected: The new test fails with `getAiConfigurationState is not a function` or an import error; existing tests continue to run.

- [ ] **Step 3: Add the minimal pure helper**

Add to `src/lib/ai/settings.ts`:

```ts
export type AiConfigurationState = "not-configured" | "saved-disabled" | "active";

export function getAiConfigurationState(version: number, enabled: boolean): AiConfigurationState {
  if (version === 0) return "not-configured";
  return enabled ? "active" : "saved-disabled";
}
```

- [ ] **Step 4: Re-run tests**

Run: `npm test`

Expected: All tests pass, including the three state assertions.

### Task 2: Show status on provider cards

**Files:**
- Modify: `src/app/dashboard/ai/page.tsx`

- [ ] **Step 1: Import the existing badge and state helper**

Use:

```tsx
import { Badge } from "@/components/ui/badge";
import { defaults, getAiConfigurationState, validateSettings } from "@/lib/ai/settings";
```

- [ ] **Step 2: Compute the state for each persisted provider revision**

Inside the existing `providers.map` callback, compute:

```tsx
const configState = getAiConfigurationState(version, settings.enabled);
const isActive = configState === "active";
const statusLabel = {
  active: "Active",
  "saved-disabled": "Saved · disabled",
  "not-configured": "Not configured",
}[configState];
```

Convert the callback to a block body with `return` so these values are computed once per card.

- [ ] **Step 3: Render the badge and active border**

Keep the provider title and saved revision metadata in the header. Add the badge beside the title:

```tsx
<Badge
  variant={configState === "saved-disabled" ? "secondary" : "outline"}
  className={isActive
    ? "border-green-200 bg-green-50 text-green-800 dark:border-green-800 dark:bg-green-950 dark:text-green-300"
    : ""}
>
  {statusLabel}
</Badge>
```

Add the subtle active border to the existing form classes only when `isActive`:

```tsx
className={`space-y-5 rounded-xl border bg-card p-5 text-sm ${
  isActive ? "border-green-200 dark:border-green-800" : ""
}`}
```

Remove the old `Not configured` fallback from the version metadata because the badge now communicates that state. Keep `Database · vN` for saved revisions. Do not change form controls or save behavior.

- [ ] **Step 4: Check the changed UI with the existing component review tool**

Run the 21st.dev `check` tool on `src/app/dashboard/ai/page.tsx`; fix any applicable accessibility or component findings.

### Task 3: Verify

**Files:**
- No additional files.

- [ ] **Step 1: Run the full test suite**

Run: `npm test`

Expected: All tests pass.

- [ ] **Step 2: Run TypeScript validation**

Run: `npm run type-check`

Expected: `tsc --noEmit` exits successfully.

- [ ] **Step 3: Run lint and inspect the patch**

Run: `npm run lint`

Expected: No lint errors; existing repository warnings may remain.

Run: `git diff --check`

Expected: No whitespace errors. Do not run a build.

## Self-review

- All three spec states have unit coverage and a matching visible label.
- Only the persisted revision and enabled flag determine status; unsaved form edits cannot change the badge.
- Active styling is the only card border variation; no animation, dependency, save-flow, or provider behavior changes are introduced.
- Light and dark green styles follow the repository's existing success color conventions.
