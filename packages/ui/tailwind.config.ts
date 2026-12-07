import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: '#09090B',
        charcoal: '#111113',
        line: '#27272A',
        grid: '#18181B',
        crimson: '#C41E3A',
      },
      fontFamily: {
        sans: ['Geist Variable', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      boxShadow: {
        crimson: '0 0 24px rgba(196, 30, 58, 0.35)',
        amber: '0 0 20px rgba(245, 158, 11, 0.25)',
      },
      keyframes: {
        'feed-in': {
          '0%': { opacity: '0', transform: 'translateY(-6px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        ignite: {
          '0%': { opacity: '0.45', transform: 'scale(0.97)' },
          '50%': { opacity: '1', transform: 'scale(1.015)' },
          '100%': { opacity: '1', transform: 'scale(1)' },
        },
        'ping-soft': {
          '0%, 100%': { opacity: '1', transform: 'scale(1)' },
          '50%': { opacity: '0.5', transform: 'scale(1.25)' },
        },
        'drawer-in': {
          '0%': { opacity: '0', transform: 'translateX(16px)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'bar-grow': {
          '0%': { transform: 'scaleX(0)', opacity: '0.4' },
          '100%': { transform: 'scaleX(1)', opacity: '1' },
        },
      },
      animation: {
        'feed-in': 'feed-in 180ms ease-out',
        ignite: 'ignite 360ms ease-out both',
        'ping-soft': 'ping-soft 1.8s ease-in-out infinite',
        'drawer-in': 'drawer-in 180ms ease-out',
        'bar-grow': 'bar-grow 420ms ease-out both',
      },
    },
  },
  plugins: [],
};

export default config;
