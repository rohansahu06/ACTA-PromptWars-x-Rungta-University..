import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentOrchestrator } from '../server/src/agent/orchestrator.js';
import { verifyExecutionAgainstGoal } from '../server/src/agent/result-evaluator.js';
import { geminiService } from '../server/src/services/gemini.service.js';
import { persistenceService } from '../server/src/services/persistence.service.js';
import { buildFinalReport } from '../server/src/tools/report.tool.js';
import type { ExecutionSession } from '../src/shared/types.js';

describe('Autonomous Agent Orchestrator End-to-End Lifecycle', () => {
  const originalEnvKey = process.env.GEMINI_API_KEY;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalEnvKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalEnvKey;
    }
  });

  it('executes independent tasks in parallel, skips LLM for deterministic generate_report, strips unsafe URLs, and passes goal verification', async () => {
    process.env.GEMINI_API_KEY = 'test-key-orchestrator';

    const structuredSpy = vi
      .spyOn(geminiService, 'generateStructuredJson')
      .mockResolvedValueOnce({
        goalAnalysis: {
          mainObjective: 'Compute server monthly compute cost and research runtime baselines',
          expectedOutcome: 'Calculated cost and verified research notes compiled into a report',
          constraints: ['Cite HTTPS sources only'],
          requiredTools: ['calculate', 'web_research', 'generate_report'],
          requiresApproval: false,
        },
        tasks: [
          {
            id: 'task-1',
            title: 'Calculate monthly cost',
            description: 'Compute monthly cost for 200 requests/sec',
            dependencies: [],
            requiredTool: 'calculate',
            expectedOutput: 'Numeric cost',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'task-2',
            title: 'Research serverless baselines',
            description: 'Find serverless runtime billing metrics',
            dependencies: [],
            requiredTool: 'web_research',
            expectedOutput: 'Grounded summary',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'task-3',
            title: 'Compile final execution report',
            description: 'Compile verified findings into report',
            dependencies: ['task-1', 'task-2'],
            requiredTool: 'generate_report',
            expectedOutput: 'Final report',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
        ],
      } as never);

    const fnTurnSpy = vi
      .spyOn(geminiService, 'runFunctionCallingTurn')
      .mockImplementation(async (opts) => {
        const userText = String(opts.contents[0]?.parts?.[0]?.text ?? '');
        if (userText.includes('Current Task ID: task-1')) {
          return {
            text: '',
            functionCalls: [
              { id: 'c1', name: 'calculate', args: { expression: '1200 * 1.15' } },
            ],
          };
        }
        return {
          text: '',
          functionCalls: [
            { id: 'c2', name: 'web_research', args: { query: 'Cloud Run request pricing' } },
          ],
        };
      });

    vi.spyOn(geminiService, 'searchWithGrounding').mockResolvedValueOnce({
      summary: 'Cloud Run bills per vCPU-second and request count.',
      groundingUsed: true,
      sources: [
        { title: 'Cloud Run Pricing', uri: 'https://cloud.google.com/run/pricing' },
        { title: 'Malicious Link', uri: 'javascript:alert(1)' },
      ],
    });

    const session = await agentOrchestrator.startExecution({
      goal: 'Calculate 1200 * 1.15 and research Cloud Run pricing, then produce a report.',
      requireApprovalForExternalActions: false,
      awaitCompletion: true,
    });

    expect(structuredSpy).toHaveBeenCalledTimes(1);
    // generate_report compiled deterministically without a 3rd function-calling LLM call
    expect(fnTurnSpy).toHaveBeenCalledTimes(2);
    expect(session.status).toBe('COMPLETED');
    expect(session.tasks.every((t) => t.status === 'COMPLETED')).toBe(true);
    expect(session.toolExecutions.some((e) => e.outputSummary.includes('1380'))).toBe(true);
    expect(session.report?.outcome).toBe('SUCCESS');
    expect(session.report?.verificationNotes?.[0]).toMatch(/Goal verification passed/i);
    expect(session.report?.sources).toEqual([
      { title: 'Cloud Run Pricing', uri: 'https://cloud.google.com/run/pricing' },
    ]);
  });

  it('preserves datasetId across human approval pause and completes dataset analysis upon approval', async () => {
    process.env.GEMINI_API_KEY = 'test-key-approval';

    const datasetId = 'ds_approval_test_1';
    persistenceService.saveRawDataset({
      id: datasetId,
      datasetName: 'quarterly_revenue.csv',
      format: 'csv',
      content: 'quarter,revenue\nQ1,100\nQ2,120\nQ3,140\nQ4,160\nQ5,180',
      createdAt: new Date().toISOString(),
    });

    vi.spyOn(geminiService, 'generateStructuredJson')
      .mockResolvedValueOnce({
        goalAnalysis: {
          mainObjective: 'Analyze quarterly revenue dataset and publish findings',
          expectedOutcome: 'Verified dataset analysis report',
          constraints: [],
          requiredTools: ['analyze_dataset', 'generate_report'],
          requiresApproval: true,
          approvalReason: 'External publishing confirmation requested.',
        },
        tasks: [
          {
            id: 'task-1',
            title: 'Analyze attached revenue dataset',
            description: 'Profile metrics and anomalies on dataset',
            dependencies: [],
            requiredTool: 'analyze_dataset',
            expectedOutput: 'Statistical analysis',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'task-2',
            title: 'Generate report',
            description: 'Compile findings',
            dependencies: ['task-1'],
            requiredTool: 'generate_report',
            expectedOutput: 'Report',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
        ],
      } as never)
      // Second structured JSON call comes from analyzeDatasetContent AI insights
      .mockResolvedValueOnce({
        interpretation: 'Revenue rises steadily by +20 per quarter.',
        keyInsights: ['Mean revenue is 140 across 5 quarters.'],
      } as never);

    vi.spyOn(geminiService, 'runFunctionCallingTurn').mockResolvedValueOnce({
      text: '',
      functionCalls: [
        { id: 'c_ds', name: 'analyze_dataset', args: { datasetId } },
      ],
    });

    const initial = await agentOrchestrator.startExecution({
      goal: 'Analyze quarterly revenue dataset and prepare for external report publishing.',
      requireApprovalForExternalActions: true,
      datasetId,
      awaitCompletion: true,
    });

    expect(initial.status).toBe('AWAITING_APPROVAL');
    expect(initial.datasetId).toBe(datasetId);
    expect(initial.pendingApproval?.taskId).toBe('task-1');

    const resumed = await agentOrchestrator.approveAndResume(initial.id, true, 'Approved by user', true);
    expect(resumed.status).toBe('COMPLETED');
    expect(resumed.datasetId).toBe(datasetId);
    expect(resumed.toolExecutions.some((e) => e.toolName === 'analyze_dataset' && e.status === 'SUCCESS')).toBe(true);
    expect(resumed.report?.outcome).toBe('SUCCESS');
  });

  it('cancels cleanly when user declines approval at human-in-the-loop gate', async () => {
    process.env.GEMINI_API_KEY = 'test-key-decline';

    vi.spyOn(geminiService, 'generateStructuredJson').mockResolvedValueOnce({
      goalAnalysis: {
        mainObjective: 'Send executive summary externally',
        expectedOutcome: 'Approval requested',
        constraints: [],
        requiredTools: ['web_research', 'generate_report'],
        requiresApproval: true,
        approvalReason: 'Requires explicit confirmation.',
      },
      tasks: [
        {
          id: 'task-1',
          title: 'Gather public facts',
          description: 'Search public data',
          dependencies: [],
          requiredTool: 'web_research',
          expectedOutput: 'Facts',
          status: 'PENDING',
          attempts: 0,
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'task-2',
          title: 'Final report',
          description: 'Compile summary',
          dependencies: ['task-1'],
          requiredTool: 'generate_report',
          expectedOutput: 'Summary',
          status: 'PENDING',
          attempts: 0,
          updatedAt: new Date().toISOString(),
        },
      ],
    } as never);

    const initial = await agentOrchestrator.startExecution({
      goal: 'Send an external email summary after researching trends.',
      requireApprovalForExternalActions: true,
      awaitCompletion: true,
    });

    expect(initial.status).toBe('AWAITING_APPROVAL');
    const declined = await agentOrchestrator.approveAndResume(initial.id, false, 'Do not proceed');
    expect(declined.status).toBe('CANCELLED');
    expect(declined.tasks[0].status).toBe('SKIPPED');
    expect(declined.adaptations).toHaveLength(1);
    expect(declined.report?.limitations[0]).toMatch(/declined approval/i);
  });

  it('adapts via replanner on failing tool invocation and rejects missing attached datasets upfront', async () => {
    process.env.GEMINI_API_KEY = 'test-key-recover';

    await expect(
      agentOrchestrator.startExecution({
        goal: 'Analyze nonexistent dataset for anomalies.',
        datasetId: 'ds_missing_9999',
      }),
    ).rejects.toMatchObject({ code: 'DATASET_NOT_FOUND', statusCode: 404 });

    let fnTurnCall = 0;
    vi.spyOn(geminiService, 'generateStructuredJson')
      // Call 1: goal analysis & plan
      .mockResolvedValueOnce({
        goalAnalysis: {
          mainObjective: 'Compute square root safely',
          expectedOutcome: 'Calculated result',
          constraints: [],
          requiredTools: ['calculate', 'generate_report'],
          requiresApproval: false,
        },
        tasks: [
          {
            id: 'task-1',
            title: 'Compute expression',
            description: 'Evaluate math expression',
            dependencies: [],
            requiredTool: 'calculate',
            expectedOutput: 'Numeric result',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'task-2',
            title: 'Compile report',
            description: 'Produce summary',
            dependencies: ['task-1'],
            requiredTool: 'generate_report',
            expectedOutput: 'Report',
            status: 'PENDING',
            attempts: 0,
            updatedAt: new Date().toISOString(),
          },
        ],
      } as never)
      // Call 2: replanner recovery strategy after task-1 fails
      .mockResolvedValueOnce({
        recoverable: true,
        action: 'adjust_and_retry',
        reason: 'Invalid domain sqrt(-4); fix input to positive sqrt(144).',
        strategy: 'Adjust expression to valid non-negative argument and retry.',
        adjustedDescription: 'Compute sqrt(144) safely',
      } as never);

    vi.spyOn(geminiService, 'runFunctionCallingTurn').mockImplementation(async () => {
      fnTurnCall += 1;
      if (fnTurnCall === 1) {
        return {
          text: '',
          functionCalls: [{ id: 'f1', name: 'calculate', args: { expression: 'sqrt(-4)' } }],
        };
      }
      return {
        text: '',
        functionCalls: [{ id: 'f2', name: 'calculate', args: { expression: 'sqrt(144)' } }],
      };
    });

    const recovered = await agentOrchestrator.startExecution({
      goal: 'Compute a square root metric and produce a report.',
      requireApprovalForExternalActions: false,
      awaitCompletion: true,
    });

    expect(recovered.status).toBe('COMPLETED');
    expect(recovered.adaptations.length).toBeGreaterThanOrEqual(1);
    expect(recovered.toolExecutions.some((e) => e.status === 'FAILED')).toBe(true);
    expect(recovered.toolExecutions.some((e) => e.status === 'SUCCESS' && e.outputSummary.includes('12'))).toBe(true);
  });

  it('verifies missing required tool coverage rigorously in verifyExecutionAgainstGoal', () => {
    const partialSession: ExecutionSession = {
      id: 'sess_verify_1',
      goal: 'Research and calculate budget',
      status: 'RUNNING',
      goalAnalysis: {
        mainObjective: 'Research and calculate budget',
        expectedOutcome: 'Both research and math completed',
        constraints: [],
        requiredTools: ['web_research', 'calculate'],
        requiresApproval: false,
      },
      tasks: [
        {
          id: 'task-1',
          title: 'Compute baseline',
          description: 'Run math',
          dependencies: [],
          requiredTool: 'calculate',
          expectedOutput: 'Number',
          status: 'COMPLETED',
          attempts: 1,
          resultSummary: '100',
          updatedAt: new Date().toISOString(),
        },
        {
          id: 'task-2',
          title: 'Web lookup',
          description: 'Search docs',
          dependencies: [],
          requiredTool: 'web_research',
          expectedOutput: 'Summary',
          status: 'FAILED',
          attempts: 2,
          error: 'Timeout',
          updatedAt: new Date().toISOString(),
        },
      ],
      toolExecutions: [
        {
          id: 'e1',
          taskId: 'task-1',
          toolName: 'calculate',
          action: 'Evaluate "50 + 50"',
          args: { expression: '50 + 50' },
          status: 'SUCCESS',
          outputSummary: '50 + 50 = 100',
          durationMs: 2,
          timestamp: new Date().toISOString(),
        },
      ],
      adaptations: [],
      stepCount: 2,
      maxSteps: 12,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const verification = verifyExecutionAgainstGoal(partialSession);
    expect(verification.satisfied).toBe(false);
    expect(verification.outcome).toBe('PARTIAL');
    expect(verification.missingTools).toContain('web_research');

    const report = buildFinalReport(partialSession, {
      verificationNotes: verification.verificationNotes,
    });
    expect(report.outcome).toBe('PARTIAL');
    expect(report.verificationNotes?.length).toBeGreaterThan(0);
  });
});
