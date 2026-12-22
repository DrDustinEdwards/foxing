import { api } from "@/lib/api";
import { sharePrivateFile } from "@/lib/share-file";

/** Fetches the reader's account export and opens the share sheet on it as a file. It holds private notes, so the file is not kept. */
export function shareAccountExport(): Promise<void> {
  return sharePrivateFile("foxing-export.json", "application/json", "Your Foxing data", async () =>
    JSON.stringify(await api.get<unknown>("/account/export"), null, 2),
  );
}
