// Selling a writer's finished ebook from their page: one more order, opened as a club's are (club-money.ts). What it gives its buyer is
// repositories/bought.ts and the gate's to say; how it is refunded, refund-rule.ts.
import { eq } from "drizzle-orm";
import { boughtRepo } from "../repositories";
import { books } from "../schema";
import { type Buyer, type OpenedCheckout, priceFor } from "./checkout";
import { type Ctx, sell } from "./club-money";
import { domainErrors } from "./errors";
import type { Money } from "./orders";
import { allChaptersReady, isOnPage, requireSupporter } from "./writer-page";
import { writerRow } from "./writers";

/** POST /releases/:id/checkout: buys the finished ebook from its writer's page. It is the buyer's to keep, whatever its writer does next. */
export async function startBookCheckout(
  m: Money,
  buyer: Buyer,
  bookId: string,
  ctx: Ctx,
): Promise<OpenedCheckout> {
  const [book] = await m.db.select().from(books).where(eq(books.id, bookId));
  const page = book?.addedBy && isOnPage(book) ? await writerRow(m.db, book.addedBy) : null;
  if (!page) throw domainErrors.notFound("Book not found.");
  await requireSupporter(m.db, page, buyer.userId);
  if (!book.priceCents || !(await allChaptersReady(m.db, bookId)))
    throw domainErrors.conflict("This book is not for sale.");
  if (await boughtRepo.ownsBook(m.db, bookId, buyer.userId))
    throw domainErrors.conflict("You already have this book.");
  return sell(m, buyer, page, ctx, {
    kind: "book",
    bookId,
    priceKind: "once",
    // A book is sold on the website alone: Apple lets a reader open here what they bought there.
    amountCents: priceFor(buyer, book.priceCents, true),
    name: `Ebook: ${book.title}`,
  });
}
