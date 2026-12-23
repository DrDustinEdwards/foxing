// Paying by the store's billing: Foxing makes the order, the store takes the payment, and its report of the sale, which reaches
// Foxing's server on its own, is what marks the order paid. So the phone asks for the order until it is.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { keys, useCancelOrder, useMe, useOrder } from "@foxing/client";
import { useStoreOrder } from "@foxing/client/store-order";
import { STORE_ORDER_ATTRIBUTE } from "@foxing/types";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert } from "react-native";
import Purchases, { type PurchasesStoreProduct } from "react-native-purchases";
import { readerKey } from "@/lib/api";
import { openStore, STORE, STORE_NAME, STORE_NAME_FIRST } from "./store";

const { PURCHASES_ERROR_CODE: CODE } = Purchases;

const codeOf = (error: unknown) => (error as { code?: string } | null)?.code;

/**
 * Failures that surely took no money: the buyer closed the store's sheet, the phone may not buy, or the store never opened its sheet.
 * A lost connection is not one: it can be lost after the buyer has paid.
 */
const UNPAID = [
  CODE.PURCHASE_CANCELLED_ERROR,
  CODE.PURCHASE_NOT_ALLOWED_ERROR,
  CODE.PURCHASE_INVALID_ERROR,
  CODE.PRODUCT_NOT_AVAILABLE_FOR_PURCHASE_ERROR,
  CODE.CONFIGURATION_ERROR,
] as (string | undefined)[];

/**
 * What came of a purchase. "approval": the store holds it until a parent, or a shop's till, has said yes. "unsure": it failed in a
 * way that does not say whether money was taken.
 */
type How = "sent" | "approval" | "unsure";

/** One purchase at the store: what came of it, or null when nothing was paid. */
export function useStorePurchase() {
  const userId = useMe().data?.user.id;
  const [buying, setBuying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return {
    buying,
    problem,
    setProblem,
    async purchase(product: PurchasesStoreProduct, orderId?: string): Promise<How | null> {
      if (!userId) return null;
      setBuying(true);
      setProblem(null);
      try {
        const store = await openStore(userId);
        // Named first, so the report of the sale says which order it pays.
        if (orderId) await store.setAttributes({ [STORE_ORDER_ATTRIBUTE]: orderId });
        await store.purchaseStoreProduct(product);
        return "sent";
      } catch (error) {
        const code = codeOf(error);
        if (code === CODE.PAYMENT_PENDING_ERROR) return "approval";
        if (!UNPAID.includes(code)) return "unsure";
        if (code === CODE.PURCHASE_NOT_ALLOWED_ERROR)
          setProblem("This phone is not allowed to buy.");
        else if (code !== CODE.PURCHASE_CANCELLED_ERROR) {
          Sentry.captureException(error);
          setProblem(`${STORE_NAME_FIRST} could not sell this. You were not charged.`);
        }
        return null;
      } finally {
        setBuying(false);
      }
    },
  };
}

/** Payments the store has and Foxing has not heard of, by what they are for. Kept on the phone, so leaving the page never offers to pay twice. */
type Sent = Record<string, { orderId: string; productId: string; how: How; at: number }>;
/** "other" is a payment for something else at the same price: the store's report names only the product, so two at once could be mixed up. */
export type Waiting = How | "other";

const SENT = "store-sent";
const HOUR = 60 * 60_000;
/** After this the phone stops waiting and offers to pay again: Google and Apple drop an approval nobody gave within three days. */
const WAITS = { sent: 6 * HOUR, approval: 72 * HOUR, unsure: HOUR };

async function readSent(): Promise<Sent> {
  const raw = await AsyncStorage.getItem(readerKey(SENT)).catch(() => null);
  let all: Sent = {};
  try {
    if (raw) all = JSON.parse(raw) as Sent;
  } catch (error) {
    // A list that cannot be read must not keep every buy button shut.
    Sentry.captureException(error);
  }
  const now = Date.now();
  return Object.fromEntries(Object.entries(all).filter(([, s]) => now - s.at < WAITS[s.how]));
}

function useSent() {
  const userId = useMe().data?.user.id;
  const queries = useQueryClient();
  const queryKey = ["store", "sent", userId];
  const sent = useQuery({ queryKey, enabled: !!userId, queryFn: readSent });
  return {
    /** Undefined until the phone has been read. */
    all: sent.data,
    async set(path: string, entry: Sent[string] | null) {
      const { [path]: _, ...others } = await readSent();
      const next = entry ? { ...others, [path]: entry } : others;
      queries.setQueryData(queryKey, next);
      await AsyncStorage.setItem(readerKey(SENT), JSON.stringify(next)).catch(
        Sentry.captureException,
      );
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
  const entries = Object.entries(all ?? {});
  const mine = all?.[path];
  // This payment, or another at the same price that this one waits for, whose own screen may be gone.
  const watched = mine ? path : entries.find(([, s]) => s.productId === productId)?.[0];
  const placed = useOrder((watched && all?.[watched]?.orderId) ?? own).data;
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
    if (watched) void set(watched, null);
    for (const queryKey of [keys.reads, keys.orders]) void queries.invalidateQueries({ queryKey });
    // Run once for each answer about the order.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [placed?.id, outcome]);

  /** The server is told too, so another way to pay is open at once. A sale that still comes is matched to the order all the same. */
  async function letGo(orderId: string) {
    await set(path, null);
    await cancel.run(orderId);
  }

  return {
    busy: !all || order.pending || buying,
    // Behind the store's own sheet there is nothing to wait for yet.
    waiting: (buying || !watched ? null : (mine?.how ?? "other")) as Waiting | null,
    paid: !watched && outcome === "paid",
    problem: problem ?? order.error,
    /** The approval was refused, which no store reports, or the buyer saw that nothing was charged. */
    forget: async () => mine && letGo(mine.orderId),
    /** `product` is the one whose price the buyer saw. */
    async buy(product: PurchasesStoreProduct, input?: Record<string, unknown>) {
      setProblem(null);
      setOwn(null);
      const asked = await order.run({ path, store: STORE, input });
      if (!asked) return;
      if (asked.productId !== product.identifier) {
        void queries.invalidateQueries({ queryKey: keys.reads });
        setProblem("The price has just changed. Look at it again before you pay.");
        await cancel.run(asked.orderId);
        return;
      }
      const { orderId } = asked;
      const sent = (how: How) => set(path, { orderId, productId, how, at: Date.now() });
      // Written down first: the app may be closed behind the store's sheet.
      setOwn(orderId);
      await sent("unsure");
      const how = await purchase(product, orderId);
      if (how) await sent(how);
      else await letGo(orderId);
    },
  };
}
