# AI Configuration Status Design

## Goal

Make each provider's configuration state immediately recognizable on `/dashboard/ai`, especially which saved configuration is enabled.

## State semantics

Derive the visible state from the latest saved AI revision:

- **Not configured**: no saved revision exists (`version === 0`).
- **Saved · disabled**: a saved revision exists and its settings have `enabled === false`.
- **Active**: a saved revision exists and its settings have `enabled === true`.

The page already requires credentials before enabling OpenAI and Gemini settings, so this display does not independently validate provider connectivity or credentials.

## Visual treatment

- Show a compact status badge beside the provider name in each configuration card header.
- Give **Active** a restrained green badge and subtle green card border so enabled providers stand out when scanning.
- Give **Saved · disabled** a neutral badge and retain the normal card border.
- Give **Not configured** an outline badge and retain the normal card border.
- Use the existing `Badge` component and project theme tokens; do not add dependencies or animation.
- Keep the existing version/source text and all form controls unchanged.

## Scope and behavior

This is a presentation-only change to the AI provider cards in `src/app/dashboard/ai/page.tsx`. It does not alter saving, enabling, provider selection, or API behavior. Status is based on persisted configuration, not the current unsaved form values.

## Acceptance criteria

1. A provider without a saved revision displays **Not configured**.
2. A saved disabled provider displays **Saved · disabled**.
3. A saved enabled provider displays **Active** with the subtle green card border.
4. Status remains consistent with the latest persisted revision after save or restore.
5. The labels remain readable in the project's light and dark themes, and the status is available as text rather than color alone.
6. Verification uses the relevant tests, type-check, and lint; do not run a build.
