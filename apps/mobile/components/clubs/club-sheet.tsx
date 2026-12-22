import { useCreateBookClub, useUpdateBookClub } from "@foxing/client/book-clubs";
import type { BookClubCard, UpdateBookClubInput } from "@foxing/types";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Check, Choice, Line, Problem, TextField } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";

const fieldsOf = (club?: BookClubCard) => ({
  name: club?.name ?? "",
  about: club?.about ?? "",
  visibility: club?.visibility ?? ("public" as const),
  memberApproval: club?.memberApproval ?? false,
});

/**
 * "Start a book club", or with `club` the club's own name and about as its leaders change them. A co-leader changes the about text
 * alone (`aboutOnly`).
 */
export function ClubSheet({
  visible,
  club,
  aboutOnly,
  onClose,
  onSaved,
}: {
  visible: boolean;
  club?: BookClubCard;
  aboutOnly?: boolean;
  onClose: () => void;
  onSaved: (club: BookClubCard) => void;
}) {
  const create = useCreateBookClub();
  const update = useUpdateBookClub();
  const write = club ? update : create;
  const reset = write.reset;
  const [fields, setFields] = useState(() => fieldsOf(club));
  const edit = (change: Partial<typeof fields>) => setFields({ ...fields, ...change });
  const title = club ? "Edit the club" : "Start a book club";

  // Resets when the sheet opens, and not when the club is reread while the leader is typing.
  const [open, setOpen] = useState(visible);
  if (open !== visible) {
    setOpen(visible);
    if (visible) setFields(fieldsOf(club));
  }
  useEffect(() => {
    if (visible) reset();
  }, [visible, reset]);

  async function save() {
    const name = fields.name.trim();
    const about = fields.about.trim();
    if (!club) {
      const made = await create.run({ ...fields, name, about: about || undefined });
      if (made) onSaved(made.club);
      return;
    }
    // Only what changed is sent: a co-leader may change the about text and nothing else.
    const changed: UpdateBookClubInput = {
      ...(name !== club.name && { name }),
      ...((about || null) !== club.about && { about: about || null }),
      ...(fields.visibility !== club.visibility && { visibility: fields.visibility }),
      ...(fields.memberApproval !== club.memberApproval && {
        memberApproval: fields.memberApproval,
      }),
    };
    if (Object.keys(changed).length === 0) return onSaved(club);
    const saved = await update.run({ clubId: club.id, ...changed });
    if (saved) onSaved(saved.club);
  }

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 16 }}
      header={<SheetCloseBar onClose={onClose}>{title}</SheetCloseBar>}
      footer={
        <View style={{ gap: 8 }}>
          <Problem error={write.error} />
          <Button
            label={write.pending ? "Saving..." : club ? "Save" : "Start the club"}
            disabled={write.pending || !fields.name.trim()}
            onPress={() => void save()}
          />
        </View>
      }
    >
      {club ? null : (
        <Line size={14}>
          A group that reads one book after another. You pick each book, and every member gets a
          seat in it.
        </Line>
      )}
      {aboutOnly ? null : (
        <TextField
          label="Name"
          maxLength={120}
          value={fields.name}
          onChangeText={(name) => edit({ name })}
        />
      )}
      <TextField
        label="About"
        help="Who it is for and what you read."
        tall={110}
        maxLength={5000}
        value={fields.about}
        onChangeText={(about) => edit({ about })}
      />
      {aboutOnly ? null : (
        <>
          <Choice
            label="Who can find it"
            value={fields.visibility}
            onChange={(visibility) => edit({ visibility })}
            options={[
              { value: "public", label: "Public: anyone can find it" },
              { value: "private", label: "Private: people you send the link to" },
            ]}
          />
          <Check
            label="Ask to join: you approve each member"
            on={fields.memberApproval}
            onChange={(memberApproval) => edit({ memberApproval })}
          />
        </>
      )}
    </SheetScaffold>
  );
}
