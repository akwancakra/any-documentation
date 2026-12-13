# AI platform implementation plan

- [ ] 0. Test endpoint binding, key rotation and tamper rejection in `tests/ai-enhance.test.ts`. Implement `src/lib/ai/credentials.ts`, then versioned Prisma storage, admin API and `/dashboard/ai`. Exercise concurrent saves, revocation and legacy bootstrap.
- [ ] 1. Extend `src/lib/ai-enhance` and editor with cancellable generation and validated changes. Test malformed MDX and partial streams.
- [ ] 2. Index public projections from `src/lib/dynamic-source.ts`. Test update, delete, stale content and vector outage.
- [ ] 3. Wire public QA to `/docs`. Test citations, refusal, quotas and anonymous isolation.
- [ ] 4. Connect usage ledger, budgeting, dashboard and offline eval fixtures. Race budget reservations in disposable PostgreSQL.
- [ ] 5. Add audit jobs and admin review. Verify fixtures, keyboard and mobile flows, migrations, tests, type-check, lint and build.
