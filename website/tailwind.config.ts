import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#08080A',
        surface: '#101013',
        tray: '#16161A',
        hairline: '#232329',
        ink: {
          DEFAULT: '#F4F4F0',
          muted: '#8E8E98',
          subtle: '#5A5A66',
        },
        crimson: '#C41E3A',
        amber: '#F59E0B',
        emerald: '#10B981',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'system-ui', 'sans-serif'],
        serif: ['"Instrument Serif"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      letterSpacing: {
        tightest: '-0.04em',
      },
    },
  },
  plugins: [],
};

export default config;
