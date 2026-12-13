"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import {
  ArrowUp,
  BookOpen,
  Copy,
  History,
  Loader2,
  RotateCcw,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import type { DocsMessage } from "@/lib/ai/chat";

type SavedThread = {
  id: string;
  title: string | null;
  pageSlug: string | null;
  updatedAt: string;
  messages: {
    id: string;
    role: "user" | "assistant";
    content: string;
    citations?: { refId: string; title: string; section: string; url: string }[] | null;
  }[];
};

function textOf(message: DocsMessage) {
  return message.parts.filter(part => part.type === "text").map(part => part.text).join("");
}

export function AskAiDrawer() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [scope, setScope] = useState<"all" | "page">("all");
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [showHistory, setShowHistory] = useState(false);
  const [threads, setThreads] = useState<SavedThread[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);
  const [ratings, setRatings] = useState<Record<string, "up" | "down">>({});

  const scopeRef = useRef(scope);
  const threadIdRef = useRef(threadId);
  scopeRef.current = scope;
  threadIdRef.current = threadId;

  const viewport = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<DocsMessage>({
        api: "/api/ai-chat",
        prepareSendMessagesRequest: ({ messages }) => {
          const recent = [];
          for (const message of messages.slice(-5).reverse()) {
            const content = textOf(message).slice(0, 4000);
            if (!content.trim() || message.role !== (recent.length % 2 ? "assistant" : "user")) break;
            recent.unshift({ role: message.role, content });
          }
          if (recent[0]?.role === "assistant") recent.shift();
          return {
            body: {
              page: window.location.pathname,
              scope: scopeRef.current,
              threadId: threadIdRef.current,
              messages: recent,
            },
          };
        },
        async fetch(url, options) {
          const response = await fetch(url, options);
          if (response.status === 429) throw Error("Batas pertanyaan tercapai. Coba lagi nanti.");
          if (response.status === 503) throw Error("Ask AI belum dikonfigurasi oleh admin.");
          return response;
        },
      }),
    [],
  );

  const { messages, sendMessage, regenerate, stop, status, error, setMessages, clearError } = useChat<DocsMessage>({
    transport,
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    const node = viewport.current;
    if (node && follow.current) node.scrollTop = node.scrollHeight;
  }, [messages, open, status]);

  async function loadHistory() {
    setLoadingHistory(true);
    try {
      const res = await fetch("/api/ai-chat/threads", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as { threads: SavedThread[] };
        setThreads(data.threads ?? []);
      }
    } catch {
      // Ignore history load errors
    } finally {
      setLoadingHistory(false);
    }
  }

  function openThread(thread: SavedThread) {
    const restored: DocsMessage[] = thread.messages.map(m => ({
      id: m.id,
      role: m.role,
      parts: [
        ...(m.role === "assistant" && Array.isArray(m.citations)
          ? [{ type: "data-citations" as const, data: m.citations }]
          : []),
        { type: "text" as const, text: m.content },
      ],
    }));
    setThreadId(thread.id);
    setMessages(restored);
    clearError();
    setShowHistory(false);
    setNotice("Percakapan dimuat.");
  }

  async function removeThread(id: string) {
    if (deletingThreadId) return;
    setDeletingThreadId(id);
    try {
      await fetch(`/api/ai-chat/threads?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      setThreads(prev => prev.filter(t => t.id !== id));
      if (threadId === id) setThreadId(undefined);
    } finally {
      setDeletingThreadId(null);
    }
  }

  async function sendFeedback(messageId: string, query: string, answerPreview: string, rating: "up" | "down") {
    if (ratings[messageId]) return;
    setRatings(prev => ({ ...prev, [messageId]: rating }));
    try {
      const res = await fetch("/api/ai-chat/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          answerPreview,
          pageSlug: window.location.pathname,
          rating,
          threadId,
          messageId,
        }),
      });
      if (res.ok) {
        setNotice(rating === "up" ? "Terima kasih atas masukan positifnya." : "Masukan dicatat untuk perbaikan docs.");
      }
    } catch {
      // Non-blocking feedback
    }
  }

  function ask(value: string) {
    if (busy || !value.trim()) return;
    follow.current = true;
    setShowHistory(false);
    setInput("");
    setNotice("");
    void sendMessage({ text: value.trim() });
  }

  return (
    <Sheet
      open={open}
      onOpenChange={value => {
        if (!value && busy) void stop();
        setOpen(value);
      }}
    >
      <SheetTrigger asChild>
        <Button className="fixed right-5 bottom-[max(1.25rem,env(safe-area-inset-bottom))] z-30 h-11 rounded-full px-5 shadow-md">
          <Sparkles aria-hidden /> Ask AI
        </Button>
      </SheetTrigger>
      <SheetContent className="h-dvh w-full gap-0 sm:max-w-lg motion-reduce:animate-none! motion-reduce:transition-none">
        <SheetHeader className="border-b px-5 pr-12 pb-3">
          <div className="flex items-center justify-between gap-2">
            <SheetTitle>Ask AI</SheetTitle>
            <Button
              type="button"
              size="sm"
              variant={showHistory ? "secondary" : "ghost"}
              onClick={() => {
                const next = !showHistory;
                setShowHistory(next);
                if (next) void loadHistory();
              }}
              className="h-8 gap-1.5 text-xs"
            >
              <History className="h-3.5 w-3.5" aria-hidden />
              Riwayat
            </Button>
          </div>
          <SheetDescription>
            Jawaban berdasarkan dokumentasi. Periksa sumber sebelum menerapkannya.
          </SheetDescription>
          <div className="flex items-center gap-1.5 pt-2" role="group" aria-label="Cakupan pencarian">
            <Button
              type="button"
              size="sm"
              variant={scope === "all" ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScope("all")}
            >
              Semua docs
            </Button>
            <Button
              type="button"
              size="sm"
              variant={scope === "page" ? "secondary" : "ghost"}
              className="h-7 px-2.5 text-xs"
              onClick={() => setScope("page")}
            >
              Halaman ini saja
            </Button>
          </div>
        </SheetHeader>

        {showHistory ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-5 text-sm">
            <p className="font-medium">Riwayat Percakapan</p>
            {loadingHistory ? (
              <p className="text-muted-foreground">Memuat riwayat…</p>
            ) : threads.length === 0 ? (
              <p className="text-muted-foreground">
                Belum ada riwayat tersimpan (riwayat otomatis tersimpan saat kamu login).
              </p>
            ) : (
              <ul className="space-y-2">
                {threads.map(thread => (
                  <li
                    key={thread.id}
                    className="flex items-center justify-between gap-2 rounded-lg border p-3 hover:bg-muted/50"
                  >
                    <button
                      type="button"
                      onClick={() => openThread(thread)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="truncate font-medium">{thread.title || "Percakapan tanpa judul"}</p>
                      <p className="text-xs text-muted-foreground">
                        {thread.messages.length} pesan · {new Date(thread.updatedAt).toLocaleDateString()}
                      </p>
                    </button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          disabled={deletingThreadId === thread.id}
                          aria-label="Hapus percakapan"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                        >
                          {deletingThreadId === thread.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          )}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Hapus riwayat percakapan?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Percakapan &ldquo;{thread.title || "tanpa judul"}&rdquo; akan dihapus permanen.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Batal</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => void removeThread(thread.id)}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Hapus
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <div
            ref={viewport}
            className="min-h-0 flex-1 space-y-6 overflow-y-auto overscroll-contain p-5 text-sm"
            onScroll={({ currentTarget: n }) => {
              follow.current = n.scrollHeight - n.scrollTop - n.clientHeight < 60;
            }}
          >
            {!messages.length && (
              <div className="space-y-3 pt-6">
                <p className="text-lg font-medium">Apa yang ingin kamu pelajari?</p>
                {["Konfigurasi provider AI", "Alur kerja editor", "Frontmatter"].map(topic => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => ask(topic)}
                    className="block w-full rounded-lg border p-3 text-left hover:bg-muted"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            )}
            {messages.map((message, index) => {
              const text = textOf(message);
              if (message.role === "user")
                return (
                  <p
                    key={message.id}
                    className="ml-auto w-fit max-w-[90%] rounded-2xl bg-muted px-4 py-3 whitespace-pre-wrap break-words"
                  >
                    {text}
                  </p>
                );
              const prevUserMsg = messages
                .slice(0, index)
                .reverse()
                .find(m => m.role === "user");
              const pairedQuery = prevUserMsg ? textOf(prevUserMsg) : "";
              const rated = ratings[message.id];
              return (
                <article key={message.id} className="space-y-3">
                  <div className="prose prose-sm dark:prose-invert max-w-none overflow-x-auto break-words">
                    <Markdown
                      skipHtml
                      remarkPlugins={[remarkGfm]}
                      disallowedElements={["img", "a", "input"]}
                      unwrapDisallowed
                    >
                      {text}
                    </Markdown>
                  </div>
                  {message.parts.map(
                    (part, i) =>
                      part.type === "data-citations" &&
                      part.data.length > 0 && (
                        <div key={i} className="space-y-1 border-t pt-3">
                          <p className="flex items-center gap-2 font-medium">
                            <BookOpen size={15} aria-hidden /> Sumber
                          </p>
                          {part.data.map(source => (
                            <Link
                              key={source.refId}
                              href={source.url}
                              onClick={() => {
                                if (busy) void stop();
                                setOpen(false);
                              }}
                              className="block py-1 text-primary hover:underline"
                            >
                              {source.refId} · {source.title}
                              {source.section && ` / ${source.section}`}
                            </Link>
                          ))}
                        </div>
                      ),
                  )}
                  {text && !busy && (
                    <div className="flex flex-wrap items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(text);
                            setNotice("Jawaban disalin.");
                          } catch {
                            setNotice("Gagal menyalin. Pilih teks secara manual.");
                          }
                        }}
                      >
                        <Copy aria-hidden /> Salin
                      </Button>
                      <Button
                        size="sm"
                        variant={rated === "up" ? "secondary" : "ghost"}
                        disabled={!!rated}
                        aria-label="Jawaban membantu"
                        onClick={() => void sendFeedback(message.id, pairedQuery, text, "up")}
                      >
                        <ThumbsUp className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                      <Button
                        size="sm"
                        variant={rated === "down" ? "secondary" : "ghost"}
                        disabled={!!rated}
                        aria-label="Jawaban kurang tepat"
                        onClick={() => void sendFeedback(message.id, pairedQuery, text, "down")}
                      >
                        <ThumbsDown className="h-3.5 w-3.5" aria-hidden />
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
            <p role="status" className="text-muted-foreground">
              {busy ? (status === "submitted" ? "Mencari sumber…" : "Menulis jawaban…") : notice}
            </p>
            {error && (
              <p role="alert" className="text-destructive">
                {/^(Batas pertanyaan|Ask AI belum)/.test(error.message)
                  ? error.message
                  : "Jawaban tidak selesai. Coba lagi."}
              </p>
            )}
          </div>
        )}

        <div className="border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {messages.length > 0 && !busy && !showHistory && (
            <div className="mb-2 flex justify-between">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setNotice("");
                  void regenerate();
                }}
              >
                <RotateCcw aria-hidden /> Coba lagi
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setMessages([]);
                  setThreadId(undefined);
                  setRatings({});
                  clearError();
                  setNotice("");
                }}
              >
                Percakapan baru
              </Button>
            </div>
          )}
          <form
            aria-label="Tanya Ask AI"
            className="flex items-end gap-2 rounded-xl border p-2 focus-within:ring-2 focus-within:ring-ring"
            onSubmit={event => {
              event.preventDefault();
              ask(input);
            }}
          >
            <textarea
              aria-label="Pertanyaan tentang dokumentasi"
              placeholder={
                scope === "page"
                  ? "Tanyakan tentang halaman ini…"
                  : "Tanyakan tentang dokumentasi…"
              }
              className="min-w-0 flex-1 resize-none bg-transparent p-2 text-base outline-none"
              rows={2}
              value={input}
              maxLength={2000}
              onChange={e => setInput(e.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  ask(input);
                }
              }}
            />
            {busy ? (
              <Button
                key="stop"
                type="button"
                aria-label="Hentikan jawaban"
                size="icon"
                onClick={() => {
                  void stop();
                  setNotice("Jawaban dihentikan.");
                }}
              >
                <Square />
              </Button>
            ) : (
              <Button
                key="send"
                type="submit"
                aria-label="Kirim pertanyaan"
                size="icon"
                disabled={!input.trim()}
              >
                <ArrowUp />
              </Button>
            )}
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
