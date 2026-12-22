// What a book club's leaders do that its members do not: pick the next book, share the link in, change its name, close it.
import { useDeleteBookClub, useStartClubRead } from "@foxing/client/book-clubs";
import type { PickedBook } from "@foxing/client/read-form";
import type { BookClubMemberPage } from "@foxing/types";
import { useRouter } from "expo-router";
import { personName } from "@foxing/client/read-words";
import { useState } from "react";
import { View } from "react-native";
import { ClubSheet } from "@/components/clubs/club-sheet";
import { BookSearch } from "@/components/reads/book-search";
import { JoinLink } from "@/components/reads/lead-details";
import { Line, Problem, confirmAct } from "@/components/reads/lead-ui";
import { ListCard } from "@/components/reads/list-card";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { readRow, startedReadPath } from "@/lib/club-words";

export type ClubLeaderPage = BookClubMemberPage & {
  leading: NonNullable<BookClubMemberPage["leading"]>;
};

/** "Pick our next book": find the book, say yes, and every member has a seat in it. */
function NextBookSheet({
  clubId,
  visible,
  onClose,
}: {
  clubId: string;
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const start = useStartClubRead();
  const [book, setBook] = useState<PickedBook | null>(null);
  const close = () => {
    setBook(null);
    start.reset();
    onClose();
  };

  async function begin(bookId: string) {
    const made = await start.run({ clubId, bookId });
    if (!made) return;
    close();
    router.push(startedReadPath(made.read) as never);
  }

  return (
    <SheetScaffold
      visible={visible}
      onClose={close}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      header={<SheetCloseBar onClose={close}>Pick our next book</SheetCloseBar>}
    >
      {book ? (
        <View style={{ gap: 10 }}>
          <Line tone="strong" size={15}>
            {book.title}
            <Line tone="dim" size={15}>
              {" "}
              by {book.author}
            </Line>
          </Line>
          <Line>Every member gets a seat and is told. Readers go at their own pace.</Line>
          <View className="flex-row flex-wrap" style={{ gap: 10 }}>
            <Button
              label={start.pending ? "Starting..." : "Read this book"}
              disabled={start.pending}
              onPress={() => void begin(book.id)}
            />
            <Button label="Pick another" quiet onPress={() => setBook(null)} />
          </View>
          <Problem error={start.error} />
        </View>
      ) : (
        <BookSearch label="Book" help="The club reads it together next." onPick={setBook} />
      )}
    </SheetScaffold>
  );
}

export function ClubLeading({ page, viewerId }: { page: ClubLeaderPage; viewerId: string | null }) {
  const { club, leading } = page;
  const router = useRouter();
  const isLeader = page.seat.role === "owner";
  const close = useDeleteBookClub();
  const [sheet, setSheet] = useState<"book" | "edit" | null>(null);

  async function closeClub() {
    if (await close.run({ clubId: club.id })) router.replace("/(tabs)/reads");
  }

  return (
    <View style={{ gap: 16, marginTop: 16 }}>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button label="Pick our next book" onPress={() => setSheet("book")} />
        <Button label="Edit the club" quiet onPress={() => setSheet("edit")} />
        {isLeader ? (
          <Button
            label="Close the club"
            quiet
            disabled={close.pending}
            onPress={() =>
              confirmAct({
                title: "Close this club?",
                body: [
                  "The club and its talk are gone for everyone.",
                  "What it read stays, each read on its own. This cannot be undone.",
                ],
                action: "Close the club",
                cancelLabel: "Keep it",
                destructive: true,
                perform: () => void closeClub(),
              })
            }
          />
        ) : null}
      </View>
      <Problem error={close.error} />

      {leading.drafts.length > 0 ? (
        <View>
          <SectionLabel style={{ marginBottom: 10 }}>Drafts</SectionLabel>
          {leading.drafts.map((read) =>
            // Only the person who started a draft leads it; to the club's other leaders it does not open yet.
            read.leader?.id === viewerId ? (
              <ListCard
                key={read.id}
                row={{
                  ...readRow(read, false),
                  href: startedReadPath({ id: read.id, publishedAt: null }),
                }}
              />
            ) : (
              <Line key={read.id} tone="dim">
                {read.title}, being set up by {personName(read.leader)}
              </Line>
            ),
          )}
        </View>
      ) : null}

      {leading.joinCode ? (
        <JoinLink readId={club.id} code={leading.joinCode} isLeader={isLeader} />
      ) : null}

      <NextBookSheet clubId={club.id} visible={sheet === "book"} onClose={() => setSheet(null)} />
      <ClubSheet
        visible={sheet === "edit"}
        club={club}
        aboutOnly={!isLeader}
        onClose={() => setSheet(null)}
        onSaved={() => setSheet(null)}
      />
    </View>
  );
}
