import { useEffect, useRef } from 'react';
import { BaseEdge, getBezierPath, type EdgeProps } from '@xyflow/react';
import { useReplay } from '../context/ReplayContext';
import type { PulseFlowEdge } from '../utils/graphBuilder';
import { TONE_COLOR } from '../utils/tone';

const MAX_PULSES = 16;

function hashEdgeId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i += 1) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(h % 1000) / 1000;
}

export function PulseEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<PulseFlowEdge>) {
  const replay = useReplay();
  const pathRef = useRef<SVGPathElement | null>(null);
  const circleRefs = useRef<Array<SVGCircleElement | null>>([]);

  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const tone = data?.tone ?? 'ok';
  const storm = Boolean(data?.storm);
  const pulses = (data?.pulses ?? []).slice(0, MAX_PULSES);
  const color = TONE_COLOR[tone];

  const strokeColor =
    tone === 'ok' ? '#27272A' : tone === 'critical' ? '#C41E3A' : '#F59E0B';

  useEffect(() => {
    const pathEl = pathRef.current;
    if (!pathEl) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion) {
      for (const c of circleRefs.current) {
        if (c) c.style.opacity = '0';
      }
      return;
    }

    let rafId = 0;
    const phaseOffset = hashEdgeId(id);
    const ambientPeriod = tone === 'critical' ? 1400 : 2600;
    const totalLen = pathEl.getTotalLength();

    const maxReplayEnd =
      pulses.length > 0
        ? Math.max(
            ...pulses.map(
              (p) =>
                p.start * replay.scale +
                Math.min(900, Math.max(260, p.duration * replay.scale)),
            ),
          )
        : 900;

    const tick = (now: number) => {
      const elapsed = now - replay.startedAt;
      const inReplay = replay.token > 0 && elapsed <= maxReplayEnd + 180;

      if (totalLen <= 0) {
        rafId = requestAnimationFrame(tick);
        return;
      }

      if (inReplay && pulses.length > 0) {
        for (let i = 0; i < MAX_PULSES; i += 1) {
          const circle = circleRefs.current[i];
          if (!circle) continue;
          const pulse = pulses[i];
          if (!pulse) {
            circle.style.opacity = '0';
            continue;
          }
          const winStart = pulse.start * replay.scale;
          const winDur = Math.min(900, Math.max(260, pulse.duration * replay.scale));
          const progress = (elapsed - winStart) / winDur;

          if (progress >= 0 && progress <= 1) {
            const pt = pathEl.getPointAtLength(progress * totalLen);
            circle.setAttribute('cx', String(pt.x));
            circle.setAttribute('cy', String(pt.y));
            circle.style.opacity = '1';
          } else {
            circle.style.opacity = '0';
          }
        }
      } else {
        // Ambient steady pulse on circle 0; hide rest
        for (let i = 0; i < MAX_PULSES; i += 1) {
          const circle = circleRefs.current[i];
          if (!circle) continue;
          if (i > 0) {
            circle.style.opacity = '0';
            continue;
          }
          const progress = ((now / ambientPeriod) + phaseOffset) % 1;
          const pt = pathEl.getPointAtLength(progress * totalLen);
          circle.setAttribute('cx', String(pt.x));
          circle.setAttribute('cy', String(pt.y));
          circle.style.opacity = tone === 'ok' ? '0.45' : '0.85';
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [id, edgePath, tone, pulses, replay.token, replay.startedAt, replay.scale]);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: strokeColor,
          strokeWidth: tone === 'ok' ? 1.5 : 2,
          strokeOpacity: tone === 'ok' ? 0.95 : 0.45,
          ...(storm ? { strokeDasharray: '5 4' } : {}),
        }}
      />
      <path ref={pathRef} d={edgePath} fill="none" stroke="none" />
      {Array.from({ length: Math.max(1, pulses.length) }).map((_, idx) => (
        <circle
          key={idx}
          ref={(el) => {
            circleRefs.current[idx] = el;
          }}
          r={tone === 'critical' ? 3.8 : 3}
          fill={color}
          stroke="#ffffff"
          strokeWidth={0.6}
          strokeOpacity={0.7}
          style={{
            opacity: 0,
            pointerEvents: 'none',
            filter: `drop-shadow(0 0 7px ${color})`,
          }}
        />
      ))}
    </>
  );
}
