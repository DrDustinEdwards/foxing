/** A count short enough for a tile: 950, 1.2K, 12K, 3.4M. Written by hand because Hermes on iOS has no compact number format. */
export function shortCount(n: number): string {
  for (const [size, letter] of [
    [1e6, "M"],
    [1e3, "K"],
  ] as const) {
    if (n < size) continue;
    const short = n / size;
    // One decimal under ten, none over, and never rounded up into the next size's name.
    return `${short < 10 ? Math.floor(short * 10) / 10 : Math.floor(short)}${letter}`;
  }
  return String(n);
}

/** The same words, fit to start a sentence: "about 4 hours" is "About 4 hours". */
export const sentence = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);
