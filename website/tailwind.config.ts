import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: 'rgb(var(--void) / <alpha-value>)',
        stage: 'rgb(var(--stage) / <alpha-value>)',
        elevated: 'rgb(var(--elevated) / <alpha-value>)',
        codebg: 'rgb(var(--codebg) / <alpha-value>)',
        ink: {
          DEFAULT: 'rgb(var(--ink) / <alpha-value>)',
          muted: 'rgb(var(--ink-muted) / <alpha-value>)',
          subtle: 'rgb(var(--ink-subtle) / <alpha-value>)',
        },
        hairline: 'var(--hairline)',
        'hairline-strong': 'var(--hairline-strong)',
        crimson: 'rgb(var(--crimson) / <alpha-value>)',
        amber: 'rgb(var(--amber) / <alpha-value>)',
        emerald: 'rgb(var(--emerald) / <alpha-value>)',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      letterSpacing: {
        tightest: '-0.045em',
      },
    },
  },
  plugins: [],
};

export default config;
