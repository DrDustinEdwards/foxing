// Paying by the store's billing: Foxing makes the order, the store takes the payment, and its report of the sale, which reaches
// Foxing's server on its own, is what marks the order paid. So the phone asks for the order until it is.
import { keys, useMe, useOrder, useStoreOrder } from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import Purchases, { type PurchasesStoreProduct } from "react-native-purchases";
import { openStore, STORE, STORE_NAME } from "./store";

const { PURCHASES_ERROR_CODE: CODE } = Purchases;

/** What a failed purchase says to the buyer: nothing when they closed the store's sheet themselves. */
function why(error: unknown): string | null {
  const code = (error as { code?: string } | null)?.code;
  if (code === CODE.PURCHASE_CANCELLED_ERROR) return null;
  if (code === CODE.PURCHASE_NOT_ALLOWED_ERROR) return "This phone is not allowed to buy.";
  return `The payment did not finish. If ${STORE_NAME} says it took your money, you get what you paid for in a few minutes. If not, try again.`;
}

/** One purchase at the store. True when the store has it, or has it waiting for someone's approval. */
export function useStorePurchase() {
  const userId = useMe().data?.user.id;
  const [buying, setBuying] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  return {
    buying,
    problem,
    setProblem,
    async purchase(product: PurchasesStoreProduct): Promise<boolean> {
      if (!userId) return false;
      setBuying(true);
      setProblem(null);
      try {
        await (await openStore(userId)).purchaseStoreProduct(product);
        return true;
      } catch (error) {
        // A child's purchase a parent approves, or a payment made later in a shop: the store has it, and reports it once paid.
        if ((error as { code?: string } | null)?.code === CODE.PAYMENT_PENDING_ERROR) return true;
        setProblem(why(error));
        return false;
      } finally {
        setBuying(false);
      }
    },
  };
}

/** `path` is what is being paid for, as the website's checkout names it. */
export function useStoreBuy(path: string) {
  const order = useStoreOrder();
  const { purchase, buying, problem, setProblem } = useStorePurchase();
  const [orderId, setOrderId] = useState<string | null>(null);
  const status = useOrder(orderId).data?.status;
  const queries = useQueryClient();
  useEffect(() => {
    if (!status || status === "pending") return;
    for (const queryKey of [keys.reads, keys.orders]) void queries.invalidateQueries({ queryKey });
  }, [status, queries]);

  return {
    busy: order.pending || buying,
    /** The store has the payment and Foxing has not heard of it yet. */
    waiting: orderId !== null && (!status || status === "pending"),
    paid: status === "paid",
    problem:
      status === "expired"
        ? `Your payment came too late to get this. Ask ${STORE_NAME} for a refund.`
        : (problem ?? order.error),
    /** `product` is the one whose price the buyer saw. */
    async buy(product: PurchasesStoreProduct, input?: Record<string, unknown>) {
      setProblem(null);
      setOrderId(null);
      const asked = await order.run({ path, store: STORE, input });
      if (!asked) return;
      if (asked.productId !== product.identifier) {
        void queries.invalidateQueries({ queryKey: keys.reads });
        setProblem("The price has just changed. Look at it again before you pay.");
        return;
      }
      if (await purchase(product)) setOrderId(asked.orderId);
    },
  };
}
