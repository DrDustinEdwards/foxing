// A writer's page: who they are, following, the membership, and their books a chapter at a time.
import { webPage } from "@/lib/web-url";
import { keys } from "@foxing/client";
import { personName, priceWords } from "@foxing/client/read-words";
import { chapterDay, freeWords, useWriterPage } from "@foxing/client/writers";
import type { WriterBook, WriterChapter, WriterPage } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Linking, Pressable, Text, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { BookLinks } from "@/components/library/bought-books";
import { FollowButton } from "@/components/profile/follow-button";
import { dayText, Heading, Line } from "@/components/ui/form-parts";
import { ListCard } from "@/components/reads/list-card";
import { AdultStep } from "@/components/reads/pay";
import { ReadFrame } from "@/components/reads/read-frame";
import { ReportButton } from "@/components/safety/report-button";
import { Button } from "@/components/ui/button";
import { Membership, ShareEmail, Support } from "@/components/writers/membership";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { readRow } from "@/lib/club-words";
import { useJoinable, usePriceLine, useSeatLink } from "@/lib/store";

/** What a writer typed runs long: it is read, not skimmed. */
const TEXT = { lineHeight: 23 };

function Chapter({
  chapter,
  book,
  page,
}: {
  chapter: WriterChapter;
  book: WriterBook;
  page: WriterPage;
}) {
  const router = useRouter();
  const day = chapterDay(chapter, page);
  const when = !day
    ? null
    : day.at
      ? `${day.own ? "" : "Free "}${dayText(day.at)}`
      : day.own
        ? "No date yet"
        : "Members";
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={[chapter.title, when].filter(Boolean).join(", ")}
      accessibilityState={{ disabled: !chapter.isOpen }}
      disabled={!chapter.isOpen}
      onPress={() => router.push(`/reader/${book.book.id}?chapter=${chapter.chapterId}`)}
      className="flex-row items-center justify-between border-b border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 12, paddingVertical: 10 }}
    >
      <Line tone={chapter.isOpen ? "strong" : "dim"} size={15} style={{ flex: 1 }}>
        {chapter.title}
      </Line>
      {when ? <Line tone="dim">{when}</Line> : null}
    </Pressable>
  );
}

function Book({ book, page, url }: { book: WriterBook; page: WriterPage; url: string }) {
  const seatLink = useSeatLink();
  const { isOwner } = page.viewer;
  return (
    <View style={{ gap: 10 }}>
      <View className="flex-row" style={{ gap: 12 }}>
        <CoverBox uri={book.book.coverUrl} width={64} height={96} />
        <View style={{ flex: 1, gap: 6 }}>
          <Heading>{book.book.title}</Heading>
          <Line tone="dim">{freeWords(book, !!page.price)}</Line>
        </View>
      </View>
      {book.description ? (
        <Line size={15} style={TEXT}>
          {book.description}
        </Line>
      ) : null}
      {book.isBought ? (
        <BookLinks book={book.book} />
      ) : book.price && !isOwner && seatLink ? (
        <Button
          label={`Buy the ebook on foxing.app (${priceWords(book.price)})`}
          onPress={() => void Linking.openURL(url)}
        />
      ) : null}
      <View>
        {book.chapters.length === 0 ? <Line tone="dim">No chapters are set yet.</Line> : null}
        {book.chapters.map((c) => (
          <Chapter key={c.chapterId} chapter={c} book={book} page={page} />
        ))}
      </View>
    </View>
  );
}

function Page({ page }: { page: WriterPage }) {
  const router = useRouter();
  const colors = useColors();
  const linePrice = usePriceLine();
  const reads = useJoinable(page.reads);
  const { writer, viewer } = page;
  const name = personName(writer);
  const url = webPage(`writers/${writer.username}`);
  return (
    <View style={{ gap: 28 }}>
      <View style={{ gap: 12 }}>
        <Text
          accessibilityRole="header"
          style={{ fontFamily: Fonts.displayBold, fontSize: 24, color: colors.textPrimary }}
        >
          {name}
        </Text>
        <Line
          tone="link"
          style={{ paddingVertical: 4 }}
          onPress={() => router.push(`/u/${writer.username}`)}
        >
          @{writer.username}
        </Line>
        {page.about ? (
          <Line size={15} style={TEXT}>
            {page.about}
          </Line>
        ) : null}
        {viewer.isOwner ? (
          <>
            {page.isOpen ? null : <Line>Closed: only you and your members see this page.</Line>}
            <Button quiet label="Change your page" onPress={() => router.push("/writer-page")} />
          </>
        ) : (
          <View className="flex-row">
            <FollowButton
              userId={writer.id}
              name={personName(writer)}
              isFollowing={viewer.isFollowing}
            />
          </View>
        )}
        {viewer.isFollowing ? <ShareEmail page={page} /> : null}
      </View>

      {page.adultsOnly && !viewer.adult && !viewer.isOwner ? (
        <AdultStep words="This writer's page is for adults. Reading it" />
      ) : null}
      {page.books.length === 0 ? <Line tone="dim">No books here yet.</Line> : null}
      {page.books.map((b) => (
        <Book key={b.book.id} book={b} page={page} url={url} />
      ))}

      {viewer.isOwner ? null : (
        <>
          <Membership page={page} url={url} />
          <Support page={page} url={url} />
        </>
      )}

      {reads.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Heading>{`Read it with ${name}`}</Heading>
          {reads.map((read) => (
            <ListCard key={read.id} row={readRow(read, linePrice(read.price))} />
          ))}
        </View>
      ) : null}

      {page.recommends.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Heading>{`${name} recommends`}</Heading>
          {page.recommends.map((w) => (
            <Pressable
              key={w.id}
              accessibilityRole="link"
              onPress={() => router.push(`/writers/${w.username}`)}
              style={{ paddingVertical: 6, gap: 2 }}
            >
              <Line tone="strong" size={15}>
                {personName(w)}
              </Line>
              {w.about ? (
                <Line>{w.about.length > 140 ? `${w.about.slice(0, 140)}...` : w.about}</Line>
              ) : null}
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export default function WriterScreen() {
  const router = useRouter();
  const { username } = useLocalSearchParams<{ username: string }>();
  const page = useWriterPage(username ?? "");
  return (
    <ReadFrame
      query={page}
      notFound="We couldn't find that writer."
      title={() => "Writer"}
      refresh={[keys.writer(username ?? "")]}
      action={(p) => (
        <ReportButton
          person={p.writer}
          targetType="read"
          targetId={p.id}
          onBlocked={() => router.replace("/writers")}
        />
      )}
    >
      {(p) => <Page page={p} />}
    </ReadFrame>
  );
}
