/** @type {import('tailwindcss').Config} */
const lemonPreset = require('@lemon/themes/tailwind');

module.exports = {
  presets: [lemonPreset.default ?? lemonPreset],
  content: [
    './src/**/*.{html,ts}',
    './node_modules/@lemon/tasks-ui/src/**/*.{html,ts}',
    './node_modules/@lemon/universe-ui/**/*.{html,mjs,js,ts}',
  ],
  theme: {
    extend: {
      boxShadow: {
        cartoon: '4px 4px 0px 0px rgba(15, 23, 42, 0.92)',
        'cartoon-lg': '6px 6px 0px 0px rgba(15, 23, 42, 0.95)',
        'cartoon-sm': '2px 2px 0px 0px rgba(15, 23, 42, 0.9)',
      },
    },
  },
  plugins: [],
};
