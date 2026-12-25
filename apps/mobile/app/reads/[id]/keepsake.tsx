import { keys } from "@foxing/client";
import { useReadKeepsake } from "@foxing/client/book-clubs";
import { personName } from "@foxing/client/read-words";
import { closedChapters } from "@foxing/client/talk-words";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";
import { Heading, Line } from "@/components/ui/form-parts";
import { ReadFrame } from "@/components/reads/read-frame";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";

/** A read's own copy of its book: everyone's shared notes, chapter by chapter, as far as this reader has read. */
export default function KeepsakeScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const quote = {
    fontFamily: Fonts.book,
    backgroundColor: colors.fill,
    borderRadius: Radius,
    padding: 10,
  };
  return (
    <ReadFrame
      query={useReadKeepsake(id ?? "")}
      notFound="We couldn't find that read."
      title={(page) => `Our copy of ${page.book.title}`}
      refresh={[keys.reads]}
    >
      {(page) => (
        <View style={{ gap: 24 }}>
          {page.people.length > 0 ? <Line>Notes by {page.people.join(", ")}</Line> : null}
          {page.chapters.length === 0 ? (
            <Line size={14}>Nobody has shared a note in the chapters you have finished.</Line>
          ) : null}
          {page.chapters.map((chapter) => (
            <View key={chapter.chapterId} style={{ gap: 14 }}>
              <Heading>{chapter.title}</Heading>
              {chapter.notes.map((note) => (
                <View key={note.id} style={{ gap: 4, marginLeft: note.parentId ? 20 : 0 }}>
                  {note.quote ? (
                    <Line size={15} style={quote}>
                      {note.quote}
                    </Line>
                  ) : null}
                  {note.body ? (
                    <Line size={15} tone="strong">
                      {note.body}
                    </Line>
                  ) : null}
                  <Line tone="dim">{personName(note.author)}</Line>
                </View>
              ))}
            </View>
          ))}
          {page.closed > 0 ? <Line tone="dim">{closedChapters(page.closed)}</Line> : null}
        </View>
      )}
    </ReadFrame>
  );
}
