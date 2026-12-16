/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        primary: "#b8f26d",
        secondary: "#4ade80",
        success: "#34d399",
        canvas: "#060a07",
        surface: "#0c130e",
        muted: "#7b8f80",
      },
      fontFamily: {
        sans: ["Plus Jakarta Sans", "sans-serif"],
      },
    },
  },
  plugins: [],
};
