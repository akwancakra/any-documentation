"use client";

import { useEffect, useRef } from "react";
import { ChevronRight, Sparkles } from "lucide-react";
import {
  ResizablePanelGroup,
  ResizablePanel,
  ResizableHandle,
} from "@/components/ui/resizable";
import { ToastProvider } from "@/components/ui/use-toast";
import { SaveDialog } from "@/app/editor/_components/save-dialog";
import MDXCodeEditor, { type MDXCodeEditorHandle } from "./mdx-code-editor";
import MDXPreview from "./mdx-preview";
import { EditorHeader } from "./editor-header";
import { EditorStatusBar } from "./editor-status-bar";
import { AiEnhancementReviewDialog } from "./ai-enhancement-review-dialog";
import { AiToolsPanel } from "./ai-tools-panel";
import { buildTopicStarterMdx } from "@/lib/ai/editor-tools";
import { useEditorState } from "./use-editor-state";
import { extractFrontmatterMeta } from "@/lib/mdx-frontmatter-meta";
import type { AiEnhanceAvailability } from "@/lib/ai-enhance-env";
import type { EditModeData } from "./editor-types";

interface SplitViewEditorProps {
  editMode?: EditModeData;
  initialAiAvailability?: AiEnhanceAvailability;
  initialTopic?: string;
}

const SplitViewEditor = ({
  editMode,
  initialAiAvailability,
  initialTopic,
}: SplitViewEditorProps) => {
  const editorRef = useRef<MDXCodeEditorHandle>(null);
  const state = useEditorState(editMode, initialAiAvailability);
  const appliedTopicRef = useRef(false);
  useEffect(() => {
    if (!editMode && initialTopic && !appliedTopicRef.current) {
      appliedTopicRef.current = true;
      state.setMdxContent(buildTopicStarterMdx(initialTopic));
    }
  }, [editMode, initialTopic, state]);
  const currentMetadata = extractFrontmatterMeta(state.mdxContent);

  const documentTitle = editMode
    ? currentMetadata.title || state.fileName
    : "New document";

  return (
    <>
      {state.isAiEnhancing && (
        <div className="fixed bottom-8 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border bg-background px-4 shadow-md">
          <div className="w-[min(60vw,32rem)] py-2">
            <span role="status">Generating draft…</span>
            <p className="line-clamp-3 break-all font-mono text-xs text-muted-foreground">{state.draftPreview}</p>
          </div>
          <button className="min-h-12 font-medium underline" type="button" onClick={state.stopGeneration}>Stop</button>
        </div>
      )}
      {state.undoAi && !state.isAiEnhancing && !state.aiCandidate &&
        <button type="button" onClick={state.undoAi} className="fixed bottom-6 right-6 z-40 rounded-lg border bg-background px-4 py-3 shadow-md">Undo AI changes</button>}
      <AiToolsPanel
        content={state.mdxContent}
        currentPath={editMode?.filePath ? `/docs/${editMode.filePath.replace(/\.mdx$/, "").replace(/(^|\/)index$/, "")}` : undefined}
        aiEnabled={!!(state.aiAvailable?.openai || state.aiAvailable?.gemini || state.aiAvailable?.ollama)}
        onReplaceContent={state.setMdxContent}
        onInsertSnippet={(snippet) => state.setMdxContent(prev => `${prev}${snippet}`)}
      />
      <AiEnhancementReviewDialog
        key={state.aiCandidate ? "review" : "closed"}
        candidate={state.aiCandidate}
        currentContent={state.mdxContent}
        editorTheme={state.editorTheme}
        onApply={state.handleApplyAiCandidate}
        onCancel={state.handleCancelAiCandidate}
      />

      <SaveDialog
        open={state.isSaveDialogOpen}
        onOpenChange={state.setIsSaveDialogOpen}
        onSave={state.handleSave}
        initialFileName={state.fileName}
        initialTitle={currentMetadata.title || editMode?.metadata?.title || ""}
        initialDescription={
          currentMetadata.description || editMode?.metadata?.description || ""
        }
        editMode={editMode}
      />

      <div className="flex h-screen bg-background flex-col">
        <EditorHeader
          editorRef={editorRef}
          documentTitle={documentTitle}
          isEditMode={!!editMode}
          isPreviewVisible={state.isPreviewVisible}
          onTogglePreview={() => state.setIsPreviewVisible((v) => !v)}
          editorTheme={state.editorTheme}
          onThemeChange={state.setEditorTheme}
          isAiEnhanceEnabled={state.isAiEnhanceEnabled}
          isAiEnhancing={state.isAiEnhancing}
          onAiEnhance={state.handleAiEnhancement}
          aiProviderPref={state.aiProviderPref}
          onAiProviderChange={state.setAiProviderPref}
          aiAvailable={state.aiAvailable}
          isMobileMenuOpen={state.isMobileMenuOpen}
          onMobileMenuOpenChange={state.setIsMobileMenuOpen}
          viewMode={state.viewMode}
          onViewModeChange={state.handleViewModeChange}
          onSave={() => state.setIsSaveDialogOpen(true)}
          onBack={() => state.router.back()}
        />

        <EditorStatusBar
          wordCount={state.wordCount}
          filePath={editMode?.filePath}
          editorTheme={state.editorTheme}
          viewMode={state.viewMode}
          onViewModeChange={state.handleViewModeChange}
        />

        {/* Main Content */}
        {state.isAiEnhanceEnabled && (
          <details className="group border-b bg-muted/30 px-4 py-2 text-xs">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-foreground select-none">
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
              <Sparkles className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
              <span>AI context</span>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  state.related || state.references.trim()
                    ? "bg-primary/15 text-primary"
                    : "bg-muted text-muted-foreground"
                }`}
              >
                {state.related || state.references.trim() ? "Active" : "Off"}
              </span>
            </summary>
            <fieldset
              disabled={state.isAiEnhancing}
              className="mt-2.5 grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-2"
            >
              <legend className="sr-only">Public documentation references</legend>
              <label className="flex items-start gap-2.5 text-xs text-foreground">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-input accent-primary"
                  checked={state.related}
                  onChange={e => state.setRelated(e.target.checked)}
                />
                <span>
                  <span className="block font-medium">Find related pages automatically</span>
                  <span className="text-muted-foreground">
                    Searches indexed docs using a draft excerpt before enhancing.
                  </span>
                </span>
              </label>
              <label className="block text-xs font-medium text-foreground">
                Manual page slugs (up to 3, comma-separated)
                <input
                  className="mt-1.5 block h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  placeholder="getting-started, editor-workflow"
                  value={state.references}
                  onChange={e => state.setReferences(e.target.value)}
                />
              </label>
              <p className="text-[11px] text-muted-foreground sm:col-span-2">
                Selected references are sent to the Editor AI provider. Unavailable or non-public pages are skipped.
              </p>
            </fieldset>
          </details>
        )}
        <div className="flex-1 overflow-hidden">
          {/* Desktop/Tablet: Resizable split view */}
          <div className="hidden md:block h-full">
            {state.isPreviewVisible ? (
              <ResizablePanelGroup direction="horizontal" className="h-full">
                <ResizablePanel defaultSize={50} minSize={30}>
                  <div className="h-full">
                    <MDXCodeEditor
                      ref={editorRef}
                      value={state.mdxContent}
                      onChange={state.setMdxContent}
                      theme={state.editorTheme}
                    />
                  </div>
                </ResizablePanel>
                <ResizableHandle withHandle />
                <ResizablePanel defaultSize={50} minSize={30}>
                  <div className="h-full">
                    <MDXPreview content={state.mdxContent} />
                  </div>
                </ResizablePanel>
              </ResizablePanelGroup>
            ) : (
              <div className="h-full">
                <MDXCodeEditor
                  ref={editorRef}
                  value={state.mdxContent}
                  onChange={state.setMdxContent}
                  theme={state.editorTheme}
                />
              </div>
            )}
          </div>

          {/* Mobile: Single view mode */}
          <div className="md:hidden h-full">
            {state.viewMode === "editor" ? (
              <div className="h-full">
                <MDXCodeEditor
                  value={state.mdxContent}
                  onChange={state.setMdxContent}
                  theme={state.editorTheme}
                />
              </div>
            ) : (
              <div className="h-full">
                <MDXPreview content={state.mdxContent} />
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};

const SplitViewEditorWithToast = (props: SplitViewEditorProps) => (
  <ToastProvider>
    <SplitViewEditor {...props} />
  </ToastProvider>
);

export default SplitViewEditorWithToast;
