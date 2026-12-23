// Foxing Plus by the store's own billing: the two plans at the store's prices, and "Restore" for a reader who bought it on another
// phone. Nothing shows where the store does not sell it in the app.
import { keys, useMe } from "@foxing/client";
import { TRIAL_DAYS } from "@foxing/core/billing/config";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, Text, View } from "react-native";
import type { PurchasesStoreProduct } from "react-native-purchases";
import { AdultStep } from "@/components/reads/pay";
import { Line, Problem } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { useColors } from "@/constants/colors";
import { openStore, STORE_NAME, usePlusProducts, useStoreProducts } from "@/lib/store";
import { useStorePurchase } from "@/lib/store-buy";

const PLANS = { yearly: "a year", monthly: "a month" } as const;

/** Whether the store gives this product's first days free: Apple as its opening offer, Google as a phase of the plan. */
const hasTrial = (p: PurchasesStoreProduct) =>
  p.introPrice?.price === 0 || !!p.defaultOption?.freePhase;

export function BuyPlus({ onBought }: { onBought: () => void }) {
  const colors = useColors();
  const me = useMe().data;
  const plans = usePlusProducts();
  // Google Play names a subscription and its plans apart ("plus:monthly"); it is asked for by its own name and answers with every plan.
  const ids = plans ? [...new Set(Object.values(plans).map((id) => id.split(":")[0]))] : [];
  const products = useStoreProducts(ids, "SUBSCRIPTION").data ?? [];
  const { purchase, buying, problem, setProblem } = useStorePurchase();
  const queries = useQueryClient();
  const [restoring, setRestoring] = useState(false);
  if (!plans || !me) return null;
  if (!me.profile?.adultConfirmedAt) return <AdultStep words="Buying Plus" />;

  /** The store tells Foxing itself, which takes a moment: the account is read again as it does. */
  function bought() {
    for (const wait of [2_000, 8_000, 30_000])
      setTimeout(() => void queries.invalidateQueries({ queryKey: keys.me }), wait);
    onBought();
  }
  async function buy(product: PurchasesStoreProduct) {
    const how = await purchase(product);
    if (how === "unsure")
      setProblem(`The payment did not finish. Look in ${STORE_NAME} before you try again.`);
    else if (how) bought();
  }
  async function restore() {
    setRestoring(true);
    setProblem(null);
    try {
      const { activeSubscriptions } = await (await openStore(me!.user.id)).restorePurchases();
      if (activeSubscriptions.length > 0) bought();
      else setProblem(`${STORE_NAME} has no Foxing Plus on this account.`);
    } catch {
      setProblem("That did not work. Try again in a moment.");
    }
    setRestoring(false);
  }
  const page = (path: string, label: string) => (
    <Text
      accessibilityRole="link"
      style={{ color: colors.brandText }}
      onPress={() => void Linking.openURL(`https://foxing.app/${path}`)}
    >
      {label}
    </Text>
  );
  const offered = (["yearly", "monthly"] as const).flatMap((plan) => {
    const product = products.find((p) => p.identifier === plans[plan]);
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
      {offered.some(({ product }) => hasTrial(product)) ? (
        <Line tone="dim">{`The first ${TRIAL_DAYS} days are free if you are new to Plus.`}</Line>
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
      <Problem error={problem} />
    </View>
  );
}
