import type { ExecutionSession } from '../shared/types';

export function formatReportAsMarkdown(session: ExecutionSession): string {
  const r = session.report;
  if (!r) return '';
  const parts: string[] = [r.executiveSummary];
  if (r.findings.length > 0) {
    parts.push('### Key Findings\n' + r.findings.map((f) => `- ${f}`).join('\n'));
  }
  if (r.limitations.length > 0) {
    parts.push('### Limitations & Notes\n' + r.limitations.map((l) => `- ${l}`).join('\n'));
  }
  return parts.join('\n\n');
}

export function buildExecutionReportMarkdownDocument(
  session: ExecutionSession,
  includeTaskBreakdown = false,
): string | null {
  const r = session.report;
  if (!r) return null;

  const lines: string[] = [
    `# ACTA ${includeTaskBreakdown ? 'Execution ' : ''}Report — ${r.sessionId}`,
    '',
    `**Goal:** ${r.originalGoal}`,
    `**Outcome:** ${r.outcome}`,
    `**Generated:** ${r.generatedAt}`,
    '',
    '## Executive Summary',
    r.executiveSummary,
  ];

  if (includeTaskBreakdown) {
    lines.push(
      '',
      '## Completed Tasks',
      ...(r.completedTasks.length > 0
        ? r.completedTasks.map((t) => `- **${t.id} (${t.title}):** ${t.resultSummary}`)
        : ['- None']),
      '',
      '## Failed Tasks',
      ...(r.failedTasks.length > 0
        ? r.failedTasks.map((t) => `- **${t.id} (${t.title}):** ${t.error}`)
        : ['- None']),
      '',
      '## Skipped Tasks',
      ...(r.skippedTasks.length > 0
        ? r.skippedTasks.map((t) => `- **${t.id} (${t.title}):** ${t.reason}`)
        : ['- None']),
    );
  }

  lines.push(
    '',
    '## Key Findings',
    ...(r.findings.length > 0 ? r.findings.map((f) => `- ${f}`) : ['- None']),
    '',
    '## Grounded Sources',
    ...(r.sources.length > 0 ? r.sources.map((s) => `- [${s.title}](${s.uri})`) : ['- None']),
    '',
    '## Limitations',
    ...(r.limitations.length > 0 ? r.limitations.map((l) => `- ${l}`) : ['- None']),
  );

  return lines.join('\n');
}

export function downloadSessionReportMarkdown(
  session: ExecutionSession,
  options: { includeTaskBreakdown?: boolean; fileNamePrefix?: string } = {},
): boolean {
  const markdown = buildExecutionReportMarkdownDocument(
    session,
    Boolean(options.includeTaskBreakdown),
  );
  if (!markdown || !session.report) return false;

  const prefix = options.fileNamePrefix || 'acta-report';
  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${prefix}-${session.report.sessionId}.md`;
  anchor.click();
  URL.revokeObjectURL(url);
  return true;
}
