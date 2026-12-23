// Who is in a read or a book club, as everyone in it sees them; what it may notify the reader about; and the way out.
import { useLeaveRead, useReadPeople, useUpdateSeat } from "@foxing/client";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import { BELL, LEAVE_WORDS, progressWords } from "@foxing/client/talk-words";
import type { GroupBell, ReadPeoplePage, ReadPerson } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Check, Choice, Line, Problem, ShowMore } from "@/components/reads/lead-ui";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";

const LABEL = { marginTop: 24, marginBottom: 10 };

/** One person: the name opens their profile. */
function Member({ person }: { person: ReadPerson }) {
  const router = useRouter();
  const { profile } = person;
  const more = [SEAT_ROLE[person.role], progressWords(person)].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="link"
      disabled={!profile}
      onPress={() => router.push(`/u/${profile!.username}` as never)}
      className="flex-row items-center"
      style={{ gap: 10, paddingVertical: 6 }}
    >
      <Avatar profile={profile} size={32} />
      <View style={{ flex: 1 }}>
        <Line tone="strong" size={15}>
          {personName(profile)}
        </Line>
        {more ? <Line tone="dim">{more}</Line> : null}
      </View>
    </Pressable>
  );
}

/** `first` is the page that came with the club's own. */
export function Members({
  readId,
  title,
  first,
}: {
  readId: string;
  title: string;
  first?: ReadPeoplePage;
}) {
  const list = useReadPeople(readId);
  const people = list.data?.pages.flatMap((p) => p.people) ?? first?.people ?? [];
  return (
    <View>
      <SectionLabel style={LABEL}>{title}</SectionLabel>
      {people.length === 0 ? (
        <Line tone="dim">
          {list.isError ? "The list did not load. Pull down to try again." : "Loading..."}
        </Line>
      ) : null}
      {people.map((p) => (
        <Member key={p.userId} person={p} />
      ))}
      <ShowMore list={list} />
    </View>
  );
}

/** The bell: news of the reader's own seat and money always comes. */
export function Bell({ readId, notify }: { readId: string; notify: GroupBell }) {
  const seat = useUpdateSeat();
  // The choice shows at once; one that was refused goes back.
  const [chosen, setChosen] = useState<GroupBell | null>(null);
  return (
    <View style={{ marginTop: 24, gap: 6 }}>
      <Choice
        label="Notify me about"
        value={chosen ?? notify}
        options={BELL}
        onChange={(next) => {
          setChosen(next);
          void seat.run({ readId, notify: next }).finally(() => setChosen(null));
        }}
      />
      <Problem error={seat.error} />
    </View>
  );
}

/** Asked once more before going, with what happens to what they wrote. The leader hands over or closes instead. */
export function Leave({ readId, label, note }: { readId: string; label: string; note?: string }) {
  const router = useRouter();
  const leave = useLeaveRead();
  const [asking, setAsking] = useState(false);
  const [takeDown, setTakeDown] = useState(false);
  if (!asking)
    return (
      <View style={{ marginTop: 24 }}>
        <Button label={label} quiet onPress={() => setAsking(true)} />
      </View>
    );
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <Check label={LEAVE_WORDS.ask} on={takeDown} onChange={setTakeDown} />
      <Line tone="dim">{takeDown ? LEAVE_WORDS.takeDown : LEAVE_WORDS.keep}</Line>
      {note ? <Line tone="dim">{note}</Line> : null}
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button
          label={leave.pending ? "Leaving..." : label}
          disabled={leave.pending}
          onPress={() =>
            void leave
              .run({ readId, keepWriting: !takeDown })
              .then((left) => left && router.replace("/(tabs)/reads"))
          }
        />
        <Button label="Stay" quiet onPress={() => setAsking(false)} />
      </View>
      <Problem error={leave.error} />
    </View>
  );
}
