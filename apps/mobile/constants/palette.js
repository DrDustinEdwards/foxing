// Every color of the app, in both schemes: useColors() reads them for inline styles and tailwind.config.js for class names. Plain
// JavaScript, since Tailwind's config cannot read TypeScript. textOnBrand on brandUi is at least 4.5:1 in each scheme (WCAG AA).
const light = {
  brandUi: "#B04A1C",
  brandText: "#B04A1C",
  brandSecondary: "#F5A623",
  brandSubtle: "#FAE0D6",
  brandSubtleText: "#632507",

  toggleOn: "#43a1d8",

  bgBase: "#FAF6EE",
  bgSurface: "#FFFFFF",
  bgElevated: "#FFFFFF",
  bgSunken: "#F2EAD8",
  bgSelected: "#FAE0D6",
  bgDisabled: "#EDE6DC",
  bgReading: "#FEFCF8",
  bgReadingSepia: "#F5EDDA",
  bgReadingOled: "#000000",

  textPrimary: "#16100B",
  textSecondary: "#3E3028",
  textTertiary: "#815E41",
  textDisabled: "#CFC7BC",
  textOnBrand: "#FFFFFF",
  textOnDark: "#F5EDDE",
  textOnSepia: "#2A1E12",

  success: "#2B6443",
  warning: "#605206",
  error: "#8D253F",
  errorBg: "#FAF0F3",
  errorBorderInteractive: "#66192D",
  info: "#2B6391",

  borderSubtle: "#E5D8BF",
  borderDefault: "#CFC7BC",
  borderInteractive: "#7A4329",
  borderBrand: "#E58D6D",

  hlAmberT: "#5C3A00",
  hlAuburnT: "#5A1E08",
  hlYellowT: "#554B07",
  hlSageT: "#133520",
  hlCobaltT: "#133656",
  hlCrimsonT: "#4F1223",
  hlPurpleT: "#361C54",

  tooltipBg: "#261E17",
  tooltipText: "#F5EDDE",
  overlay: "rgba(22,16,11,0.5)",
  scrimLight: "rgba(22,16,11,0.45)",

  shadowMd: "rgba(22,16,11,0.09)",
};

const dark = {
  brandUi: "#E07840",
  brandText: "#E07840",
  brandSecondary: "#F79C40",
  brandSubtle: "#2E1C0E",
  brandSubtleText: "#F0A070",

  toggleOn: "#43a1d8",

  bgBase: "#16100B",
  bgSurface: "#1F1710",
  bgElevated: "#2A1F16",
  bgSunken: "#100D08",
  bgSelected: "#3A2418",
  bgDisabled: "#1E1810",
  bgReading: "#1A1410",
  bgReadingSepia: "#1E190E",
  bgReadingOled: "#000000",

  textPrimary: "#F5EDDE",
  textSecondary: "#C4AE96",
  textTertiary: "#A28269",
  textDisabled: "#4A3628",
  textOnBrand: "#16100B",
  textOnDark: "#F5EDDE",
  textOnSepia: "#2A1E12",

  success: "#72CA9A",
  warning: "#F3DA49",
  error: "#E46872",
  errorBg: "#220A0E",
  errorBorderInteractive: "#E46872",
  info: "#70A6DB",

  borderSubtle: "#261C13",
  borderDefault: "#3A2C22",
  borderInteractive: "#BE7A37",
  borderBrand: "#E07840",

  hlAmberT: "#F5C060",
  hlAuburnT: "#F0A070",
  hlYellowT: "#F4E47B",
  hlSageT: "#72CA9A",
  hlCobaltT: "#70A6DB",
  hlCrimsonT: "#E46872",
  hlPurpleT: "#B58DE2",

  tooltipBg: "#F5EDDE",
  tooltipText: "#16100B",
  overlay: "rgba(0,0,0,0.7)",
  scrimLight: "rgba(22,16,11,0.45)",

  shadowMd: "rgba(0,0,0,0.5)",
};

module.exports = { light, dark };
