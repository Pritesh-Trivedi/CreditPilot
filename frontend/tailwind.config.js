/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        pine: {
          DEFAULT: '#123D32',
          hover: '#0D2E25',
          soft: '#EBF2EE',
        },
        leaf: {
          DEFAULT: '#C9EBA3',
          soft: '#EFF8E5',
        },
        canvas: '#F7F8F4',
        surface: '#FFFFFF',
        ink: {
          DEFAULT: '#17221E',
          muted: '#52605B',
          subtle: '#75827D',
        },
        border: {
          DEFAULT: '#E2E6DC',
          strong: '#CBD2C3',
        },
        warning: {
          DEFAULT: '#B86D29',
          soft: '#FDF5EC',
          border: '#F2D7B6',
        },
        critical: {
          DEFAULT: '#B84242',
          soft: '#FDF1F1',
          border: '#F2C5C5',
        },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        display: ['"Manrope Variable"', 'Manrope', 'system-ui', 'sans-serif'],
      },
      transitionTimingFunction: {
        'out-expo': 'cubic-bezier(0.32, 0.72, 0, 1)',
      },
      transitionDuration: {
        press: '150ms',
        popover: '180ms',
        modal: '240ms',
      },
    },
  },
  plugins: [],
};
