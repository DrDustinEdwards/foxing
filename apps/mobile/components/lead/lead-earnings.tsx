// What a read with a price has earned, and each seat paid for. The leader's alone.
import { money, personName, useReadEarnings, useRefundOrder } from "@foxing/client";
import type { ReadEarnings } from "@foxing/types";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { Line, Problem, confirmAct, whenText, ShowMore } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";

type Sale = ReadEarnings["orders"][number];

const STATUS: Record<Sale["status"], string> = {
  pending: "not paid yet",
  paid: "paid",
  past_due: "payment failed",
  cancelled: "canceled", // codespell:ignore
  refunded: "refunded",
  disputed: "disputed",
  expired: "expired",
};

/** A row of the sum that ends in Yours. A row that is taken off and is nothing is left out. */
function Sum({
  label,
  amount,
  strong,
}: {
  label: string;
  amount: string | null;
  strong?: boolean;
}) {
  if (amount === null) return null;
  const tone = strong ? "strong" : undefined;
  return (
    <View
      className="flex-row justify-between"
      accessible
      accessibilityLabel={`${label}: ${amount}`}
    >
      <Line tone={tone} size={15}>
        {label}
      </Line>
      <Line tone={tone} size={15}>
        {amount}
      </Line>
    </View>
  );
}

export function LeadEarnings({ readId }: { readId: string }) {
  const colors = useColors();
  const router = useRouter();
  const list = useReadEarnings(readId);
  const refund = useRefundOrder();

  if (list.isPending) return <Line tone="dim">Loading...</Line>;
  if (list.isLoadingError)
    return <Problem error="The earnings did not load. Pull down to try again." />;
  const [total] = list.data.pages;
  const orders = list.data.pages.flatMap((p) => p.orders);
  const taken = (cents: number) => (cents ? `−${money(cents, total.currency)}` : null);

  const askRefund = (o: Sale) =>
    confirmAct({
      title: `Refund ${personName(o.buyer)}?`,
      body: [
        "The money goes back to their card, and your share of it is taken back from what you are owed.",
        o.price.kind === "monthly"
          ? "Their newest payment is returned and the monthly payment stops."
          : "Their seat in the read ends.",
      ],
      action: "Refund",
      cancelLabel: "Keep it",
      destructive: true,
      perform: () => {
        refund.reset();
        refund.fire(o.id);
      },
    });

  return (
    <View style={{ gap: 16 }}>
      <View style={{ gap: 6 }}>
        <Sum label="Seats paid for" amount={String(total.paidSeats)} />
        <Sum label="Readers paid" amount={money(total.grossCents, total.currency)} />
        <Sum label="Card fees" amount={taken(total.cardFeeCents)} />
        <Sum label="Foxing's fee" amount={taken(total.foxingFeeCents)} />
        <Sum label="Not settled yet" amount={taken(total.unsettledCents)} />
        <Sum label="Your share of refunds" amount={taken(total.takenBackCents)} />
        <Sum label="Yours" amount={money(total.netCents, total.currency)} strong />
      </View>
      <Line tone="dim" size={12}>
        {total.refundedCents
          ? `Readers were given back ${money(total.refundedCents, total.currency)}. `
          : ""}
        A payment settles a few minutes after it is made.{" "}
        <Text
          accessibilityRole="link"
          style={{ color: colors.brandText }}
          onPress={() => router.push("/payouts" as never)}
        >
          When and how you are paid
        </Text>
      </Line>
      {orders.length === 0 ? (
        <Line tone="dim" size={14}>
          No seat has been paid for yet.
        </Line>
      ) : (
        orders.map((o) => (
          <View
            key={o.id}
            className="border-b border-border-subtle-light dark:border-border-subtle-dark"
            style={{ gap: 6, paddingBottom: 10 }}
          >
            <Line tone="strong" size={15}>
              {personName(o.buyer)}
            </Line>
            <Line tone="dim">
              {money(o.price.cents * o.seatCount, o.price.currency)}
              {o.seatCount > 1 ? ` for ${o.seatCount} seats` : ""} · {STATUS[o.status]}
              {o.refundedCents ? ` · ${money(o.refundedCents, total.currency)} refunded` : ""}
              {" · "}
              {whenText(o.createdAt)}
            </Line>
            {o.refundableCents > 0 ? (
              <Button
                label="Refund"
                quiet
                disabled={refund.pending}
                accessibilityLabel={`Refund ${personName(o.buyer)}`}
                onPress={() => askRefund(o)}
              />
            ) : null}
          </View>
        ))
      )}
      <ShowMore list={list} />
      <Problem error={refund.error} />
    </View>
  );
}
