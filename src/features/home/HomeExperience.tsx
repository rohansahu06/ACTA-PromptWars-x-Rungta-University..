import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Code2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Loader2,
} from 'lucide-react';
import { ActaMark } from '../../components/brand/ActaLogo';
import { AgentExecutionTimeline } from '../../components/common/AgentExecutionTimeline';
import { GeneratedImageCard } from '../../components/common/GeneratedImageCard';
import { GeneratedPdfCard } from '../../components/common/GeneratedPdfCard';
import { MarkdownRenderer } from '../../components/common/MarkdownRenderer';
import { ErrorBanner } from '../../components/common/StatusText';
import { LiveVoiceWorkspace } from '../../components/voice/LiveVoiceWorkspace';
import { actaApi, ApiClientError, resolveApiUrl } from '../../services/api';
import type { ExecutionSession, ImageAspectRatio } from '../../shared/types';
import type { AttachedFile } from '../../utils/fileAttachment';
import {
  downloadSessionReportMarkdown,
  formatReportAsMarkdown,
} from '../../utils/reportExport';
import { HomeComposer } from './HomeComposer';
import {
  SUGGESTION_CHIPS,
  type ComposerMode,
  type ThreadItem,
} from './homeConstants';
import { HomeHeroCarousel } from './HomeHeroCarousel';

export function HomeExperience({ resetSignal }: { resetSignal: number }) {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const sessionParam = searchParams.get('session');

  const [mode, setMode] = useState<ComposerMode>('auto');
  const [imageAspectRatio, setImageAspectRatio] = useState<ImageAspectRatio>('1:1');
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [sessionsById, setSessionsById] = useState<Record<string, ExecutionSession>>({});
  const [submitting, setSubmitting] = useState(false);
  const [exportingPdfId, setExportingPdfId] = useState<string | null>(null);
  const [liveVoiceOpen, setLiveVoiceOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const threadRef = useRef<ThreadItem[]>([]);
  threadRef.current = thread;

  const inConversation = thread.length > 0;

  // Reset to clean hero home when New Chat is clicked
  useEffect(() => {
    if (resetSignal === 0) return;
    setThread([]);
    setSessionsById({});
    setError(null);
    if (searchParams.has('session')) {
      setSearchParams({}, { replace: true });
    }
  }, [resetSignal, searchParams, setSearchParams]);

  // Handle New Chat navigation state
  useEffect(() => {
    const state = location.state as { resetHome?: number } | null;
    if (state?.resetHome && !sessionParam) {
      setThread([]);
      setSessionsById({});
      setError(null);
    }
  }, [location.state, sessionParam]);

  // Load session when /?session=<id> is selected from sidebar
  useEffect(() => {
    if (!sessionParam) return;
    let active = true;
    void actaApi
      .getSession(sessionParam)
      .then(({ session }) => {
        if (!active) return;
        setSessionsById((prev) => ({ ...prev, [session.id]: session }));
        setThread([
          {
            id: `u-${session.id}`,
            role: 'user',
            text: session.goal,
            timestamp: session.createdAt,
          },
          {
            id: `a-${session.id}`,
            role: 'assistant',
            text: session.report
              ? formatReportAsMarkdown(session)
              : session.currentDecision || 'Execution session loaded.',
            sessionId: session.id,
            timestamp: session.updatedAt,
          },
        ]);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Could not load selected session.');
      });
    return () => {
      active = false;
    };
  }, [sessionParam]);

  // Active polling for any running execution sessions in the conversation
  const activeSessionKey = useMemo(
    () =>
      Object.values(sessionsById)
        .filter((s) => ['UNDERSTANDING', 'PLANNING', 'RUNNING'].includes(s.status))
        .map((s) => s.id)
        .sort()
        .join(','),
    [sessionsById],
  );

  useEffect(() => {
    if (!activeSessionKey) return;
    const ids = activeSessionKey.split(',');

    const pollOnce = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      for (const id of ids) {
        void actaApi
          .getSession(id)
          .then(({ session }) => {
            setSessionsById((prev) => ({ ...prev, [session.id]: session }));
            if (session.report) {
              setThread((prev) =>
                prev.map((item) =>
                  item.sessionId === session.id
                    ? { ...item, text: formatReportAsMarkdown(session) }
                    : item,
                ),
              );
            } else if (session.status === 'FAILED' || session.status === 'CANCELLED') {
              setThread((prev) =>
                prev.map((item) =>
                  item.sessionId === session.id
                    ? {
                        ...item,
                        text:
                          session.error ||
                          (session.status === 'CANCELLED'
                            ? 'Execution was stopped before completion.'
                            : 'Execution stopped with an error.'),
                      }
                    : item,
                ),
              );
            }
          })
          .catch(() => {});
      }
    };

    const timer = setInterval(pollOnce, 1100);
    const onVisible = () => {
      if (!document.hidden) pollOnce();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeSessionKey]);

  useEffect(() => {
    if (inConversation) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [thread.length, inConversation]);

  const submitPrompt = useCallback(
    async (
      rawText: string,
      activeAttachment: AttachedFile | null = null,
      overrideMode?: ComposerMode,
    ) => {
      const text = rawText.trim();
      if (!text && !activeAttachment) return;

      const promptText =
        text ||
        (activeAttachment?.kind === 'image'
          ? 'Analyze this image and describe the key details.'
          : activeAttachment?.kind === 'pdf'
            ? 'Summarize this PDF document, extract key insights, and highlight important details.'
            : activeAttachment?.kind === 'document'
              ? 'Analyze this document and summarize its key information.'
              : 'Analyze this dataset for summary metrics, anomalies, and trends.');

      setError(null);
      setSubmitting(true);

      const userItem: ThreadItem = {
        id: `user-${Date.now()}`,
        role: 'user',
        text: promptText,
        attachmentLabel: activeAttachment?.name,
        imagePreviewUrl: activeAttachment?.previewUrl,
        timestamp: new Date().toISOString(),
      };
      setThread((prev) => [...prev, userItem]);

      try {
        if (activeAttachment?.kind === 'image' && activeAttachment.base64) {
          const res = await actaApi.analyzeImage({
            prompt: promptText,
            mimeType: activeAttachment.mimeType as 'image/png' | 'image/jpeg' | 'image/webp',
            imageBase64: activeAttachment.base64,
            imageName: activeAttachment.name,
          });
          setThread((prev) => [
            ...prev,
            {
              id: res.assistantMessage.id,
              role: 'assistant',
              text: res.assistantMessage.text,
              timestamp: res.assistantMessage.timestamp,
            },
          ]);
          return;
        }

        if (activeAttachment?.kind === 'pdf' || activeAttachment?.kind === 'document') {
          const res = await actaApi.analyzeDocument({
            prompt: promptText,
            fileName: activeAttachment.name,
            mimeType: activeAttachment.mimeType,
            fileBase64: activeAttachment.base64,
            textContent: activeAttachment.textContent,
          });
          setThread((prev) => [
            ...prev,
            {
              id: res.assistantMessage.id,
              role: 'assistant',
              text: res.assistantMessage.text,
              timestamp: res.assistantMessage.timestamp,
            },
          ]);
          return;
        }

        if (
          activeAttachment?.kind === 'dataset' &&
          activeAttachment.textContent &&
          activeAttachment.format
        ) {
          const res = await actaApi.analyzeDataset({
            datasetName: activeAttachment.name,
            format: activeAttachment.format,
            content: activeAttachment.textContent,
            includeAiInterpretation: true,
          });
          const ana = res.analysis;
          const summaryText = [
            ana.aiInterpretation ||
              `Analyzed **${ana.datasetName}** (${ana.rowCount} rows across ${ana.columnCount} columns).`,
            ana.aiKeyInsights.length > 0
              ? '### Key Insights\n' + ana.aiKeyInsights.map((k) => `- ${k}`).join('\n')
              : '',
          ]
            .filter(Boolean)
            .join('\n\n');

          setThread((prev) => [
            ...prev,
            {
              id: `ana-${ana.id}`,
              role: 'assistant',
              text: summaryText,
              datasetId: res.datasetId,
              datasetAnalysis: ana,
              actionLink: {
                label: 'Open Interactive Charts',
                to: '/intelligence',
              },
              timestamp: ana.createdAt,
            },
          ]);
          return;
        }

        const effectiveMode = overrideMode ?? mode;

        if (effectiveMode === 'image') {
          const res = await actaApi.generateImage({
            prompt: promptText,
            aspectRatio: imageAspectRatio,
            quality: 'standard',
          });
          setThread((prev) => [
            ...prev,
            {
              id: res.assistantMessage?.id || `img-${res.image.id}`,
              role: 'assistant',
              text:
                res.assistantMessage?.text ||
                `Generated a ${res.image.aspectRatio} image using **${res.image.model}**.`,
              generatedImage: res.image,
              timestamp: res.image.createdAt,
            },
          ]);
          return;
        }

        let target: 'autonomous' | 'chat' | 'developer' | 'intelligence' =
          effectiveMode === 'autonomous' ? 'autonomous' : 'chat';

        if (effectiveMode === 'auto') {
          if (promptText.length > 1950) {
            target = 'chat';
          } else {
            const routed = await actaApi.routeIntent(promptText.slice(0, 3500));
            if (routed.workspace === 'autonomous') {
              target = 'autonomous';
            } else if (routed.workspace === 'developer') {
              target = 'developer';
            } else if (routed.workspace === 'intelligence') {
              target = 'intelligence';
            } else {
              target = 'chat';
            }
          }
        }

        if (target === 'autonomous') {
          const { session } = await actaApi.executeGoal({
            goal: promptText,
            requireApprovalForExternalActions: true,
          });
          setSessionsById((prev) => ({ ...prev, [session.id]: session }));
          setThread((prev) => [
            ...prev,
            {
              id: `sess-${session.id}`,
              role: 'assistant',
              text: 'Planning and executing your objective. Expand execution details below to follow each step.',
              sessionId: session.id,
              timestamp: session.createdAt,
            },
          ]);
          return;
        }

        const chatHistory = threadRef.current
          .filter((m) => !m.sessionId)
          .slice(-10)
          .map((m) => ({ role: m.role, text: m.text }));

        const res = await actaApi.sendChat({
          message: promptText,
          history: chatHistory,
        });

        const actionLink =
          target === 'developer'
            ? {
                label: 'Open in Developer Studio',
                to: '/developer',
                state: { prefillContext: promptText },
              }
            : target === 'intelligence'
              ? {
                  label: 'Open Data Intelligence Studio',
                  to: '/intelligence',
                }
              : undefined;

        setThread((prev) => [
          ...prev,
          {
            id: res.assistantMessage.id,
            role: 'assistant',
            text: res.assistantMessage.text,
            generatedPdf: res.assistantMessage.generatedPdf,
            generatedImage: res.assistantMessage.generatedImage,
            actionLink,
            timestamp: res.assistantMessage.timestamp,
          },
        ]);
      } catch (err) {
        setError(
          err instanceof ApiClientError
            ? err.message
            : 'Unable to process your request right now.',
        );
      } finally {
        setSubmitting(false);
      }
    },
    [imageAspectRatio, mode],
  );

  const handleOpenLiveVoice = useCallback(() => setLiveVoiceOpen(true), []);

  async function handleSessionApproval(sessionId: string, approved: boolean) {
    try {
      const { session } = await actaApi.approveSession(sessionId, approved);
      setSessionsById((prev) => ({ ...prev, [session.id]: session }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Approval update failed.');
    }
  }

  async function handleSessionCancel(sessionId: string) {
    try {
      const { session } = await actaApi.cancelSession(sessionId);
      setSessionsById((prev) => ({ ...prev, [session.id]: session }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to stop execution.');
    }
  }

  async function handleExportItemPdf(item: ThreadItem) {
    setExportingPdfId(item.id);
    setError(null);
    try {
      const headingMatch = /^\s*#\s+(.+)$/m.exec(item.text);
      const title =
        headingMatch?.[1]?.replace(/\*\*/g, '').trim().slice(0, 120) || 'ACTA Assistant Report';
      const { pdf } = await actaApi.createPdf({
        title,
        subtitle: 'Generated from ACTA Conversation',
        content: item.text,
      });
      setThread((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, generatedPdf: pdf } : m)),
      );
      const a = document.createElement('a');
      a.href = resolveApiUrl(pdf.downloadUrl);
      a.download = pdf.fileName;
      a.click();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to generate PDF.');
    } finally {
      setExportingPdfId(null);
    }
  }

  if (!inConversation) {
    return (
      <div className="mx-auto flex min-h-[calc(100vh-3.5rem)] w-full max-w-5xl flex-col justify-center px-4 py-8 sm:px-6 lg:py-10">
        <HomeHeroCarousel />

        <section className="mx-auto mt-7 w-full max-w-3xl">
          <HomeComposer
            inConversation={false}
            submitting={submitting}
            mode={mode}
            imageAspectRatio={imageAspectRatio}
            resetSignal={resetSignal}
            onModeChange={setMode}
            onImageAspectRatioChange={setImageAspectRatio}
            onOpenLiveVoice={handleOpenLiveVoice}
            onAttachmentError={setError}
            onSubmitPrompt={submitPrompt}
          />

          {error && (
            <div className="mt-3">
              <ErrorBanner message={error} onDismiss={() => setError(null)} />
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {SUGGESTION_CHIPS.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => {
                  setMode(chip.mode);
                  void submitPrompt(chip.prompt, null, chip.mode);
                }}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-all hover:border-blue-500/50 hover:text-slate-950 dark:border-white/[0.08] dark:bg-[#13161c] dark:text-zinc-300 dark:hover:border-blue-500/50 dark:hover:text-white"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </section>

        {liveVoiceOpen && (
          <div
            className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label="Gemini 4 Live Voice Assistant"
          >
            <div className="mx-auto max-w-5xl py-4">
              <LiveVoiceWorkspace autoStart onClose={() => setLiveVoiceOpen(false)} />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] flex-col">
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-6 sm:px-6" aria-live="polite">
        {thread.map((item) => {
          const session = item.sessionId ? sessionsById[item.sessionId] : undefined;

          if (item.role === 'user') {
            return (
              <div key={item.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3 text-sm text-slate-900 dark:border-white/[0.08] dark:bg-[#1a1f29] dark:text-zinc-100">
                  {item.imagePreviewUrl && (
                    <img
                      src={item.imagePreviewUrl}
                      alt={item.attachmentLabel || 'Uploaded image'}
                      className="mb-2.5 max-h-48 rounded-xl object-cover"
                    />
                  )}
                  {item.attachmentLabel && !item.imagePreviewUrl && (
                    <p className="mb-1.5 inline-flex items-center gap-1.5 font-mono text-xs text-blue-600 dark:text-blue-400">
                      {/\.(csv|json)$/i.test(item.attachmentLabel) ? (
                        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{item.attachmentLabel}</span>
                    </p>
                  )}
                  <p className="whitespace-pre-wrap leading-relaxed">{item.text}</p>
                </div>
              </div>
            );
          }

          return (
            <article key={item.id} className="flex items-start gap-3.5">
              <div
                aria-hidden="true"
                className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#0B0D11] ring-1 ring-slate-200 dark:ring-white/10"
              >
                <ActaMark variant="dark" size={18} />
              </div>
              <div className="min-w-0 flex-1 space-y-4">
                {session && (
                  <AgentExecutionTimeline
                    session={session}
                    onApprove={(approved) => void handleSessionApproval(session.id, approved)}
                    onCancel={() => void handleSessionCancel(session.id)}
                  />
                )}

                {item.datasetAnalysis && (
                  <div className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4 dark:border-white/[0.08] dark:bg-[#13161c]">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">Rows</p>
                      <p className="font-mono text-lg font-semibold tabular-nums">
                        {item.datasetAnalysis.rowCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">Columns</p>
                      <p className="font-mono text-lg font-semibold tabular-nums">
                        {item.datasetAnalysis.columnCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">Missing</p>
                      <p className="font-mono text-lg font-semibold tabular-nums">
                        {item.datasetAnalysis.missingCellCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">Anomalies</p>
                      <p className="font-mono text-lg font-semibold tabular-nums">
                        {item.datasetAnalysis.anomalies.length}
                      </p>
                    </div>
                  </div>
                )}

                {(!session || session.report || ['FAILED', 'CANCELLED'].includes(session.status)) && (
                  <MarkdownRenderer content={item.text} />
                )}

                {item.generatedImage && <GeneratedImageCard image={item.generatedImage} />}

                {item.generatedPdf && <GeneratedPdfCard pdf={item.generatedPdf} />}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {session?.report && (
                    <>
                      <a
                        href={actaApi.getSessionReportPdfUrl(session.id)}
                        download={`acta-report-${session.id}.pdf`}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download PDF</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => downloadSessionReportMarkdown(session)}
                        className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:underline dark:text-blue-400"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Export Markdown</span>
                      </button>
                    </>
                  )}

                  {!session && !item.generatedPdf && !item.generatedImage && item.text.length > 40 && (
                    <button
                      type="button"
                      disabled={exportingPdfId === item.id}
                      onClick={() => void handleExportItemPdf(item)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-blue-600 disabled:opacity-50 dark:text-zinc-400 dark:hover:text-blue-400"
                    >
                      {exportingPdfId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{exportingPdfId === item.id ? 'Creating PDF...' : 'Save as PDF'}</span>
                    </button>
                  )}

                  {item.actionLink && (
                    <Link
                      to={item.actionLink.to}
                      state={item.actionLink.state}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      {item.actionLink.to === '/intelligence' ? (
                        <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{item.actionLink.label}</span>
                    </Link>
                  )}

                  {session?.report &&
                    session.report.sources.slice(0, 3).map((src) => (
                      <a
                        key={src.uri}
                        href={src.uri}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-blue-500 dark:text-zinc-400"
                      >
                        <span className="max-w-[160px] truncate">{src.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                      </a>
                    ))}
                </div>
              </div>
            </article>
          );
        })}

        {submitting && (
          <div className="flex items-center gap-3 text-sm text-slate-500 dark:text-zinc-400">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600/20 text-blue-500">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            </div>
            <span>ACTA is processing your request...</span>
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      <div className="sticky bottom-0 z-20 border-t border-slate-200/70 bg-white/90 px-4 py-4 backdrop-blur-md dark:border-white/[0.06] dark:bg-[#0b0d11]/90 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {error && (
            <div className="mb-3">
              <ErrorBanner message={error} onDismiss={() => setError(null)} />
            </div>
          )}
          <HomeComposer
            inConversation
            submitting={submitting}
            mode={mode}
            imageAspectRatio={imageAspectRatio}
            resetSignal={resetSignal}
            onModeChange={setMode}
            onImageAspectRatioChange={setImageAspectRatio}
            onOpenLiveVoice={handleOpenLiveVoice}
            onAttachmentError={setError}
            onSubmitPrompt={submitPrompt}
          />
        </div>
      </div>

      {liveVoiceOpen && (
        <div
          className="fixed inset-0 z-50 overflow-y-auto bg-black/80 p-4 backdrop-blur-sm sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Gemini 4 Live Voice Assistant"
        >
          <div className="mx-auto max-w-5xl py-4">
            <LiveVoiceWorkspace autoStart onClose={() => setLiveVoiceOpen(false)} />
          </div>
        </div>
      )}
    </div>
  );
}
