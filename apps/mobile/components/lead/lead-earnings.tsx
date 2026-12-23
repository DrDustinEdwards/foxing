// What a read with a price has earned, and each payment. The leader's, and a member's they let see it, who cannot refund.
import { useReadEarnings, useRefundOrder } from "@foxing/client";
import { personName } from "@foxing/client/read-words";
import {
  earningsNote,
  earningsRows,
  refundAsk,
  type Sale,
  saleLine,
} from "@foxing/client/earnings";
import { useRouter } from "expo-router";
import { Text, View } from "react-native";
import { Line, Problem, confirmAct, whenText, ShowMore } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";

function Sum({ label, amount }: { label: string; amount: string }) {
  const tone = label === "Yours" ? "strong" : undefined;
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

export function LeadEarnings({
  readId,
  helper,
  writer,
}: {
  readId: string;
  helper?: boolean;
  /** The earnings are a writer's page's: its members, the support it was sent and the books it sold. */
  writer?: boolean;
}) {
  const colors = useColors();
  const router = useRouter();
  const list = useReadEarnings(readId);
  const refund = useRefundOrder();

  if (list.isPending) return <Line tone="dim">Loading...</Line>;
  if (list.isLoadingError)
    return <Problem error="The earnings did not load. Pull down to try again." />;
  const [total] = list.data.pages;
  const orders = list.data.pages.flatMap((p) => p.orders);

  const askRefund = (o: Sale) =>
    confirmAct({
      ...refundAsk(o),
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
        {earningsRows(total, writer).map((row) => (
          <Sum key={row.label} {...row} />
        ))}
      </View>
      <Line tone="dim" size={12}>
        {earningsNote(total)}{" "}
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
          Nothing has been paid yet.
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
              {saleLine(o, total.currency, writer)} · {whenText(o.createdAt)}
            </Line>
            {o.refundableCents > 0 && !helper ? (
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
