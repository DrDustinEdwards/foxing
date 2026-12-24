const { Fonts } = require("./constants/fonts");
const { light, dark } = require("./constants/palette");
const { Radius } = require("./constants/shape");

/** A token's class name: bgBase is "bg-base". */
const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const entries = (tokens, value) =>
  Object.fromEntries(Object.keys(tokens).map((name) => [kebab(name), value(name)]));

/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{js,jsx,ts,tsx}", "./components/**/*.{js,jsx,ts,tsx}"],
  presets: [require("nativewind/preset")],
  darkMode: "class",
  theme: {
    extend: {
      borderRadius: { lg: `${Radius}px` },
      fontFamily: entries(Fonts, (name) => [Fonts[name]]),
      // Used in pairs: "bg-bg-base-light dark:bg-bg-base-dark".
      colors: entries(light, (name) => ({ light: light[name], dark: dark[name] })),
    },
  },
  plugins: [],
};
