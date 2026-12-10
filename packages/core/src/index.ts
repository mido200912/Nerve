import {
  createExpressMiddleware,
  nerveErrorHandler,
  wrapMiddleware,
} from './adapters/express';
import { span, trace } from './adapters/generic';
import { withNerve } from './adapters/next';
import { analyzeTrace, normalizeQuery } from './analyzer';
import {
  instrumentDrizzle,
  instrumentPg,
  instrumentPrisma,
  instrumentSqlite,
  traceQuery,
} from './collectors/db';
import { runCli } from './cli';
import { buildFallbackUri, openInEditor } from './editor';
import { getActiveTraceId } from './context';
import { onNerveEvent } from './events';
import { runMcpBridge } from './mcp/bridge';
import { getMcpInfo, handleMcpRequest, MCP_TOOLS } from './mcp/server';
import { getCurrentRuntimeHealth } from './monitors/runtime';
import { ingestOtlpTraces } from './otlp';
import { startNerveProxy } from './proxy';
import { computeTraceDiff, replayTrace } from './replay';
import { startNerve, stopNerve } from './runtime';
import { getUiDir, startNerveServer } from './server';
import { ignoreSourceFile } from './stack';
import { computeRouteStats } from './stats';
import { TraceStore } from './store';
import { analyzeV22Anomalies } from './analyzers/v22';
import {
  detectLlmProvider,
  estimateLlmCostUsd,
  extractLlmRequestMeta,
  extractLlmResponseMetrics,
} from './collectors/llm';
import { diffTraceSets, formatCompareTable, runGitCompare } from './compare';
import {
  detectProtocolKind,
  parseMysqlWireQueries,
  parsePostgresWireQueries,
  parseRedisRespCommands,
  startDbWireProxy,
} from './db-proxy';
import { explainSqlQuery, heuristicExplainSql, isSafeReadOnlySelect } from './explain';
import { computePercentile, runStressReplay } from './stress';
import { formatTraceparent, linkDistributedTraces, parseTraceparent } from './traceparent';
import { renderTopFrame, runNerveTop } from './tui';
import { startAutoReplayWatcher } from './watcher';
import { NERVE_VERSION } from './version';

export const nerve = Object.assign(createExpressMiddleware, {
  span,
  trace,
  middleware: wrapMiddleware,
  errorHandler: nerveErrorHandler,
  query: traceQuery,
});

export {
  withNerve,
  span,
  trace,
  wrapMiddleware,
  nerveErrorHandler,
  traceQuery,
  instrumentPg,
  instrumentPrisma,
  instrumentSqlite,
  instrumentDrizzle,
  ignoreSourceFile,
  getActiveTraceId,
  onNerveEvent,
  analyzeTrace,
  normalizeQuery,
  TraceStore,
  startNerve,
  stopNerve,
  startNerveServer,
  startNerveProxy,
  ingestOtlpTraces,
  getUiDir,
  computeTraceDiff,
  computeRouteStats,
  replayTrace,
  openInEditor,
  buildFallbackUri,
  getCurrentRuntimeHealth,
  handleMcpRequest,
  getMcpInfo,
  MCP_TOOLS,
  runCli,
  runMcpBridge,
  analyzeV22Anomalies,
  detectLlmProvider,
  estimateLlmCostUsd,
  extractLlmRequestMeta,
  extractLlmResponseMetrics,
  diffTraceSets,
  formatCompareTable,
  runGitCompare,
  detectProtocolKind,
  parseMysqlWireQueries,
  parsePostgresWireQueries,
  parseRedisRespCommands,
  startDbWireProxy,
  explainSqlQuery,
  heuristicExplainSql,
  isSafeReadOnlySelect,
  computePercentile,
  runStressReplay,
  formatTraceparent,
  linkDistributedTraces,
  parseTraceparent,
  renderTopFrame,
  runNerveTop,
  startAutoReplayWatcher,
  NERVE_VERSION,
};

export type { NerveRequest, NerveResponse, NerveNext } from './adapters/express';
export type { NerveServerHandle, StartNerveServerOptions } from './server';
export type { NerveProxyHandle, StartNerveProxyOptions } from './proxy';
export type { RouteStat, RouteStatsSort } from './stats';
export type * from '@nerve-xray/shared';
