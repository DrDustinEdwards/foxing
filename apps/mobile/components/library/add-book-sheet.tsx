import { failedRequestMessage, useBookStatuses, useSetBookStatus } from "@foxing/client";
import { MenuRow } from "@/components/book/bottom-sheet-menu";
import { useEffect, useRef, useState } from "react";
import { findCatalogBooks, titleFromBookUrl } from "@/lib/find-book";
import { useOwnBook } from "@/lib/use-own-book";
import { webPage } from "@/lib/web-url";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { Alert, Linking, View } from "react-native";
import { UPLOAD_HINT, UPLOAD_LABEL } from "@foxing/client/uploads";
import { Compass, LinkSimple, Question, UploadSimple } from "phosphor-react-native";
import { Button } from "@/components/ui/button";
import { Problem, TextField } from "@/components/ui/form-parts";

/** Three ways to add a book: browse for it, paste a link to it, or upload the reader's own file. Mount it only while it is open. */
export function AddBookSheet({
  onClose,
  onBrowse,
  onMatch,
  onSearch,
  onUploaded,
}: {
  onClose: () => void;
  onBrowse: () => void;
  onMatch: (slug: string) => void;
  /** The link's title fits several books, so the reader picks among them. */
  onSearch: (title: string) => void;
  /** The reader's own book was sent, and is on their Reading shelf. */
  onUploaded: () => void;
}) {
  const [byLink, setByLink] = useState(false);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shelves = useBookStatuses();
  const setStatus = useSetBookStatus();
  const ownBook = useOwnBook();
  // Closed while the lookup ran: its answer is no longer wanted.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const find = async () => {
    if (!url.trim() || busy) return;
    const title = titleFromBookUrl(url);
    if (!title) return setProblem("That link does not name a book.");
    setBusy(true);
    setProblem(null);
    try {
      // Only a book whose title matches the link's: the first search hit alone could be a different book.
      const [match, ...others] = await findCatalogBooks(title, null);
      if (!open.current) return;
      if (!match) return setProblem("This book isn't in the Foxing catalog yet.");
      if (others.length > 0) return onSearch(title);
      // Adding a book already on a shelf would move it, so the shelves are waited for.
      const shelved = shelves.data ?? (await shelves.refetch()).data;
      if (!shelved) return setProblem("Your shelves did not load. Try again.");
      if (!shelved[match.id]) setStatus.fire({ bookId: match.id, status: "want", book: match });
      onMatch(match.slug);
    } catch (e) {
      setProblem(failedRequestMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const upload = async () => {
    const sent = await ownBook.add();
    if (sent && open.current) onUploaded();
    // The sheet was closed meanwhile, so it cannot say this.
    if (sent === false && !open.current)
      Alert.alert("Your book was not added", "The file could not be sent. Try again.");
  };

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      variant="bottom"
      title={byLink ? "Add from a link" : "Add a book"}
    >
      {byLink ? (
        <View style={{ paddingHorizontal: 20, gap: 10 }}>
          <TextField
            label="Link to the book"
            placeholder="Paste a link from a shop or a book site"
            autoCapitalize="none"
            keyboardType="url"
            returnKeyType="search"
            autoFocus
            value={url}
            onChangeText={setUrl}
            onSubmitEditing={() => void find()}
          />
          <Problem error={problem} />
          <View className="flex-row justify-end" style={{ gap: 10 }}>
            <Button label="Back" quiet disabled={busy} onPress={() => setByLink(false)} />
            <Button
              label={busy ? "Looking…" : "Find"}
              disabled={busy || !url.trim()}
              onPress={() => void find()}
            />
          </View>
        </View>
      ) : (
        <>
          <MenuRow Icon={Compass} label="Browse the catalog" onPress={onBrowse} />
          <MenuRow Icon={LinkSimple} label="Add from a link" onPress={() => setByLink(true)} />
          <MenuRow
            Icon={UploadSimple}
            label={ownBook.pending ? "Uploading…" : UPLOAD_LABEL}
            hint={UPLOAD_HINT}
            disabled={ownBook.pending}
            onPress={() => void upload()}
          />
          <MenuRow
            Icon={Question}
            label="Where can I get books?"
            onPress={() => void Linking.openURL(webPage("own-books"))}
          />
          <View accessibilityLiveRegion="polite" style={{ paddingHorizontal: 20 }}>
            <Problem error={ownBook.error} />
          </View>
        </>
      )}
    </SheetScaffold>
  );
}
