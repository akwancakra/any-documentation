"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Check,
  Copy,
  FileSearch,
  Languages,
  Loader2,
  Sparkles,
  Tags,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import type { InlinePreset } from "@/lib/ai/editor-tools";

interface AiToolsPanelProps {
  content: string;
  currentPath?: string;
  aiEnabled: boolean;
  onReplaceContent: (nextContent: string) => void;
  onInsertSnippet: (snippet: string) => void;
}

type DriftMatch = {
  url: string;
  title: string;
  heading: string;
  excerpt: string;
  term: string;
};

export function AiToolsPanel({
  content,
  currentPath,
  aiEnabled,
  onReplaceContent,
  onInsertSnippet,
}: AiToolsPanelProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  // Inline /ai state
  const [preset, setPreset] = useState<InlinePreset>("summarize");
  const [inlineInput, setInlineInput] = useState("");
  const [inlineInstruction, setInlineInstruction] = useState("");
  const [snippet, setSnippet] = useState("");
  const [copied, setCopied] = useState(false);

  // Drift checker state
  const [driftTerms, setDriftTerms] = useState<string[]>([]);
  const [driftMatches, setDriftMatches] = useState<DriftMatch[]>([]);

  async function callTool(payload: Record<string, unknown>) {
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const res = await fetch("/api/ai-editor-tools", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Permintaan AI gagal.");
        return null;
      }
      return data;
    } catch {
      setError("Koneksi ke server AI gagal.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function runFrontmatter() {
    const data = await callTool({ action: "frontmatter", content });
    if (data?.updatedContent) {
      onReplaceContent(data.updatedContent);
      setStatus(`Frontmatter diperbarui: "${data.title}"`);
    }
  }

  async function runTranslate(targetLang: "id" | "en") {
    const data = await callTool({ action: "translate", content, targetLang });
    if (data?.content) {
      onReplaceContent(data.content);
      setStatus(
        data.mdxPreserved
          ? `Terjemahan ke ${targetLang.toUpperCase()} selesai (struktur MDX terjaga).`
          : `Terjemahan selesai — periksa kembali blok kode/komponen MDX.`,
      );
    }
  }

  async function runInline() {
    const data = await callTool({
      action: "inline",
      preset,
      selection: inlineInput.trim() || content.slice(0, 3000),
      instruction: inlineInstruction,
    });
    if (data?.snippet) {
      setSnippet(data.snippet);
      setStatus("Snippet siap disisipkan.");
    }
  }

  async function runDrift() {
    const data = await callTool({ action: "drift", content, currentPath });
    if (data) {
      setDriftTerms(data.terms ?? []);
      setDriftMatches(data.matches ?? []);
      setStatus(
        data.matches?.length
          ? `Ditemukan ${data.matches.length} referensi terkait di halaman lain.`
          : "Tidak ditemukan halaman lain yang merujuk istilah yang sama.",
      );
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="default"
          className="fixed bottom-6 left-6 z-50 gap-1.5 rounded-full px-4 shadow-lg ring-1 ring-border"
        >
          <Sparkles className="h-4 w-4" aria-hidden="true" />
          AI Copilot
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            Editor AI Copilot
          </DialogTitle>
          <DialogDescription>
            Auto-frontmatter, terjemahan ID ↔ EN, generator blok MDX/Mermaid, dan cek konsistensi lintas dokumen.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto px-6 pb-6">
        <Tabs defaultValue="inline" className="space-y-4">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="inline" className="gap-1.5 text-xs">
              <Wand2 className="h-3.5 w-3.5" aria-hidden="true" /> /ai Snippet
            </TabsTrigger>
            <TabsTrigger value="frontmatter" className="gap-1.5 text-xs">
              <Tags className="h-3.5 w-3.5" aria-hidden="true" /> Frontmatter
            </TabsTrigger>
            <TabsTrigger value="translate" className="gap-1.5 text-xs">
              <Languages className="h-3.5 w-3.5" aria-hidden="true" /> Translate
            </TabsTrigger>
            <TabsTrigger value="drift" className="gap-1.5 text-xs">
              <FileSearch className="h-3.5 w-3.5" aria-hidden="true" /> Drift Check
            </TabsTrigger>
          </TabsList>

          <TabsContent value="inline" className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["summarize", "Ringkas"],
                  ["to-table", "Ubah jadi Tabel"],
                  ["code-example", "Contoh Kode"],
                  ["mermaid", "Diagram Mermaid"],
                  ["clarify", "Perjelas"],
                ] as const
              ).map(([key, label]) => (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={preset === key ? "default" : "outline"}
                  onClick={() => setPreset(key)}
                >
                  {label}
                </Button>
              ))}
            </div>
            <textarea
              aria-label="Teks atau topik untuk AI snippet"
              rows={3}
              value={inlineInput}
              onChange={e => setInlineInput(e.target.value)}
              placeholder="Tempel paragraf/konsep di sini (kosongkan untuk memakai isi draft saat ini)…"
              className="w-full rounded-md border border-input bg-background p-2.5 text-sm"
            />
            <input
              aria-label="Instruksi tambahan"
              value={inlineInstruction}
              onChange={e => setInlineInstruction(e.target.value)}
              placeholder="Instruksi tambahan (opsional)…"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
            <Button type="button" size="sm" disabled={busy || !aiEnabled} onClick={() => void runInline()}>
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Generate snippet
            </Button>
            {snippet && (
              <div className="space-y-2 rounded-lg border bg-muted/40 p-3">
                <pre className="max-h-48 overflow-auto whitespace-pre-wrap text-xs">{snippet}</pre>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onInsertSnippet(`\n\n${snippet}\n`);
                      setOpen(false);
                    }}
                  >
                    Sisipkan ke editor
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      await navigator.clipboard.writeText(snippet).catch(() => {});
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    Salin
                  </Button>
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="frontmatter" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Menghasilkan <code>title</code> dan <code>description</code> otomatis berdasarkan isi dokumen lalu menerapkannya ke frontmatter YAML.
            </p>
            <Button type="button" disabled={busy || !aiEnabled} onClick={() => void runFrontmatter()}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Generate &amp; terapkan frontmatter
            </Button>
          </TabsContent>

          <TabsContent value="translate" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Menerjemahkan seluruh dokumen dengan menjaga blok kode, URL, dan komponen MDX (<code>checkMdx</code>).
            </p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={busy || !aiEnabled} onClick={() => void runTranslate("en")}>
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Translate ke English (EN)
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy || !aiEnabled}
                onClick={() => void runTranslate("id")}
              >
                {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Terjemahkan ke Indonesia (ID)
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="drift" className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Mencari halaman lain di indeks yang menyebut env var, endpoint <code>/api/...</code>, atau simbol kode yang sama dengan draft ini agar tetap konsisten saat diperbarui.
            </p>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void runDrift()}>
              {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Cek referensi di dokumen lain
            </Button>
            {driftTerms.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {driftTerms.map(term => (
                  <Badge key={term} variant="secondary" className="font-mono text-[11px]">
                    {term}
                  </Badge>
                ))}
              </div>
            )}
            {driftMatches.length > 0 && (
              <ul className="max-h-56 divide-y overflow-auto rounded-lg border text-xs">
                {driftMatches.map((m, i) => (
                  <li key={`${m.url}-${i}`} className="space-y-1 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <Link href={m.url} target="_blank" className="font-medium text-primary hover:underline">
                        {m.title} ({m.url})
                      </Link>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {m.term}
                      </Badge>
                    </div>
                    <p className="line-clamp-2 text-muted-foreground">{m.excerpt}</p>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>

        {!aiEnabled && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Fitur generatif memerlukan capability <strong>Editor</strong> di Dashboard → AI Configuration (Drift Check tetap bisa jalan tanpa LLM).
          </p>
        )}
        {status && (
          <p role="status" className="text-xs font-medium text-green-700 dark:text-green-400">
            {status}
          </p>
        )}
        {error && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error}
          </p>
        )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
