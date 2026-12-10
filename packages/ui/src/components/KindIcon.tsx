import {
  Activity,
  AlertTriangle,
  Bot,
  Code2,
  CornerDownRight,
  Database,
  Globe,
  Layers,
  Shield,
  Zap,
} from 'lucide-react';
import type { CircuitNodeKind } from '../utils/graphBuilder';

export function KindIcon({
  kind,
  className = 'w-3.5 h-3.5',
}: {
  kind: CircuitNodeKind;
  className?: string;
}) {
  switch (kind) {
    case 'client':
      return <Zap className={className} strokeWidth={1.5} />;
    case 'http-in':
      return <Activity className={className} strokeWidth={1.5} />;
    case 'middleware':
      return <Shield className={className} strokeWidth={1.5} />;
    case 'db':
      return <Database className={className} strokeWidth={1.5} />;
    case 'http-out':
      return <Globe className={className} strokeWidth={1.5} />;
    case 'function':
      return <Code2 className={className} strokeWidth={1.5} />;
    case 'cache':
      return <Layers className={className} strokeWidth={1.5} />;
    case 'llm':
      return <Bot className={className} strokeWidth={1.5} />;
    case 'error':
      return <AlertTriangle className={className} strokeWidth={1.5} />;
    case 'response':
      return <CornerDownRight className={className} strokeWidth={1.5} />;
  }
}
