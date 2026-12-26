// A file's bytes held as text, one character a byte, so markup can be searched and cut at byte offsets. Plain JavaScript, no Buffer:
// the Chrome extension unpacks a book in the browser.
const STEP = 0x8000;
const encoder = new TextEncoder();

export function byteText(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += STEP)
    text += String.fromCharCode(...bytes.subarray(i, i + STEP));
  return text;
}

export function textBytes(text: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes;
}

/** Text as the byte text of its UTF-8 form. */
export const utf8ByteText = (text: string) => byteText(encoder.encode(text));
