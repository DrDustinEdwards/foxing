// Paying in the app, by the store's own sheet: the button with the store's price, the once-only "18 or older", and what became of it.
import { useCancelOrder, useRefundOrder } from "@foxing/client";
import { money, priceWords } from "@foxing/client/read-words";
import { storeProduct } from "@foxing/core/billing/config";
import type { Order, ReadPrice } from "@foxing/types";
import { type ReactNode, useState } from "react";
import { View } from "react-native";
import { confirmAct, Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import {
  appCents,
  appMoney,
  PAID_TIME,
  STORE_NAME,
  STORE_NAME_FIRST,
  useStoreCountry,
  useStoreProducts,
} from "@/lib/store";
import { useConfirmAdultHere, useAdult } from "@/lib/store-age";
import { useStoreBuy, type Waiting } from "@/lib/store-buy";

/** Asked once: the server refuses it where the app store says the reader is under 18. `words` is what needs it. */
export function AdultStep({ words, onDone }: { words: string; onDone?: () => void }) {
  const confirm = useConfirmAdultHere();
  return (
    <View style={{ gap: 8 }}>
      <Line size={14}>{words} needs you to be 18 or older.</Line>
      <Button
        label="I am 18 or older"
        disabled={confirm.pending}
        onPress={() => void confirm.run().then((done) => done && onDone?.())}
      />
      <Problem error={confirm.error} />
    </View>
  );
}

const WAITING: Record<Waiting, string> = {
  sent: `${STORE_NAME_FIRST} has your payment. This changes as soon as it reaches Foxing.`,
  approval: `${STORE_NAME_FIRST} is waiting for this payment to be approved. You get what you asked for once it is.`,
  unsure: `The payment did not finish. If ${STORE_NAME} says it took your money, you get what you paid for in a few minutes, and there is no need to pay again.`,
  other: "Another payment of this amount is still on its way. Pay this one once it has arrived.",
};

export function Pay({
  path,
  input,
  cents,
  time = "",
  label,
  disabled,
  before,
  thanks,
  otherWay,
}: {
  /** What is paid for, as the website's checkout names it. */
  path: string;
  input?: Record<string, unknown>;
  /** The app's price: one of the store's steps. */
  cents: number;
  /** " for a month" after the amount. */
  time?: string;
  label: (amount: string) => string;
  disabled?: boolean;
  /** Runs first; false stops, with nothing paid. */
  before?: () => Promise<boolean>;
  /** Said once it is paid, where the page does not change by itself. */
  thanks?: string;
  /** Another way to pay for the same thing, offered only while no payment is on its way. */
  otherWay?: ReactNode;
}) {
  const adult = useAdult();
  const products = useStoreProducts([storeProduct(cents)], "NON_SUBSCRIPTION");
  const pay = useStoreBuy(path, storeProduct(cents));
  const country = useStoreCountry();
  const [starting, setStarting] = useState(false);
  const product = products.data?.[0];

  if (adult === null) return null;
  if (!adult) return <AdultStep words="Paying" />;

  async function start() {
    if (!product) return;
    setStarting(true);
    try {
      if (!before || (await before())) await pay.buy(product, input);
    } finally {
      setStarting(false);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      {pay.waiting ? <Line size={14}>{WAITING[pay.waiting]}</Line> : null}
      {pay.waiting === "approval" || pay.waiting === "unsure" ? (
        <Button
          quiet
          label={pay.waiting === "approval" ? "It was turned down" : "I was not charged"}
          onPress={() => void pay.forget()}
        />
      ) : null}
      {pay.waiting ? null : (
        <Button
          label={label((product?.priceString ?? appMoney(cents, country)) + time)}
          disabled={disabled || starting || pay.busy || !product}
          onPress={() => void start()}
        />
      )}
      {/* Not offered while the store order is being made: paying both ways would pay twice. */}
      {pay.waiting || starting || pay.busy ? null : otherWay}
      {pay.paid && thanks ? <Line size={14}>{thanks}</Line> : null}
      <Problem
        error={
          pay.problem ??
          (products.isError || products.data?.length === 0
            ? `${STORE_NAME_FIRST} did not answer with this price. Try again in a moment.`
            : null)
        }
      />
    </View>
  );
}

/**
 * What the reader pays for their own seat, and the ways out that keep or return money: a payment made again each month or year on
 * the website stops at the end of the time paid for, and while the refund rule allows one, the money comes back and the seat ends.
 * Time bought in the app ends by itself, so the next is bought here.
 */
export function SeatPayment({
  order,
  price,
  onLeft,
}: {
  order: Order;
  /** What a seat costs now. */
  price: ReadPrice | null;
  onLeft: () => void;
}) {
  const cancel = useCancelOrder();
  const refund = useRefundOrder();
  const again = order.price.kind === "monthly" || order.price.kind === "yearly";
  const until = order.periodEnd
    ? new Date(order.periodEnd).toLocaleDateString(undefined, { dateStyle: "medium" })
    : null;
  const cents = appCents(price);
  return (
    <View style={{ gap: 10 }}>
      {again && order.endsAtPeriodEnd ? (
        until ? (
          <Line>Your place is paid for until {until}.</Line>
        ) : null
      ) : (
        <Line>
          {`You ${again ? "pay" : "paid"} ${priceWords(order.price as ReadPrice)}.${again && until ? ` Paid until ${until}.` : ""}`}
        </Line>
      )}
      {again && order.provider !== "stripe" && cents !== null && price && price.kind !== "once" ? (
        <Pay
          path={`/reads/${order.readId}/checkout`}
          cents={cents}
          time={PAID_TIME[price.kind]}
          label={(amount) => `Keep your place after that (${amount})`}
          thanks="Paid."
        />
      ) : null}
      {again && !order.endsAtPeriodEnd ? (
        <Button
          quiet
          label="Stop paying when that time ends"
          disabled={cancel.pending}
          onPress={() => void cancel.run(order.id)}
        />
      ) : null}
      {order.refundableCents > 0 ? (
        <Button
          quiet
          label={`Get ${money(order.refundableCents, order.price.currency)} back and leave`}
          disabled={refund.pending}
          onPress={() =>
            confirmAct({
              title: "Get your money back and leave?",
              body: [
                `You get ${money(order.refundableCents, order.price.currency)} back, and your seat in this read ends.`,
              ],
              action: "Get it back and leave",
              cancelLabel: "Stay",
              destructive: true,
              perform: () => void refund.run(order.id).then((done) => done && onLeft()),
            })
          }
        />
      ) : null}
      <Problem error={cancel.error ?? refund.error} />
    </View>
  );
}
