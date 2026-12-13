"use client";

import { useState, useTransition } from "react";
import { Loader2, Wifi } from "lucide-react";
import { Button } from "@/components/ui/button";

export function TestConnectionButton({
  connectionId,
  onTest,
}: {
  connectionId: string;
  onTest: (id: string) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="inline-flex items-center gap-2">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            const res = await onTest(connectionId);
            setResult({ ok: res.ok, message: res.message });
          });
        }}
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        Test
      </Button>
      {result && (
        <span
          role="status"
          className={`text-xs font-medium ${
            result.ok ? "text-green-700 dark:text-green-400" : "text-destructive"
          }`}
        >
          {result.message}
        </span>
      )}
    </div>
  );
}
