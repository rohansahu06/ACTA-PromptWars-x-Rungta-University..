import crypto from 'node:crypto';
import type { IncomingMessage, Server as HttpServer } from 'node:http';
import {
  ActivityHandling,
  EndSensitivity,
  GoogleGenAI,
  InteractionStatus,
  Modality,
  StartSensitivity,
  ThinkingLevel,
  type LiveServerMessage,
} from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';
import type { ChatMessage, ExecutionSession, SourceReference } from '../../../src/shared/types.js';
import { agentOrchestrator } from '../agent/orchestrator.js';
import { config } from '../config/env.js';
import { runDeveloperAnalysis } from '../modules/developer/developer.service.js';
import { detectPromptInjection } from '../schemas/validation.js';
import { evaluateMathExpression } from '../tools/calculator.tool.js';
import { runResearchTool } from '../tools/research.tool.js';
import { logEvent } from '../utils/logger.js';
import {
  ALLOWED_VOICES,
  BASE_LIVE_SYSTEM_INSTRUCTION,
  HEARTBEAT_INTERVAL_MS,
  IDLE_TIMEOUT_MS,
  LIVE_MODEL,
  LIVE_TOOLS,
  MAX_WS_PAYLOAD_BYTES,
} from './live.constants.js';
import {
  buildSharedContextSummary,
  isLiveOriginAllowed,
  LiveConnectionGuard,
  validateLiveClientFrame,
  type ValidatedLiveFrame,
} from './live.guard.js';
import { pdfService } from './pdf.service.js';
import { persistenceService } from './persistence.service.js';

export {
  buildSharedContextSummary,
  isLiveOriginAllowed,
  LiveConnectionGuard,
  validateLiveClientFrame,
  type ValidatedLiveFrame,
};

function appendTranscriptFragment(existing: string, fragment: string): string {
  if (!fragment) return existing;
  if (!existing) return fragment.trimStart();
  const needsSpace = !/\s$/.test(existing) && !/^[\s.,!?;:'")]/.test(fragment);
  return `${existing}${needsSpace ? ' ' : ''}${fragment}`;
}

let liveAiInstance: GoogleGenAI | null = null;
let liveAiKeyUsed = '';

function getLiveAiClient(): GoogleGenAI {
  const apiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets to use Gemini 4 Live.',
    );
  }
  if (!liveAiInstance || liveAiKeyUsed !== apiKey) {
    liveAiKeyUsed = apiKey;
    liveAiInstance = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return liveAiInstance;
}

function safeSend(ws: WebSocket, payload: Record<string, unknown>): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachLiveVoiceServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });
  const connectionGuard = new LiveConnectionGuard(25, 4);

  httpServer.on('upgrade', (req: IncomingMessage, socket, head) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (url.pathname !== '/api/v1/live') {
        return;
      }

      if (!isLiveOriginAllowed(req.headers.origin, req.headers.host, config.allowedOrigins)) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', async (clientWs: WebSocket, req: IncomingMessage) => {
    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0]?.trim()
        : undefined) ||
      req.socket.remoteAddress ||
      'unknown';

    const gate = connectionGuard.tryAcquire(clientIp);
    if (!gate.allowed) {
      safeSend(clientWs, { type: 'error', message: gate.reason });
      clientWs.close(1008, gate.reason);
      return;
    }

    const url = new URL(req.url || '/api/v1/live', 'http://localhost');
    const requestedVoice = url.searchParams.get('voice') || 'Zephyr';
    const voiceName = ALLOWED_VOICES.has(requestedVoice) ? requestedVoice : 'Zephyr';

    let closed = false;
    let isAlive = true;
    let lastClientActivityAt = Date.now();

    const sessionUnsubscribers = new Map<string, () => void>();
    const reportedTerminalSessions = new Set<string>();
    const inFlightCallIds = new Set<string>();
    const cancelledCallIds = new Set<string>();

    let pendingUserTranscript = '';
    let pendingAssistantTranscript = '';
    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    const preConnectQueue: ValidatedLiveFrame[] = [];
    const MAX_PRECONNECT_FRAMES = 60;

    const flushVoiceTranscriptsToSharedHistory = () => {
      const batch: ChatMessage[] = [];
      const userText = pendingUserTranscript.trim();
      const assistantText = pendingAssistantTranscript.trim();
      pendingUserTranscript = '';
      pendingAssistantTranscript = '';

      if (userText && userText.length >= 2) {
        batch.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          role: 'user',
          text: userText,
          source: 'voice',
          timestamp: new Date().toISOString(),
        });
      }
      if (assistantText && assistantText.length >= 2) {
        batch.push({
          id: `msg_${crypto.randomUUID().slice(0, 8)}`,
          role: 'assistant',
          text: assistantText,
          source: 'voice',
          timestamp: new Date().toISOString(),
        });
      }
      if (batch.length > 0) {
        persistenceService.appendChatMessages(batch);
      }
    };

    const heartbeatTimer = setInterval(() => {
      if (closed) return;
      if (Date.now() - lastClientActivityAt > IDLE_TIMEOUT_MS) {
        safeSend(clientWs, {
          type: 'error',
          message: 'Live voice session timed out due to inactivity. Reconnect anytime.',
        });
        cleanup();
        clientWs.close(1000, 'Idle timeout');
        return;
      }
      if (!isAlive) {
        cleanup();
        clientWs.terminate();
        return;
      }
      isAlive = false;
      try {
        clientWs.ping();
      } catch {
        cleanup();
      }
    }, HEARTBEAT_INTERVAL_MS);

    clientWs.on('pong', () => {
      isAlive = true;
    });

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeatTimer);
      preConnectQueue.length = 0;
      flushVoiceTranscriptsToSharedHistory();

      for (const id of inFlightCallIds) {
        cancelledCallIds.add(id);
      }
      inFlightCallIds.clear();

      for (const unsubscribe of sessionUnsubscribers.values()) {
        unsubscribe();
      }
      sessionUnsubscribers.clear();

      try {
        liveSession?.close();
      } catch {
        // Ignore close errors during teardown
      }
      liveSession = null;
      connectionGuard.release(clientIp);
    };

    const dispatchClientFrame = (frame: ValidatedLiveFrame) => {
      if (closed) return;

      if (frame.type === 'ping') {
        safeSend(clientWs, { type: 'pong', ts: frame.ts ?? Date.now() });
        return;
      }

      if (frame.type === 'close') {
        cleanup();
        clientWs.close();
        return;
      }

      if (!liveSession) {
        if (
          frame.type === 'audio' ||
          frame.type === 'audio_stream_end' ||
          frame.type === 'text' ||
          frame.type === 'interrupt'
        ) {
          if (preConnectQueue.length >= MAX_PRECONNECT_FRAMES) {
            preConnectQueue.shift();
          }
          preConnectQueue.push(frame);
        }
        return;
      }

      if (frame.type === 'audio') {
        try {
          liveSession.sendRealtimeInput({
            audio: { data: frame.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch (err) {
          logEvent('WARNING', 'gemini_live_audio_send_failed', {
            message: err instanceof Error ? err.message : 'Send failed',
          });
        }
      } else if (frame.type === 'audio_stream_end') {
        try {
          liveSession.sendRealtimeInput({ audioStreamEnd: true });
        } catch {
          // Ignore if stream already closing
        }
      } else if (frame.type === 'text') {
        pendingUserTranscript = appendTranscriptFragment(pendingUserTranscript, frame.text);
        try {
          liveSession.sendRealtimeInput({ text: frame.text });
        } catch (err) {
          safeSend(clientWs, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Unable to send text cue.',
          });
        }
      } else if (frame.type === 'interrupt') {
        for (const id of inFlightCallIds) {
          cancelledCallIds.add(id);
        }
        flushVoiceTranscriptsToSharedHistory();
        safeSend(clientWs, { type: 'interrupted' });
      } else if (frame.type === 'approve_session') {
        void agentOrchestrator
          .approveAndResume(frame.sessionId, frame.approved)
          .then((session) => {
            safeSend(clientWs, { type: 'agent_session', session });
            try {
              liveSession?.sendRealtimeInput({
                text: `[Backend Execution Update] User ${frame.approved ? 'approved' : 'declined'} session ${session.id}. Current status: ${session.status}.`,
              });
            } catch {
              // Ignore if closed
            }
          })
          .catch((err) => {
            safeSend(clientWs, {
              type: 'error',
              message: err instanceof Error ? err.message : 'Approval update failed.',
            });
          });
      } else if (frame.type === 'cancel_session') {
        try {
          const session = agentOrchestrator.cancelSession(frame.sessionId);
          safeSend(clientWs, { type: 'agent_session', session });
        } catch (err) {
          safeSend(clientWs, {
            type: 'error',
            message: err instanceof Error ? err.message : 'Unable to cancel session.',
          });
        }
      }
    };

    // Register WebSocket listeners immediately so no frames or close events are dropped during Gemini handshake
    clientWs.on('message', (raw) => {
      if (closed) return;
      lastClientActivityAt = Date.now();
      isAlive = true;

      const validated = validateLiveClientFrame(raw.toString());
      if (!validated.ok) {
        if (validated.error !== 'Invalid audio frame size.') {
          safeSend(clientWs, { type: 'error', message: validated.error });
        }
        return;
      }

      dispatchClientFrame(validated.frame);
    });

    clientWs.on('close', () => {
      cleanup();
    });

    clientWs.on('error', () => {
      cleanup();
    });

    try {
      const liveAi = getLiveAiClient();
      safeSend(clientWs, { type: 'connection', status: 'connecting', voiceName });

      const sharedContext = buildSharedContextSummary(
        persistenceService.listChatMessages(),
        persistenceService.listExecutions(),
      );
      const effectiveSystemInstruction = sharedContext
        ? `${BASE_LIVE_SYSTEM_INSTRUCTION}\n\n${sharedContext}`
        : BASE_LIVE_SYSTEM_INSTRUCTION;

      const monitorExecutionSession = (sessionId: string) => {
        if (sessionUnsubscribers.has(sessionId)) return;

        const handleSessionUpdate = (latest: ExecutionSession) => {
          if (closed) {
            sessionUnsubscribers.get(sessionId)?.();
            sessionUnsubscribers.delete(sessionId);
            return;
          }

          safeSend(clientWs, { type: 'agent_session', session: latest });

          if (
            ['AWAITING_APPROVAL', 'COMPLETED', 'PARTIAL', 'FAILED', 'CANCELLED'].includes(
              latest.status,
            ) &&
            !reportedTerminalSessions.has(`${latest.id}:${latest.status}`)
          ) {
            reportedTerminalSessions.add(`${latest.id}:${latest.status}`);

            if (latest.status !== 'AWAITING_APPROVAL') {
              sessionUnsubscribers.get(sessionId)?.();
              sessionUnsubscribers.delete(sessionId);
            }

            if (liveSession && !closed) {
              let summaryCue = '';
              if (latest.status === 'AWAITING_APPROVAL' && latest.pendingApproval) {
                summaryCue = `[Backend Execution Update] Session ${latest.id} is AWAITING_APPROVAL for "${latest.pendingApproval.actionDescription}". Ask the user calmly whether they want to approve or decline using the confirmation buttons.`;
              } else if (latest.report) {
                summaryCue = `[Backend Execution Update] Session ${latest.id} finished with status ${latest.status}. Executive summary: ${latest.report.executiveSummary}. Top findings: ${latest.report.findings.slice(0, 3).join(' | ') || 'None'}. Speak a concise, natural spoken summary of these verified results without reading markdown symbols.`;
              } else {
                summaryCue = `[Backend Execution Update] Session ${latest.id} ended with status ${latest.status}. ${latest.error || latest.currentDecision || ''}`;
              }

              try {
                liveSession.sendRealtimeInput({ text: summaryCue });
              } catch {
                // Ignore if live session closed concurrently
              }
            }
          }
        };

        const unsubscribe = persistenceService.subscribeExecution(sessionId, handleSessionUpdate);
        sessionUnsubscribers.set(sessionId, unsubscribe);

        const initial = persistenceService.getExecution(sessionId);
        if (initial) {
          handleSessionUpdate(initial);
        }
      };

      const executeVoiceToolCall = async (call: {
        id?: string;
        name?: string;
        args?: Record<string, unknown>;
      }) => {
        const callId = call.id || `call_${Date.now()}`;
        const toolName = call.name || '';
        const args = call.args || {};

        if (cancelledCallIds.has(callId)) {
          return;
        }
        inFlightCallIds.add(callId);

        let responsePayload: Record<string, unknown>;

        try {
          if (toolName === 'run_quick_research') {
            const query = typeof args.query === 'string' ? args.query.trim() : '';
            if (!query) {
              responsePayload = { error: 'Missing query parameter.' };
            } else {
              const res = await runResearchTool(query);
              if (!cancelledCallIds.has(callId) && !closed) {
                const sources: SourceReference[] = res.sources.slice(0, 4);
                if (sources.length > 0) {
                  safeSend(clientWs, { type: 'sources', sources });
                }
                responsePayload = {
                  summary: res.evidenceSummary,
                  sources,
                };
              } else {
                return;
              }
            }
          } else if (toolName === 'calculate_math') {
            const expression = typeof args.expression === 'string' ? args.expression : '';
            const value = evaluateMathExpression(expression);
            responsePayload = { expression, result: value };
          } else if (toolName === 'start_autonomous_task') {
            const goal = typeof args.goal === 'string' ? args.goal.trim() : '';
            if (goal.length < 5) {
              responsePayload = { error: 'Goal must be at least 5 characters.' };
            } else if (detectPromptInjection(goal).flagged) {
              responsePayload = { error: 'Goal was rejected by ACTA safety validation.' };
            } else {
              const session = await agentOrchestrator.startExecution({
                goal,
                requireApprovalForExternalActions: true,
              });
              safeSend(clientWs, { type: 'agent_session', session });
              monitorExecutionSession(session.id);
              responsePayload = {
                sessionId: session.id,
                status: session.status,
                note: 'Autonomous execution started. Inform the user briefly; a [Backend Execution Update] will arrive once backend verification finishes.',
              };
            }
          } else if (toolName === 'check_autonomous_task') {
            const requestedId = typeof args.sessionId === 'string' ? args.sessionId.trim() : '';
            const session = requestedId
              ? persistenceService.getExecution(requestedId)
              : persistenceService.listExecutions()[0];
            if (!session) {
              responsePayload = { error: 'No matching execution session found.' };
            } else {
              safeSend(clientWs, { type: 'agent_session', session });
              responsePayload = {
                sessionId: session.id,
                status: session.status,
                currentDecision: session.currentDecision,
                completedTasks: session.tasks.filter((t) => t.status === 'COMPLETED').length,
                totalTasks: session.tasks.length,
                executiveSummary: session.report?.executiveSummary,
              };
            }
          } else if (toolName === 'run_developer_assistant') {
            const opRaw = typeof args.operation === 'string' ? args.operation : 'review';
            const validOps = ['review', 'debug', 'tests', 'docs', 'refactor'] as const;
            const operation = (validOps as readonly string[]).includes(opRaw)
              ? (opRaw as (typeof validOps)[number])
              : 'review';
            const language = typeof args.language === 'string' ? args.language : 'TypeScript';
            const code = typeof args.codeOrSpec === 'string' ? args.codeOrSpec : '';
            const context = typeof args.context === 'string' ? args.context : undefined;
            const res = await runDeveloperAnalysis({
              operation,
              language,
              code: code.length >= 5 ? code : `// Specification:\n// ${code}`,
              context,
            });
            if (!cancelledCallIds.has(callId) && !closed) {
              safeSend(clientWs, { type: 'developer_result', result: res });
              responsePayload = {
                summary: res.summary,
                findingsCount: res.findings.length,
                howToRun: res.howToRun,
              };
            } else {
              return;
            }
          } else if (toolName === 'generate_pdf') {
            const title = typeof args.title === 'string' ? args.title.trim() : 'ACTA Report';
            const subtitle = typeof args.subtitle === 'string' ? args.subtitle.trim() : undefined;
            const content = typeof args.content === 'string' ? args.content.trim() : '';
            if (content.length < 10) {
              responsePayload = { error: 'PDF content must be at least 10 characters.' };
            } else {
              const { artifact } = await pdfService.createPdf({
                title: title || 'ACTA Report',
                subtitle: subtitle || 'Created via ACTA Live Voice',
                content,
              });
              if (!cancelledCallIds.has(callId) && !closed) {
                safeSend(clientWs, { type: 'pdf_artifact', pdf: artifact });
                responsePayload = {
                  fileName: artifact.fileName,
                  title: artifact.title,
                  sizeBytes: artifact.sizeBytes,
                  status: 'PDF compiled and ready for download in the ACTA interface.',
                };
              } else {
                return;
              }
            }
          } else {
            responsePayload = { error: `Tool "${toolName}" is not supported.` };
          }
        } catch (err) {
          responsePayload = {
            error: err instanceof Error ? err.message : 'Tool execution error',
          };
        } finally {
          inFlightCallIds.delete(callId);
        }

        if (liveSession && !closed && !cancelledCallIds.has(callId)) {
          liveSession.sendToolResponse({
            functionResponses: [
              {
                id: callId,
                name: toolName,
                response: responsePayload,
              },
            ],
          });
        }
      };

      liveSession = await liveAi.live.connect({
        model: LIVE_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName,
              },
            },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          realtimeInputConfig: {
            automaticActivityDetection: {
              disabled: false,
              startOfSpeechSensitivity: StartSensitivity.START_SENSITIVITY_HIGH,
              endOfSpeechSensitivity: EndSensitivity.END_SENSITIVITY_HIGH,
              prefixPaddingMs: 120,
              silenceDurationMs: 550,
            },
            activityHandling: ActivityHandling.START_OF_ACTIVITY_INTERRUPTS,
          },
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.LOW,
          },
          tools: [{ functionDeclarations: LIVE_TOOLS }],
          systemInstruction: effectiveSystemInstruction,
        },
        callbacks: {
          onopen: () => {
            logEvent('INFO', 'gemini_live_connected', { model: LIVE_MODEL, voiceName });
            safeSend(clientWs, {
              type: 'connection',
              status: 'connected',
              voiceName,
              model: LIVE_MODEL,
            });
          },
          onmessage: (message: LiveServerMessage) => {
            if (closed) return;
            const content = message.serverContent;

            if (content?.inputTranscription?.text) {
              pendingUserTranscript = appendTranscriptFragment(
                pendingUserTranscript,
                content.inputTranscription.text,
              );
              safeSend(clientWs, {
                type: 'transcript',
                role: 'user',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              pendingAssistantTranscript = appendTranscriptFragment(
                pendingAssistantTranscript,
                content.outputTranscription.text,
              );
              safeSend(clientWs, {
                type: 'transcript',
                role: 'assistant',
                text: content.outputTranscription.text,
              });
            }

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (content?.interrupted) {
              flushVoiceTranscriptsToSharedHistory();
              safeSend(clientWs, { type: 'interrupted' });
            }

            if (content?.turnComplete) {
              flushVoiceTranscriptsToSharedHistory();
              safeSend(clientWs, { type: 'turn_complete' });
            }

            if (content?.interactionStatus === InteractionStatus.IN_PROGRESS) {
              safeSend(clientWs, { type: 'interaction_status', status: 'in_progress' });
            } else if (content?.interactionStatus === InteractionStatus.IDLE) {
              safeSend(clientWs, { type: 'interaction_status', status: 'idle' });
            }

            const cancelledIds = message.toolCallCancellation?.ids ?? [];
            if (cancelledIds.length > 0) {
              for (const cancelledId of cancelledIds) {
                if (cancelledId) {
                  cancelledCallIds.add(cancelledId);
                }
              }
              logEvent('INFO', 'gemini_live_tool_cancelled', { count: cancelledIds.length });
              safeSend(clientWs, { type: 'tool_cancelled', ids: cancelledIds });
            }

            for (const call of message.toolCall?.functionCalls ?? []) {
              void executeVoiceToolCall(call);
            }
          },
          onerror: (ev) => {
            const errMessage =
              ev && typeof ev === 'object' && 'message' in ev
                ? String((ev as { message?: unknown }).message)
                : 'Gemini Live stream error occurred.';
            logEvent('ERROR', 'gemini_live_error', { message: errMessage });
            safeSend(clientWs, { type: 'error', message: errMessage });
          },
          onclose: (ev) => {
            const reason =
              ev && typeof ev === 'object' && 'reason' in ev
                ? String((ev as { reason?: unknown }).reason)
                : '';
            logEvent('INFO', 'gemini_live_closed', { reason });
            safeSend(clientWs, { type: 'connection', status: 'disconnected', reason });
            cleanup();
          },
        },
      });

      if (closed) {
        try {
          liveSession.close();
        } catch {
          // Ignore close error
        }
        liveSession = null;
        return;
      }

      if (preConnectQueue.length > 0) {
        const queued = preConnectQueue.splice(0, preConnectQueue.length);
        for (const frame of queued) {
          dispatchClientFrame(frame);
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to establish Gemini Live connection.';
      logEvent('ERROR', 'gemini_live_connect_failed', { message });
      safeSend(clientWs, { type: 'error', message });
      cleanup();
      clientWs.close();
      return;
    }
  });
}
