// What a buyer sees when Stripe's checkout sends them back with `?order=`: that the payment is being confirmed, then that it went
// through, with the page read again so that it shows what they paid for.
import { useOrder } from "@foxing/client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useSearchParams } from "react-router";

export function PaidNote() {
  const [params] = useSearchParams();
  const id = params.get("order");
  const status = useOrder(id).data?.status;
  const queries = useQueryClient();
  useEffect(() => {
    // Every page that shows the seat, the gift or the total reads it again; the order itself is not asked for twice.
    if (status === "paid")
      void queries.invalidateQueries({ predicate: (q) => !q.queryKey.includes(id) });
  }, [status, id, queries]);
  if (status !== "paid" && status !== "pending") return null;
  return (
    <p className="cap-text" data-face="ui" role="status">
      {status === "paid" ? "Thank you. Your payment went through." : "Confirming your payment..."}
    </p>
  );
}
