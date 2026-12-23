// Each weight is its own React Native family name: RN does not synthesize bold, so the family string must carry the weight suffix or it
// falls back to the platform default. Plain JavaScript, so tailwind.config.js reads it too.
const Fonts = {
  display: "Fraunces_600SemiBold",
  displayBold: "Fraunces_700Bold",

  body: "SourceSerif4_400Regular",
  bodyItalic: "SourceSerif4_400Regular_Italic",

  ui: "DMSans_400Regular",
  uiMedium: "DMSans_500Medium",

  mono: "DMMono_400Regular",
  monoMedium: "DMMono_500Medium",
};

module.exports = { Fonts };
