// The fields of a read, shared by "Start a read" and the leader's Details.
import { MONEY_OPEN } from "@foxing/client/not-open";
import type { ReadInfo } from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { BookSearch } from "@/components/reads/book-search";
import { Check, Choice, FieldLabel, Line, TextField } from "@/components/ui/form-parts";
import { ListingForm } from "@/components/reads/listing-form";

import {
  JOINING_HELP,
  type ReadFields as Fields,
  momentFrom,
  momentText,
  REFUND_FEE,
} from "@foxing/client/read-form";
import { Button } from "@/components/ui/button";
import { MomentField } from "@/components/ui/moment-field";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Edit = (change: Partial<Fields>) => void;

export function AboutField({ about, onChange }: { about: string; onChange: (a: string) => void }) {
  return (
    <TextField
      label="About"
      help="Who it is for and how you will lead it."
      tall={110}
      maxLength={5000}
      value={about}
      onChangeText={onChange}
    />
  );
}

function BookField({
  fields,
  edit,
  hasChapters,
}: {
  fields: Fields;
  edit: Edit;
  hasChapters?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <>
      <BookSearch
        label={fields.book ? "Change the book" : "Book"}
        help={
          hasChapters
            ? "Changing the book clears the schedule and every intro."
            : "You can choose it later."
        }
        onPick={(book) => edit({ book })}
      />
      <Button
        quiet
        label="The book is not on Foxing"
        expanded={adding}
        onPress={() => setAdding(!adding)}
      />
      {adding ? (
        <ListingForm
          onMade={(book) => {
            edit({ book });
            setAdding(false);
          }}
        />
      ) : null}
    </>
  );
}

/** `read` is the read being edited. `bookFixed` is a published read, whose book stays. */
export function ReadFields({
  fields,
  onChange,
  read,
  bookFixed,
  hasChapters,
}: {
  fields: Fields;
  onChange: (fields: Fields) => void;
  read?: ReadInfo;
  bookFixed?: boolean;
  hasChapters?: boolean;
}) {
  const edit: Edit = (change) => onChange({ ...fields, ...change });
  const { book } = fields;

  return (
    <View style={{ gap: 16 }}>
      <TextField
        label="Title"
        maxLength={120}
        value={fields.title}
        onChangeText={(title) => edit({ title })}
      />
      <AboutField about={fields.about} onChange={(about) => edit({ about })} />

      <View style={{ gap: 6 }}>
        {book ? (
          <Line tone="strong" size={15}>
            {book.title}
            <Line tone="dim" size={15}>
              {" "}
              by {book.author}
            </Line>
          </Line>
        ) : null}
        {bookFixed ? null : <BookField fields={fields} edit={edit} hasChapters={hasChapters} />}
      </View>

      <View className="flex-row justify-between flex-wrap">
        <MomentField
          label="First chapter opens on"
          mode="date"
          optional
          value={momentFrom(fields.startsOn && `${fields.startsOn} 00:00`)}
          onChange={(at) => edit({ startsOn: momentText(at).slice(0, 10) })}
        />
        <MomentField
          label="At"
          mode="time"
          value={momentFrom(`2000-01-01 ${fields.openTime}`)}
          onChange={(at) => edit({ openTime: momentText(at).slice(11) })}
        />
      </View>
      {read ? (
        <Line tone="dim" size={12}>
          Times are in {read.timezone.replaceAll("_", " ")}. Each reader sees them in their own.
        </Line>
      ) : null}

      <Choice
        label="Chapters open"
        value={fields.selfPaced ? "self" : "paced"}
        onChange={(pacing) => edit({ selfPaced: pacing === "self" })}
        options={[
          { value: "paced", label: "A few at a time, on the days you choose" },
          { value: "self", label: "All at once: readers go at their own pace" },
        ]}
      />
      {fields.selfPaced ? null : (
        <View style={{ gap: 8 }}>
          <FieldLabel marginTop={0}>On these days</FieldLabel>
          <View className="flex-row flex-wrap" style={{ columnGap: 18 }}>
            {WEEKDAYS.map((day, i) => (
              <Check
                key={day}
                label={day}
                on={fields.weekdays.includes(i + 1)}
                onChange={(on) =>
                  edit({
                    weekdays: on
                      ? [...fields.weekdays, i + 1]
                      : fields.weekdays.filter((d) => d !== i + 1),
                  })
                }
              />
            ))}
          </View>
          <TextField
            short
            label="Chapters each time"
            keyboardType="number-pad"
            maxLength={2}
            value={fields.chaptersPerOpening}
            onChangeText={(chaptersPerOpening) => edit({ chaptersPerOpening })}
          />
        </View>
      )}

      {/* Every member of a club has a seat in what it reads: who may find, join and fill it is the club's to say. */}
      {read?.club ? null : (
        <>
          <WhoFindsIt value={fields.visibility} onChange={(visibility) => edit({ visibility })} />
          <Check
            label="Approve each reader before they join"
            on={fields.memberApproval}
            onChange={(memberApproval) => edit({ memberApproval })}
          />
          <Check
            label="For adults: readers confirm they are 18 or older"
            on={fields.adultsOnly}
            onChange={(adultsOnly) => edit({ adultsOnly })}
          />
          <TextField
            short
            label="Seat limit"
            help="Leave empty for no limit."
            keyboardType="number-pad"
            maxLength={4}
            value={fields.seatLimit}
            onChangeText={(seatLimit) => edit({ seatLimit })}
          />
        </>
      )}

      {/* Offered once paid reads are open; a read that already has a price keeps its fields. */}
      {MONEY_OPEN || fields.priceKind !== "free" ? (
        <>
          <Choice
            label="Price"
            value={fields.priceKind}
            onChange={(priceKind) => edit({ priceKind })}
            options={[
              { value: "free", label: "Free" },
              { value: "once", label: "One payment" },
              { value: "monthly", label: "Monthly" },
            ]}
          />
          {fields.priceKind === "free" ? null : (
            <TextField
              short
              label="US dollars"
              help={REFUND_FEE}
              keyboardType="decimal-pad"
              maxLength={8}
              value={fields.priceDollars}
              onChangeText={(priceDollars) => edit({ priceDollars })}
            />
          )}
        </>
      ) : null}
      {/* A book club's read is joined through the club, which has its own rules, questions and welcome. */}
      {read?.club ? null : <JoiningFields fields={fields} help={JOINING_HELP} onChange={edit} />}
    </View>
  );
}

export const WhoFindsIt = (props: {
  value: Fields["visibility"];
  onChange: (value: Fields["visibility"]) => void;
}) => (
  <Choice
    label="Who can find it"
    options={[
      { value: "public", label: "Listed: anyone can find it" },
      { value: "private", label: "Link only: people you send the link to" },
    ]}
    {...props}
  />
);

type Joining = Pick<Fields, "rules" | "joinQuestions" | "welcome">;

/** What joining asks and says, for a read and for a book club. */
export function JoiningFields({
  fields,
  help,
  onChange,
}: {
  fields: Joining;
  help: Joining;
  onChange: (change: Partial<Joining>) => void;
}) {
  return (
    <>
      <TextField
        label="Rules"
        help={help.rules}
        tall={90}
        maxLength={5000}
        value={fields.rules}
        onChangeText={(rules) => onChange({ rules })}
      />
      <TextField
        label="Questions for people who join"
        help={help.joinQuestions}
        tall={90}
        // Five questions of 200 characters, each on its line.
        maxLength={1004}
        value={fields.joinQuestions}
        onChangeText={(joinQuestions) => onChange({ joinQuestions })}
      />
      <TextField
        label="Welcome"
        help={help.welcome}
        tall={90}
        maxLength={5000}
        value={fields.welcome}
        onChangeText={(welcome) => onChange({ welcome })}
      />
    </>
  );
}
