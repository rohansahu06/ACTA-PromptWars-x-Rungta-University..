import { memo, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Mic,
  Paperclip,
  X,
} from 'lucide-react';
import type { ImageAspectRatio } from '../../shared/types';
import {
  extractFilesFromClipboard,
  formatFileSize,
  readAttachedFile,
  UNIVERSAL_FILE_ACCEPT,
  type AttachedFile,
} from '../../utils/fileAttachment';
import { ASPECT_RATIOS, type ComposerMode } from './homeConstants';

interface HomeComposerProps {
  inConversation: boolean;
  submitting: boolean;
  mode: ComposerMode;
  imageAspectRatio: ImageAspectRatio;
  resetSignal: number;
  onModeChange: (mode: ComposerMode) => void;
  onImageAspectRatioChange: (ratio: ImageAspectRatio) => void;
  onOpenLiveVoice: () => void;
  onAttachmentError: (message: string) => void;
  onSubmitPrompt: (rawText: string, attachedFile: AttachedFile | null) => Promise<void>;
}

export const HomeComposer = memo(function HomeComposer({
  inConversation,
  submitting,
  mode,
  imageAspectRatio,
  resetSignal,
  onModeChange,
  onImageAspectRatioChange,
  onOpenLiveVoice,
  onAttachmentError,
  onSubmitPrompt,
}: HomeComposerProps) {
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<AttachedFile | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (resetSignal === 0) return;
    setInput('');
    setAttachment(null);
  }, [resetSignal]);

  async function ingestFile(file: File) {
    try {
      const parsed = await readAttachedFile(file);
      setAttachment(parsed);
    } catch (err) {
      onAttachmentError(err instanceof Error ? err.message : 'Unable to read the selected file.');
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    void ingestFile(file);
  }

  function handleComposerPaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractFilesFromClipboard(e.clipboardData);
    if (files.length > 0) {
      e.preventDefault();
      void ingestFile(files[0]);
      return;
    }

    const pastedText = e.clipboardData?.getData('text/plain') || '';
    if (pastedText.length > 45_000) {
      e.preventDefault();
      setAttachment({
        kind: 'document',
        name: `pasted-text-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}.txt`,
        mimeType: 'text/plain',
        textContent: pastedText,
        sizeBytes: new Blob([pastedText]).size,
      });
    }
  }

  function handleComposerDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) {
      void ingestFile(file);
    }
  }

  function submitCurrentDraft() {
    if (submitting || (!input.trim() && !attachment)) return;
    const textToSend = input;
    const attachmentToSend = attachment;
    setInput('');
    setAttachment(null);
    void onSubmitPrompt(textToSend, attachmentToSend);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submitCurrentDraft();
      }}
      className="w-full"
    >
      {attachment && (
        <div className="mb-2.5 flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-white/[0.08] dark:bg-[#151922]">
          <div className="flex min-w-0 items-center gap-3">
            {attachment.kind === 'image' && attachment.previewUrl ? (
              <img
                src={attachment.previewUrl}
                alt={`Preview of ${attachment.name}`}
                className="h-10 w-10 shrink-0 rounded-lg object-cover"
              />
            ) : attachment.kind === 'dataset' ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-500">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
            ) : (
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                  attachment.kind === 'pdf'
                    ? 'bg-rose-500/15 text-rose-500'
                    : 'bg-blue-500/15 text-blue-500'
                }`}
              >
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0 text-xs">
              <p className="truncate font-medium text-slate-900 dark:text-zinc-100">
                {attachment.name}
              </p>
              <p className="text-slate-500 dark:text-zinc-400">
                {formatFileSize(attachment.sizeBytes)} ·{' '}
                {attachment.kind === 'image'
                  ? 'Image ready for Gemini Vision'
                  : attachment.kind === 'pdf'
                    ? 'PDF ready for Gemini Document Analysis'
                    : attachment.kind === 'document'
                      ? 'Document ready for AI analysis'
                      : 'Dataset ready for deterministic analysis'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAttachment(null)}
            aria-label="Remove attachment"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:text-zinc-400 dark:hover:bg-white/[0.08]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setIsDraggingOver(false);
          }
        }}
        onDrop={handleComposerDrop}
        className={`rounded-3xl border p-3 shadow-sm transition-all ${
          isDraggingOver
            ? 'border-blue-500 bg-blue-500/[0.06] ring-2 ring-blue-500/25'
            : 'border-slate-200 bg-slate-50/90 focus-within:border-blue-500/60 focus-within:ring-2 focus-within:ring-blue-500/15 hover:border-slate-300 dark:border-white/[0.1] dark:bg-[#151820] dark:shadow-black/30 dark:hover:border-white/[0.16]'
        }`}
      >
        <label htmlFor="acta-main-composer" className="sr-only">
          What would you like ACTA to accomplish?
        </label>
        <textarea
          id="acta-main-composer"
          rows={inConversation ? 2 : 3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onPaste={handleComposerPaste}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submitCurrentDraft();
            }
          }}
          placeholder={
            isDraggingOver
              ? 'Drop PDF, image, dataset, or document here...'
              : mode === 'image'
                ? 'Describe the image you want ACTA to generate...'
                : 'What would you like ACTA to accomplish? (Paste or drop PDFs, images, text, or datasets)'
          }
          className="w-full resize-none bg-transparent px-2.5 pt-1 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:outline-none sm:text-base dark:text-zinc-100 dark:placeholder:text-zinc-500"
        />

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={UNIVERSAL_FILE_ACCEPT}
              onChange={handleFileChange}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              aria-label="Attach PDF, image, dataset, or document"
              title="Browse or paste PDF, image, CSV/JSON, or text/code document"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-900 dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-zinc-100"
            >
              <Paperclip className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onOpenLiveVoice}
              aria-label="Open Gemini 4 Live Voice Assistant"
              title="Start real-time Gemini 4 Live voice conversation"
              className="inline-flex h-8 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-blue-500/10 hover:text-blue-600 dark:text-zinc-300 dark:hover:bg-blue-500/15 dark:hover:text-blue-400"
            >
              <Mic className="h-4 w-4 text-blue-500" aria-hidden="true" />
              <span className="hidden sm:inline">Live Voice</span>
            </button>

            <div
              role="group"
              aria-label="Response mode"
              className="ml-1 inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5 text-xs dark:border-white/[0.08] dark:bg-[#0e1117]"
            >
              {(['auto', 'autonomous', 'chat', 'image'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => onModeChange(m)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium capitalize transition-colors ${
                    mode === m
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                  }`}
                >
                  {m === 'image' && <ImageIcon className="h-3 w-3" aria-hidden="true" />}
                  <span>{m}</span>
                </button>
              ))}
            </div>

            {mode === 'image' && (
              <select
                aria-label="Image aspect ratio"
                value={imageAspectRatio}
                onChange={(e) => onImageAspectRatioChange(e.target.value as ImageAspectRatio)}
                className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-mono text-slate-700 focus:border-blue-500 focus:outline-none dark:border-white/[0.1] dark:bg-[#0e1117] dark:text-zinc-200"
              >
                {ASPECT_RATIOS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || (!input.trim() && !attachment)}
            aria-label="Send request"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-blue-600 text-white transition-all hover:bg-blue-500 disabled:opacity-40"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </form>
  );
});
