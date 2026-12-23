// A writer's finished ebook: buying it on their page, and what a buyer has from then on, here and in their library.
import { useOrders, useRefundOrder } from "@foxing/client";
import { money, priceWords } from "@foxing/client/read-words";
import { useBookCheckout } from "@foxing/client/writers";
import type { BookRef, Order, WriterBook } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { useState } from "react";
import { leave } from "./clubs/club-money";
import { AdultStep } from "~/components/adult-step";
import { TO_PAY } from "./reads/join";
import { FormError } from "./ui";

/** `loginHref` is null for a signed-in reader. */
export function BuyBook({
  book: { book, price },
  adult,
  loginHref,
}: {
  book: WriterBook;
  adult: boolean;
  loginHref: string | null;
}) {
  const { run, pending, error } = useBookCheckout(book.id);
  const [asking, setAsking] = useState(false);
  if (loginHref)
    return (
      <Link to={loginHref} className="cap-btn">
        Sign in to buy the ebook, {priceWords(price)}
      </Link>
    );

  async function buy() {
    setAsking(false);
    leave(await run());
  }
  if (asking) return <AdultStep why={TO_PAY} onConfirmed={() => void buy()} />;
  return (
    <div className="cap-stack" data-gap="2" data-align="start">
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending}
        onClick={() => (adult ? void buy() : setAsking(true))}
      >
        Buy the ebook, {priceWords(price)}
      </button>
      <FormError error={error} />
    </div>
  );
}

export function BookLinks({ book }: { book: BookRef }) {
  return (
    <p className="cap-text" data-size="small" data-face="ui">
      <Link to={`/read/${book.slug}`} aria-label={`Read ${book.title}`}>
        Read it
      </Link>
      {" · "}
      <a
        href={`/api/v1/releases/${book.id}/epub`}
        aria-label={`Download the EPUB of ${book.title}`}
        download
      >
        Download the EPUB
      </a>
    </p>
  );
}

function Bought({ order, book }: { order: Order; book: BookRef }) {
  const refund = useRefundOrder();
  return (
    <li className="cap-stack" data-gap="2" data-align="start">
      <span className="cap-text">{book.title}</span>
      <BookLinks book={book} />
      {order.refundableCents > 0 ? (
        <button
          type="button"
          className="cap-btn"
          data-size="sm"
          disabled={refund.pending}
          onClick={() => void refund.run(order.id)}
        >
          Give it back for {money(order.refundableCents, order.price.currency)}
        </button>
      ) : null}
      <FormError error={refund.error} />
    </li>
  );
}

/** In the library: the ebooks this reader bought, which stay here when a writer takes the book or their page away. */
export function BoughtBooks() {
  const orders = useOrders().data ?? [];
  const held = orders.flatMap((order) =>
    order.book && (order.status === "paid" || order.status === "disputed")
      ? [{ order, book: order.book }]
      : [],
  );
  if (held.length === 0) return null;
  return (
    <section className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="3">
        Books you bought
      </h2>
      <ul className="cap-stack" data-gap="4">
        {held.map((b) => (
          <Bought key={b.order.id} {...b} />
        ))}
      </ul>
    </section>
  );
}
