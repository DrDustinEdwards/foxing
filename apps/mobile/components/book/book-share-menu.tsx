import { useRouter } from "expo-router";
import { ImageSquare, Link as LinkIcon, Megaphone } from "phosphor-react-native";
import type * as W from "@foxing/types";
import { BottomSheetMenu } from "@/components/book/bottom-sheet-menu";
import { shareText } from "@/lib/share-file";
import { webPage } from "@/lib/web-url";

export function BookShareMenu({
  book,
  progressPct,
  visible,
  onClose,
}: {
  book: W.BookPage["book"];
  progressPct: number;
  visible: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const card = (type: "quote" | "reading") =>
    router.push({
      pathname: "/quote-card",
      params: {
        type,
        bookId: book.id,
        bookSlug: book.slug,
        bookTitle: book.title,
        author: book.author,
        coverUrl: book.coverUrl ?? "",
        ...(progressPct > 0 ? { progress: String(progressPct / 100) } : {}),
      },
    });
  return (
    <BottomSheetMenu
      visible={visible}
      title="Share"
      onClose={onClose}
      items={[
        {
          id: "quote",
          label: "Create quote card",
          Icon: ImageSquare,
          onPress: () => card("quote"),
        },
        {
          id: "reading",
          label: "I'm reading this",
          Icon: Megaphone,
          onPress: () => card("reading"),
        },
        {
          id: "link",
          label: "Share link",
          Icon: LinkIcon,
          onPress: () => shareText(webPage(`books/${book.slug}`)),
        },
      ]}
    />
  );
}
