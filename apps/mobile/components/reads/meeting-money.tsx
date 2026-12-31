// A meeting's money, as every member sees it: the ticket's price, or the cost the people coming share. An online meeting's ticket is
// bought by the store's billing. A ticket to a place, and a share of a cost, are for things outside the app, which the stores leave
// to a card: those open the website's checkout.
import { keys, useMeetingCheckout, useSetMeetingMoney } from "@foxing/client";
import {
  meetingMoneyDraft,
  meetingMoneyFrom,
  meetingMoneyLine,
  owesForMeeting,
} from "@foxing/client/money-forms";
import { REFUND_FEE } from "@foxing/client/read-form";
import { money } from "@foxing/client/read-words";
import { storePriceCents } from "@foxing/core/billing/config";
import type { ReadMeeting } from "@foxing/types";
import { useQueryClient } from "@tanstack/react-query";
import * as WebBrowser from "expo-web-browser";
import { useState } from "react";
import { AppState, Platform, View } from "react-native";
import { Choice, Line, Problem, TextField, useNow } from "@/components/ui/form-parts";
import { AdultStep, Pay } from "@/components/reads/pay";
import { Button } from "@/components/ui/button";
import { FormSheet } from "@/components/ui/form-sheet";
import { appMoney, storeSells, useStoreCountry } from "@/lib/store";
import { stripeUrlOrNull } from "@/lib/web-url";
import { useAdult } from "@/lib/store-age";

function MoneySheet({ m, onClose }: { m: ReadMeeting; onClose: () => void }) {
  const set = useSetMeetingMoney(m.id);
  const [draft, setDraft] = useState(() => meetingMoneyDraft(m.money));
  const [problem, setProblem] = useState<string | null>(null);
  const edit = (change: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...change }));
  async function save() {
    const input = meetingMoneyFrom(draft);
    setProblem(typeof input === "string" ? input : null);
    if (typeof input !== "string" && (await set.run(input))) onClose();
  }
  return (
    <FormSheet
      title="Price"
      action="Save"
      busy={set.pending}
      error={problem ?? set.error}
      onClose={onClose}
      onSave={() => void save()}
    >
      <Choice
        label="What the money is"
        value={draft.shared ? "cost" : "price"}
        options={[
          { value: "price", label: "A ticket each person buys" },
          { value: "cost", label: "A cost everyone going shares" },
        ]}
        onChange={(kind) => edit({ shared: kind === "cost" })}
      />
      <TextField
        label={draft.shared ? "The whole cost in US dollars" : "Ticket price in US dollars"}
        help={draft.shared ? undefined : `Empty for none. ${REFUND_FEE}`}
        keyboardType="decimal-pad"
        value={draft.amount}
        onChangeText={(amount) => edit({ amount })}
      />
      {draft.shared ? (
        <>
          <TextField
            label="What each person pays"
            keyboardType="decimal-pad"
            value={draft.each}
            onChangeText={(each) => edit({ each })}
          />
          <TextField
            label="What the cost was for"
            maxLength={120}
            value={draft.note}
            onChangeText={(note) => edit({ note })}
          />
        </>
      ) : null}
    </FormSheet>
  );
}

/** `owner` is the leader the money goes to, who never pays. Whoever may call the meeting off sets its price. */
export function MeetingMoney({ m, owner }: { m: ReadMeeting; owner: boolean }) {
  const adult = useAdult();
  const card = useMeetingCheckout(m.id);
  const queries = useQueryClient();
  const [setting, setSetting] = useState(false);
  const [cardProblem, setCardProblem] = useState<string | null>(null);
  const open = m.meetingDate > useNow();
  const { money: price } = m;
  const due = price?.dueCents ?? 0;
  const owes = open && owesForMeeting(m, owner);
  const byCard = !!price?.costCents || m.meetingType !== "virtual";
  const country = useStoreCountry();
  const cents = storeSells && !byCard ? storePriceCents(price?.priceCents ?? 0) : null;
  const ticket = cents === null ? undefined : appMoney(cents, country);
  const sets = open && m.canCallOff;
  if (!price && !sets) return null;

  async function payByCard() {
    setCardProblem(null);
    const session = await card.run();
    if (!session) return;
    const url = stripeUrlOrNull(session.url);
    if (!url) return setCardProblem("The payment page did not open. Try again.");
    const reread = () => void queries.invalidateQueries({ queryKey: keys.reads });
    // Android answers as soon as the browser opens, so there the page is read again when the reader comes back from it;
    // iOS answers when its browser closes, and needs no listener left behind.
    const back =
      Platform.OS === "android"
        ? AppState.addEventListener("change", (state) => {
            if (state !== "active") return;
            back!.remove();
            reread();
          })
        : null;
    try {
      await WebBrowser.openBrowserAsync(url);
    } catch {
      back?.remove();
      return setCardProblem("The payment page did not open. Try again.");
    }
    if (Platform.OS === "ios") reread();
  }

  return (
    <View style={{ gap: 8 }}>
      {price ? <Line>{meetingMoneyLine(price, ticket)}</Line> : null}
      {price?.myOrderId ? <Line tone="dim">You have paid.</Line> : null}
      {owes && byCard && adult === false ? <AdultStep words="Paying" /> : null}
      {owes && byCard && adult ? (
        <Button
          label={`${price?.costCents ? "Pay your share" : "Buy a ticket"} (${money(due, "usd")})`}
          disabled={card.pending}
          onPress={() => void payByCard()}
        />
      ) : null}
      {owes && cents !== null ? (
        <Pay
          path={`/meetings/${m.id}/checkout`}
          cents={cents}
          label={(amount) => `Buy a ticket (${amount})`}
        />
      ) : null}
      {owes && !byCard && cents === null ? (
        <Line tone="dim">This ticket cannot be bought in the app.</Line>
      ) : null}
      {sets ? (
        <Button
          quiet
          label={price ? "Change the price" : "Add a price or a shared cost"}
          onPress={() => setSetting(true)}
        />
      ) : null}
      <Problem error={cardProblem ?? card.error} />
      {setting ? <MoneySheet m={m} onClose={() => setSetting(false)} /> : null}
    </View>
  );
}
