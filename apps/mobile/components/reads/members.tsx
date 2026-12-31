// Who is in a read or a book club, as everyone in it sees them; what it may notify the reader about; and the way out.
import { useLeaveRead, useUpdateSeat } from "@foxing/client";
import { useMembers } from "@foxing/client/book-clubs";
import { SEAT_ROLE } from "@foxing/client/lead";
import { personName } from "@foxing/client/read-words";
import { BELL, LEAVE_WORDS, progressWords } from "@foxing/client/talk-words";
import type { GroupBell, Order, ReadPeoplePage, ReadPerson, ReadPrice } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Check, Choice, Line, Problem, ShowMore } from "@/components/ui/form-parts";
import { SeatPayment } from "@/components/reads/pay";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SectionTitle, Title } from "@/components/ui/title";
import { ErrorState } from "@/components/ui/error-state";

/** One person: the name opens their profile. */
function Member({ person }: { person: ReadPerson }) {
  const router = useRouter();
  const { profile } = person;
  const more = [SEAT_ROLE[person.role], progressWords(person)].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="link"
      disabled={!profile}
      onPress={() => router.push(`/u/${profile!.username}`)}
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
  const { list, people } = useMembers(readId, first);
  return (
    <View>
      <SectionTitle>{title}</SectionTitle>
      {people.length > 0 ? null : list.isError ? (
        <ErrorState query={list} />
      ) : (
        <Line tone="dim">{list.isPending ? "Loading…" : "Nobody yet."}</Line>
      )}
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
    <View style={{ marginTop: 24, gap: 10 }}>
      <Title size={24}>Notifications</Title>
      <Choice
        label="Notify me about"
        value={chosen ?? notify}
        options={BELL}
        onChange={(next) => {
          // One change at a time: two on the way could land in either order.
          if (seat.pending) return;
          setChosen(next);
          void seat.run({ readId, notify: next }).finally(() => setChosen(null));
        }}
      />
      <Problem error={seat.error} />
    </View>
  );
}

/** Asked once more before going, with what happens to what they wrote. The leader hands over or closes instead. */
export function Leave({
  readId,
  label,
  note,
  order,
  price,
  onLeft,
}: {
  readId: string;
  label: string;
  note?: string;
  /** What the member pays for the seat. Leaving ends it and returns nothing, so the gentler ways out come first. */
  order: Order | null;
  price: ReadPrice | null;
  /** Instead of the list of reads, for a page that is still there to a person who left. */
  onLeft?: () => void;
}) {
  const router = useRouter();
  const paid = order?.status === "paid" || order?.status === "past_due" ? order : null;
  const left = onLeft ?? (() => router.replace("/(tabs)/reads"));
  const leave = useLeaveRead();
  const [asking, setAsking] = useState(false);
  const [takeDown, setTakeDown] = useState(false);
  if (!asking)
    return (
      <View style={{ marginTop: 24, gap: 16 }}>
        {paid ? <SeatPayment order={paid} price={price} onLeft={left} /> : null}
        <Button label={label} quiet onPress={() => setAsking(true)} />
      </View>
    );
  return (
    <View style={{ marginTop: 24, gap: 10 }}>
      <Check label={LEAVE_WORDS.ask} on={takeDown} onChange={setTakeDown} />
      <Line tone="dim">{takeDown ? LEAVE_WORDS.takeDown : LEAVE_WORDS.keep}</Line>
      {note ? <Line tone="dim">{note}</Line> : null}
      {paid ? (
        <Line tone="dim">Leaving ends what you paid for now, and nothing is given back.</Line>
      ) : null}
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        <Button
          label={leave.pending ? "Leaving…" : label}
          disabled={leave.pending}
          onPress={() =>
            void leave.run({ readId, keepWriting: !takeDown }).then((done) => done && left())
          }
        />
        <Button label="Stay" quiet onPress={() => setAsking(false)} />
      </View>
      <Problem error={leave.error} />
    </View>
  );
}
