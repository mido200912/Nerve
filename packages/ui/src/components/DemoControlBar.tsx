import { useState } from 'react';
import {
  AlertTriangle,
  Cpu,
  Database,
  Flame,
  Globe,
  Loader2,
  Play,
  Zap,
} from 'lucide-react';
import { useTraceStore } from '../store/useTraceStore';

interface ScenarioMeta {
  label: string;
  hint: string;
  accent: string;
  icon: 'fast' | 'n1' | 'waterfall' | 'slow' | 'crash' | 'cpu' | 'default';
}

function getScenarioMeta(url: string): ScenarioMeta {
  let pathname = url;
  try {
    pathname = new URL(url).pathname;
  } catch {
    pathname = url;
  }

  if (pathname.endsWith('/api/fast')) {
    return {
      label: 'Fast Request',
      hint: '~18ms',
      accent: 'hover:border-emerald-500/50 hover:text-emerald-200',
      icon: 'fast',
    };
  }
  if (pathname.endsWith('/api/n-plus-one')) {
    return {
      label: 'N+1 Storm',
      hint: '~420ms',
      accent: 'hover:border-crimson/60 hover:text-red-200',
      icon: 'n1',
    };
  }
  if (pathname.endsWith('/api/waterfall')) {
    return {
      label: 'Async Waterfall',
      hint: '~540ms',
      accent: 'hover:border-amber-500/60 hover:text-amber-200',
      icon: 'waterfall',
    };
  }
  if (pathname.endsWith('/api/slow-external')) {
    return {
      label: 'Slow External API',
      hint: '~650ms',
      accent: 'hover:border-amber-500/60 hover:text-amber-200',
      icon: 'slow',
    };
  }
  if (pathname.endsWith('/api/crash')) {
    return {
      label: 'Unhandled Crash',
      hint: '500',
      accent: 'hover:border-crimson/60 hover:text-red-200',
      icon: 'crash',
    };
  }
  if (pathname.endsWith('/api/cpu-block')) {
    return {
      label: 'CPU / Loop Block',
      hint: '~180ms',
      accent: 'hover:border-crimson/60 hover:text-red-200',
      icon: 'cpu',
    };
  }
  return {
    label: pathname,
    hint: '',
    accent: 'hover:border-zinc-600',
    icon: 'default',
  };
}

function ScenarioIcon({ kind }: { kind: ScenarioMeta['icon'] }) {
  switch (kind) {
    case 'fast':
      return <Zap className="w-3.5 h-3.5 text-emerald-400" strokeWidth={1.5} />;
    case 'n1':
      return <Database className="w-3.5 h-3.5 text-red-400" strokeWidth={1.5} />;
    case 'waterfall':
      return <Flame className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.5} />;
    case 'slow':
      return <Globe className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.5} />;
    case 'crash':
      return <AlertTriangle className="w-3.5 h-3.5 text-red-400" strokeWidth={1.5} />;
    case 'cpu':
      return <Cpu className="w-3.5 h-3.5 text-red-400" strokeWidth={1.5} />;
    case 'default':
      return <Play className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.5} />;
  }
}

export function DemoControlBar() {
  const demoEndpoints = useTraceStore((s) => s.demoEndpoints);
  const fireDemo = useTraceStore((s) => s.fireDemo);
  const [pendingUrl, setPendingUrl] = useState<string | null>(null);

  if (demoEndpoints.length === 0) {
    return null;
  }

  const trigger = async (url: string) => {
    setPendingUrl(url);
    try {
      await fireDemo(url);
    } finally {
      setPendingUrl((cur) => (cur === url ? null : cur));
    }
  };

  return (
    <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[96%]">
      <div className="bg-zinc-950/85 backdrop-blur-md border border-line rounded-full px-2 py-1.5 shadow-2xl flex items-center gap-1.5 overflow-x-auto">
        {demoEndpoints.map((url, idx) => {
          const meta = getScenarioMeta(url);
          const isLoading = pendingUrl === url;
          return (
            <button
              key={url}
              type="button"
              onClick={() => void trigger(url)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-charcoal/90 border border-line text-xs font-medium text-zinc-200 whitespace-nowrap transition-all duration-150 active:scale-[0.97] ${meta.accent}`}
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400" strokeWidth={1.5} />
              ) : (
                <ScenarioIcon kind={meta.icon} />
              )}
              <span>{meta.label}</span>
              {meta.hint && (
                <span className="font-mono text-[10px] text-zinc-500">{meta.hint}</span>
              )}
              {idx < 6 && (
                <kbd className="font-mono text-[9px] text-zinc-600 bg-obsidian border border-line rounded px-1 ml-0.5">
                  {idx + 1}
                </kbd>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
