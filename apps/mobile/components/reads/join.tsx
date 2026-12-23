// Joining a read or a book club, straight in or by way of its leader; the leader's welcome once in; and where to get the book.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useJoinByCode, useJoinRead, useMe } from "@foxing/client";
import { useJoinAnswers, useWelcome } from "@foxing/client/book-clubs";
import type { BuyLink, MySeat, ReadPrice } from "@foxing/types";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { Check, Heading, Line, Problem, TextField } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { useSeatLink } from "@/lib/store";
import { useConfirmAdultHere } from "@/lib/store-age";
import { webUrlOrNull } from "@/lib/web-url";

/** `code` is the one that opened a link-only read or club, and joins it. */
export function Join({
  id,
  what,
  url,
  price,
  adultsOnly,
  canJoin,
  full,
  memberApproval,
  seat,
  code,
}: {
  id: string;
  what: "read" | "club";
  /** Its page on the website, where a place with a price is sold. */
  url: string;
  price: ReadPrice | null;
  adultsOnly: boolean;
  canJoin: boolean;
  /** Every place is taken: joining puts the person on the waiting list. */
  full: boolean;
  memberApproval: boolean;
  seat: MySeat | null;
  code?: string;
}) {
  const join = useJoinRead();
  const byCode = useJoinByCode();
  const seatLink = useSeatLink();
  const adult = !!useMe().data?.profile?.adultConfirmedAt;
  const confirmAdult = useConfirmAdultHere();
  const asks = useJoinAnswers(id, code);
  const status = seat?.status;

  if (status === "requested")
    return <Line size={14}>You asked to join. The leader has not answered yet.</Line>;
  if (status === "waitlisted")
    return <Line size={14}>You are on the waiting list. You are told when a place is yours.</Line>;
  if (status === "banned") return <Line size={14}>You cannot join this {what}.</Line>;
  const invited = status === "invited";
  if (!canJoin && !full && !invited && status !== "pending_payment")
    return (
      <Line size={14}>
        This {what} is not taking new {what === "club" ? "members" : "readers"}.
      </Line>
    );
  if (price && price.kind !== "group") {
    // Where the store allows it, its own page on the website; anywhere else, nothing about buying at all.
    return seatLink ? (
      <Button label={`See this ${what} on foxing.app`} onPress={() => void Linking.openURL(url)} />
    ) : (
      <Line size={14}>This {what} cannot be joined in the app.</Line>
    );
  }
  // One for adults is joined only after the one-time confirm; the server refuses it where the app store says under 18.
  if (adultsOnly && !adult)
    return (
      <View style={{ gap: 8 }}>
        <Line size={14}>This {what} is for adults. Joining it needs you to be 18 or over.</Line>
        <Button
          label="I am 18 or over"
          disabled={confirmAdult.pending}
          onPress={() => void confirmAdult.fire()}
        />
        <Problem error={confirmAdult.error} />
      </View>
    );
  return (
    <View style={{ gap: 12 }}>
      {asks.rules ? (
        <View style={{ gap: 6 }}>
          <Heading>Rules</Heading>
          <Line size={14}>{asks.rules}</Line>
          <Check label="I agree to these rules" on={asks.agree} onChange={asks.setAgree} />
        </View>
      ) : null}
      {asks.questions.map((question, i) => (
        <TextField
          key={question}
          label={question}
          tall={70}
          maxLength={1000}
          value={asks.answers[i]}
          onChangeText={(text) => asks.answer(i, text)}
        />
      ))}
      {asks.questions.length > 0 ? (
        <Line tone="dim">Only the leaders see your answers.</Line>
      ) : null}
      <Button
        label={
          invited
            ? "Accept the invitation"
            : full
              ? "Join the waiting list"
              : memberApproval
                ? "Ask to join"
                : `Join this ${what}`
        }
        disabled={join.pending || byCode.pending || !asks.ready}
        onPress={() =>
          code ? byCode.fire({ code, ...asks.input }) : join.fire({ readId: id, ...asks.input })
        }
      />
      <Problem error={asks.error ?? join.error ?? byCode.error} />
    </View>
  );
}

/** The leader's welcome, at the top of the page until it is closed. */
export function Welcome({ id, joinedAt }: { id: string; joinedAt: number | null }) {
  const welcome = useWelcome(id, joinedAt);
  const key = `foxing:welcome:${id}`;
  // Shown only once the phone says it has not been closed before.
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    void AsyncStorage.getItem(key)
      .then((seen) => setClosed(seen !== null))
      .catch(() => {});
  }, [key]);
  if (!welcome || closed) return null;
  return (
    <View
      className="p-3 rounded-2xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
      style={{ gap: 8, marginTop: 12 }}
    >
      <Heading>Welcome</Heading>
      <Line size={14}>{welcome}</Line>
      <Button
        label="Got it"
        quiet
        onPress={() => {
          setClosed(true);
          void AsyncStorage.setItem(key, "1").catch(() => {});
        }}
      />
    </View>
  );
}

/** "Get the book: Bookshop · Amazon". */
export function BuyLinks({
  label,
  links,
}: {
  label: string;
  links: Pick<BuyLink, "url" | "label">[];
}) {
  const colors = useColors();
  if (links.length === 0) return null;
  return (
    <Line style={{ marginTop: 12 }}>
      {label}:{" "}
      {links.map((b, i) => (
        <Text key={b.url}>
          {i > 0 ? " · " : ""}
          <Text
            accessibilityRole="link"
            style={{ color: colors.brandText }}
            onPress={() => {
              const url = webUrlOrNull(b.url);
              if (url) void Linking.openURL(url);
            }}
          >
            {b.label}
          </Text>
        </Text>
      ))}
    </Line>
  );
}
