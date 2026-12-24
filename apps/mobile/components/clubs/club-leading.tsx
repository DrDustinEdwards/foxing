// What a book club's leaders do that its members do not: pick the next book, share the link in, change its name, close it.
import { useDeleteBookClub, useStartClubRead, useUpdateBookClub } from "@foxing/client/book-clubs";
import { CLUB_LINKS } from "@foxing/client/club-form";
import type { PickedBook } from "@foxing/client/read-form";
import type { BookClubMemberPage } from "@foxing/types";
import { useRouter } from "expo-router";
import { personName } from "@foxing/client/read-words";
import { useState } from "react";
import { View } from "react-native";
import { ClubSheet } from "@/components/clubs/club-sheet";
import { BookSearch } from "@/components/reads/book-search";
import { JoinLink } from "@/components/reads/lead-details";
import { Line, Problem, TextField, confirmAct } from "@/components/ui/form-parts";
import { ListCard } from "@/components/reads/list-card";
import { Button } from "@/components/ui/button";
import { FormSheet } from "@/components/ui/form-sheet";
import { Title } from "@/components/ui/title";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { shareFromApi } from "@/lib/share-file";
import { readRow, startedReadPath } from "@/lib/club-words";
import { failedRequestMessage } from "@foxing/client";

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
    router.push(startedReadPath(made.read));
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
              label={start.pending ? "Starting…" : "Read this book"}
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

/** The club's own shop and site, shown to its members once Foxing has checked who runs the club. */
function LinksSheet({
  page: { club, leading },
  onClose,
}: {
  page: ClubLeaderPage;
  onClose: () => void;
}) {
  const update = useUpdateBookClub();
  const [shopUrl, setShopUrl] = useState(leading.shopUrl ?? "");
  const [websiteUrl, setWebsiteUrl] = useState(leading.websiteUrl ?? "");
  const box = {
    maxLength: 300,
    keyboardType: "url",
    autoCapitalize: "none",
    placeholder: "https://",
  } as const;
  return (
    <FormSheet
      title="Your shop and site"
      action="Save the links"
      busy={update.pending}
      error={update.error}
      onClose={onClose}
      onSave={() =>
        void update
          .run({
            clubId: club.id,
            shopUrl: shopUrl.trim() || null,
            websiteUrl: websiteUrl.trim() || null,
          })
          .then((saved) => saved && onClose())
      }
    >
      <Line>{club.isVerified ? CLUB_LINKS.verified : CLUB_LINKS.unverified}</Line>
      <TextField label="Shop link" {...box} value={shopUrl} onChangeText={setShopUrl} />
      <TextField label="Website" {...box} value={websiteUrl} onChangeText={setWebsiteUrl} />
    </FormSheet>
  );
}

export function ClubLeading({ page, viewerId }: { page: ClubLeaderPage; viewerId: string | null }) {
  const { club, leading } = page;
  const router = useRouter();
  const isLeader = page.seat.role === "owner";
  const close = useDeleteBookClub();
  const [fileError, setFileError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"book" | "edit" | "links" | null>(null);

  function file(name: "members" | "books") {
    setFileError(null);
    shareFromApi(`/clubs/${club.id}/${name}.csv`, "text/csv", club.name).catch((e) =>
      setFileError(failedRequestMessage(e)),
    );
  }

  async function closeClub() {
    if (await close.run({ clubId: club.id })) router.replace("/(tabs)/reads");
  }

  return (
    <View style={{ gap: 16, marginTop: 16 }}>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button label="Pick our next book" onPress={() => setSheet("book")} />
        <Button label="Edit the club" quiet onPress={() => setSheet("edit")} />
        {isLeader ? <Button label="Shop and site" quiet onPress={() => setSheet("links")} /> : null}
        <Button label="Members file" quiet onPress={() => file("members")} />
        <Button label="Book list file" quiet onPress={() => file("books")} />
        {isLeader ? (
          <Button
            label="Close the club"
            quiet
            disabled={close.pending}
            onPress={() =>
              confirmAct({
                title: "Close this club?",
                body: [
                  "Nobody can find or open it once it is closed. What it read stays with the people who read it.",
                  "For 30 days you can bring it back from the Clubs tab, as it was. After that its members, discussions, polls, and meetings are gone for good.",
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
      <Problem error={close.error ?? fileError} />

      {leading.drafts.length > 0 ? (
        <View>
          <Title size={32} style={{ marginBottom: 10 }}>
            Drafts
          </Title>
          {leading.drafts.map((read) =>
            // Only the person who started a draft leads it; to the club's other leaders it does not open yet.
            read.leader?.id === viewerId ? (
              <ListCard
                key={read.id}
                row={{
                  ...readRow(read, null),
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

      <JoinLink readId={club.id} name={club.name} code={leading.joinCode} isLeader={isLeader} />

      <NextBookSheet clubId={club.id} visible={sheet === "book"} onClose={() => setSheet(null)} />
      {sheet === "edit" ? (
        <ClubSheet
          club={club}
          leading={leading}
          aboutOnly={!isLeader}
          onClose={() => setSheet(null)}
          onSaved={() => setSheet(null)}
        />
      ) : null}
      {sheet === "links" ? <LinksSheet page={page} onClose={() => setSheet(null)} /> : null}
    </View>
  );
}
