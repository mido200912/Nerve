import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { highlightCode, type SupportedLang } from '../utils/shiki';

interface CodeBlockProps {
  code: string;
  lang: SupportedLang;
  label?: string;
  badge?: string;
  copyable?: boolean;
  className?: string;
  compact?: boolean;
  dimmed?: boolean;
}

export function CodeBlock({
  code,
  lang,
  label,
  badge,
  copyable = true,
  className = '',
  compact = false,
  dimmed = false,
}: CodeBlockProps) {
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    highlightCode(code, lang)
      .then((rendered) => {
        if (!cancelled) setHtml(rendered);
      })
      .catch(() => {
        if (!cancelled) setHtml(null);
      });

    return () => {
      cancelled = true;
    };
  }, [code, lang]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard unavailable
    }
  };

  return (
    <div
      className={`specular-rim rounded-xl bg-[#09090D] shadow-[0_18px_40px_-24px_rgba(0,0,0,0.9)] ${
        dimmed ? 'opacity-65' : ''
      } ${className}`}
    >
      {(label || badge || copyable) && (
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            {label && (
              <span className="truncate font-mono text-[11.5px] text-ink-muted">
                {label}
              </span>
            )}
            {badge && (
              <span className="shrink-0 rounded-full bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-ink-subtle">
                {badge}
              </span>
            )}
          </div>
          {copyable && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label={`Copy ${label ?? 'snippet'}`}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-white/[0.05] px-2.5 py-1 font-mono text-[11px] text-ink-muted transition-all duration-150 hover:bg-white/[0.1] hover:text-ink active:scale-[0.97]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald" strokeWidth={1.5} />
                  <span className="text-emerald">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div
        className={`nerve-shiki overflow-x-auto ${
          compact ? 'px-5 py-4' : 'p-5 sm:p-6'
        }`}
      >
        {html ? (
          <div className="min-w-max pr-4" dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="min-w-max pr-4 font-mono text-[13px] leading-[1.68] text-ink">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
