// A Journal post's charts (`:::chart`), drawn again at their frame's width so a phone does not scroll them sideways.
import { redrawCharts } from "enarratio/redraw";

export default function start(article: HTMLElement): void {
  // The article is a reading page: no sound or download buttons; the data table stays.
  // The Worker types' HTMLElement is not the DOM's ParentNode to tsc.
  redrawCharts(article as unknown as Document, { sound: false, download: false });
}
