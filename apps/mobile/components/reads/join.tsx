import * as Sentry from "@sentry/react-native";
// Joining a read or a book club, straight in or by way of its leader; the leader's welcome once in; and where to get the book.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useJoinByCode, useJoinRead } from "@foxing/client";
import { useAnswers, useJoinAsks, useWelcome } from "@foxing/client/book-clubs";
import { priceWords } from "@foxing/client/read-words";
import { refundTerms } from "@foxing/core/billing/config";
import type { BuyLink, MySeat, ReadPrice } from "@foxing/types";
import { useEffect, useState } from "react";
import { Linking, Text, View } from "react-native";
import { Check, Heading, Line, Problem, TextField } from "@/components/ui/form-parts";
import { AdultStep, Pay } from "@/components/reads/pay";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { appCents, PAID_TIME, usePriceLine, useSeatLink, isPaid } from "@/lib/store";
import { webUrlOrNull } from "@/lib/web-url";
import { CARD } from "@/components/ui/card";
import { useAdult } from "@/lib/store-age";
import { readerKey } from "@/lib/api";

/** `code` is the one that opened a link-only read or club, and joins it. */
export function Join({
  id,
  what,
  url,
  price,
  selfPaced,
  adultsOnly,
  canJoin,
  full,
  memberApproval,
  seat,
  code,
}: {
  id: string;
  what: "read" | "club" | "writer";
  /** Its page on the website, where a place can also be paid for by card. */
  url: string;
  price: ReadPrice | null;
  /** A read whose chapters are all open from the start. */
  selfPaced?: boolean;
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
  const linePrice = usePriceLine();
  const adult = useAdult();
  const asks = useAnswers(useJoinAsks(id, code));
  const status = seat?.status;
  const page = what === "writer" ? "writer's page" : what;

  if (status === "requested")
    return <Line size={14}>You asked to join. The leader has not answered yet.</Line>;
  if (status === "waitlisted")
    return <Line size={14}>You are on the waiting list. You are told when a place is yours.</Line>;
  if (status === "banned") return <Line size={14}>You cannot join this {page}.</Line>;
  const invited = status === "invited";
  if (!canJoin && !full && !invited && status !== "pending_payment")
    return (
      <Line size={14}>
        This {what} is not taking new {what === "read" ? "readers" : "members"}.
      </Line>
    );
  const line = linePrice(price);
  if (line === null) return <Line size={14}>This {page} cannot be joined in the app.</Line>;
  const paid = isPaid(price) ? price : null;
  const cents = appCents(price);
  const unpaid = status === "pending_payment";
  // Joining asks nobody and a place is free, so the payment follows at once; any other way in, it follows the leader's answer.
  const payNow = unpaid || (!!paid && !memberApproval && !full && !invited);
  if ((adultsOnly || paid) && adult === null) return null;
  if ((adultsOnly || paid) && !adult)
    return <AdultStep words={adultsOnly ? `This ${page} is for adults. Joining it` : "Paying"} />;
  const take = () =>
    code ? byCode.run({ code, ...asks.input }) : join.run({ readId: id, ...asks.input });
  const byCard = seatLink ? (
    <Button
      label={`Pay on foxing.app (${priceWords(price)})`}
      quiet={cents !== null}
      onPress={() => void Linking.openURL(url)}
    />
  ) : null;
  return (
    <View style={{ gap: 12 }}>
      {asks.rules && !unpaid ? (
        <View style={{ gap: 6 }}>
          <Heading>Rules</Heading>
          <Line size={14}>{asks.rules}</Line>
          <Check label="I agree to these rules" on={asks.agree} onChange={asks.setAgree} />
        </View>
      ) : null}
      {(unpaid ? [] : asks.questions).map((question, i) => (
        <TextField
          key={i}
          label={question}
          tall={70}
          maxLength={1000}
          value={asks.answers[i]}
          onChangeText={(text) => asks.answer(i, text)}
        />
      ))}
      {asks.questions.length > 0 && !unpaid ? (
        <Line tone="dim">Only the leaders see your answers.</Line>
      ) : null}
      {payNow && cents !== null ? (
        <Pay
          path={`/reads/${id}/checkout`}
          input={{ code }}
          cents={cents}
          time={PAID_TIME[paid!.kind]}
          label={(amount) =>
            unpaid
              ? `Pay for your ${{ read: "seat", club: "place", writer: "membership" }[what]} (${amount})`
              : `${what === "writer" ? "Become a member" : "Join"} (${amount})`
          }
          otherWay={byCard}
          disabled={!unpaid && !asks.ready}
          before={
            unpaid ? undefined : async () => (await take())?.seat.status === "pending_payment"
          }
        />
      ) : null}
      {payNow && cents === null ? byCard : null}
      {payNow ? null : (
        <Button
          label={
            invited
              ? "Accept the invitation"
              : full
                ? "Join the waiting list"
                : memberApproval
                  ? "Ask to join"
                  : `Join this ${page}`
          }
          disabled={join.pending || byCode.pending || !asks.ready}
          onPress={() => void take()}
        />
      )}
      {paid && !payNow ? <Line tone="dim">You pay {line} once you are in.</Line> : null}
      {paid ? (
        <Line tone="dim">
          {refundTerms({ kind: "seat", priceKind: paid.kind, of: what, selfPaced })}
          {cents === null ? "" : " What you pay for in the app is refunded by its store."}
        </Line>
      ) : null}
      <Problem error={asks.error ?? join.error ?? byCode.error} />
    </View>
  );
}

/** The leader's welcome, at the top of the page until it is closed. */
export function Welcome({ id, joinedAt }: { id: string; joinedAt: number | null }) {
  const welcome = useWelcome(id, joinedAt);
  // Shown only once the phone says it has not been closed before.
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    void AsyncStorage.getItem(readerKey(`welcome.${id}`))
      .then((seen) => setClosed(seen !== null))
      .catch(Sentry.captureException);
  }, [id]);
  if (!welcome || closed) return null;
  return (
    <View className={`${CARD} p-3`} style={{ gap: 8, marginTop: 12 }}>
      <Heading>Welcome</Heading>
      <Line size={14}>{welcome}</Line>
      <Button
        label="Got it"
        quiet
        onPress={() => {
          setClosed(true);
          void AsyncStorage.setItem(readerKey(`welcome.${id}`), "1").catch(Sentry.captureException);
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
