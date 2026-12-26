// For a book on the reader's shelf that Foxing holds no text for: how far they are, and the form that says it by hand. The form is the
// website's (@foxing/client/progress-form), drawn for the phone.
import { FORMATS, placeWords, useProgressForm } from "@foxing/client/progress-form";
import type * as W from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { Button } from "@/components/ui/button";
import { Line, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { SegmentTabs } from "@/components/ui/segment-tabs";

type Props = {
  bookId: string;
  mine: W.MyBookState;
  /** The book's own page count, where Foxing knows one. */
  pageCount: number | null;
};

function ProgressSheet({ bookId, mine, pageCount, onClose }: Props & { onClose: () => void }) {
  const form = useProgressForm(bookId, mine, pageCount);
  const { fields, words } = form;
  // A time has a colon in it, so only the page boxes get the number pad.
  const keys = fields.format === "audiobook" ? "numbers-and-punctuation" : "number-pad";
  return (
    <FormSheet
      title="Update progress"
      action="Save"
      busy={form.pending}
      error={form.error}
      onClose={onClose}
      onSave={() => void form.save().then((saved) => saved && onClose())}
    >
      <SegmentTabs<W.BookFormat | "none">
        onCard
        tabs={FORMATS.map(({ value, label }) => ({ key: value, label }))}
        active={fields.format ?? "none"}
        onChange={(key) => key !== "none" && form.setFormat(key)}
      />
      <TextField
        short
        label={words.at}
        keyboardType={keys}
        value={fields.at}
        onChangeText={(at) => form.set({ at })}
      />
      <TextField
        short
        label={words.total}
        help={words.help}
        keyboardType={keys}
        value={fields.total}
        onChangeText={(total) => form.set({ total })}
      />
    </FormSheet>
  );
}

export function HandProgress(props: Props) {
  const [open, setOpen] = useState(false);
  const place = placeWords(props.mine, props.pageCount);
  return (
    <View style={{ marginTop: 8, gap: 8 }}>
      {place ? <Line>{place}</Line> : null}
      <Button quiet wide label="Update progress" onPress={() => setOpen(true)} />
      {/* Mounted only while open, so each opening starts from the shelf. */}
      {open ? <ProgressSheet {...props} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}
