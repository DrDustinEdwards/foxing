import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Alert, Platform, Share } from "react-native";
import { api } from "@/lib/api";

/**
 * Opens the share sheet on private text as a file. The file is deleted: at once on iOS (shareAsync resolves when the sheet is
 * done), after a minute on Android (it can resolve before the receiving app has read the file). A leftover from a killed app is
 * removed first.
 */
export async function sharePrivateFile(
  name: string,
  mimeType: string,
  dialogTitle: string,
  content: () => Promise<string | Uint8Array>,
): Promise<void> {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  try {
    await file.write(await content());
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle });
  } finally {
    const remove = () => {
      if (file.exists) file.delete();
    };
    if (Platform.OS === "ios") remove();
    else setTimeout(remove, 60_000);
  }
}

/** Opens the share sheet on some words or a link. Closing the sheet is not a failure; what is caught here is one. */
export const shareText = (message: string) =>
  void Share.share({ message }).catch(() => Alert.alert("Could not share that", "Try again."));

/** Opens the share sheet on a file the API makes for the signed-in reader; `path` ends in its name, or `name` says it. */
export const shareFromApi = (
  path: string,
  mimeType: string,
  dialogTitle: string,
  name = `foxing-${path.split("/").slice(-2).join("-")}`,
) =>
  sharePrivateFile(
    name,
    mimeType,
    dialogTitle,
    async () => new Uint8Array(await (await api.file("GET", path)).arrayBuffer()),
  );
