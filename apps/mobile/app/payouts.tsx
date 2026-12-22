// A leader's money: the one-time "18 or over", Stripe's form that lets Foxing pay them, and what has been and will be paid out.
import {
  keys,
  money,
  useConfirmAdult,
  useLeaderAccount,
  useLeaderDashboard,
  useLeaderOnboarding,
  useLeaderPayouts,
  useMe,
} from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { View } from "react-native";
import { Heading, Line, Problem, ShowMore } from "@/components/reads/lead-ui";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";
import { stripeUrlOrNull } from "@/lib/web-url";

const STATUS = {
  none: "Not set up yet.",
  incomplete: "Stripe is not ready to pay you yet. Continue to see if it needs anything.",
  enabled: "Set up. Stripe can pay you.",
  restricted: "Stripe has paused payouts until you give it what it asks for.",
};

const PAID: Record<string, string> = {
  pending: "on its way",
  in_transit: "on its way",
  paid: "paid",
  failed: "failed",
  canceled: "canceled",
};

const dayText = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

function Paid() {
  const list = useLeaderPayouts();
  const pages = list.data?.pages ?? [];
  const payouts = pages.flatMap((p) => p.payouts);
  if (list.isPending) return null;
  if (list.isLoadingError)
    return <Problem error="Your payouts did not load. Pull down to try again." />;
  const { currency, balanceCents } = pages[0];
  return (
    <View style={{ gap: 8 }}>
      <Heading>Paid out</Heading>
      <Line size={14}>
        {money(balanceCents, currency)} is available to pay out. Foxing pays you at most once a
        month, as soon as $25 or more is available. Your share of a refunded seat is held back until
        Stripe has taken it back.
      </Line>
      {payouts.length === 0 ? (
        <Line tone="dim" size={14}>
          Nothing has been paid out yet.
        </Line>
      ) : (
        payouts.map((p) => (
          <View key={p.id} className="flex-row justify-between">
            <Line tone="strong" size={15}>
              {money(p.amountCents, currency)}
            </Line>
            <Line tone="dim">
              {PAID[p.status] ?? p.status} · {dayText(p.arrivesAt)}
            </Line>
          </View>
        ))
      )}
      <ShowMore list={list} />
    </View>
  );
}

function Payouts({ adult }: { adult: boolean }) {
  const queryClient = useQueryClient();
  const confirmAdult = useConfirmAdult();
  const account = useLeaderAccount();
  const onboarding = useLeaderOnboarding();
  const dashboard = useLeaderDashboard();
  const status = account.data?.status;
  const [refused, setRefused] = useState(false);

  /** Stripe's own page, in a browser over the app; what it changed is read again when the leader comes back. */
  async function go(link: typeof onboarding) {
    const made = await link.run();
    if (!made) return;
    const url = stripeUrlOrNull(made.url);
    setRefused(!url);
    if (!url) return;
    await WebBrowser.openBrowserAsync(url);
    await queryClient.invalidateQueries({ queryKey: keys.leader });
  }

  return (
    <View style={{ gap: 24 }}>
      <Line size={14}>
        When readers pay for a seat in a read you lead, you keep 85% of what is left after the card
        fee. Stripe holds your bank details; Foxing never sees them.
      </Line>
      {adult ? null : (
        <View style={{ gap: 8 }}>
          <Line tone="strong" size={15}>
            Taking payment needs you to be 18 or over.
          </Line>
          <Button
            label="I am 18 or over"
            disabled={confirmAdult.pending}
            onPress={() => confirmAdult.fire()}
          />
          <Problem error={confirmAdult.error} />
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Line tone="strong" size={15}>
          {account.isPending
            ? "Loading..."
            : !status
              ? "Your payout account did not load. Pull down to try again."
              : STATUS[status]}
        </Line>
        {status && adult ? (
          <View className="flex-row flex-wrap" style={{ gap: 10 }}>
            {status === "enabled" ? null : (
              <Button
                label={status === "none" ? "Set up payouts" : "Continue with Stripe"}
                disabled={onboarding.pending}
                onPress={() => void go(onboarding)}
              />
            )}
            {status === "none" ? null : (
              <Button
                label="Open my Stripe page"
                quiet
                disabled={dashboard.pending}
                onPress={() => void go(dashboard)}
              />
            )}
          </View>
        ) : null}
        <Problem
          error={
            refused
              ? "That link was not Stripe's, so it was not opened. Try again."
              : (onboarding.error ?? dashboard.error)
          }
        />
      </View>
      {status && status !== "none" ? <Paid /> : null}
    </View>
  );
}

export default function PayoutsScreen() {
  const me = useMe();
  return (
    <ReadFrame
      query={me}
      notFound="Sign in to see your payouts."
      title={() => "Payouts"}
      refresh={[keys.leader, keys.me]}
    >
      {(data) => <Payouts adult={!!data.profile?.adultConfirmedAt} />}
    </ReadFrame>
  );
}
