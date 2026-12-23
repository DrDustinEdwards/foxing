// Paying by the store's billing: Foxing makes the order, the store takes the payment, and its report of the sale, which reaches
// Foxing's server on its own, is what marks the order paid. So the phone asks for the order until it is.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { keys, useCancelOrder, useMe, useOrder, useStoreOrder } from "@foxing/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import Purchases, { type PurchasesStoreProduct } from "react-native-purchases";
import { openStore, STORE, STORE_NAME } from "./store";

const { PURCHASES_ERROR_CODE: CODE } = Purchases;

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;

/** What a failed purchase says to the buyer: nothing when they closed the store's sheet themselves. */
function why(error: unknown): string | null {
  const code = codeOf(error);
  if (code === CODE.PURCHASE_CANCELLED_ERROR) return null;
  if (code === CODE.PURCHASE_NOT_ALLOWED_ERROR) return "This phone is not allowed to buy.";
  return `The payment did not finish. If ${STORE_NAME} says it took your money, you get what you paid for in a few minutes. If not, try again.`;
}

/** One purchase at the store, and what came of it: "approval" is one the store holds until a parent, or a shop's till, has said yes. */
export function useStorePurchase() {
  const userId = useMe().data?.user.id;
  const [buying, setBuying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return {
    buying,
    problem,
    setProblem,
    async purchase(product: PurchasesStoreProduct): Promise<"sent" | "approval" | null> {
      if (!userId) return null;
      setBuying(true);
      setProblem(null);
      try {
        await (await openStore(userId)).purchaseStoreProduct(product);
        return "sent";
      } catch (error) {
        if (codeOf(error) === CODE.PAYMENT_PENDING_ERROR) return "approval";
        setProblem(why(error));
        return null;
      } finally {
        setBuying(false);
      }
    },
  };
}

/** Payments the store has and Foxing has not heard of, by what they are for. Kept on the phone, so leaving the page never offers to pay twice. */
type Sent = Record<
  string,
  { orderId: string; productId: string; how: "sent" | "approval"; at: number }
>;
/** "other" is a payment for something else at the same price: the store's report names only the product, so two at once could be mixed up. */
export type Waiting = "sent" | "approval" | "other";

const HOUR = 60 * 60_000;
/** After this the phone stops waiting and offers to pay again: Google and Apple drop an approval nobody gave within three days. */
const WAITS = { sent: 6 * HOUR, approval: 72 * HOUR };

function useSent() {
  const userId = useMe().data?.user.id;
  const queries = useQueryClient();
  const queryKey = ["store", "sent", userId];
  const file = `foxing:store-sent:${userId}`;
  const read = async (): Promise<Sent> => {
    const all = JSON.parse((await AsyncStorage.getItem(file).catch(() => null)) ?? "{}") as Sent;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, s]) => now - s.at < WAITS[s.how]));
  };
  const sent = useQuery({ queryKey, enabled: !!userId, queryFn: read });
  return {
    /** Undefined until the phone has been read. */
    all: sent.data,
    async set(path: string, entry: Sent[string] | null) {
      const { [path]: _, ...others } = await read();
      const next = entry ? { ...others, [path]: entry } : others;
      queries.setQueryData(queryKey, next);
      await AsyncStorage.setItem(file, JSON.stringify(next)).catch(() => {});
    },
  };
}

/** `path` is what is being paid for, as the website's checkout names it, and `productId` the store product it is sold as. */
export function useStoreBuy(path: string, productId: string) {
  const order = useStoreOrder();
  const cancel = useCancelOrder();
  const { purchase, buying, problem, setProblem } = useStorePurchase();
  const { all, set } = useSent();
  // The order this screen paid, still asked after once it is off the list, to say it is paid.
  const [own, setOwn] = useState<string | null>(null);
  const mine = all?.[path];
  const placed = useOrder(mine?.orderId ?? own).data;
  const queries = useQueryClient();
  /** What became of the payment, once the store's report of it has come. */
  const outcome =
    placed?.status === "pending" || (placed?.status === "expired" && !placed.storeOwesRefund)
      ? undefined
      : placed?.status;
  useEffect(() => {
    if (!outcome) return;
    // An alert, since what was being bought may be off the page by now.
    if (outcome === "expired")
      Alert.alert(
        "Your payment came too late",
        `What you paid for had already ended. Ask ${STORE_NAME} for a refund.`,
      );
    void set(path, null);
    for (const queryKey of [keys.reads, keys.orders]) void queries.invalidateQueries({ queryKey });
    // Run once for each answer about the order.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [outcome]);

  const other = Object.values(all ?? {}).some((s) => s.productId === productId);
  const waiting: Waiting | null = mine ? mine.how : other ? "other" : null;
  return {
    busy: !all || order.pending || buying,
    waiting,
    paid: !mine && outcome === "paid",
    problem: problem ?? order.error,
    /** The approval was refused, which no store reports. */
    forget: () => set(path, null),
    /** `product` is the one whose price the buyer saw. */
    async buy(product: PurchasesStoreProduct, input?: Record<string, unknown>) {
      setProblem(null);
      setOwn(null);
      const asked = await order.run({ path, store: STORE, input });
      if (!asked) return;
      if (asked.productId !== product.identifier) {
        void queries.invalidateQueries({ queryKey: keys.reads });
        setProblem("The price has just changed. Look at it again before you pay.");
        return;
      }
      const how = await purchase(product);
      const { orderId } = asked;
      if (how) {
        setOwn(orderId);
        await set(path, { orderId, productId: asked.productId, how, at: Date.now() });
      }
      // Let go, so the buyer may pay another way at once. A sale that still comes is matched to it all the same.
      else await cancel.run(orderId);
    },
  };
}
