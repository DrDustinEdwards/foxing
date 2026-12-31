// Each weight is its own React Native family name: RN does not synthesize bold, so the family string must carry the weight suffix or it
// falls back to the platform default. Plain JavaScript, so tailwind.config.js reads it too.
const Fonts = {
  /** Headlines and section heads, in sentence case: <Title> sets them. */
  title: "BricolageGrotesque_800ExtraBold",

  ui: "BricolageGrotesque_400Regular",
  uiMedium: "BricolageGrotesque_600SemiBold",
  strong: "BricolageGrotesque_700Bold",
  heavy: "BricolageGrotesque_800ExtraBold",

  /** Words out of a book, and a book's own title. */
  book: "SourceSerif4_400Regular",
  bookItalic: "SourceSerif4_400Regular_Italic",
  bookTitle: "SourceSerif4_600SemiBold",
};

module.exports = { Fonts };
