// A link as a code picture to scan, drawn as one path in a square of `size`, white edge included. Its own entry, loaded when asked for.
import { encode } from "uqr";

export function codePicture(link: string): { size: number; path: string } {
  const { data } = encode(link, { border: 4 });
  return {
    size: data.length,
    path: data.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ""))).join(""),
  };
}
