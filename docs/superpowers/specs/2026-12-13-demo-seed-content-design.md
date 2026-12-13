# Demo content and opt-in seed data

## Goal

Make the documentation workspace useful for deeper manual and automated testing by expanding its content library and adding a repeatable, clearly opt-in set of synthetic database fixtures.

## Approved scope

### Documentation content

- Keep `content/docs/index.mdx` and add 11 tracked MDX pages, for 12 pages total.
- Write the pages in Indonesian to match the current sample.
- Use practical, synthetic documentation examples with varied page lengths and structures: headings, lists, tables, inline code, fenced code, links, and supported MDX components.
- Keep frontmatter valid and local links pointed at pages or anchors that exist in this set.
- Cover these areas: getting started, editor workflow, Markdown, MDX components, frontmatter, links and images, search/navigation, AI enhancement, AI-provider configuration, activity/history, troubleshooting.
- The pages are static repository content and should be discovered by the existing docs-storage and dynamic-source flow. The database seeder must not write or delete documentation files, including when S3 storage is configured.

### Synthetic database fixtures

- Preserve the existing admin and demo-user seed behavior.
- Add exactly eight additional, deterministic demo-user identities, 40 login-log records, and 30 file-activity records.
- Run the additional fixture step only when `SEED_DEMO_DATA=1`.
- Require `SEED_DEMO_PASSWORD` when that flag is enabled. Hash it with the existing password-hashing mechanism; never print or persist the plaintext password.
- Give fixture-owned users and log records a stable, reserved marker/identifier namespace so reruns can replace only these fixtures. Do not delete or modify unrelated users or log history.
- Generate synthetic dates, user agents, IP addresses, providers, success/failure outcomes, file paths, actors, and activity types that exercise the existing list/filter/detail UI. Use reserved documentation IP ranges, not real client addresses.
- Keep fixture generation separate from database side effects where practical, so counts, markers, references, and distributions can be tested without connecting to a database.
- Fail before modifying fixture rows if the opt-in flag is enabled but the required password is absent or blank.

## Runtime behavior

`npm run db:seed` without `SEED_DEMO_DATA=1` continues to seed only the existing admin and demo user. With the flag and required password, it also upserts the eight reserved demo accounts, removes only marker-owned demo logs, and recreates the exact 40 login logs and 30 activity logs. Repeating the command must leave the fixture set at those counts rather than accumulating rows. It must not clear or reset existing user passwords unless the existing explicit reset flags request it.

The documentation pages are independent of this database option: they are present in the working tree and are served by the existing docs loader regardless of whether demo database fixtures are enabled.

## Data shape and safety

- Demo emails use a reserved, deterministic namespace and all seeded additional accounts have the ordinary user role.
- Seeded login records include both successful and failed attempts across configured authentication providers, with synthetic request metadata and stable fixture markers.
- Seeded file-activity records cover the supported create/update/delete/folder-create/move/rename actions and representative documentation paths.
- All fixture-owned log records have an explicit marker that the seeder uses for replacement. User identity matching uses only the reserved demo email namespace.
- No production Prisma schema changes, migrations, real credentials, remote storage writes, or production-like data are required.
- The seed command remains a database-mutating operation; this work adds a safe opt-in path but does not run it automatically.

## Verification

- Unit tests exercise pure fixture generation and assert exact counts, unique stable markers, valid user references, date variety, outcome/action distributions, and reserved synthetic IPs.
- Content validation checks the 12-page inventory, unique routes, required frontmatter, valid MDX, and that each local documentation link resolves within the set.
- Existing test, lint, and type-check commands remain usable. Do not run a build as part of this work.
- A manual operator can opt in with `SEED_DEMO_DATA=1` and `SEED_DEMO_PASSWORD` when intentionally populating a development database; generated docs remain independent of the seed command.

## Out of scope

- Changing production authentication, log schemas, dashboard behavior, docs-storage backends, or the existing admin/demo-user defaults.
- Seeding AI credentials, AI revisions, quota state, file contents in the database, or arbitrary production-like personal data.
- Automatically executing the database seed during implementation or CI.
