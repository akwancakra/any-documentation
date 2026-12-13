export const streamType = "application/x-ndjson";
export type Emit = (delta: string) => void;

export async function* readLines(body: ReadableStream<Uint8Array> | null) {
  if (!body) throw Error("No response body");
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let pending = "";
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      size += value?.length ?? 0;
      if (size > 4_194_304) throw Error("Stream exceeded limit");
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop()!;
      for (const line of lines) if (line.trim()) yield line;
      if (done) break;
    }
    if (pending.trim()) yield pending;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function readDraft(response: Response, emit: Emit) {
  for await (const line of readLines(response.body)) {
    const event = JSON.parse(line);
    if (typeof event.delta === "string") emit(event.delta);
    else if (event.result) return event.result;
    else throw Error("Generation failed. No changes were applied.");
  }
  throw Error("Generation interrupted. Retry to get a complete draft.");
}

export function streamDraft(run: (emit: Emit, signal: AbortSignal) => Promise<Response>) {
  const abort = new AbortController();
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      function send(event: object) {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      }
      try {
        const response = await run(delta => send({ delta }), abort.signal);
        if (response.ok) send({ result: await response.json() });
        else send({ error: response.status });
      } catch {
        send({ error: 502 });
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    cancel() { abort.abort(); },
  });
  return new Response(body, { headers: {
    "Content-Type": streamType, "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no",
  } });
}
