import { describe, expect, it } from "vitest";
import { photoKind, withoutCameraData } from "../src/domain/post-photos";

const ascii = (text: string) => Array.from(new TextEncoder().encode(text));

// A JPEG goes through the API in apps/web/test/read-talk.integration.test.ts.
describe("a picture without the camera's data", () => {
  it("loses a PNG's Exif and text chunks", () => {
    const chunk = (name: string, data: number[]) => [
      0,
      0,
      0,
      data.length,
      ...ascii(name),
      ...data,
      0,
      0,
      0,
      0,
    ];
    const png = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...chunk("IHDR", [1]),
      ...chunk("eXIf", [7, 7]),
      ...chunk("tEXt", [7]),
      ...chunk("IEND", []),
    ]);
    const clean = withoutCameraData(png);
    expect(String.fromCharCode(...clean)).not.toMatch(/eXIf|tEXt/);
    expect(clean).toHaveLength(8 + 13 + 12);
  });

  it("loses a WebP's EXIF chunk, its flag, and the old length", () => {
    const riff = (name: string, data: number[]) => [...ascii(name), data.length, 0, 0, 0, ...data];
    const parts = [
      ...riff("VP8X", [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      ...riff("VP8 ", [1, 2]),
      ...riff("EXIF", [7, 7, 7, 0]),
    ];
    const webp = new Uint8Array([
      ...ascii("RIFF"),
      parts.length + 4,
      0,
      0,
      0,
      ...ascii("WEBP"),
      ...parts,
    ]);
    const clean = withoutCameraData(webp);
    expect(clean).toHaveLength(webp.length - 12);
    expect([clean[4], clean[20]]).toEqual([clean.length - 8, 0]);
    expect(photoKind(clean)).toBe("image/webp");
  });
});
