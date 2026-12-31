import { keys, useApi } from "@foxing/client";
import { useBookClubsIndex } from "@foxing/client/book-clubs";
import { readShelfFile, sendShelf, shelfImportWords } from "@foxing/client/shelf-file";
import { useQueryClient } from "@tanstack/react-query";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { PickScreen } from "@/components/book/pick-screen";
import { Choice, Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { readerId } from "@/lib/api";

/** An export of thousands of books is a few MB; the whole file is read into memory. */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Shelves, finish dates, ratings, and reviews from a Goodreads or StoryGraph file. */
export default function ImportScreen() {
  const api = useApi();
  const router = useRouter();
  const queryClient = useQueryClient();
  const clubs = (useBookClubsIndex().data?.mine ?? []).filter((c) => c.seat.status === "active");
  const [clubId, setClubId] = useState("");
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [said, setSaid] = useState<string[]>([]);
  const [stopped, setStopped] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function choose() {
    setProblem(null);
    setSaid([]);
    setStopped(false);
    const reader = readerId();
    let rows: ReturnType<typeof readShelfFile>;
    try {
      // Any file can be picked: phones disagree on what type a .csv is, and what is in it is checked here.
      const pick = await DocumentPicker.getDocumentAsync();
      const uri = pick.canceled ? null : pick.assets[0]?.uri;
      if (!uri) return;
      const file = new File(uri);
      if (file.size > MAX_FILE_BYTES)
        return setProblem("That file is over 10 MB, too big for a Goodreads or StoryGraph export.");
      rows = readShelfFile(await file.text());
    } catch {
      return setProblem("That file could not be opened. Choose it again.");
    }
    if (!rows?.length)
      return setProblem(
        "That is not a Goodreads or StoryGraph export. Choose the .csv file they gave you.",
      );
    const sent = await sendShelf(
      api,
      rows,
      (done, total) => setProgress({ done, total }),
      clubId || undefined,
      () => readerId() === reader,
    );
    setProgress(null);
    setProblem(sent.error);
    setSaid(shelfImportWords(sent.result));
    setStopped(sent.error !== null);
    for (const queryKey of [
      keys.library,
      keys.reads,
      keys.diary,
      keys.goals,
      keys.streak,
      keys.stats,
      keys.today,
    ])
      void queryClient.invalidateQueries({ queryKey });
  }

  return (
    <PickScreen title="Import your books">
      <Line size={14}>
        Bring your shelves, finish dates, ratings, and reviews from Goodreads or StoryGraph. Reviews
        come in private. A book Foxing does not carry comes in with its cover and details when Open
        Library knows it, and by title and author when it does not. A long list takes a few minutes,
        so keep this screen open.
      </Line>
      <Line size={14}>
        Goodreads: My Books, then Import and export, then Export Library. StoryGraph: Manage
        Account, then Export StoryGraph Library. Then choose the .csv file here.
      </Line>
      {clubs.length > 0 ? (
        <Choice
          label="Send the books you want to read to a club's want list too"
          value={clubId}
          onChange={setClubId}
          options={[
            { value: "", label: "No, only my own shelves" },
            ...clubs.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
      ) : null}
      <Button
        label={progress ? "Importing…" : "Choose the file"}
        disabled={progress !== null}
        onPress={() => void choose()}
      />
      <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
        {progress ? (
          <Line size={14}>
            {progress.done} of {progress.total} books
          </Line>
        ) : null}
        {said.map((line) => (
          <Line key={line} size={14} tone="strong">
            {line}
          </Line>
        ))}
        {stopped ? (
          <Line size={14}>It stopped part way. Choose the file again to finish.</Line>
        ) : null}
        <Problem error={problem} />
      </View>
      {said.length > 0 && !stopped ? (
        <Button
          label="Go to your library"
          quiet
          onPress={() => router.replace("/(tabs)/library")}
        />
      ) : null}
    </PickScreen>
  );
}
