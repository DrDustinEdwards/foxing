// A picture for a post: picked from the reader's photos, and redrawn no larger than a screen needs, as a JPEG. That makes it small to
// send and leaves behind what the camera wrote into it.
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";

/** The longest side a posted picture keeps: enough for a page of a book to be read. */
const PHOTO_SIDE = 1600;

/** The size that keeps the shape and brings the longest side down to the limit; null for a picture already within it. */
export function shrunkSize(width: number, height: number) {
  if (Math.max(width, height) <= PHOTO_SIDE) return null;
  return width >= height ? { width: PHOTO_SIDE } : { height: PHOTO_SIDE };
}

/** The picture's file, or null when the reader picked none. Throws on a file that is not a picture. */
export async function pickPostPhoto(): Promise<File | null> {
  // The phone's own photo picker: it hands over the one picture and asks for no permission.
  const picked = await launchImageLibraryAsync({ mediaTypes: ["images"] });
  const photo = picked.assets?.[0];
  if (!photo) return null;
  const context = ImageManipulator.manipulate(photo.uri);
  const size = shrunkSize(photo.width, photo.height);
  const drawn = await (size ? context.resize(size) : context).renderAsync();
  const saved = await drawn.saveAsync({ compress: 0.85, format: SaveFormat.JPEG });
  return new File(saved.uri);
}
