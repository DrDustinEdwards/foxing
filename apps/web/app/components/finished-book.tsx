// A writer's finished ebook: buying it on their page, and what a buyer has from then on, here and in their library.
import { useOrders } from "@foxing/client";
import { priceWords } from "@foxing/client/read-words";
import { boughtBooks, useBookCheckout, useGiveBack } from "@foxing/client/writers";
import type { BookRef, WriterBook } from "@foxing/types";
import { ButtonLink, Link } from "capsomer/react/link";
import { useState } from "react";
import { AdultStep, TO_PAY } from "./adult-step";
import { RemoveButton } from "./remove-button";
import { FormError } from "./ui";
import { useCheckoutLeave } from "./update-card";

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
  const { run, pending, error } = useCheckoutLeave(useBookCheckout(book.id));
  const [asking, setAsking] = useState(false);
  if (loginHref)
    return <ButtonLink to={loginHref}>Sign in to buy the ebook, {priceWords(price)}</ButtonLink>;

  function buy() {
    setAsking(false);
    void run();
  }
  if (asking) return <AdultStep why={TO_PAY} onConfirmed={buy} />;
  return (
    <div className="cap-stack" data-gap="2" data-align="start">
      <button
        type="button"
        className="cap-btn"
        data-variant="primary"
        disabled={pending}
        onClick={() => (adult ? buy() : setAsking(true))}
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

function Bought(held: ReturnType<typeof boughtBooks>[number]) {
  const { ask, run, error } = useGiveBack(held);
  return (
    <li className="cap-stack" data-gap="2" data-align="start">
      <span className="cap-text">{held.book.title}</span>
      <BookLinks book={held.book} />
      {ask ? (
        <RemoveButton
          className="cap-btn"
          data-size="sm"
          title={ask.title}
          body={ask.body}
          action={ask.action}
          remove={run}
        >
          {ask.label}
        </RemoveButton>
      ) : null}
      <FormError error={error} />
    </li>
  );
}

/** In the library: the ebooks this reader bought, which stay here when a writer takes the book or their page away. */
export function BoughtBooks() {
  const orders = useOrders();
  const held = boughtBooks(orders.data ?? []);
  if (held.length === 0 && !orders.isError) return null;
  return (
    <section className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="3">
        Books you bought
      </h2>
      <FormError error={orders.isError ? "Your books did not load. Reload the page." : null} />
      <ul className="cap-stack" data-gap="4">
        {held.map((b) => (
          <Bought key={b.order.id} {...b} />
        ))}
      </ul>
    </section>
  );
}
