import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import type { Anomaly, Span, SpanKind, Trace } from '@nerve-xray/shared';
import { anomalyBadge, anomalyTone, spanTone, traceTone, type Tone } from './tone';

export type CircuitNodeKind = SpanKind | 'client' | 'response';

export type CircuitBadge = {
  label: string;
  tone: 'warning' | 'critical';
};

export type CircuitNodeData = {
  role: 'client' | 'span' | 'group' | 'response';
  kind: CircuitNodeKind;
  title: string;
  subtitle?: string;
  durationMs: number | null;
  percent: number;
  tone: Tone;
  badges: CircuitBadge[];
  spanId?: string;
  spanIds?: string[];
  anomalyIds: string[];
  live: boolean;
  startTime: number;
  endTime: number;
};

export type PulseEdgeData = {
  tone: Tone;
  pulses: Array<{ start: number; duration: number }>;
  storm?: boolean;
};

export type CircuitFlowNode = Node<CircuitNodeData, 'circuit'>;
export type PulseFlowEdge = Edge<PulseEdgeData, 'pulse'>;

const NODE_WIDTH = 232;
const NODE_HEIGHT = 96;

function normalizeSqlSummary(sql: string): string {
  return sql
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '?')
    .replace(/\b\d+(?:\.\d+)?\b/g, '?')
    .replace(/\(\s*\?(?:\s*,\s*\?)+\s*\)/g, '(?)')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSubtitle(span: Span): string {
  if (span.source) {
    return `${span.kind} \u00b7 ${span.source.displayPath}:${span.source.line}`;
  }
  return span.kind;
}

export function buildGraph(
  trace: Trace,
  opts: { groupNPlusOne: boolean; live?: boolean },
): { nodes: CircuitFlowNode[]; edges: PulseFlowEdge[] } {
  const isLive = Boolean(opts.live);
  const anomalies = trace.anomalies ?? [];
  const rawSpans = [...trace.spans].sort(
    (a, b) => a.startTime - b.startTime || a.endTime - b.endTime,
  );

  // Locate or synthesize root span
  let rootSpan = rawSpans.find((s) => s.parentId === null);
  let spans: Span[] = rawSpans;
  if (!rootSpan) {
    rootSpan = {
      id: '__root__',
      traceId: trace.id,
      parentId: null,
      name: `${trace.method} ${trace.route}`,
      kind: 'http-in',
      startTime: 0,
      endTime: trace.durationMs,
      durationMs: trace.durationMs,
      status: trace.status,
      attributes: {
        'http.method': trace.method,
        'http.route': trace.route,
      },
    };
    spans = [rootSpan, ...rawSpans];
  }

  const totalDuration = Math.max(
    trace.durationMs,
    rootSpan.durationMs,
    ...spans.map((s) => s.endTime),
    0.1,
  );

  const spanMap = new Map<string, Span>();
  for (const s of spans) {
    spanMap.set(s.id, s);
  }

  // Normalize missing parents onto root
  const effectiveParent = new Map<string, string | null>();
  for (const s of spans) {
    if (s.id === rootSpan.id) {
      effectiveParent.set(s.id, null);
    } else if (s.parentId && spanMap.has(s.parentId)) {
      effectiveParent.set(s.id, s.parentId);
    } else {
      effectiveParent.set(s.id, rootSpan.id);
    }
  }

  const anomaliesBySpan = new Map<string, Anomaly[]>();
  for (const a of anomalies) {
    for (const sid of a.affectedSpanIds) {
      const list = anomaliesBySpan.get(sid);
      if (list) list.push(a);
      else anomaliesBySpan.set(sid, [a]);
    }
  }

  const n1Anomalies = anomalies.filter((a) => a.type === 'N_PLUS_ONE' && a.affectedSpanIds.length > 0);
  const groupedSpanToAnomaly = new Map<string, Anomaly>();
  if (opts.groupNPlusOne) {
    for (const a of n1Anomalies) {
      for (const sid of a.affectedSpanIds) {
        if (!groupedSpanToAnomaly.has(sid) && spanMap.has(sid)) {
          groupedSpanToAnomaly.set(sid, a);
        }
      }
    }
  }

  const nodes: CircuitFlowNode[] = [];
  const nodeToneMap = new Map<string, Tone>();

  const pushNode = (id: string, data: CircuitNodeData) => {
    nodeToneMap.set(id, data.tone);
    nodes.push({
      id,
      type: 'circuit',
      position: { x: 0, y: 0 },
      data,
    });
  };

  // Synthetic client node
  pushNode('client', {
    role: 'client',
    kind: 'client',
    title: 'Client Request',
    subtitle: `${trace.method} ${trace.route}`,
    durationMs: null,
    percent: 0,
    tone: 'ok',
    badges: [],
    anomalyIds: [],
    live: isLive,
    startTime: 0,
    endTime: 0,
  });

  // Create span nodes (skipping grouped N+1 members)
  for (const s of spans) {
    if (groupedSpanToAnomaly.has(s.id)) continue;
    const spanAnoms = anomaliesBySpan.get(s.id) ?? [];
    const tone = spanTone(s, anomalies);
    const badges: CircuitBadge[] = spanAnoms.map((a) => ({
      label: anomalyBadge(a, trace),
      tone: anomalyTone(a),
    }));

    pushNode(s.id, {
      role: 'span',
      kind: s.kind,
      title: s.name,
      subtitle: buildSubtitle(s),
      durationMs: s.durationMs,
      percent: Math.min(100, Math.round((s.durationMs / totalDuration) * 100)),
      tone,
      badges,
      spanId: s.id,
      anomalyIds: spanAnoms.map((a) => a.id),
      live: isLive,
      startTime: s.startTime,
      endTime: s.endTime,
    });
  }

  // Create group nodes for N+1 storms when grouped
  interface GroupMeta {
    nodeId: string;
    parentId: string;
    startTime: number;
    endTime: number;
    pulses: Array<{ start: number; duration: number }>;
  }
  const groupMetas: GroupMeta[] = [];

  if (opts.groupNPlusOne) {
    for (const a of n1Anomalies) {
      const members = a.affectedSpanIds
        .map((id) => spanMap.get(id))
        .filter((s): s is Span => Boolean(s))
        .sort((x, y) => x.startTime - y.startTime);
      if (members.length === 0) continue;

      const first = members[0]!;
      const stmt = first.attributes['db.statement'];
      const normSql = normalizeSqlSummary(
        typeof stmt === 'string' && stmt.length > 0 ? stmt : first.name,
      );
      const sumDur = members.reduce((acc, m) => acc + m.durationMs, 0);
      const minStart = Math.min(...members.map((m) => m.startTime));
      const maxEnd = Math.max(...members.map((m) => m.endTime));
      const nodeId = `n1-group-${a.id}`;
      const parentId = effectiveParent.get(first.id) ?? rootSpan.id;

      const src = first.source
        ? `${first.source.displayPath}:${first.source.line}`
        : 'db';

      pushNode(nodeId, {
        role: 'group',
        kind: 'db',
        title: normSql,
        subtitle: `${members.length} queries \u00b7 ${src}`,
        durationMs: sumDur,
        percent: Math.min(100, Math.round((sumDur / totalDuration) * 100)),
        tone: 'critical',
        badges: [{ label: anomalyBadge(a, trace), tone: 'critical' }],
        spanIds: members.map((m) => m.id),
        anomalyIds: [a.id],
        live: isLive,
        startTime: minStart,
        endTime: maxEnd,
      });

      groupMetas.push({
        nodeId,
        parentId,
        startTime: minStart,
        endTime: maxEnd,
        pulses: members.map((m) => ({
          start: m.startTime,
          duration: Math.max(10, m.durationMs),
        })),
      });
    }
  }

  // Build edges
  const edges: PulseFlowEdge[] = [];
  const addEdge = (
    source: string,
    target: string,
    pulses: Array<{ start: number; duration: number }>,
    storm?: boolean,
  ) => {
    const tone = nodeToneMap.get(target) ?? 'ok';
    edges.push({
      id: `e:${source}->${target}`,
      source,
      target,
      type: 'pulse',
      data: {
        tone,
        pulses,
        ...(storm ? { storm: true } : {}),
      },
    });
  };

  // client -> root
  addEdge('client', rootSpan.id, [
    { start: 0, duration: Math.max(15, rootSpan.durationMs * 0.15) },
  ]);

  // Expanded N+1 chaining sets
  const stormChainSkip = new Set<string>();
  const stormEdges: Array<{ prevId: string; nextSpan: Span }> = [];
  if (!opts.groupNPlusOne) {
    for (const a of n1Anomalies) {
      const members = a.affectedSpanIds
        .map((id) => spanMap.get(id))
        .filter((s): s is Span => Boolean(s))
        .sort((x, y) => x.startTime - y.startTime);
      for (let i = 1; i < members.length; i += 1) {
        stormChainSkip.add(members[i]!.id);
        stormEdges.push({ prevId: members[i - 1]!.id, nextSpan: members[i]! });
      }
    }
  }

  // Collect direct children of root (middleware vs non-middleware + groups on root)
  const rootMiddleware: Span[] = [];
  const rootOtherItems: Array<{
    nodeId: string;
    startTime: number;
    endTime: number;
    pulses: Array<{ start: number; duration: number }>;
  }> = [];

  for (const s of spans) {
    if (s.id === rootSpan.id) continue;
    if (groupedSpanToAnomaly.has(s.id)) continue;
    if (stormChainSkip.has(s.id)) continue;
    const parentId = effectiveParent.get(s.id);
    if (parentId === rootSpan.id) {
      if (s.kind === 'middleware') {
        rootMiddleware.push(s);
      } else {
        rootOtherItems.push({
          nodeId: s.id,
          startTime: s.startTime,
          endTime: s.endTime,
          pulses: [{ start: s.startTime, duration: Math.max(10, s.durationMs) }],
        });
      }
    }
  }

  for (const g of groupMetas) {
    if (g.parentId === rootSpan.id) {
      rootOtherItems.push({
        nodeId: g.nodeId,
        startTime: g.startTime,
        endTime: g.endTime,
        pulses: g.pulses,
      });
    }
  }

  rootMiddleware.sort((a, b) => a.startTime - b.startTime);
  rootOtherItems.sort((a, b) => a.startTime - b.startTime);

  let tailNodeId = rootSpan.id;
  for (const mw of rootMiddleware) {
    addEdge(tailNodeId, mw.id, [
      { start: mw.startTime, duration: Math.max(10, mw.durationMs) },
    ]);
    tailNodeId = mw.id;
  }

  for (const item of rootOtherItems) {
    addEdge(tailNodeId, item.nodeId, item.pulses);
  }

  // Deeper children (parent !== rootSpan.id)
  for (const s of spans) {
    if (s.id === rootSpan.id) continue;
    if (groupedSpanToAnomaly.has(s.id)) continue;
    if (stormChainSkip.has(s.id)) continue;
    const parentId = effectiveParent.get(s.id);
    if (parentId && parentId !== rootSpan.id) {
      const actualParent = groupedSpanToAnomaly.has(parentId)
        ? `n1-group-${groupedSpanToAnomaly.get(parentId)!.id}`
        : parentId;
      addEdge(actualParent, s.id, [
        { start: s.startTime, duration: Math.max(10, s.durationMs) },
      ]);
    }
  }

  for (const g of groupMetas) {
    if (g.parentId !== rootSpan.id) {
      addEdge(g.parentId, g.nodeId, g.pulses);
    }
  }

  for (const st of stormEdges) {
    addEdge(
      st.prevId,
      st.nextSpan.id,
      [{ start: st.nextSpan.startTime, duration: Math.max(10, st.nextSpan.durationMs) }],
      true,
    );
  }

  // Response node (omitted while live)
  if (!isLive) {
    const respTone: Tone =
      trace.statusCode >= 500
        ? 'critical'
        : trace.statusCode >= 400
          ? 'warning'
          : traceTone(trace);

    pushNode('response', {
      role: 'response',
      kind: 'response',
      title: `${trace.statusCode}`,
      subtitle:
        trace.statusCode >= 500
          ? 'ERR'
          : trace.statusCode >= 400
            ? 'WARN'
            : 'OK',
      durationMs: trace.durationMs,
      percent: 100,
      tone: respTone,
      badges: [],
      anomalyIds: [],
      live: false,
      startTime: trace.durationMs,
      endTime: trace.durationMs,
    });

    // Connect from the root-level branch item with max endTime, else tailNodeId
    let sourceForResponse = tailNodeId;
    let maxEnd = -1;
    for (const item of rootOtherItems) {
      if (item.endTime >= maxEnd) {
        maxEnd = item.endTime;
        sourceForResponse = item.nodeId;
      }
    }
    if (!opts.groupNPlusOne && stormEdges.length > 0) {
      // If the max endTime item was the first member of an expanded storm, connect from the last storm member
      const lastStorm = stormEdges[stormEdges.length - 1]!.nextSpan;
      if (lastStorm.endTime >= maxEnd) {
        sourceForResponse = lastStorm.id;
      }
    }

    addEdge(sourceForResponse, 'response', [
      {
        start: Math.max(0, trace.durationMs * 0.9),
        duration: Math.max(15, trace.durationMs * 0.1),
      },
    ]);
  }

  // Layout with dagre
  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: 'LR',
    nodesep: 28,
    ranksep: 72,
  });

  for (const node of nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of edges) {
    graph.setEdge(edge.source, edge.target);
  }

  dagre.layout(graph);

  const positionedNodes = nodes.map((node) => {
    const pos = graph.node(node.id);
    if (!pos) return node;
    return {
      ...node,
      position: {
        x: Math.round(pos.x - NODE_WIDTH / 2),
        y: Math.round(pos.y - NODE_HEIGHT / 2),
      },
    };
  });

  return { nodes: positionedNodes, edges };
}
