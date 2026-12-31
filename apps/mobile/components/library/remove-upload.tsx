import { keys } from "@foxing/client";
import { UPLOAD_REMOVE, useDeleteUpload } from "@foxing/client/uploads";
import * as Sentry from "@sentry/react-native";
import { View } from "react-native";
import { Button } from "@/components/ui/button";
import { confirmAct, Problem } from "@/components/ui/form-parts";
import { queryClient, readerId } from "@/lib/api";
import { bookFileKey, removeBookFile } from "@/lib/book-file";
import { clearHistory } from "@/lib/position-history";

/** Deletes a book the reader uploaded, from Foxing and from this phone. */
export function RemoveUpload({ bookId, title }: { bookId: string; title: string }) {
  const remove = useDeleteUpload();

  async function perform() {
    const userId = readerId();
    if (!(await remove.run({ bookId })) || !userId) return;
    // The reader's kept copy of its pages, notes and places would outlive the book.
    queryClient.removeQueries({ queryKey: keys.readerPage(bookId) });
    queryClient.removeQueries({ queryKey: keys.annotations(bookId) });
    void clearHistory(bookId);
    await removeBookFile(bookFileKey(userId, bookId)).catch(
      (error: unknown) => void Sentry.captureException(error),
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <Button
        quiet
        label={UPLOAD_REMOVE.label}
        accessibilityLabel={`${UPLOAD_REMOVE.label}: ${title}`}
        disabled={remove.pending}
        onPress={() =>
          confirmAct({
            title: UPLOAD_REMOVE.title(title),
            body: [UPLOAD_REMOVE.body],
            action: "Remove",
            cancelLabel: "Keep it",
            destructive: true,
            perform: () => void perform(),
          })
        }
      />
      <Problem error={remove.error} />
    </View>
  );
}
