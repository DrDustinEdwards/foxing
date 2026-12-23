import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { API_URL, sessionHeaders } from "@/lib/api";

/**
 * Opens the share sheet on private text as a file. The file is deleted: at once on iOS (shareAsync resolves when the sheet is
 * done), after a minute on Android (it can resolve before the receiving app has read the file). A leftover from a killed app is
 * removed first.
 */
export async function sharePrivateFile(
  name: string,
  mimeType: string,
  dialogTitle: string,
  text: () => Promise<string>,
): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  try {
    await file.write(await text());
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  } finally {
    const remove = () => {
      if (file.exists) file.delete();
    };
    if (Platform.OS === "ios") remove();
    else setTimeout(remove, 60_000);
  }
}

/** Opens the share sheet on a file the API makes for the signed-in reader; `path` ends in its name. */
export const shareFromApi = (path: string, mimeType: string, dialogTitle: string) =>
  sharePrivateFile(
    `foxing-${path.split("/").slice(-2).join("-")}`,
    mimeType,
    dialogTitle,
    async () => {
      const res = await fetch(`${API_URL}/api/v1${path}`, {
        credentials: "omit",
        headers: await sessionHeaders(),
      });
      if (!res.ok) throw new Error(`${path} ${res.status}`);
      return res.text();
    },
  );
