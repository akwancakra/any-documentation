# Pencarian dokumentasi

## Reranking dan metrik

Setelah migrasi `20261213180000_ai_cohere`, tambahkan koneksi Cohere di `/dashboard/ai`
dan pilih koneksinya di **Reranking** bersama ID model. Pilih **Disabled** untuk berhenti.
Mode hybrid dan semantik pada indeks generasi mengirim kueri dan maksimal 20 potongan
publik yang masih valid ke Cohere jika ada setidaknya dua kandidat. Permintaan ini
bisa berbayar, termasuk sebelum pengecekan cache chat. Mode keyword melewatinya.
Jika respons tidak valid atau melewati tiga detik, pencarian memakai urutan awal.

Log JSON `ai.metric` di stdout memuat tahap, hasil, latensi dalam milidetik, serta
token yang dilaporkan chat dan embedding. Isi dokumen, pertanyaan, dan kunci tidak dicatat.

CI menjalankan `npm run retrieval:eval` setelah `npx prisma migrate deploy` pada
database PostgreSQL lokal baru bernama `retrieval_eval` dengan `DOCS_STORAGE=fs`.
Gunakan database sekali pakai yang sama untuk pengujian lokal: skrip mengisi indeks
dan satu potongan khusus admin. Untuk tiap bahasa, minimal Recall@5 0,85 dan MRR
0,70, dengan nol kebocoran akses. Benchmark menguji fallback teks pada dokumen repo;
kontrak Cohere diuji dengan respons simulasi dalam `npm test`.

## Ask AI

Setelah migrasi dan pengindeksan di bawah, gunakan `setProviderAssignment` dengan `capability: "CHAT"`, `providerId` dan `modelId` dari koneksi server. Assignment editor tidak mengaktifkan chat. Embedding opsional. Buka `/docs`, pilih **Ask AI** dan coba “Konfigurasi provider AI”. Tautan S1, S2, dan seterusnya membuka bagian dokumen yang digunakan untuk jawaban itu.

`POST /api/ai-chat` tersedia untuk tamu dan pengguna masuk. Proxy harus menimpa `X-Real-IP` dan `X-Forwarded-For`. Tanpa IP, tamu berbagi kuota. Batas per identitas: 5 permintaan per menit dan 60 per hari, dengan 200 percobaan per hari untuk seluruh chat. HTTP 429 berarti batas tercapai, 503 berarti belum ada assignment CHAT.

Pertanyaan dibatasi 2.000 karakter. Drawer mengirim halaman aktif dan maksimal lima pesan terakhir. Provider chat menerima konteks itu beserta maksimal lima kutipan publik saat ada hasil. Tanpa sumber, jawaban lokal dikirim tanpa generasi. Riwayat hanya ada di memori halaman. Gunakan **Percakapan baru** untuk menghapusnya.

## Menyiapkan indeks

Terapkan migrasi Prisma Fase 1 (`npx prisma migrate deploy`), lalu pilih **Rebuild index** di `/dashboard/ai`. Tanpa konfigurasi embedding, indeks memakai pencarian teks PostgreSQL. Jika opsi lokal lama diaktifkan tanpa assignment, jalur Ollama lama tetap dipakai.

Untuk pencarian semantik, gunakan `createProviderConnection` dan `setProviderAssignment` dari `src/lib/ai/provider-store.ts` di sisi server. Pilih `capability: "EMBEDDING"`, `providerId`, `modelId`, dan `dimensions` sesuai keluaran model. Setelah mengganti assignment, bangun ulang indeks. Pengaturan provider editor tidak otomatis mengaktifkan embedding.

Provider yang dipilih menerima judul, hierarki bagian, teks publik (termasuk kode), dan kueri pencarian. Gunakan `ai: false` di frontmatter untuk mengecualikan halaman dari indeks AI. Halaman publik itu masih bisa ditemukan lewat pencarian teks langsung. Dokumen privat, tersembunyi, dan draf tidak disertakan dalam pencarian publik.

## Cek API

- `/api/search?query=editor&mode=keyword` tidak memanggil provider.
- `/api/search?q=menulis%20panduan&mode=semantic&limit=5` memakai kemiripan kosinus.
- `/api/search?query=editor&mode=hybrid&tag=/docs/editor-workflow` menggabungkan peringkat teks dan vektor dengan RRF (k=60). Hybrid adalah mode default.

Respons tetap berupa array halaman. Periksa header `X-Search-Mode` untuk melihat mode aktual. Tanpa kueri, API menampilkan daftar halaman. Batas kueri nonkosong adalah 40 per menit per IP per proses; atur proxy agar menimpa header IP klien. Tanpa header, pengunjung berbagi satu kuota. `limit` atau `topK` opsional, maksimum 20 halaman bila diberikan.

Indeks generasi baru memakai array PostgreSQL tanpa mewajibkan pgvector. Perhitungan kosinus memindai vektor generasi aktif secara langsung. Pembangunan ulang memakai kembali embedding untuk input identik pada koneksi, model, dan dimensi yang sama. Jika embedding gagal saat pengindeksan, indeks teks diterbitkan; bangun ulang setelah provider pulih. Jika hanya kueri yang gagal, pencarian teks tetap tersedia.
## Configure the editor, Ask AI and embeddings

After applying the foundation migration, open `/dashboard/ai` as an admin. Add a connection once, then select it and a model separately for each task. OpenAI-compatible services require a public HTTPS base URL; other providers use their built-in endpoints. Leave the connection empty and save to clear an assignment.

- **Editor:** an assignment overrides the legacy provider order. Clearing it restores legacy selection. OpenAI-compatible models use the OpenAI slot in the editor.
- **Ask AI:** the public drawer uses the assigned model, with a maximum of 2,048 output tokens. Clearing the assignment disables answers.
- **Embedding:** enter the model's output dimensions. Saving triggers indexing and can incur provider costs. With no assignment the local preference applies, otherwise search uses text alone.

In the editor, expand **AI context** before generating a draft. Enter up to three public slugs such as `editor-workflow, markdown-basics` (two passages per page), or enable automatic search for up to three additional passages. Both are off by default. Automatic search can send a draft excerpt to the embedding service; the editor model receives the references and the draft. The current page, unavailable documents and pages excluded from AI are skipped. Check the proposed changes before applying them.
## Response cache and storage reconciliation

Ask AI caches completed single-question answers in PostgreSQL for six hours. Retrieval still checks the current public sources before replay, so query embedding costs may still apply. Cache entries vary by exact trimmed input, page, signed-in identity and role (guests share the public scope), generation, source passages and chat assignment. Follow-ups, interrupted streams, empty results and legacy local indexes bypass the cache. Hits stream fresh citations and cached text without spending a chat generation attempt. Expiry blocks reuse immediately; run reconciliation to remove expired rows.

Editor writes queue a persistent revision before the post-response worker runs. A single canonical save or delete can reuse unaffected passages. Overlapping changes, folder edits, moves and renames fall back to scanning the configured filesystem or S3 storage. A successful snapshot replaces the old generation atomically. A failed scan can be retried.

For external edits, schedule an authenticated POST to `/api/ai/reconcile` on your own scheduler. Set `AI_RECONCILE_CRON_SECRET` on the server and scheduler to the same random secret. Without it, only an admin session is accepted (POST requires a same-origin browser request). GET reports the index state and recent generations. Example for a shell with `APP_URL` and the secret already exported:

```sh
curl --fail -H "Authorization: Bearer $AI_RECONCILE_CRON_SECRET" "$APP_URL/api/ai/reconcile"
curl --fail -H "Authorization: Bearer $AI_RECONCILE_CRON_SECRET" \
  -H 'Content-Type: application/json' -d '{"mode":"incremental","purgeCache":true}' \
  "$APP_URL/api/ai/reconcile"
```

Incremental mode skips unchanged snapshots. Use `blue-green` to force a fresh snapshot; matching embeddings can still be reused. Purging removes expired or archived-generation responses. No scheduler is installed by the application.
