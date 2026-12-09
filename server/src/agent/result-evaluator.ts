import type { AgentTask, ExecutionSession, ToolExecutionRecord } from '../../../src/shared/types.js';

export interface EvaluationOutcome {
  succeeded: boolean;
  reason: string;
  shouldRetry: boolean;
}

export interface GoalVerificationResult {
  satisfied: boolean;
  outcome: 'SUCCESS' | 'PARTIAL' | 'FAILED';
  verificationNotes: string[];
  missingTools: string[];
}

export function evaluateToolOutcome(
  task: AgentTask,
  execution: ToolExecutionRecord,
  maxRetries: number,
): EvaluationOutcome {
  if (execution.status === 'DENIED') {
    return {
      succeeded: false,
      reason: execution.error || 'Tool call denied by backend security policy.',
      shouldRetry: task.attempts < maxRetries,
    };
  }

  if (execution.status === 'FAILED') {
    const isUnrecoverable =
      /GEMINI_NOT_CONFIGURED|GEMINI_AUTH_ERROR|DATASET_NOT_FOUND/i.test(execution.error || '');
    return {
      succeeded: false,
      reason: execution.error || 'Tool execution failed.',
      shouldRetry: !isUnrecoverable && task.attempts < maxRetries,
    };
  }

  if (!execution.outputSummary || execution.outputSummary.trim().length < 2) {
    return {
      succeeded: false,
      reason: 'Tool returned an empty output summary.',
      shouldRetry: task.attempts < maxRetries,
    };
  }

  return {
    succeeded: true,
    reason: `Task "${task.title}" satisfied expected output via ${execution.toolName}.`,
    shouldRetry: false,
  };
}

export function verifyExecutionAgainstGoal(session: ExecutionSession): GoalVerificationResult {
  const notes: string[] = [];
  const completedNonReport = session.tasks.filter(
    (t) => t.status === 'COMPLETED' && t.requiredTool !== 'generate_report',
  );
  const completedAll = session.tasks.filter((t) => t.status === 'COMPLETED');
  const failedTasks = session.tasks.filter((t) => t.status === 'FAILED');
  const skippedTasks = session.tasks.filter((t) => t.status === 'SKIPPED');
  const successfulTools = new Set(
    session.toolExecutions.filter((e) => e.status === 'SUCCESS').map((e) => e.toolName),
  );

  const requiredTools = (session.goalAnalysis?.requiredTools ?? []).filter(
    (t) => t !== 'manage_tasks',
  );
  const missingTools = requiredTools.filter((tool) => !successfulTools.has(tool));

  if (completedAll.length === 0) {
    notes.push('No planned tasks completed successfully.');
    return {
      satisfied: false,
      outcome: 'FAILED',
      verificationNotes: notes,
      missingTools,
    };
  }

  if (session.tasks.some((t) => t.requiredTool !== 'generate_report') && completedNonReport.length === 0) {
    notes.push('No substantive execution task completed prior to report compilation.');
    return {
      satisfied: false,
      outcome: 'FAILED',
      verificationNotes: notes,
      missingTools,
    };
  }

  if (failedTasks.length > 0 || skippedTasks.length > 0 || missingTools.length > 0) {
    if (failedTasks.length > 0) {
      notes.push(`${failedTasks.length} planned task(s) ended in FAILED status.`);
    }
    if (skippedTasks.length > 0) {
      notes.push(`${skippedTasks.length} planned task(s) were SKIPPED.`);
    }
    if (missingTools.length > 0) {
      notes.push(`Planned tool coverage missing: ${missingTools.join(', ')}.`);
    }
    return {
      satisfied: false,
      outcome: 'PARTIAL',
      verificationNotes: notes,
      missingTools,
    };
  }

  notes.push(
    `Goal verification passed: all ${completedAll.length} tasks completed with verified tool outputs.`,
  );
  return {
    satisfied: true,
    outcome: 'SUCCESS',
    verificationNotes: notes,
    missingTools: [],
  };
}
