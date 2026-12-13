# Any Documentation — Technical Architecture & Engineering Overview

**Any Documentation** adalah platform dokumentasi dan *internal knowledge base* modern berbasis **Next.js 15 App Router**, **React 19**, **TypeScript**, **Fumadocs**, **PostgreSQL + Prisma**, dan **ekosistem AI multi-provider end-to-end** (Hybrid RAG Search, Streaming Ask AI dengan sitasi terverifikasi, Editor AI Copilot dengan proteksi struktur MDX, Observability, serta Knowledge Gap Analytics).

Dokumen ini merangkum arsitektur teknis, keputusan desain, keamanan, alur data, dan hasil pengujian proyek ini untuk keperluan *engineering showcase* maupun *onboarding*.

---

## 1. Sorotan Utama (Engineering Highlights)

| Area | Implementasi Teknis |
| :--- | :--- |
| **Core Stack** | Next.js `15.5.14` (App Router), React `19.3.1`, TypeScript `5.8`, Tailwind CSS `4`, shadcn/ui, Fumadocs `15.5`, Monaco & Tiptap Editor. |
| **Database & Storage** | PostgreSQL + Prisma `6.19` (9 migrasi terstruktur), abstraksi storage **Local FS** & **Amazon S3** (`DOCS_STORAGE=fs\|s3`). |
| **Multi-Provider AI Registry** | Pemisahan provider independen per kapabilitas (`CHAT`, `EMBEDDING`, `EDITOR`, `RERANK`) mendukung **OpenAI**, **Google Gemini**, **OpenAI-compatible** (Groq, OpenRouter, dll.), **Cohere**, dan **Local Ollama** via Vercel AI SDK v6. |
| **Hybrid RAG Pipeline** | PostgreSQL Full-Text Search (`to_tsvector('simple')` + *relaxed OR fallback*) digabung dengan Semantic Vector Search via **Reciprocal Rank Fusion (RRF, $k=60$)**, *page-aware boost*, dan **Reranking opsional** dengan fallback otomatis. |
| **Caching 2-Lapis** | **Exact Hash Cache** + **Semantic Response Cache** (*cosine similarity* $\ge 0{,}94$), terisolasi per `generationId`, `role`, dan `scope` (TTL 6 jam). |
| **Keamanan Berlapis** | Enkripsi kredensial **AES-256-GCM + AAD**, proteksi **SSRF** (*DNS public IP resolution* + `redirect: "error"`), kunci loopback Ollama, escaping delimiter XML anti *prompt-injection*, RBAC + ACL dokumen (`PUBLIC`, `AUTHENTICATED`, `ADMIN_ONLY`), dan *rate-limiting* berbasis PostgreSQL. |
| **Editor AI Copilot** | AI Enhance streaming dengan *diff preview* selektif, proteksi AST MDX (`checkMdx`), Auto-Frontmatter, Terjemahan ID ↔ EN, `/ai` Snippet Generator (Ringkas, Tabel, Kode, Mermaid), dan *Cross-Doc Drift Checker*. |
| **Observability & Self-Improving Docs** | Pencatatan latensi, token, cache hit, error (`AiMetricEvent`), feedback 👍/👎 (`AiFeedback`), deteksi **Knowledge Gaps** otomatis + *1-click Create Doc*, serta export **CSV / JSON / Golden Dataset**. |
| **Kualitas & CI** | **80/80** unit & contract tests lulus, coverage terfokus **91,32%**, benchmark retrieval CI terisolasi (`Recall@5` 100% ID/EN, `MRR` 93,75% ID / 100% EN, **0** pelanggaran ACL). |

---

## 2. Arsitektur Sistem Keseluruhan

```mermaid
flowchart TD
    User["Reader / Admin Browser"] --> NextApp["Next.js 15 App Router"]

    subgraph UI["Frontend Surfaces"]
        DocsUI["Fumadocs Reader + Search Bar"]
        AskAI["Ask AI Drawer (Streaming + Citations + History + Feedback)"]
        EditorUI["Split-View MDX Editor + AI Copilot"]
        AdminUI["Dashboard /dashboard/ai (Features, Connections, Index, Insights)"]
    end

    NextApp --> DocsUI
    NextApp --> AskAI
    NextApp --> EditorUI
    NextApp --> AdminUI

    subgraph API["Server Actions & Route Handlers"]
        SearchAPI["GET /api/search"]
        ChatAPI["POST /api/ai-chat + /threads + /feedback"]
        EnhanceAPI["POST /api/ai-enhance + /api/ai-editor-tools"]
        ReconcileAPI["GET/POST /api/ai/reconcile"]
        ExportAPI["GET /api/ai/insights/export"]
    end

    DocsUI --> SearchAPI
    AskAI --> ChatAPI
    EditorUI --> EnhanceAPI
    AdminUI --> ReconcileAPI
    AdminUI --> ExportAPI

    subgraph Core["AI & Knowledge Engine (src/lib/ai)"]
        Registry["Provider Registry + SSRF Guard"]
        Chunker["MDX AST Chunker (public.ts)"]
        Indexer["Blue-Green & Incremental Indexer"]
        Retrieval["Hybrid Retrieval (FTS + Vector + RRF + Rerank)"]
        Cache["2-Layer Cache (Exact + Semantic)"]
        Metrics["Metrics, Feedback & Knowledge Gaps"]
    end

    SearchAPI --> Retrieval
    ChatAPI --> Retrieval
    ChatAPI --> Cache
    ChatAPI --> Registry
    ChatAPI --> Metrics
    EnhanceAPI --> Registry
    ReconcileAPI --> Indexer
    Indexer --> Chunker

    subgraph Infra["Persistence & External Providers"]
        PG[("PostgreSQL (Prisma)")]
        Storage[("Docs Storage (Local FS / AWS S3)")]
        Keys[(".local/keys/credentials.json")]
        Providers["AI Providers (OpenAI / Gemini / Groq / OpenRouter / Cohere / Ollama)"]
    end

    Indexer --> PG
    Retrieval --> PG
    Cache --> PG
    Metrics --> PG
    Indexer --> Storage
    Registry --> Keys
    Registry --> Providers
```

---

## 3. Pipeline Hybrid RAG & Ask AI

Setiap pertanyaan di **Ask AI** melalui alur terstruktur agar jawaban tetap cepat, hemat token, akurat, dan tidak pernah membocorkan dokumen terbatas:

```mermaid
flowchart LR
    Q["User Question + History"] --> RW["Multi-Turn Query Rewrite"]
    RW --> ACL["Resolve Access Role (PUBLIC / AUTHENTICATED / ADMIN)"]
    ACL --> Lex["Lexical Search (FTS AND -> Relaxed OR Fallback)"]
    ACL --> Vec["Semantic Vector Search (Cosine Similarity)"]
    Lex --> RRF["RRF Fusion (k = 60)"]
    Vec --> RRF
    RRF --> Rev["Live Content Hash Verification"]
    Rev --> Boost["Page-Aware Boost (Active /docs Page)"]
    Boost --> RR["Optional Reranker (Cohere / OpenRouter + Fallback)"]
    RR --> CacheCheck{"Exact or Semantic Cache Hit?"}
    CacheCheck -- "Hit" --> StreamCache["Stream Cached Answer + Citations"]
    CacheCheck -- "Miss" --> LLM["Stream LLM Grounded Prompt (XML-Escaped)"]
    LLM --> SaveCache["Save Cache + Embedding + Thread + Metrics"]
    StreamCache --> SaveThread["Save Chat Thread + Cache Metric"]
```

### Detail Teknis Utama
1. **MDX AST Chunker ([src/lib/ai/mdx/public.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/mdx/public.ts)):**
   - Mem-parse MDX memakai `unified` / `@mdx-js/mdx` + `remark-gfm`.
   - Mempertahankan spasi inline (*paragraph, heading, strong, emphasis, link, tableCell*), melacak *heading breadcrumb* (`Parent > Child`), menghasilkan anchor konsisten, membuang komentar/ekspresi JSX eksekusi, dan memecah blok raksasa secara aman tanpa memotong *UTF-16 surrogate pairs*.
2. **Role-Based ACL Pre-Filtering ([src/lib/ai/retrieval.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/retrieval.ts)):**
   - Frontmatter dipetakan ke enum `DocumentVisibility` (`PUBLIC`, `AUTHENTICATED`, `ADMIN_ONLY`), sedangkan dokumen `draft`, `hidden`, `noindex`, atau `ai: false` tidak pernah masuk indeks.
   - Filter visibilitas diterapkan langsung di klausa `WHERE` SQL sebelum skor lexical/vector dihitung.
3. **Lexical FTS + Relaxed Conversational Fallback:**
   - Query pertama memakai `plainto_tsquery('simple', query)` untuk presisi tinggi.
   - Jika 0 hasil (misalnya pertanyaan bahasa percakapan seperti *"carikan dokumen mengenai alur kerja editor"*), sistem otomatis membersihkan *stopword* percakapan ID/EN dan menjalankan `to_tsquery('simple', 'alur | kerja | editor')` yang diurutkan berdasarkan `ts_rank`.
4. **Vector Search & Optional `pgvector` Upgrade:**
   - Secara default vektor disimpan sebagai `DOUBLE PRECISION[]` (`Float[]`) dengan *exact cosine similarity* via `CROSS JOIN LATERAL unnest(...)` agar bekerja mulus pada PostgreSQL standar (termasuk CI `postgres:16`) tanpa ekstensi wajib.
   - Untuk skala >10.000 chunk di produksi, tersedia [scripts/enable-pgvector.sql](file:///d:/Codingan/JavaScript/any-documentation/scripts/enable-pgvector.sql) untuk mengaktifkan `pgvector` + *partial HNSW index* per dimensi (`WHERE "dimensions" = 768 | 1536 | 2048`).
5. **Blue-Green & Incremental Indexing ([src/lib/ai/indexer.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/indexer.ts)):**
   - Setiap rebuild membangun `AiIndexGeneration` baru (`BUILDING`), menggunakan ulang vektor chunk yang kontennya tidak berubah (*SHA-256 content cache*), lalu menukar status `ACTIVE` secara atomik dalam satu transaksi database.
   - Mendukung targeted single-file sync saat admin menyimpan dari editor, serta endpoint cron/admin `POST /api/ai/reconcile`.
6. **Streaming Sitasi Per Pesan ([src/lib/ai/chat.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/chat.ts), [src/components/ai/ask-ai-drawer.tsx](file:///d:/Codingan/JavaScript/any-documentation/src/components/ai/ask-ai-drawer.tsx)):**
   - Menggunakan Vercel AI SDK `createUIMessageStream` dengan custom data part `type: "data-citations"`, sehingga sitasi tertanam per pesan asisten dan tidak saling menimpa pada percakapan multi-turn.
   - Pengguna yang login otomatis mendapatkan penyimpanan riwayat percakapan (`AiChatThread` & `AiChatMessage`) baik untuk jawaban fresh maupun *cache hit*.

---

## 4. Editor AI Copilot & Proteksi MDX

Di halaman `/editor/create` dan `/editor/edit/[...slug]`, admin memiliki dua lapis bantuan AI:

1. **AI Enhancement + Selective Diff Review (`/api/ai-enhance`):**
   - Mode **Fix Syntax & Format**, **Tidy Format**, dan **Improve Content** dengan dukungan *AI Context* opsional (pencarian otomatis halaman terkait atau hingga 3 slug referensi manual).
   - Setiap output melewati **`checkMdx()`** ([src/lib/ai/mdx/index.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/mdx/index.ts)) yang memverifikasi AST sehingga frontmatter YAML, blok kode, inline code, URL, dan komponen JSX/MDX dijamin tidak rusak (termasuk normalisasi CRLF Windows).
   - Perubahan ditampilkan dalam *diff preview* per hunk (`planChanges` / `selectChanges`) lengkap dengan tombol **Undo AI changes**.
2. **Editor AI Copilot (`/api/ai-editor-tools`, [ai-tools-panel.tsx](file:///d:/Codingan/JavaScript/any-documentation/src/app/editor/_components/ai-tools-panel.tsx)):**
   - **`/ai` Snippet Generator:** *Ringkas*, *Ubah jadi Tabel*, *Contoh Kode*, *Diagram Mermaid*, dan *Perjelas* — siap sisip langsung ke editor.
   - **Auto-Frontmatter:** menghasilkan `title`, `description`, dan `tags` otomatis dari isi draft.
   - **Translate ID ↔ EN:** terjemahan utuh dengan pengecekan struktur MDX (`checkMdx`).
   - **Cross-Doc Drift Checker:** mengekstrak *env var*, rute `/api/...`, dan simbol kode dari draft aktif lalu mencari halaman lain di indeks yang mungkin perlu ikut diperbarui.

---

## 5. Dashboard Operasional & Knowledge Gap Loop

Halaman `/dashboard/ai` ditata dalam **4 tab terfokus**:

1. **`Features`:** Penugasan koneksi, Model ID, Dimensions, Temperature, dan Max Tokens untuk `Ask AI`, `Embedding`, `Editor`, dan `Reranking`, masing-masing dilengkapi tombol **`Test config`** (uji live sebelum simpan, termasuk deteksi otomatis dimensi vektor aktual untuk Embedding).
2. **`Connections`:** Tambah koneksi provider baru, lihat pemakaian tiap koneksi, **Test** konektivitas + latensi, **Rotate key**, dan **Delete** dengan dialog konfirmasi.
3. **`Index & Limits`:** Status generasi indeks (`Hybrid` / `Text only` / `Update pending`), **Rebuild index** dengan toast notifikasi status, batas karakter editor, dan opsi fallback Ollama lokal.
4. **`Insights`:**
   - Metrik 7 hari terakhir (total panggilan AI, rata-rata latensi, *chat cache hit rate*, total token, breakdown per stage).
   - **Knowledge Gaps:** otomatis menangkap pertanyaan Ask AI yang menghasilkan `0 passages`, jawaban *"tidak tersedia"*, atau feedback 👎 — lengkap dengan tombol **Create doc** (`/editor/create?topic=...` dengan starter MDX otomatis) dan **Resolve** berkonfirmasi.
   - **Export Admin:** unduh laporan **CSV**, **JSON**, atau **Golden Dataset** (`GET /api/ai/insights/export?format=golden|csv|json`) untuk evaluasi kualitas retrieval berkelanjutan.

---

## 6. Desain Keamanan (Security-by-Design)

- **Enkripsi Kredensial di Server ([src/lib/ai/credentials.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/credentials.ts)):** API key dienkripsi dengan **AES-256-GCM** menggunakan *Additional Authenticated Data* (`AAD`) terikat pada `(keyVersion, provider, endpoint)` dengan keyring di `.local/keys/credentials.json` (mendukung rotasi key).
- **Proteksi SSRF & Redirect ([src/lib/ai/safe-endpoint.ts](file:///d:/Codingan/JavaScript/any-documentation/src/lib/ai/safe-endpoint.ts)):**
  - Endpoint `OPENAI_COMPATIBLE` wajib HTTPS publik (menolak IP literal, `.local`, `.internal`, `localhost`, kredensial URL, dan DNS yang mengarah ke IP privat/loopback/link-local `169.254.169.254` via custom `undici` dispatcher).
  - Seluruh request remote dipaksa `redirect: "error"` dan `cache: "no-store"`.
  - `OLLAMA` dikunci permanen ke `http://127.0.0.1:11434/v1`; `COHERE` dikunci ke `https://api.cohere.com/v2` dan tidak bisa dipakai untuk `CHAT`/`EDITOR`/`EMBEDDING`.
- **Prompt Injection Defense:** Seluruh konten sumber dan path halaman di-escape delimiter XML (`<`, `>`, `&`) sebelum dibungkus `<doc_source>` / `<page>`, dengan instruksi sistem agar memperlakukan dokumen sebagai data tak tepercaya.
- **Rate Limiting & Bounded Payload:** Bucket rate-limit berbasis PostgreSQL (`AiEnhancementRateLimitBucket`) per user/IP dan per provider, plus pembacaan body JSON terikat batas byte (`readBoundedJson`).
- **Privasi Feedback:** Feedback 👍/👎 hanya tersimpan di PostgreSQL lokal dan tidak pernah dikirim ke provider AI eksternal.

---

## 7. Skema Database & API Surface

### Model AI Utama di [prisma/schema.prisma](file:///d:/Codingan/JavaScript/any-documentation/prisma/schema.prisma)
- **Konfigurasi:** `AiProviderConnection`, `AiProviderAssignment`, `AiIndexState`
- **Indeks & Vektor:** `AiIndexGeneration`, `AiIndexedPassage` (dengan GIN `to_tsvector` index), `AiPassageEmbedding` (dengan constraint cek dimensi)
- **Ask AI & Cache:** `AiResponseCache` (exact hash + `embedding` semantik), `AiChatThread`, `AiChatMessage`
- **Observability & Analytics:** `AiMetricEvent`, `AiFeedback`, `AiKnowledgeGap`, `AiEnhancementRateLimitBucket`

### Endpoint API AI
| Method & Path | Akses | Fungsi |
| :--- | :--- | :--- |
| `GET /api/search` | Publik | Pencarian hybrid/keyword Fumadocs (rate-limited 40 req/menit, opsional `?rerank=1`). |
| `POST /api/ai-chat` | Publik / Login | Ask AI streaming + sitasi + 2-layer cache + simpan thread + deteksi knowledge gap. |
| `GET/DELETE /api/ai-chat/threads` | Login | Membaca & menghapus riwayat percakapan milik user. |
| `POST /api/ai-chat/feedback` | Publik / Login | Mencatat feedback 👍/👎 (dan knowledge gap untuk 👎). |
| `GET/POST /api/ai-enhance` | Admin | AI Enhance editor streaming + diff plan + proteksi MDX. |
| `POST /api/ai-editor-tools` | Admin | Auto-Frontmatter, Translate ID ↔ EN, `/ai` Snippet, dan Cross-Doc Drift Check. |
| `GET/POST /api/ai/reconcile` | Admin / Cron Bearer | Cek status generasi indeks & trigger rebuild/reconcile + purge cache. |
| `GET /api/ai/insights/export` | Admin | Export feedback & knowledge gaps dalam format `golden`, `csv`, atau `json`. |

---

## 8. Pengujian, Coverage & Evaluasi CI

Pipeline CI ([.github/workflows/ci.yml](file:///d:/Codingan/JavaScript/any-documentation/.github/workflows/ci.yml)) menjalankan verifikasi penuh pada setiap push/PR menggunakan PostgreSQL 16 terisolasi:

| Verifikasi | Command | Hasil |
| :--- | :--- | :--- |
| **Unit & Contract Tests** | `npm test` | **80 / 80 lulus** (registry, SSRF guard, MDX chunker, RRF, rerank, chat stream, semantic cache, editor tools, ACL visibility). |
| **Focused AI Coverage** | `npm run test:coverage` | **91,32%** lines & statements, **80,31%** branches, **95,79%** functions. |
| **Retrieval Benchmark CI** | `npm run retrieval:eval` | **Recall@5:** 100% (ID) & 100% (EN) · **MRR:** 93,75% (ID) & 100% (EN) · **ACL Violations:** 0. |
| **Static Checks & Build** | `npm run type-check`, `npm run lint`, `npm run build` | Lulus bersih (26/26 static pages terbentuk). |

---

## 9. Peta Direktori Kunci

```text
├── prisma/
│   ├── schema.prisma                   # Skema lengkap User, Logs, dan AI Ecosystem
│   └── migrations/                     # 9 migrasi SQL terstruktur
├── scripts/
│   ├── retrieval-eval.ts               # Benchmark CI ID/EN + ACL canary test
│   ├── ai-quality-eval.ts              # Evaluasi kualitas live AI Enhance
│   └── enable-pgvector.sql             # Skrip opsional upgrade HNSW pgvector
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── ai-chat/                # Streaming Ask AI, threads, feedback
│   │   │   ├── ai-enhance/             # Streaming Editor AI Enhance
│   │   │   ├── ai-editor-tools/        # Frontmatter, Translate, /ai Snippet, Drift Check
│   │   │   ├── ai/reconcile/           # Admin/Cron index reconcile endpoint
│   │   │   ├── ai/insights/export/     # Export Golden Dataset / CSV / JSON
│   │   │   └── search/                 # Hybrid search endpoint
│   │   ├── dashboard/ai/               # UI Konfigurasi AI (4 tab + Test Config + Insights)
│   │   └── editor/                     # Split-view MDX editor + AI Copilot + ?topic prefill
│   ├── components/ai/
│   │   └── ask-ai-drawer.tsx           # Drawer Ask AI (scope toggle, sitasi, riwayat, feedback)
│   └── lib/
│       ├── ai/                         # registry, retrieval, indexer, rerank, chat, cache, metrics, editor-tools, mdx
│       └── ai-enhance/                 # handler, prompt, rate-limit, editor-context
└── tests/                              # 12 suite unit & contract test (80 test cases)
```
