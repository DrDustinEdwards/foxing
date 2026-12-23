// What a member can pay for beyond their own place: a seat for someone else, with the link to send them, and a donation. Only where
// this app's store takes payments.
import { useGifts } from "@foxing/client";
import { money } from "@foxing/client/read-words";
import type { ReadPrice } from "@foxing/types";
import { useState } from "react";
import { Share, View } from "react-native";
import { Line } from "@/components/reads/lead-ui";
import { Pay } from "@/components/reads/pay";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { SectionLabel } from "@/components/ui/section-label";
import { appCents, PAID_TIME, storeSells } from "@/lib/store";

/** The amounts offered, each one of the store's price steps. */
const AMOUNTS = [499, 999, 1999, 4999, 9999];

export function GiveSection({
  readId,
  price,
  memberApproval,
}: {
  readId: string;
  price: ReadPrice | null;
  /** The leader approves each member, so a seat is not given but asked for. */
  memberApproval: boolean;
}) {
  const [amount, setAmount] = useState(AMOUNTS[0]);
  const gifts = useGifts(readId, !!price && price.kind !== "group").data ?? [];
  const cents = memberApproval ? null : appCents(price);
  if (!storeSells && gifts.length === 0) return null;
  return (
    <View style={{ gap: 10, marginTop: 24 }}>
      <SectionLabel>Give</SectionLabel>
      {cents !== null && price ? (
        <Pay
          path={`/reads/${readId}/gift`}
          cents={cents}
          time={PAID_TIME[price.kind]}
          label={(paid) => `Give someone a place (${paid})`}
        />
      ) : null}
      {gifts.map(({ order, code }) =>
        code ? (
          <Button
            key={order.id}
            quiet
            label="Send your gift's link"
            onPress={() => void Share.share({ message: `https://foxing.app/gifts/${code}` })}
          />
        ) : (
          <Line key={order.id} tone="dim">
            Your gift was claimed.
          </Line>
        ),
      )}
      {storeSells ? (
        <>
          <View className="flex-row flex-wrap" style={{ gap: 6 }}>
            {AMOUNTS.map((step) => (
              <Pill
                key={step}
                label={money(step, "usd")}
                active={step === amount}
                onPress={() => setAmount(step)}
              />
            ))}
          </View>
          <Pay
            key={amount}
            path={`/reads/${readId}/give`}
            input={{ amountCents: amount }}
            cents={amount}
            label={(paid) => `Give ${paid} to the club`}
            thanks="Paid. Thank you."
          />
        </>
      ) : null}
    </View>
  );
}
