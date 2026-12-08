import { motion, useScroll, useTransform } from 'framer-motion';

const SPINE_NODES = [
  { id: 'hero', tag: '000ms', label: 'Ingress' },
  { id: 'zero-code', tag: '014ms', label: 'Preload' },
  { id: 'detectors', tag: '428ms', label: 'Detectors' },
  { id: 'mcp', tag: 'MCP', label: 'Agent Fix' },
  { id: 'specs', tag: '024ms', label: 'Spec Sheet' },
  { id: 'ship', tag: 'SHIP', label: 'Deploy' },
];

export function SignalSpine() {
  const { scrollYProgress } = useScroll();
  const fillScaleY = useTransform(scrollYProgress, [0, 1], [0.06, 1]);

  return (
    <aside
      aria-label="Trace latency spine navigation"
      className="pointer-events-none fixed left-4 top-28 z-30 hidden select-none 2xl:flex 2xl:flex-col"
    >
      <div className="relative flex flex-col gap-10 border-l border-hairline pl-3">
        {/* Scroll-linked emerald/crimson PCB trace line */}
        <motion.div
          aria-hidden="true"
          style={{ scaleY: fillScaleY, transformOrigin: 'top' }}
          className="absolute -left-[1px] bottom-0 top-0 w-[2px] bg-emerald/75"
        />

        {SPINE_NODES.map((node) => (
          <a
            key={node.id}
            href={`#${node.id}`}
            className="pointer-events-auto group relative flex items-center gap-2 font-mono text-[10px] text-ink-subtle transition-colors duration-150 hover:text-ink"
          >
            <span className="absolute -left-[16px] h-1.5 w-1.5 border border-hairline bg-[#08080A] transition-colors duration-150 group-hover:border-emerald group-hover:bg-emerald" />
            <span className="tabular-nums text-ink-muted group-hover:text-emerald">
              [{node.tag}]
            </span>
            <span className="hidden opacity-75 group-hover:opacity-100">{node.label}</span>
          </a>
        ))}
      </div>
    </aside>
  );
}
