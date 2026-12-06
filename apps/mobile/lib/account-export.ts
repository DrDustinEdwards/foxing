import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";
import { api } from "@/lib/api";

/**
 * Fetches the reader's account export and opens the share sheet on it as a file. The file holds private notes,
 * so it is deleted: at once on iOS (shareAsync resolves when the sheet is done), after a minute on Android
 * (it can resolve before the receiving app has read the file). A leftover from a killed app is removed first.
 */
export async function shareAccountExport(): Promise<void> {
  const file = new File(Paths.cache, "foxing-export.json");
  if (file.exists) file.delete();
  try {
    const archive = await api.get<unknown>("/account/export");
    await file.write(JSON.stringify(archive, null, 2));
    await Sharing.shareAsync(file.uri, {
      mimeType: "application/json",
      dialogTitle: "Your Foxing data",
    });
  } finally {
    const remove = () => {
      if (file.exists) file.delete();
    };
    if (Platform.OS === "ios") remove();
    else setTimeout(remove, 60_000);
  }
}
