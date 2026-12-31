// What a member can pay for beyond their own place: a seat for someone else, with the link to send them, and a donation. Only where
// this app's store takes payments.
import { useGifts } from "@foxing/client";
import type { ReadPrice } from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { dayText, Line } from "@/components/ui/form-parts";
import { Pay } from "@/components/reads/pay";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { Title } from "@/components/ui/title";
import { appCents, appMoney, PAID_TIME, storeSells, useStoreCountry } from "@/lib/store";
import { ErrorState } from "@/components/ui/error-state";
import { shareText } from "@/lib/share-file";
import { webPage } from "@/lib/web-url";

/** The amounts offered, each one of the store's price steps. */
const AMOUNTS = [499, 999, 1999, 4999, 9999];

/** A payment that buys nothing, to a club or a writer: one of the amounts, and the button. Only where `storeSells`. */
export function GiveAmount({ readId, to }: { readId: string; to: string }) {
  const country = useStoreCountry();
  const [amount, setAmount] = useState(AMOUNTS[0]);
  return (
    <>
      <View className="flex-row flex-wrap" style={{ gap: 6 }}>
        {AMOUNTS.map((step) => (
          <Pill
            key={step}
            label={appMoney(step, country)}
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
        label={(paid) => `Give ${paid} to ${to}`}
        thanks="Paid. Thank you."
      />
    </>
  );
}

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
  // Asked for with or without a price now: a gift bought while there was one still has its link.
  const bought = useGifts(readId);
  const gifts = bought.data ?? [];
  const cents = memberApproval ? null : appCents(price);
  if (!storeSells && gifts.length === 0 && !bought.error) return null;
  return (
    <View style={{ gap: 10, marginTop: 24 }}>
      <Title size={24}>Give</Title>
      {cents !== null && price ? (
        <Pay
          path={`/reads/${readId}/gift`}
          cents={cents}
          time={PAID_TIME[price.kind]}
          label={(paid) => `Give someone a place (${paid})`}
        />
      ) : null}
      {bought.error && !bought.data ? <ErrorState query={bought} /> : null}
      {gifts.map(({ order, code }) =>
        code ? (
          <Button
            key={order.id}
            quiet
            label={`Send the link to your gift of ${dayText(order.createdAt)}`}
            onPress={() => shareText(webPage(`gifts/${code}`))}
          />
        ) : (
          <Line key={order.id} tone="dim">
            Your gift of {dayText(order.createdAt)} was claimed.
          </Line>
        ),
      )}
      {storeSells ? <GiveAmount readId={readId} to="the club" /> : null}
    </View>
  );
}
