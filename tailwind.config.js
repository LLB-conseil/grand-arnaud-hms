/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        nuit: { DEFAULT: '#1B2A41', 50: '#EEF1F6', 100: '#D6DDE8', 600: '#24364F', 700: '#1B2A41', 800: '#142033', 900: '#0E1726' },
        ivoire: '#FBF8F1',
        casse: '#F5F1EA',
        beige: { DEFAULT: '#E8DCC4', 200: '#F1E9D9', 400: '#D9C7A3', 600: '#B9A27A' },
        or: { DEFAULT: '#B8975A', light: '#D8C08F', dark: '#8E7140' },
      },
      fontFamily: {
        serif: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
}
