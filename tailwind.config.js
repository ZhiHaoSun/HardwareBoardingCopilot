/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        bench: {
          canvas: '#0c1210',
          surface: '#121a17',
          elevated: '#18231f',
          hairline: '#25332d',
          gold: '#e6b34a',
          goldHover: '#f0c467',
          ink: '#f0f4f1',
          muted: '#9fb0a8',
        },
      },
      fontFamily: {
        sans: ['Space Grotesk', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      transitionTimingFunction: {
        studio: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};
