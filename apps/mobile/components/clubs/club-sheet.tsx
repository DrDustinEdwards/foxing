import { useCreateBookClub, useUpdateBookClub } from "@foxing/client/book-clubs";
import {
  CLUB_DUES,
  CLUB_HELP,
  clubChanges,
  clubDraft,
  type ClubDraft,
  type ClubLeading,
  MEMBERS_MAY,
  newClubFrom,
} from "@foxing/client/club-form";
import { pressed } from "@foxing/client/talk-words";
import { type BookClubCard, type CreateBookClubInput, GENRES } from "@foxing/types";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Check, Choice, Line, Problem, TextField } from "@/components/reads/lead-ui";
import { JoiningFields } from "@/components/reads/read-fields";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/form-field";
import { Pill } from "@/components/ui/pill";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";

/**
 * "Start a book club", or with `club` the club's own name and about as its leaders change them. A co-leader changes the about text
 * alone (`aboutOnly`).
 */
export function ClubSheet({
  visible,
  club,
  leading,
  aboutOnly,
  onClose,
  onSaved,
}: {
  visible: boolean;
  club?: BookClubCard;
  /** What only its leaders see of it: the rules, the questions, the welcome. */
  leading?: ClubLeading;
  aboutOnly?: boolean;
  onClose: () => void;
  onSaved: (club: BookClubCard) => void;
}) {
  const create = useCreateBookClub();
  const update = useUpdateBookClub();
  const write = club ? update : create;
  const reset = write.reset;
  // The club as the form found it, and as it is typed.
  const [was, setWas] = useState(() => clubDraft(club, leading));
  const [fields, setFields] = useState(was);
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (change: Partial<ClubDraft>) => setFields({ ...fields, ...change });
  const title = club ? "Edit the club" : "Start a book club";

  // Resets when the sheet opens, and not when the club is reread while the leader is typing.
  const [open, setOpen] = useState(visible);
  if (open !== visible) {
    setOpen(visible);
    if (visible) {
      const now = clubDraft(club, leading);
      setWas(now);
      setFields(now);
      setProblem(null);
    }
  }
  useEffect(() => {
    if (visible) reset();
  }, [visible, reset]);

  async function save() {
    const input = club ? clubChanges(fields, was) : newClubFrom(fields);
    setProblem(typeof input === "string" ? input : null);
    if (typeof input === "string") return;
    if (!club) {
      const made = await create.run(input as CreateBookClubInput);
      if (made) onSaved(made.club);
      return;
    }
    if (Object.keys(input).length === 0) return onSaved(club);
    const saved = await update.run({ clubId: club.id, ...input });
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
          <Problem error={problem ?? write.error} />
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
        help={CLUB_HELP.about}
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
              { value: "public", label: "Listed: anyone can find it" },
              { value: "private", label: "Link only: people you send the link to" },
            ]}
          />
          <View style={{ gap: 6 }}>
            <FieldLabel marginTop={0}>What you read</FieldLabel>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {GENRES.map((g) => (
                <Pill
                  key={g.slug}
                  label={g.label}
                  active={fields.genres.includes(g.slug)}
                  onPress={() => edit({ genres: pressed(fields.genres, g.slug, 3) })}
                />
              ))}
            </View>
            <Line tone="dim" size={12}>
              {CLUB_HELP.genres}
            </Line>
          </View>
          <Choice
            label="Dues"
            value={fields.priceKind}
            onChange={(priceKind) => edit({ priceKind })}
            options={CLUB_DUES}
          />
          {fields.priceKind === "free" ? null : (
            <TextField
              label="Amount in US dollars"
              help="Dues need your payouts set up first."
              keyboardType="decimal-pad"
              maxLength={8}
              value={fields.priceDollars}
              onChangeText={(priceDollars) => edit({ priceDollars })}
            />
          )}
          <Check
            label="Approve each person before they join"
            on={fields.memberApproval}
            onChange={(memberApproval) => edit({ memberApproval })}
          />
          <Check
            label="For adults: joining asks people to say they are 18 or over"
            on={fields.adultsOnly}
            onChange={(adultsOnly) => edit({ adultsOnly })}
          />
          <TextField
            label="Books to finish this year"
            help={CLUB_HELP.goalBooks}
            keyboardType="number-pad"
            maxLength={3}
            value={fields.goalBooks}
            onChangeText={(goalBooks) => edit({ goalBooks })}
          />
          <JoiningFields fields={fields} help={CLUB_HELP} onChange={edit} />
          <View>
            <FieldLabel marginTop={0}>Every member may</FieldLabel>
            {MEMBERS_MAY.map(({ can, label }) => (
              <Check
                key={can}
                label={label}
                on={fields.memberCan.includes(can)}
                onChange={() => edit({ memberCan: pressed(fields.memberCan, can, 3) })}
              />
            ))}
          </View>
        </>
      )}
    </SheetScaffold>
  );
}
