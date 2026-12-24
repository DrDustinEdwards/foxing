// Every color of the app, in both schemes: useColors() reads them for inline styles and tailwind.config.js for class names. Plain
// JavaScript, since Tailwind's config cannot read TypeScript. A gray app: fox (brandUi) is for the one thing to do next and the
// payoff screens (field), selected is the text color, and all other color comes from covers. textOnBrand on brandUi and textOnField on field are at least
// 4.5:1.
const light = {
  brandUi: "#B04A1C",
  /** Fox as text or an icon on the gray and white grounds. */
  brandText: "#9A3F16",
  /** The whole screen of a payoff. In the dark it is deeper than the button, since that much bright fox glares at night. */
  field: "#B04A1C",

  /** A dark block with textOnDark on it: a club, the next meeting. */
  blockDark: "#1B1B1D",
  /** Buttons on the fox field and on dark blocks, the same in both schemes: words on inkFill are textOnDark, on whiteFill inkFill. */
  inkFill: "#1B1B1D",
  whiteFill: "#FFFFFF",
  /** A quiet button on a dark block. */
  fillOnDark: "rgba(243,243,241,0.14)",
  bgBase: "#E8E8E6",
  bgSurface: "#FFFFFF",
  /** Under a second button, a chip, or a note: it shows on the gray ground and on a white block alike. */
  fill: "rgba(27,27,29,0.09)",
  /** A quiet block, an unread bar, a track. */
  bgSunken: "#D5D5D2",
  bgDisabled: "#D5D5D2",
  bgReading: "#FFFFFF",
  bgReadingSepia: "#F5EDDA",
  bgReadingOled: "#000000",

  textPrimary: "#1B1B1D",
  textSecondary: "#4A4A4F",
  textOnBrand: "#FFFFFF",
  textOnField: "#FFFFFF",
  textOnDark: "#F3F3F1",
  textOnSepia: "#2A1E12",

  success: "#2B6443",
  error: "#8D253F",
  info: "#2B6391",

  hlAmberT: "#5C3A00",
  hlAuburnT: "#5A1E08",
  hlYellowT: "#554B07",
  hlSageT: "#133520",
  hlCobaltT: "#133656",
  hlCrimsonT: "#4F1223",
  hlPurpleT: "#361C54",

  tooltipBg: "#1B1B1D",
  tooltipText: "#F3F3F1",
  overlay: "rgba(19,19,20,0.5)",
  scrimLight: "rgba(19,19,20,0.45)",

  shadowMd: "rgba(19,19,20,0.09)",
};

const dark = {
  brandUi: "#E07840",
  brandText: "#EC8A52",
  field: "#9A3F16",

  blockDark: "#38383B",
  inkFill: "#1B1B1D",
  whiteFill: "#FFFFFF",
  fillOnDark: "rgba(243,243,241,0.14)",
  bgBase: "#131314",
  bgSurface: "#222224",
  fill: "rgba(243,243,241,0.1)",
  bgSunken: "#38383B",
  bgDisabled: "#38383B",
  bgReading: "#131314",
  bgReadingSepia: "#1E190E",
  bgReadingOled: "#000000",

  textPrimary: "#F3F3F1",
  textSecondary: "#BDBDC2",
  textOnBrand: "#131314",
  textOnField: "#F3F3F1",
  textOnDark: "#F3F3F1",
  textOnSepia: "#2A1E12",

  success: "#72CA9A",
  error: "#E46872",
  info: "#70A6DB",

  hlAmberT: "#F5C060",
  hlAuburnT: "#F0A070",
  hlYellowT: "#F4E47B",
  hlSageT: "#72CA9A",
  hlCobaltT: "#70A6DB",
  hlCrimsonT: "#E46872",
  hlPurpleT: "#B58DE2",

  tooltipBg: "#F3F3F1",
  tooltipText: "#131314",
  overlay: "rgba(0,0,0,0.7)",
  scrimLight: "rgba(19,19,20,0.45)",

  shadowMd: "rgba(0,0,0,0.5)",
};

module.exports = { light, dark };
