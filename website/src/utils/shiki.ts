import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

export type SupportedLang = 'typescript' | 'json' | 'bash' | 'diff';

const SURGICAL_THEME: ThemeRegistration = {
  name: 'nerve-surgical',
  type: 'dark',
  colors: {
    'editor.background': '#08080A',
    'editor.foreground': '#F4F4F0',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#5A5A66', fontStyle: 'italic' },
    },
    {
      scope: ['string', 'string.quoted', 'support.constant.property-value'],
      settings: { foreground: '#10B981' },
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.other'],
      settings: { foreground: '#F59E0B' },
    },
    {
      scope: ['keyword', 'storage.type', 'storage.modifier', 'keyword.operator'],
      settings: { foreground: '#D4D4CE' },
    },
    {
      scope: ['entity.name.function', 'support.function', 'meta.function-call'],
      settings: { foreground: '#F4F4F0' },
    },
    {
      scope: ['support.type.property-name', 'entity.name.tag', 'variable.other.property'],
      settings: { foreground: '#B8B8C2' },
    },
    {
      scope: ['markup.deleted', 'punctuation.definition.deleted'],
      settings: { foreground: '#C41E3A' },
    },
    {
      scope: ['markup.inserted', 'punctuation.definition.inserted'],
      settings: { foreground: '#10B981' },
    },
    {
      scope: ['meta.diff.header', 'meta.diff.range'],
      settings: { foreground: '#8E8E98' },
    },
    {
      scope: ['punctuation', 'meta.brace'],
      settings: { foreground: '#6E6E78' },
    },
  ],
};

let highlighterPromise: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([
      import('@shikijs/langs/typescript'),
      import('@shikijs/langs/json'),
      import('@shikijs/langs/bash'),
      import('@shikijs/langs/diff'),
    ]).then(([ts, json, bash, diff]) =>
      createHighlighterCore({
        themes: [SURGICAL_THEME],
        langs: [ts.default, json.default, bash.default, diff.default],
        engine: createJavaScriptRegexEngine(),
      }),
    );
  }
  return highlighterPromise;
}

export async function highlightCode(code: string, lang: SupportedLang): Promise<string> {
  const highlighter = await getHighlighter();
  return highlighter.codeToHtml(code, {
    lang,
    theme: 'nerve-surgical',
  });
}
