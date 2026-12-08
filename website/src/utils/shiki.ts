import { createHighlighterCore, type HighlighterCore, type ThemeRegistration } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import type { ThemeMode } from '../context/ThemeContext';

export type SupportedLang = 'typescript' | 'json' | 'bash' | 'diff';

const NERVE_DARK_THEME: ThemeRegistration = {
  name: 'nerve-dark',
  type: 'dark',
  colors: {
    'editor.background': '#09090D',
    'editor.foreground': '#F5F5F2',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#636372', fontStyle: 'italic' },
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
      settings: { foreground: '#FFFFFF' },
    },
    {
      scope: ['support.type.property-name', 'entity.name.tag', 'variable.other.property'],
      settings: { foreground: '#B5B5C2' },
    },
    {
      scope: ['markup.deleted', 'punctuation.definition.deleted'],
      settings: { foreground: '#F87171' },
    },
    {
      scope: ['markup.inserted', 'punctuation.definition.inserted'],
      settings: { foreground: '#34D399' },
    },
    {
      scope: ['meta.diff.header', 'meta.diff.range'],
      settings: { foreground: '#9898A6' },
    },
    {
      scope: ['punctuation', 'meta.brace'],
      settings: { foreground: '#727280' },
    },
  ],
};

const NERVE_LIGHT_THEME: ThemeRegistration = {
  name: 'nerve-light',
  type: 'light',
  colors: {
    'editor.background': '#FCFCFA',
    'editor.foreground': '#111114',
  },
  tokenColors: [
    {
      scope: ['comment', 'punctuation.definition.comment'],
      settings: { foreground: '#7C7C88', fontStyle: 'italic' },
    },
    {
      scope: ['string', 'string.quoted', 'support.constant.property-value'],
      settings: { foreground: '#047857' },
    },
    {
      scope: ['constant.numeric', 'constant.language', 'constant.other'],
      settings: { foreground: '#B45309' },
    },
    {
      scope: ['keyword', 'storage.type', 'storage.modifier', 'keyword.operator'],
      settings: { foreground: '#3F3F46' },
    },
    {
      scope: ['entity.name.function', 'support.function', 'meta.function-call'],
      settings: { foreground: '#111114' },
    },
    {
      scope: ['support.type.property-name', 'entity.name.tag', 'variable.other.property'],
      settings: { foreground: '#52525E' },
    },
    {
      scope: ['markup.deleted', 'punctuation.definition.deleted'],
      settings: { foreground: '#C8162E' },
    },
    {
      scope: ['markup.inserted', 'punctuation.definition.inserted'],
      settings: { foreground: '#059669' },
    },
    {
      scope: ['meta.diff.header', 'meta.diff.range'],
      settings: { foreground: '#71717A' },
    },
    {
      scope: ['punctuation', 'meta.brace'],
      settings: { foreground: '#71717A' },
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
        themes: [NERVE_DARK_THEME, NERVE_LIGHT_THEME],
        langs: [ts.default, json.default, bash.default, diff.default],
        engine: createJavaScriptRegexEngine(),
      }),
    );
  }
  return highlighterPromise;
}

export async function highlightCode(
  code: string,
  lang: SupportedLang,
  themeMode: ThemeMode = 'dark',
): Promise<string> {
  const highlighter = await getHighlighter();
  return highlighter.codeToHtml(code, {
    lang,
    theme: themeMode === 'light' ? 'nerve-light' : 'nerve-dark',
  });
}
