// Foxing Plus by the store's own billing: the two plans at the store's prices, and "Restore" for a reader who bought it on another
// phone. Where the store does not sell it in the app, that is said.
import { webPage } from "@/lib/web-url";
import { keys, useMe } from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import type { PurchasesStoreProduct } from "react-native-purchases";
import { AdultStep } from "@/components/reads/pay";
import { Line, Problem } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import {
  openStore,
  STORE_NAME,
  STORE_NAME_FIRST,
  usePlusProducts,
  useStoreProducts,
} from "@/lib/store";
import { useAdult } from "@/lib/store-age";
import { useStorePurchase } from "@/lib/store-buy";

const PLANS = { yearly: "a year", monthly: "a month" } as const;

export function BuyPlus({ onBought }: { onBought: () => void }) {
  const colors = useColors();
  const me = useMe().data;
  const adult = useAdult();
  const { plans, asking, failed, retry } = usePlusProducts();
  // Google Play names a subscription and its plans apart ("plus:monthly"); it is asked for by its own name and answers with every plan.
  const ids = plans ? [...new Set(Object.values(plans).map((id) => id.split(":")[0]))] : [];
  const store = useStoreProducts(ids, "SUBSCRIPTION");
  const { purchase, buying, problem, setProblem } = useStorePurchase();
  const queries = useQueryClient();
  const [restoring, setRestoring] = useState(false);
  const [paid, setPaid] = useState(false);
  const [slow, setSlow] = useState(false);
  const isPlus = me?.profile?.subscriptionTier === "plus";
  // The parent makes a new one on every render, which must not start the asking over.
  const bought = useRef(onBought);
  useEffect(() => {
    bought.current = onBought;
  });

  // The store tells Foxing itself, which takes a moment: the account is read again until it has, for two minutes. After that
  // it is read as it always is, whenever the app is opened.
  useEffect(() => {
    if (!paid) return;
    if (isPlus) {
      bought.current();
      return;
    }
    let asked = 0;
    const again = setInterval(() => {
      if (++asked > 40) {
        clearInterval(again);
        setSlow(true);
      } else void queries.invalidateQueries({ queryKey: keys.me });
    }, 3000);
    return () => clearInterval(again);
  }, [paid, isPlus, queries]);

  if (!me) return null;
  if (asking)
    return (
      <Line tone="dim" style={{ marginBottom: 12 }}>
        {`Asking ${STORE_NAME}…`}
      </Line>
    );
  if (failed)
    return (
      <View style={{ alignItems: "center", gap: 10, marginBottom: 12 }}>
        <Line tone="crit">{`${STORE_NAME_FIRST} did not answer.`}</Line>
        <Button quiet label="Try again" onPress={retry} />
      </View>
    );
  if (!plans)
    return (
      <Line tone="dim" style={{ marginBottom: 12 }}>
        Foxing Plus cannot be bought in this app.
      </Line>
    );
  if (!adult) return <AdultStep words="Buying Plus" />;
  if (paid)
    return (
      <Line accessibilityLiveRegion="polite" style={{ textAlign: "center", marginBottom: 12 }}>
        {slow
          ? `${STORE_NAME_FIRST} has it, but it has not reached Foxing yet. Plus turns on by itself when it does, so you can close this and keep reading.`
          : `${STORE_NAME_FIRST} has it. Plus turns on as soon as that reaches Foxing.`}
      </Line>
    );

  async function buy(product: PurchasesStoreProduct) {
    const how = await purchase(product);
    if (how === "sent") setPaid(true);
    else if (how === "approval")
      setProblem(`${STORE_NAME_FIRST} is waiting for this payment to be approved.`);
    else if (how)
      setProblem(`The payment did not finish. Look in ${STORE_NAME} before you try again.`);
  }
  async function restore() {
    setRestoring(true);
    setProblem(null);
    try {
      const { activeSubscriptions } = await (await openStore(me!.user.id)).restorePurchases();
      if (activeSubscriptions.some((id) => ids.includes(id.split(":")[0]!))) setPaid(true);
      else setProblem(`${STORE_NAME_FIRST} has no Foxing Plus on this account.`);
    } catch {
      setProblem("That did not work. Try again in a moment.");
    }
    setRestoring(false);
  }
  const page = (path: string, label: string) => (
    <Text
      accessibilityRole="link"
      style={{ color: colors.brandText }}
      onPress={() => void Linking.openURL(webPage(path))}
    >
      {label}
    </Text>
  );
  const offered = (["yearly", "monthly"] as const).flatMap((plan) => {
    const product = store.data?.find((p) => p.identifier === plans[plan]);
    return product ? [{ plan, product }] : [];
  });

  return (
    <View style={{ alignItems: "center", gap: 10, marginBottom: 12 }}>
      {offered.map(({ plan, product }) => (
        <Button
          key={plan}
          quiet={plan === "monthly"}
          label={`${product.priceString} ${PLANS[plan]}`}
          disabled={buying || restoring}
          onPress={() => void buy(product)}
        />
      ))}
      {offered.length === 0 && !store.isPending ? (
        <>
          <Line tone="crit">{`${STORE_NAME_FIRST} did not send its prices.`}</Line>
          <Button quiet label="Try again" onPress={() => void store.refetch()} />
        </>
      ) : null}
      {offered.length > 0 ? (
        <Line tone="dim" style={{ textAlign: "center" }}>
          {`It renews until you cancel it in ${STORE_NAME}. `}
          {page("terms", "Terms")} · {page("privacy", "Privacy")}
        </Line>
      ) : null}
      <Button
        quiet
        label="Restore a purchase"
        disabled={buying || restoring}
        onPress={() => void restore()}
      />
      <Line tone="dim" size={12} style={{ textAlign: "center" }}>
        A restored Plus moves to this Foxing account.
      </Line>
      <Problem error={problem} />
    </View>
  );
}
