// A writer's finished ebook that this reader bought: reading it, taking the file, and giving it back.
import { useOrders } from "@foxing/client";
import { boughtBooks, useGiveBack } from "@foxing/client/writers";
import type { BookRef } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { confirmAct, Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { SectionLabel } from "@/components/ui/section-label";
import { shareFromApi } from "@/lib/share-file";

export function BookLinks({ book }: { book: BookRef }) {
  const router = useRouter();
  const [taking, setTaking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function take() {
    setTaking(true);
    setFailed(false);
    try {
      await shareFromApi(
        `/releases/${book.id}/epub`,
        "application/epub+zip",
        book.title,
        `${book.title.replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 60)}.epub`,
      );
    } catch {
      setFailed(true);
    } finally {
      setTaking(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button
          label="Read it"
          accessibilityLabel={`Read ${book.title}`}
          onPress={() => router.push(`/reader/${book.id}`)}
        />
        <Button
          quiet
          label={taking ? "Getting the file…" : "Save the EPUB"}
          accessibilityLabel={`Save the EPUB of ${book.title}`}
          disabled={taking}
          onPress={() => void take()}
        />
      </View>
      <Problem error={failed ? "The file could not be saved. Try again." : null} />
    </View>
  );
}

function Bought(held: ReturnType<typeof boughtBooks>[number]) {
  const { ask, run, pending, error } = useGiveBack(held);
  return (
    <View style={{ gap: 8 }}>
      <Line tone="strong" size={15}>
        {held.book.title}
      </Line>
      <BookLinks book={held.book} />
      {ask ? (
        <Button
          quiet
          label={ask.label}
          disabled={pending}
          onPress={() =>
            confirmAct({
              title: ask.title,
              body: [ask.body],
              action: ask.action,
              cancelLabel: "Keep it",
              destructive: true,
              perform: () => void run(),
            })
          }
        />
      ) : null}
      <Problem error={error} />
    </View>
  );
}

/** In the library, whatever shelf is open. */
export function BoughtBooks() {
  const orders = useOrders();
  // A lookup that failed is said, or a bought book would look gone.
  if (orders.isError && !orders.data) return <ErrorState query={orders} />;
  const held = boughtBooks(orders.data ?? []);
  if (held.length === 0) return null;
  return (
    <View style={{ gap: 16, marginTop: 24 }}>
      <SectionLabel>Books you bought</SectionLabel>
      {held.map((b) => (
        <Bought key={b.order.id} {...b} />
      ))}
    </View>
  );
}
