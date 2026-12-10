import * as vscode from 'vscode';

export interface NerveSourceLocation {
  filePath: string;
  displayPath: string;
  line: number;
  column: number;
  functionName?: string;
}

export interface NerveSpan {
  id: string;
  traceId: string;
  parentId: string | null;
  name: string;
  kind: string;
  startTime: number;
  endTime: number;
  durationMs: number;
  status: string;
  source?: NerveSourceLocation;
  attributes?: Record<string, string | number | boolean | null>;
}

export interface NerveAnomaly {
  id: string;
  type: string;
  severity: 'warning' | 'critical' | string;
  title: string;
  description: string;
  affectedSpanIds: string[];
  estimatedSavingsMs: number;
  suggestedFix: string;
  source?: NerveSourceLocation;
}

export interface NerveTrace {
  id: string;
  method: string;
  route: string;
  statusCode: number;
  startedAt: number;
  durationMs: number;
  status: string;
  spans: NerveSpan[];
  anomalies: NerveAnomaly[];
  replayable?: boolean;
}

export interface MatchedAnomaly {
  trace: NerveTrace;
  anomaly: NerveAnomaly;
  source: NerveSourceLocation;
  line: number;
  occurrences: number;
}

const WINDOWS_DRIVE_RE = /^[a-zA-Z]:\//;

/**
 * Normalize file paths across Windows/macOS/Linux and file:// URIs for reliable matching.
 */
export function normalizePathForMatch(rawPath: string): string {
  if (typeof rawPath !== 'string') return '';
  let normalized = rawPath.trim();
  if (!normalized) return '';

  if (normalized.toLowerCase().startsWith('file://')) {
    normalized = normalized.slice('file://'.length);
    try {
      normalized = decodeURIComponent(normalized);
    } catch {
      // Keep original slice if URI decoding fails.
    }
  }

  normalized = normalized.replace(/\\/g, '/').replace(/\/{2,}/g, '/');

  // Strip leading slash before Windows drive letters (e.g., /C:/Users/... -> C:/Users/...)
  if (/^\/[a-zA-Z]:\//.test(normalized)) {
    normalized = normalized.slice(1);
  }

  // Lowercase Windows drive letter for consistent comparison.
  if (WINDOWS_DRIVE_RE.test(normalized)) {
    normalized = `${normalized[0]!.toLowerCase()}${normalized.slice(1)}`;
  }

  // Strip trailing slash unless path is "/" or "d:/".
  if (
    normalized.length > 1 &&
    normalized.endsWith('/') &&
    !(normalized.length === 3 && WINDOWS_DRIVE_RE.test(normalized))
  ) {
    normalized = normalized.slice(0, -1);
  }

  return normalized;
}

function isSameOrSuffixPath(docNorm: string, candidateRaw: string): boolean {
  const candidateNorm = normalizePathForMatch(candidateRaw);
  if (!docNorm || !candidateNorm) return false;

  const caseInsensitive =
    WINDOWS_DRIVE_RE.test(docNorm) || WINDOWS_DRIVE_RE.test(candidateNorm);
  const a = caseInsensitive ? docNorm.toLowerCase() : docNorm;
  const b = caseInsensitive ? candidateNorm.toLowerCase() : candidateNorm;

  if (a === b) return true;

  // Match relative displayPath (e.g., "src/routes/orders.ts") against absolute doc path.
  if (!b.startsWith('/') && !WINDOWS_DRIVE_RE.test(b)) {
    return a.endsWith(`/${b}`);
  }
  if (!a.startsWith('/') && !WINDOWS_DRIVE_RE.test(a)) {
    return b.endsWith(`/${a}`);
  }
  return false;
}

function resolveAnomalySource(
  trace: NerveTrace,
  anomaly: NerveAnomaly,
): NerveSourceLocation | undefined {
  if (anomaly.source && (anomaly.source.filePath || anomaly.source.displayPath)) {
    return anomaly.source;
  }
  if (!Array.isArray(trace.spans) || !Array.isArray(anomaly.affectedSpanIds)) {
    return undefined;
  }
  for (const spanId of anomaly.affectedSpanIds) {
    const span = trace.spans.find((s) => s && s.id === spanId);
    if (span?.source && (span.source.filePath || span.source.displayPath)) {
      return span.source;
    }
  }
  return undefined;
}

/**
 * Match runtime anomalies from traces to an editor file path, deduplicated per type and line.
 */
export function matchAnomaliesToFilePath(
  traces: NerveTrace[],
  filePath: string,
): MatchedAnomaly[] {
  const docNorm = normalizePathForMatch(filePath);
  if (!docNorm || !Array.isArray(traces)) return [];

  const deduped = new Map<string, MatchedAnomaly>();

  const orderedTraces = [...traces].sort(
    (a, b) => (b?.startedAt ?? 0) - (a?.startedAt ?? 0),
  );

  for (const trace of orderedTraces) {
    if (!trace || !Array.isArray(trace.anomalies)) continue;

    for (const anomaly of trace.anomalies) {
      if (!anomaly || typeof anomaly.type !== 'string') continue;
      const source = resolveAnomalySource(trace, anomaly);
      if (!source) continue;

      const matches =
        isSameOrSuffixPath(docNorm, source.filePath) ||
        isSameOrSuffixPath(docNorm, source.displayPath);
      if (!matches) continue;

      const line = Math.max(1, Math.floor(source.line || 1));
      const key = `${anomaly.type}:${line}:${anomaly.title}`;
      const existing = deduped.get(key);
      if (existing) {
        existing.occurrences += 1;
      } else {
        deduped.set(key, {
          trace,
          anomaly,
          source,
          line,
          occurrences: 1,
        });
      }
    }
  }

  return Array.from(deduped.values()).sort((a, b) => a.line - b.line);
}

/**
 * Format an actionable AI-ready Markdown fix prompt for a runtime anomaly.
 */
export function buildAiFixMarkdown(
  trace: NerveTrace,
  anomaly: NerveAnomaly,
): string {
  const source = resolveAnomalySource(trace, anomaly);
  const locationText = source
    ? `${source.displayPath || source.filePath}:${Math.max(1, Math.floor(source.line || 1))}`
    : 'Unknown location';
  const savings = Math.max(0, Math.round(anomaly.estimatedSavingsMs || 0));

  const affectedSpans = Array.isArray(trace.spans)
    ? trace.spans
        .filter(
          (s) =>
            s &&
            Array.isArray(anomaly.affectedSpanIds) &&
            anomaly.affectedSpanIds.includes(s.id),
        )
        .slice(0, 5)
    : [];

  const lines: string[] = [
    `## Nerve Runtime X-Ray: ${anomaly.type} (${String(anomaly.severity).toUpperCase()})`,
    '',
    `- **Route**: \`${(trace.method || 'GET').toUpperCase()} ${trace.route || '/'}\` (HTTP ${trace.statusCode}, ${trace.durationMs.toFixed(1)}ms)`,
    `- **Location**: \`${locationText}\``,
    `- **Estimated Savings**: \`-${savings}ms\``,
    `- **Issue**: ${anomaly.title}`,
    '',
    '### Details',
    anomaly.description || anomaly.title,
  ];

  if (affectedSpans.length > 0) {
    lines.push('', '### Affected Spans');
    for (const span of affectedSpans) {
      lines.push(
        `- \`[${span.kind}] ${span.name}\` (${span.durationMs.toFixed(1)}ms)`,
      );
    }
  }

  lines.push(
    '',
    '### Suggested Fix',
    anomaly.suggestedFix || 'Refactor the hot path to eliminate redundant or blocking work.',
    '',
    'Please fix this runtime bottleneck cleanly in the referenced file and preserve existing behavior.',
  );

  return lines.join('\n');
}

function getConfig(): { serverUrl: string; pollIntervalMs: number } {
  const cfg = vscode.workspace.getConfiguration('nerveXray');
  const rawUrl = cfg.get<string>('serverUrl', 'http://127.0.0.1:4319');
  const serverUrl = (rawUrl || 'http://127.0.0.1:4319').trim().replace(/\/+$/, '');
  const rawInterval = cfg.get<number>('pollIntervalMs', 2500);
  const pollIntervalMs = Math.max(500, Math.floor(rawInterval || 2500));
  return { serverUrl, pollIntervalMs };
}

function extractTraces(raw: unknown): NerveTrace[] {
  if (Array.isArray(raw)) return raw as NerveTrace[];
  if (
    raw &&
    typeof raw === 'object' &&
    Array.isArray((raw as { traces?: unknown }).traces)
  ) {
    return (raw as { traces: NerveTrace[] }).traces;
  }
  return [];
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
let inFlightController: AbortController | null = null;

export function activate(context: vscode.ExtensionContext): void {
  const diagnostics = vscode.languages.createDiagnosticCollection('nerve-xray');
  const statusBar = vscode.window.createStatusBarItem(
    vscode.StatusBarAlignment.Right,
    100,
  );
  statusBar.text = '$(pulse) Nerve: Connecting…';
  statusBar.tooltip = 'Nerve Runtime X-Ray — Click to open live dashboard';
  statusBar.command = 'nerveXray.openDashboard';
  statusBar.show();

  const codeLensEmitter = new vscode.EventEmitter<void>();
  let latestTraces: NerveTrace[] = [];

  const updateDiagnosticsForDocument = (doc: vscode.TextDocument): void => {
    try {
      if (doc.uri.scheme !== 'file') {
        diagnostics.delete(doc.uri);
        return;
      }
      const matched = matchAnomaliesToFilePath(
        latestTraces,
        doc.uri.fsPath || doc.fileName,
      );
      if (matched.length === 0) {
        diagnostics.delete(doc.uri);
        return;
      }

      const maxLine = Math.max(0, doc.lineCount - 1);
      const items = matched.map((m) => {
        const lineIdx = Math.min(maxLine, Math.max(0, m.line - 1));
        const lineRange = doc.lineAt(lineIdx).range;
        const severity =
          m.anomaly.severity === 'critical'
            ? vscode.DiagnosticSeverity.Error
            : vscode.DiagnosticSeverity.Warning;
        const savings = Math.max(0, Math.round(m.anomaly.estimatedSavingsMs || 0));
        const countSuffix = m.occurrences > 1 ? ` (×${m.occurrences})` : '';
        const msg = `${m.anomaly.title}${countSuffix} (-${savings}ms) — ${m.anomaly.suggestedFix}`;
        const diag = new vscode.Diagnostic(lineRange, msg, severity);
        diag.source = 'Nerve X-Ray';
        diag.code = m.anomaly.type;
        return diag;
      });

      diagnostics.set(doc.uri, items);
    } catch {
      // Never break editor diagnostics on malformed document/trace state.
    }
  };

  const refreshAllDocuments = (): void => {
    for (const doc of vscode.workspace.textDocuments) {
      updateDiagnosticsForDocument(doc);
    }
    codeLensEmitter.fire();
  };

  const pollTraces = async (): Promise<void> => {
    const { serverUrl, pollIntervalMs } = getConfig();
    if (inFlightController) {
      try {
        inFlightController.abort();
      } catch {
        // Ignore abort errors.
      }
    }
    const controller = new AbortController();
    inFlightController = controller;
    const timeout = setTimeout(
      () => controller.abort(),
      Math.min(5000, pollIntervalMs),
    );

    try {
      const res = await fetch(`${serverUrl}/api/traces`, {
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json: unknown = await res.json();
      latestTraces = extractTraces(json);
      const totalAnomalies = latestTraces.reduce(
        (sum, t) => sum + (Array.isArray(t.anomalies) ? t.anomalies.length : 0),
        0,
      );
      statusBar.text = `$(pulse) Nerve: ${latestTraces.length} traces · ${totalAnomalies} anomalies`;
      statusBar.tooltip = `Connected to ${serverUrl} — Click to open dashboard`;
      refreshAllDocuments();
    } catch {
      statusBar.text = '$(debug-disconnect) Nerve: Offline';
      statusBar.tooltip = `Cannot reach Nerve server at ${serverUrl}`;
    } finally {
      clearTimeout(timeout);
      if (inFlightController === controller) {
        inFlightController = null;
      }
    }
  };

  const restartPolling = (): void => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    const { pollIntervalMs } = getConfig();
    void pollTraces();
    pollTimer = setInterval(() => {
      void pollTraces();
    }, pollIntervalMs);
  };

  const codeLensProvider: vscode.CodeLensProvider = {
    onDidChangeCodeLenses: codeLensEmitter.event,
    provideCodeLenses(document, token) {
      if (token.isCancellationRequested || document.uri.scheme !== 'file') {
        return [];
      }
      const matched = matchAnomaliesToFilePath(
        latestTraces,
        document.uri.fsPath || document.fileName,
      );
      if (matched.length === 0) return [];

      const maxLine = Math.max(0, document.lineCount - 1);
      const lenses: vscode.CodeLens[] = [];

      for (const m of matched) {
        const lineIdx = Math.min(maxLine, Math.max(0, m.line - 1));
        const range = new vscode.Range(lineIdx, 0, lineIdx, 0);
        const savings = Math.max(0, Math.round(m.anomaly.estimatedSavingsMs || 0));

        lenses.push(
          new vscode.CodeLens(range, {
            title: `⚡ Nerve: ${m.anomaly.type} (-${savings}ms)`,
            tooltip: `${m.anomaly.title} — Click to replay trace`,
            command: 'nerveXray.replayTrace',
            arguments: [m.trace.id],
          }),
          new vscode.CodeLens(range, {
            title: 'Open X-Ray',
            tooltip: 'Open Nerve X-Ray Dashboard',
            command: 'nerveXray.openDashboard',
            arguments: [m.trace.id],
          }),
          new vscode.CodeLens(range, {
            title: 'Copy AI Fix',
            tooltip: 'Copy structured AI fix prompt to clipboard',
            command: 'nerveXray.copyAiFix',
            arguments: [m.trace, m.anomaly],
          }),
        );
      }

      return lenses;
    },
  };

  context.subscriptions.push(
    diagnostics,
    statusBar,
    codeLensEmitter,
    vscode.languages.registerCodeLensProvider({ scheme: 'file' }, codeLensProvider),
    vscode.workspace.onDidOpenTextDocument((doc) => {
      updateDiagnosticsForDocument(doc);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration('nerveXray.serverUrl') ||
        e.affectsConfiguration('nerveXray.pollIntervalMs')
      ) {
        restartPolling();
      }
    }),
    vscode.commands.registerCommand('nerveXray.refresh', async () => {
      await pollTraces();
    }),
    vscode.commands.registerCommand('nerveXray.openDashboard', async (traceId?: unknown) => {
      const { serverUrl } = getConfig();
      const target =
        typeof traceId === 'string' && traceId.length > 0
          ? `${serverUrl}/#trace=${encodeURIComponent(traceId)}`
          : serverUrl;
      await vscode.env.openExternal(vscode.Uri.parse(target));
    }),
    vscode.commands.registerCommand(
      'nerveXray.copyAiFix',
      async (traceArg?: unknown, anomalyArg?: unknown) => {
        let trace = traceArg as NerveTrace | undefined;
        let anomaly = anomalyArg as NerveAnomaly | undefined;

        if (!trace || !anomaly) {
          const fallbackTrace = latestTraces.find(
            (t) => Array.isArray(t.anomalies) && t.anomalies.length > 0,
          );
          if (fallbackTrace) {
            trace = fallbackTrace;
            anomaly = fallbackTrace.anomalies[0];
          }
        }

        if (!trace || !anomaly) {
          void vscode.window.showWarningMessage(
            'Nerve X-Ray: No runtime anomaly available to copy.',
          );
          return;
        }

        const markdown = buildAiFixMarkdown(trace, anomaly);
        await vscode.env.clipboard.writeText(markdown);
        void vscode.window.showInformationMessage(
          `Nerve X-Ray: AI fix prompt copied for ${anomaly.type}.`,
        );
      },
    ),
    vscode.commands.registerCommand('nerveXray.replayTrace', async (traceIdArg?: unknown) => {
      const { serverUrl } = getConfig();
      const traceId =
        typeof traceIdArg === 'string' && traceIdArg.length > 0
          ? traceIdArg
          : latestTraces.find((t) => t.replayable)?.id ?? latestTraces[0]?.id;

      if (!traceId) {
        void vscode.window.showWarningMessage(
          'Nerve X-Ray: No trace available to replay.',
        );
        return;
      }

      try {
        const res = await fetch(
          `${serverUrl}/api/traces/${encodeURIComponent(traceId)}/replay`,
          { method: 'POST' },
        );
        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          void vscode.window.showErrorMessage(
            `Nerve X-Ray replay failed: ${errBody.error || `HTTP ${res.status}`}`,
          );
          return;
        }
        await pollTraces();
        void vscode.window.showInformationMessage(
          `Nerve X-Ray: Replayed trace ${traceId}.`,
        );
      } catch (err) {
        void vscode.window.showErrorMessage(
          `Nerve X-Ray replay failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }),
  );

  restartPolling();
}

export function deactivate(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (inFlightController) {
    try {
      inFlightController.abort();
    } catch {
      // Ignore abort errors.
    }
    inFlightController = null;
  }
}
