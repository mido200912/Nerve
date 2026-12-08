import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        void: '#050507',
        stage: '#0B0B0F',
        glass: '#121218',
        canvas: '#050507',
        surface: '#0B0B0F',
        tray: '#121218',
        hairline: 'rgba(255,255,255,0.08)',
        ink: {
          DEFAULT: '#F4F4F0',
          muted: '#9898A6',
          subtle: '#5E5E6B',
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
        tightest: '-0.045em',
      },
    },
  },
  plugins: [],
};

export default config;
