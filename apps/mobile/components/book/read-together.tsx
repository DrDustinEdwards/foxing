import { useReadTogether, useStartTogether } from "@foxing/client/book-clubs";
import { togetherWords } from "@foxing/client/talk-words";
import { useRouter } from "expo-router";
import { View } from "react-native";
import { Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";

/**
 * On a book's page: the others who started the book this week, and one button to read it with them. It shows only once two others
 * have started it, or a read of the week is already open.
 */
export function ReadTogether({ bookId }: { bookId: string }) {
  const week = useReadTogether(bookId).data;
  const start = useStartTogether();
  const router = useRouter();
  if (!week || (week.started < 2 && !week.read)) return null;
  const { read } = week;
  const open = (id: string) => router.push(`/reads/${id}`);
  return (
    <View className={`${CARD} mx-4 mt-3 p-4`} style={{ gap: 10 }}>
      {read && week.mine ? (
        <Line size={14}>
          You are reading this with others in{" "}
          <Line size={14} tone="link" onPress={() => open(read.id)}>
            {read.title}
          </Line>
          .
        </Line>
      ) : (
        <>
          <Line size={14}>{togetherWords(week)}</Line>
          <Button
            quiet
            label="Read together"
            disabled={start.pending}
            onPress={() =>
              void start
                .run({ bookId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
                .then((made) => made && open(made.id))
            }
          />
          <Problem error={start.error} />
        </>
      )}
    </View>
  );
}
