import { useFinishChapter, useRevealChapter } from "@foxing/client";
import { Text, View } from "react-native";
import { Problem } from "@/components/ui/form-parts";
import type { NotePlace } from "@/components/reads/note-list";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** In place of a chapter's notes and talk, until the reader has finished it or asks for them. */
export function HeldBack({ place }: { place: NotePlace }) {
  const colors = useColors();
  const finish = useFinishChapter();
  const reveal = useRevealChapter();
  const pending = finish.pending || reveal.pending;
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <Text style={{ fontFamily: Fonts.display, fontSize: 17, color: colors.textPrimary }}>
        The group's notes and talk open when you finish this chapter.
      </Text>
      <View className="flex-row flex-wrap" style={{ gap: 8 }}>
        <Button
          label="I have finished it"
          disabled={pending}
          onPress={() => finish.fire({ bookId: place.bookId, chapterId: place.chapterId })}
        />
        <Button
          label="Show me anyway"
          quiet
          disabled={pending}
          onPress={() => reveal.fire({ readId: place.readId, chapterId: place.chapterId })}
        />
      </View>
      <Problem error={finish.error ?? reveal.error} />
    </View>
  );
}
