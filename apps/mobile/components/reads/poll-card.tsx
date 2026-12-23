// One poll: its choices to vote on, and once it is closed how it came out and, for a book club's leaders, what the winner starts.
import { useClosePoll, useVotePoll } from "@foxing/client";
import { useStartClubRead } from "@foxing/client/book-clubs";
import { pollBallot, pollLine, pollOutcome, pressed } from "@foxing/client/talk-words";
import type { PollOption, ReadPoll } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Line, Problem, whenText, confirmAct } from "@/components/ui/form-parts";
import { bookPath } from "@/lib/book-path";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { startedReadPath } from "@/lib/club-words";
import { CARD } from "@/components/ui/card";

/** A choice as a bar that fills with its share of the votes, once there is something to show. */
function PollOptionRow({
  option,
  poll,
  place,
  on,
  shows,
  disabled,
  onPress,
}: {
  option: PollOption;
  poll: ReadPoll;
  /** Its place on a ranked ballot. */
  place: number | null;
  on: boolean;
  shows: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const votes = poll.tallies[option.id] ?? 0;
  const share = poll.voteCount > 0 ? Math.round((votes / poll.voteCount) * 100) : 0;
  return (
    <View className="flex-row items-center" style={{ gap: 8, marginBottom: 6 }}>
      <Pressable
        accessibilityRole={pollBallot(poll) ? "checkbox" : "radio"}
        accessibilityLabel={[
          place === null ? null : `Number ${place}`,
          option.label,
          shows ? `${votes} ${votes === 1 ? "vote" : "votes"}, ${share} percent` : null,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityState={{ checked: on, disabled }}
        disabled={disabled}
        onPress={onPress}
        className="flex-1 rounded-lg border px-3 py-2"
        style={{
          borderColor: on ? colors.brandUi : colors.borderSubtle,
          backgroundColor: on ? colors.brandSubtle : colors.bgBase,
        }}
      >
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Line tone="strong" size={14} style={{ flex: 1 }}>
            {place === null ? "" : `${place}. `}
            {option.label}
          </Line>
          {shows ? (
            <Line tone="dim" size={12}>
              {share}% · {votes}
            </Line>
          ) : null}
        </View>
        {shows ? (
          <View
            className="mt-2 rounded-full overflow-hidden"
            style={{ height: 4, backgroundColor: colors.bgSunken }}
          >
            <View style={{ height: 4, width: `${share}%`, backgroundColor: colors.brandUi }} />
          </View>
        ) : null}
      </Pressable>
      {option.book ? (
        <Button
          quiet
          label="Look"
          accessibilityLabel={`Look at ${option.label}`}
          onPress={() => router.push(bookPath({ id: option.bookId!, slug: option.book!.slug }))}
        />
      ) : null}
    </View>
  );
}

/** The read the winning book started, or for the club's leaders the way to start it or plan the winning date. */
function Winner({
  poll,
  winners,
  clubId,
  onPlan,
}: {
  poll: ReadPoll;
  winners: PollOption[];
  clubId?: string;
  onPlan: (at: number) => void;
}) {
  const router = useRouter();
  const start = useStartClubRead();
  const { started } = poll;
  if (started)
    return (
      <Button
        quiet
        label={`The club is reading it: ${started.title}`}
        onPress={() => router.push(`/reads/${started.id}`)}
      />
    );
  if (!clubId) return null;
  async function begin(bookId: string) {
    const made = await start.run({ clubId: clubId!, bookId, fromPollId: poll.id });
    if (made) router.push(startedReadPath(made.read));
  }
  return (
    <View style={{ gap: 8 }}>
      {winners.map((o) =>
        o.bookId ? (
          <Button
            key={o.id}
            label={`Start reading ${o.label}`}
            disabled={start.pending}
            onPress={() => void begin(o.bookId!)}
          />
        ) : o.startsAt ? (
          <Button
            key={o.id}
            quiet
            label={`Plan a meeting for ${o.label}`}
            onPress={() => onPlan(o.startsAt!)}
          />
        ) : null,
      )}
      <Problem error={start.error} />
    </View>
  );
}

export function PollCard({
  readId,
  poll,
  mayClose,
  clubId,
  onPlan,
}: {
  readId: string;
  poll: ReadPoll;
  mayClose: boolean;
  /** Set for a book club's leaders, who start what won. */
  clubId?: string;
  onPlan: (at: number) => void;
}) {
  const vote = useVotePoll();
  const close = useClosePoll();
  const ballot = poll.isClosed ? null : pollBallot(poll);
  const cast = poll.myVote ?? [];
  const [picked, setPicked] = useState(cast);
  const outcome = pollOutcome(poll);
  const mine = ballot ? picked : cast;
  const pending = vote.pending || close.pending;
  const send = (ranks: string[]) => vote.fire({ readId, pollId: poll.id, ranks });

  return (
    <View className={`${CARD} p-3 mb-2`} style={{ gap: 8 }}>
      <View>
        <Line tone="strong" size={15}>
          {poll.title}
        </Line>
        {poll.description ? <Line>{poll.description}</Line> : null}
        <Line tone="dim" size={12}>
          {pollLine(poll)}
          {poll.isClosed
            ? " · closed"
            : poll.closesAt
              ? ` · closes ${whenText(poll.closesAt)}`
              : ""}
        </Line>
      </View>
      {ballot ? <Line>{ballot.help}</Line> : null}
      <View>
        {poll.options.map((o) => {
          const place = mine.indexOf(o.id);
          return (
            <PollOptionRow
              key={o.id}
              option={o}
              poll={poll}
              place={ballot?.ranked && place >= 0 ? place + 1 : null}
              on={place >= 0}
              shows={poll.isClosed || cast.length > 0}
              disabled={
                pending || poll.isClosed || (!!ballot && place < 0 && picked.length >= ballot.most)
              }
              onPress={() =>
                ballot ? setPicked(pressed(picked, o.id, ballot.most)) : send([o.id])
              }
            />
          );
        })}
      </View>
      {ballot ? (
        <Button
          label={cast.length > 0 ? "Change my vote" : "Cast my vote"}
          disabled={pending || picked.length === 0}
          onPress={() => send(picked)}
        />
      ) : null}
      {outcome ? (
        <View>
          <Line tone="strong">{outcome.words}</Line>
          {outcome.rounds.map((words) => (
            <Line key={words} tone="dim">
              {words}
            </Line>
          ))}
        </View>
      ) : null}
      {outcome ? (
        <Winner poll={poll} winners={outcome.winners} clubId={clubId} onPlan={onPlan} />
      ) : null}
      {mayClose && !poll.isClosed ? (
        <Button
          quiet
          label="Close poll"
          disabled={pending}
          onPress={() =>
            confirmAct({
              title: "Close this poll?",
              body: ["Nobody can vote after that, and it cannot be opened again."],
              action: "Close it",
              cancelLabel: "Keep it open",
              destructive: true,
              perform: () => close.fire({ readId, pollId: poll.id }),
            })
          }
        />
      ) : null}
      <Problem error={vote.error ?? close.error} />
    </View>
  );
}
