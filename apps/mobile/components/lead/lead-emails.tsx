// The emails readers chose to share with the read's leader: a count, and the list as a file. The leader's alone.
import { useExportReadEmails, useReadEmails } from "@foxing/client";
import { useState } from "react";
import { View } from "react-native";
import { Heading, Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { sharePrivateFile } from "@/lib/share-file";

export function LeadEmails({ readId }: { readId: string }) {
  const shared = useReadEmails(readId);
  const emails = shared.data?.emails ?? [];
  const download = useExportReadEmails();
  const [sharing, setSharing] = useState(false);
  const [failed, setFailed] = useState(false);

  async function share() {
    setFailed(false);
    const csv = await download.run({ readId });
    if (csv === undefined) return;
    setSharing(true);
    try {
      await sharePrivateFile(
        "read-emails.csv",
        "text/csv",
        "Emails readers shared",
        async () => csv,
      );
    } catch {
      setFailed(true);
    } finally {
      setSharing(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Heading>Emails</Heading>
      <Line>
        {shared.isPending
          ? "Loading…"
          : shared.isError
            ? "The list did not load."
            : emails.length === 0
              ? "No reader has chosen to share an email with you."
              : `${emails.length} ${emails.length === 1 ? "reader has" : "readers have"} chosen to share an email with you. Each time you take the list is recorded.`}
      </Line>
      {shared.isError ? (
        <Button label="Try again" quiet onPress={() => void shared.refetch()} />
      ) : null}
      {emails.length > 0 ? (
        <Button
          label={download.pending ? "Getting the list…" : "Share the list as a file"}
          quiet
          disabled={download.pending || sharing}
          onPress={() => void share()}
        />
      ) : null}
      <Problem error={failed ? "The file could not be shared. Try again." : download.error} />
    </View>
  );
}
