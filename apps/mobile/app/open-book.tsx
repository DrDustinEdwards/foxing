import { UPLOAD_HINT } from "@foxing/client/uploads";
import { Redirect, useRouter } from "expo-router";
import { useState } from "react";
import { PickScreen } from "@/components/book/pick-screen";
import { Button } from "@/components/ui/button";
import { Line, Problem } from "@/components/ui/form-parts";
import { openedBook } from "@/lib/opened-book";
import { forgetOpened, useOwnBook } from "@/lib/use-own-book";

/** Where a book file opened from another app lands: it is sent only when the reader says so. */
export default function OpenBook() {
  const router = useRouter();
  const ownBook = useOwnBook();
  const [handed, setHanded] = useState(openedBook);
  const [added, setAdded] = useState(false);

  if (!handed) return <Redirect href="/library" />;

  const add = async () => {
    if (!(await ownBook.addOpened(handed))) return;
    forgetOpened(handed);
    // Another book can be handed over while this one is on the screen: it is offered next.
    const next = openedBook();
    if (!next) return router.replace("/library");
    setHanded(next);
    setAdded(true);
  };

  return (
    <PickScreen title="Add this book">
      <Line size={14}>
        {added
          ? "Added. Add the next book you opened, too?"
          : "Add the book you opened to your library?"}{" "}
        {UPLOAD_HINT}
      </Line>
      <Button
        label={ownBook.pending ? "Uploading…" : "Add to my library"}
        disabled={ownBook.pending}
        onPress={() => void add()}
      />
      <Problem error={ownBook.error} />
    </PickScreen>
  );
}
