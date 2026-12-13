"use client";

import { DiffEditor } from "@monaco-editor/react";
import { useRef, useState } from "react";
import { checkSelection } from "./check-selection";
import { AlertTriangle, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AiEnhancementCandidate } from "@/lib/ai-enhance/editor-candidate";
import type { EditorThemeValue } from "./editor-types";

interface AiEnhancementReviewDialogProps {
  candidate: AiEnhancementCandidate | null;
  currentContent: string;
  editorTheme: EditorThemeValue;
  onApply: (content:string) => void;
  onCancel: () => void;
}

export function AiEnhancementReviewDialog({
  candidate,
  currentContent,
  editorTheme,
  onApply,
  onCancel,
}: AiEnhancementReviewDialogProps) {
  const open = candidate !== null;
  const [excluded,setExcluded] = useState<number[]>([]);
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const cancelled = useRef(false);
  const edits = candidate?.plan?.edits ?? [];
  const selected = edits.map((_,i) => i).filter(i => !excluded.includes(i));
  const preview = candidate && excluded.length ? edits.reduceRight((text,edit,i) =>
    excluded.includes(i) ? text : text.slice(0,edit.start) + edit.text + text.slice(edit.end),
    candidate.source) : candidate?.content;
  function discard() {
    cancelled.current = true;
    onCancel();
  }
  async function apply() {
    if (!candidate || !preview) return;
    if (!candidate.plan) return onApply(preview);
    setBusy(true);
    try {
      const verified = await checkSelection(candidate.source,candidate.plan,selected);
      if (!verified || verified !== preview) setFailed(true);
      else if (!cancelled.current) onApply(verified);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const isStale = candidate !== null && candidate.source !== currentContent;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) discard();
      }}
    >
      <DialogContent
        className="h-[min(82vh,900px)] p-0 sm:max-w-6xl"
        aria-describedby="ai-enhancement-review-description"
      >
        <DialogHeader className="border-b text-left">
          <DialogTitle>Review AI changes</DialogTitle>
          <DialogDescription id="ai-enhancement-review-description">
            {candidate ? (
              <>
                Suggested by <strong>{candidate.provider}</strong> (
                {candidate.model}). Your document content was sent to this
                provider. Review the diff; nothing is applied or saved yet.
              </>
            ) : (
              "Review the suggested changes before applying them."
            )}
          </DialogDescription>
        </DialogHeader>

        {isStale ? (
          <p
            className="flex items-center gap-2 border-b bg-destructive/10 px-6 py-3 text-sm text-destructive"
            role="alert"
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            The document changed after this suggestion was generated. Applying
            it is disabled to protect your newer edits.
          </p>
        ) : null}

        {edits.length > 1 && <fieldset disabled={busy} className="max-h-32 overflow-auto px-6 text-sm">
          <legend>Include changes ({selected.length} of {edits.length})</legend>
          {edits.map((edit,i) => <label key={edit.start} className="flex cursor-pointer items-center gap-2 py-2">
            <input type="checkbox" checked={!excluded.includes(i)} onChange={() => {
              setFailed(false);
              setExcluded(prev => prev.includes(i) ? prev.filter(id => id !== i) : [...prev,i]);
            }}/>
            <span className="truncate">{i+1}. {edit.text.trim() || `Remove: ${candidate?.source.slice(edit.start,edit.end)}`}</span>
          </label>)}
        </fieldset>}
        {failed && <p role="alert" className="px-6 text-destructive">Could not validate this selection. Review related changes together or retry.</p>}
        <div className="min-h-0 flex-1">
          {candidate ? (
            <DiffEditor
              original={candidate.source}
              modified={preview}
              language="markdown"
              theme={editorTheme}
              height="100%"
              options={{
                readOnly: true,
                ignoreTrimWhitespace: false,
                renderSideBySide: true,
                minimap: { enabled: false },
                scrollBeyondLastLine: false,
                wordWrap: "on",
                originalEditable: false,
              }}
            />
          ) : null}
        </div>

        <DialogFooter className="border-t">
          <Button variant="outline" onClick={discard}>
            <X className="mr-2 h-4 w-4" aria-hidden="true" />
            Discard
          </Button>
          <Button onClick={apply} disabled={!candidate || isStale || busy || !preview?.trim() || preview === candidate.source}>
            <Check className="mr-2 h-4 w-4" aria-hidden="true" />
            Apply to editor
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
