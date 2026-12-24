// Each weight is its own React Native family name: RN does not synthesize bold, so the family string must carry the weight suffix or it
// falls back to the platform default. Plain JavaScript, so tailwind.config.js reads it too.
const Fonts = {
  /** Headlines and section heads, always in capitals: <Title> sets them. */
  title: "ArchivoCondensed_800ExtraBold",

  ui: "Archivo_400Regular",
  uiItalic: "Archivo_400Regular_Italic",
  uiMedium: "Archivo_600SemiBold",
  strong: "Archivo_700Bold",
  heavy: "Archivo_800ExtraBold",
  wordmark: "Archivo_900Black",

  /** Words out of a book, and nothing else. */
  book: "Literata_400Regular",
  bookItalic: "Literata_400Regular_Italic",
};

module.exports = { Fonts };
