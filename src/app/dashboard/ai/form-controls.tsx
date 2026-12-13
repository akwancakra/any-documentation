"use client";

import { useEffect, useRef, useState, useTransition, type ComponentProps, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { useSearchParams } from "next/navigation";
import { FlaskConical, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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

interface SubmitButtonProps extends Omit<ComponentProps<typeof Button>, "type"> {
  pendingLabel?: string;
  children: ReactNode;
}

export function SubmitButton({
  pendingLabel = "Saving…",
  disabled,
  children,
  ...props
}: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={disabled || pending} aria-busy={pending} {...props}>
      {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
      {pending ? pendingLabel : children}
    </Button>
  );
}

interface ConfirmDeleteButtonProps {
  id: string;
  label: string;
  description: string;
  disabled?: boolean;
  disabledTitle?: string;
  action: (data: FormData) => Promise<void>;
}

export function ConfirmDeleteButton({
  id,
  label,
  description,
  disabled,
  disabledTitle,
  action,
}: ConfirmDeleteButtonProps) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleConfirm() {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", id);
      await action(formData);
      setOpen(false);
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={disabled || pending}
          title={disabled ? disabledTitle : `Delete ${label}`}
          className="ml-auto text-destructive hover:text-destructive"
        >
          {pending ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          Delete
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {label}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={e => {
              e.preventDefault();
              handleConfirm();
            }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {pending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {pending ? "Deleting…" : "Delete"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function ConfirmResolveButton({
  id,
  query,
  action,
}: {
  id: string;
  query: string;
  action: (data: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  function handleConfirm() {
    startTransition(async () => {
      const formData = new FormData();
      formData.set("id", id);
      await action(formData);
      setOpen(false);
    });
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" disabled={pending}>
          {pending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          {pending ? "Resolving…" : "Resolve"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Mark knowledge gap as resolved?</AlertDialogTitle>
          <AlertDialogDescription>
            &ldquo;{query}&rdquo; will be removed from the open knowledge gaps list.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={e => {
              e.preventDefault();
              handleConfirm();
            }}
          >
            {pending && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
            {pending ? "Resolving…" : "Mark resolved"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function TestFeatureButton({
  disabled,
  onTest,
}: {
  disabled?: boolean;
  onTest: (data: FormData) => Promise<{ ok: boolean; latencyMs: number; message: string }>;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  return (
    <div className="space-y-1.5">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || pending}
        onClick={event => {
          const form = event.currentTarget.form;
          if (!form) return;
          const formData = new FormData(form);
          startTransition(async () => {
            const res = await onTest(formData);
            setResult({ ok: res.ok, message: res.message });
            if (res.ok) toast.success(`Test berhasil: ${res.message}`);
            else toast.error(res.message);
          });
        }}
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
        )}
        {pending ? "Testing…" : "Test config"}
      </Button>
      {result && (
        <p
          role="status"
          className={`text-xs font-medium ${
            result.ok ? "text-green-700 dark:text-green-400" : "text-destructive"
          }`}
        >
          {result.message}
        </p>
      )}
    </div>
  );
}

export function AiStatusToast() {
  const searchParams = useSearchParams();
  const status = searchParams.get("status");
  const tab = searchParams.get("tab") ?? "";
  const shownKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!status) {
      shownKeyRef.current = null;
      return;
    }
    const key = `${tab}:${status}`;
    if (shownKeyRef.current === key) return;
    shownKeyRef.current = key;

    if (status === "saved") {
      toast.success("Perubahan berhasil disimpan.");
    } else if (status === "rebuilt") {
      toast.success("Indeks dokumentasi berhasil dibangun ulang.");
    } else if (status === "fallback") {
      toast.warning(
        "Embedding gagal — indeks dibangun sebagai text-only. Periksa Model ID, Dimensions, atau API key embedding.",
      );
    } else if (status === "pending") {
      toast.warning("Pengaturan tersimpan, tetapi rebuild indeks belum selesai. Coba Rebuild index lagi.");
    } else if (status === "failed") {
      toast.error("Gagal menyimpan. Periksa URL, API key, Model ID, atau lepas assignment koneksi dulu.");
    }
  }, [status, tab]);

  return null;
}
