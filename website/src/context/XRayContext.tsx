import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

interface CursorPosition {
  x: number;
  y: number;
}

interface LiveDomMetrics {
  totalNodes: number;
  paintMs: number | null;
  viewportWidth: number;
  viewportHeight: number;
}

interface XRayContextValue {
  xrayEnabled: boolean;
  sweepNonce: number;
  toggleXRay: () => void;
  setXRayEnabled: (next: boolean) => void;
  cursorPos: CursorPosition;
  metrics: LiveDomMetrics;
}

const XRayContext = createContext<XRayContextValue | null>(null);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable;
}

function readInitialPaintMs(): number | null {
  try {
    const entries = performance.getEntriesByType('paint');
    const fcp = entries.find((e) => e.name === 'first-contentful-paint') ?? entries[0];
    if (fcp && Number.isFinite(fcp.startTime)) {
      return Number(fcp.startTime.toFixed(1));
    }
  } catch {
    // ignore restricted timing APIs
  }
  return null;
}

export function XRayProvider({ children }: { children: ReactNode }) {
  const [xrayEnabled, setXRayRaw] = useState(false);
  const [sweepNonce, setSweepNonce] = useState(0);
  const [cursorPos, setCursorPos] = useState<CursorPosition>({ x: 0, y: 0 });
  const [metrics, setMetrics] = useState<LiveDomMetrics>({
    totalNodes: 0,
    paintMs: null,
    viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 1440,
    viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 900,
  });

  const setXRayEnabled = useCallback((next: boolean) => {
    setXRayRaw((prev) => {
      if (!prev && next) {
        setSweepNonce((n) => n + 1);
      }
      return next;
    });
  }, []);

  const toggleXRay = useCallback(() => {
    setXRayRaw((prev) => {
      const next = !prev;
      if (next) {
        setSweepNonce((n) => n + 1);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;

      if (event.key === 'x' || event.key === 'X') {
        event.preventDefault();
        toggleXRay();
      } else if (event.key === 'Escape') {
        setXRayRaw(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleXRay]);

  useEffect(() => {
    const refreshMetrics = () => {
      try {
        const root = document.getElementById('root') ?? document.body;
        const count = root ? root.querySelectorAll('*').length : 0;
        setMetrics((prev) => ({
          totalNodes: count,
          paintMs: prev.paintMs ?? readInitialPaintMs(),
          viewportWidth: window.innerWidth,
          viewportHeight: window.innerHeight,
        }));
      } catch {
        // fail-safe
      }
    };

    refreshMetrics();

    let observer: PerformanceObserver | null = null;
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        observer = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1];
          if (last && Number.isFinite(last.startTime)) {
            setMetrics((prev) => ({
              ...prev,
              paintMs: Number(last.startTime.toFixed(1)),
            }));
          }
        });
        observer.observe({ entryTypes: ['paint'] });
      } catch {
        // unsupported
      }
    }

    window.addEventListener('resize', refreshMetrics, { passive: true });
    let intervalId: number | undefined;
    if (xrayEnabled) {
      intervalId = window.setInterval(refreshMetrics, 1200);
    }

    return () => {
      window.removeEventListener('resize', refreshMetrics);
      if (intervalId !== undefined) window.clearInterval(intervalId);
      observer?.disconnect();
    };
  }, [xrayEnabled]);

  useEffect(() => {
    if (!xrayEnabled) return;

    let rafId = 0;
    let latestX = 0;
    let latestY = 0;

    const onPointerMove = (event: PointerEvent) => {
      latestX = Math.round(event.clientX);
      latestY = Math.round(event.clientY);
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        setCursorPos({ x: latestX, y: latestY });
      });
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
    };
  }, [xrayEnabled]);

  const value = useMemo<XRayContextValue>(
    () => ({
      xrayEnabled,
      sweepNonce,
      toggleXRay,
      setXRayEnabled,
      cursorPos,
      metrics,
    }),
    [xrayEnabled, sweepNonce, toggleXRay, setXRayEnabled, cursorPos, metrics],
  );

  return <XRayContext.Provider value={value}>{children}</XRayContext.Provider>;
}

export function useXRay(): XRayContextValue {
  const ctx = useContext(XRayContext);
  if (!ctx) {
    throw new Error('useXRay must be used inside XRayProvider');
  }
  return ctx;
}
