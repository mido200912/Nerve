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
      className={`border border-hairline bg-[#08080A] ${
        dimmed ? 'opacity-70' : ''
      } ${className}`}
    >
      {(label || badge || copyable) && (
        <div className="flex items-center justify-between border-b border-hairline bg-surface px-3 py-2">
          <div className="flex items-center gap-2">
            {label && (
              <span className="font-mono text-[11px] text-ink-muted">{label}</span>
            )}
            {badge && (
              <span className="border border-hairline bg-tray px-1.5 py-0.5 font-mono text-[10px] text-ink-subtle">
                {badge}
              </span>
            )}
          </div>
          {copyable && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label={`Copy ${label ?? 'snippet'}`}
              className="inline-flex items-center gap-1.5 border border-hairline bg-tray px-2 py-1 font-mono text-[10px] text-ink-muted transition-all duration-150 hover:border-ink-muted hover:text-ink active:scale-[0.97]"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald" strokeWidth={1.5} />
                  <span className="text-emerald">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" strokeWidth={1.5} />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      <div
        className={`nerve-shiki overflow-x-auto ${
          compact ? 'px-3 py-2.5' : 'px-4 py-3.5'
        }`}
      >
        {html ? (
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre className="font-mono text-[12.5px] leading-[1.65] text-ink">
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
