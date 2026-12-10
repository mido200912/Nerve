import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#060608',
        charcoal: '#0C0C0F',
        surface: '#131318',
        line: '#222229',
        grid: '#16161C',
        crimson: '#C41E3A',
      },
      fontFamily: {
        sans: ['Geist Variable', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        crimson: '0 0 24px rgba(196, 30, 58, 0.35)',
        amber: '0 0 20px rgba(245, 158, 11, 0.25)',
        panel: 'inset 0 1px 0 rgba(255, 255, 255, 0.06), 0 8px 24px rgba(0, 0, 0, 0.45)',
      },
      keyframes: {
        'feed-in': {
          '0%': { opacity: '0', transform: 'translateY(-4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        ignite: {
          '0%': { opacity: '0.5', transform: 'scale(0.975)' },
          '55%': { opacity: '1', transform: 'scale(1.01)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'ping-soft': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.5', transform: 'scale(1.25)' },
        },
        'drawer-in': {
          '0%': { opacity: '0', transform: 'translateX(14px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'bar-grow': {
          '0%': { transform: 'scaleX(0)', opacity: '0.45' },
          '100%': { transform: 'scaleX(1)', opacity: '1' },
        },
      },
      animation: {
        'feed-in': 'feed-in 160ms cubic-bezier(0.23, 1, 0.32, 1)',
        ignite: 'ignite 320ms cubic-bezier(0.23, 1, 0.32, 1) both',
        'ping-soft': 'ping-soft 1.8s ease-in-out infinite',
        'drawer-in': 'drawer-in 200ms cubic-bezier(0.32, 0.72, 0, 1)',
        'bar-grow': 'bar-grow 380ms cubic-bezier(0.23, 1, 0.32, 1) both',
      },
    },
  },
  plugins: [],
};

export default config;
