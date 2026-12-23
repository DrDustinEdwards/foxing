// A writer's finished ebook that this reader bought: reading it, taking the file, and giving it back.
import { useOrders, useRefundOrder } from "@foxing/client";
import { money } from "@foxing/client/read-words";
import { boughtBooks } from "@foxing/client/writers";
import type { BookRef, Order } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { confirmAct, Line, Problem } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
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
          onPress={() => router.push(`/reader/${book.id}` as never)}
        />
        <Button
          quiet
          label={taking ? "Getting the file..." : "Save the EPUB"}
          accessibilityLabel={`Save the EPUB of ${book.title}`}
          disabled={taking}
          onPress={() => void take()}
        />
      </View>
      <Problem error={failed ? "The file could not be saved. Try again." : null} />
    </View>
  );
}

function Bought({ order, book }: { order: Order; book: BookRef }) {
  const refund = useRefundOrder();
  const back = money(order.refundableCents, order.price.currency);
  return (
    <View style={{ gap: 8 }}>
      <Line tone="strong" size={15}>
        {book.title}
      </Line>
      <BookLinks book={book} />
      {order.refundableCents > 0 ? (
        <Button
          quiet
          label={`Give it back for ${back}`}
          disabled={refund.pending}
          onPress={() =>
            confirmAct({
              title: `Give back ${book.title}?`,
              body: [`You get ${back} back, and the book no longer opens on Foxing.`],
              action: "Give it back",
              cancelLabel: "Keep it",
              destructive: true,
              perform: () => void refund.run(order.id),
            })
          }
        />
      ) : null}
      <Problem error={refund.error} />
    </View>
  );
}

/** In the library, whatever shelf is open. */
export function BoughtBooks() {
  const held = boughtBooks(useOrders().data ?? []);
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
