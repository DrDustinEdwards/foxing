// The fields of a read, shared by "Start a read" and the leader's Details.
import type { ReadInfo } from "@foxing/types";
import { useState } from "react";
import { Text, View } from "react-native";
import { BookSearch } from "@/components/reads/book-search";
import { Check, Choice, Line, TextField } from "@/components/reads/lead-ui";
import { ListingForm } from "@/components/reads/listing-form";
import { FieldLabel } from "@/components/ui/form-field";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { JOINING_HELP, type ReadFields as Fields } from "@foxing/client/read-form";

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
  const colors = useColors();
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
      <Text
        accessibilityRole="button"
        accessibilityState={{ expanded: adding }}
        onPress={() => setAdding(!adding)}
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 14,
          color: colors.brandText,
          paddingVertical: 6,
        }}
      >
        The book is not on Foxing
      </Text>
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

      <View className="flex-row justify-between">
        <TextField
          short
          label="First chapter opens on"
          help="YYYY-MM-DD, or empty."
          placeholder="2027-01-15"
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          value={fields.startsOn}
          onChangeText={(startsOn) => edit({ startsOn })}
        />
        <TextField
          short
          label="At"
          help="HH:MM, 24-hour clock."
          placeholder="06:00"
          keyboardType="numbers-and-punctuation"
          maxLength={5}
          value={fields.openTime}
          onChangeText={(openTime) => edit({ openTime })}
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
            label="For adults: readers confirm they are 18 or over"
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
          keyboardType="decimal-pad"
          maxLength={8}
          value={fields.priceDollars}
          onChangeText={(priceDollars) => edit({ priceDollars })}
        />
      )}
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
