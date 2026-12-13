# Environment variables

Copy `.env.example` to `.env` at the project root. Prisma CLI uses `dotenv/config`
in `prisma.config.ts`. Next.js also reads `.env`; avoid conflicting `.env.local`
or shell overrides. Never commit the local file.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL URL. Example credentials match the Compose database. Use a development role with permission to create a shadow database for `migrate dev`. |
| `NEXTAUTH_SECRET` | Unique session secret. Generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. |
| `NEXTAUTH_URL` | Public application origin. |
| `NEXT_PUBLIC_SITE_URL` | Optional metadata origin. |
| `LOGIN_LOG_INTERNAL_SECRET` | Internal login log authorization; defaults to the session secret. |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_ADMIN_NAME` | Initial administrator. Replace example credentials before seeding. |
| `SEED_USER_EMAIL`, `SEED_USER_PASSWORD`, `SEED_USER_NAME` | Optional demo user overrides. |
| `SEED_RESET_ADMIN_PASSWORD`, `SEED_RESET_USER_PASSWORD` | Set only to intentionally reset credentials on reseed. |
| `SEED_DEMO_DATA`, `SEED_DEMO_PASSWORD` | Optional synthetic test fixtures. Extra demo users and logs are written only when `SEED_DEMO_DATA=1`; a nonblank local-only password is then required. |
| `DOCS_STORAGE` | `fs` (default) or `s3`. S3 uses `DOCS_S3_BUCKET`, optional `DOCS_S3_PREFIX`, and `AWS_REGION`. |
| `AI_CREDENTIALS_KEY` | Optional 32-byte base64 AES-256-GCM key for encrypting AI provider credentials in serverless deployments (e.g. Vercel). Falls back to `.local/keys/credentials.json` on disk when unset. |
| `AI_RECONCILE_CRON_SECRET` | Optional bearer token for `GET`/`POST /api/ai/reconcile` from cron jobs. Leave unset to allow admin sessions only. |
| `AI_LIVE_TESTS`, `AI_LIVE_PROVIDER`, `AI_LIVE_MODEL`, `AI_LIVE_API_KEY`, `AI_LIVE_BASE_URL` | Optional local/CI-only variables for live AI integration tests (`npm run test:live`, `npm run ai:quality:live`). |
| `NODE_ENV`, `PORT`, `HOSTNAME`, `TIMEZONE` | Runtime settings. |

Run `npx prisma migrate dev` locally or `npx prisma migrate deploy` in production.
Check with `npx prisma migrate status`. Run `npm run db:seed` for initial users.
The standard seed only creates the configured administrator and demo user. It does not add the eight extra demo accounts or their login/activity logs unless `SEED_DEMO_DATA` is exactly `1`. The static MDX pages under `content/docs` are separate tracked files and are never written to the database or remote docs storage by the seed.

To opt in on a local development database, set a temporary password when prompted:

```powershell
$env:SEED_DEMO_DATA = "1"
$env:SEED_DEMO_PASSWORD = Read-Host "Local-only demo password"
npm run db:seed
Remove-Item Env:SEED_DEMO_DATA, Env:SEED_DEMO_PASSWORD
```

The opt-in seed upserts eight ordinary demo users and replaces only login/activity rows marked as belonging to this fixture. It creates 40 login rows and 30 file-activity rows. The password is hashed before storage and is never printed. Do not use a production database or production password for demo seeding.

For a workstation with an existing `.local/pg` cluster configured on port 57488:

```sh
pg_ctl -D .local/pg -o "-h 127.0.0.1 -p 57488" -l .local/pg.log start
pg_ctl -D .local/pg stop
```

These are separate start and stop commands. The cluster is local to the checkout.
Keep `.local` private and back it up before removing the checkout.

## AI Configuration

Admins configure providers, keys, models, priority, timeouts, editor limit and
local embeddings under `/dashboard/ai`. No provider is enabled by default.
Only Auto can switch providers. The editor defaults to 24,000 characters and
caps requests at 256 KiB. Limits: 5/minute and 60/day per admin, 200/day per provider.

The first credential save creates `.local/keys/credentials.json` in the server
working directory. Persist this directory across releases and share the same
key file across replicas before saving credentials. Protect it separately from
the database. For existing installations, migrate the previous keyring before
starting the app: `{"active":"v1","keys":{"v1":"<base64-encoded 32-byte key>"}}`.
Keep previous keys when rotating. Restoring versions never restores deleted keys.
OpenAI-compatible endpoints use public HTTPS. Private DNS answers and HTTP
redirects are rejected.

### AI ecosystem foundation

The additive `20261213170000_ai_ecosystem_foundation` migration creates a
separate provider registry, assignments per capability, and generation-scoped
index tables. The app's current dashboard, editor, and search continue using
their existing configuration. The new server-side registry supports OpenAI,
OpenAI-compatible services, Google Gemini, optional Ollama at
`http://127.0.0.1:11434/v1`, and optional Cohere (`COHERE`) for the `RERANK` capability.

The new lexical GIN index works on ordinary PostgreSQL. Embeddings, when
supplied by the indexing phase, can be stored as arrays without pgvector.
Install the `vector` extension separately only on deployments that will use
native vector retrieval. No extension is installed by the foundation migration.

## Documentation index

Select **Rebuild index** after initial deployment, external edits or interrupted jobs.
Editor writes enqueue reconciliation. Pending indexes return no passages.
`ai: false`, draft, private, hidden, unlisted and unpublished pages are excluded.
Executable MDX and JSX subtrees are skipped. Code blocks above 1,500 characters are omitted.

Text search is the default. For hybrid search, install PostgreSQL's `vector`
extension, provision a local Ollama embedding model, enter its name in the dashboard
and approve sending published passages and queries to `127.0.0.1:11434`.
Missing vectors or embedding errors fall back to text search.
