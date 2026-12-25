import { PageShell } from "~/components/page-shell";
import { Container, PageHeader } from "~/components/ui";
import { HELLO_EMAIL } from "~/lib/origins";
import { openShop } from "~/lib/shop.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/shop-thanks";
import { requireOpen } from "~/lib/open.server";

export function loader({ context }: Route.LoaderArgs) {
  requireOpen("shop/thanks");
  openShop(context);
  return null;
}

export function meta({ location }: Route.MetaArgs) {
  return buildMeta({
    title: "Order received",
    description: "Your Foxing order.",
    pathname: location.pathname,
    noindex: true,
  });
}

export default function ShopThanks() {
  return (
    <PageShell>
      <Container className="measure-prose">
        <PageHeader
          title="Order received"
          lede="Your receipt comes by email. Each item is printed for you, then shipped."
        />
        <p className="cap-text">
          Questions? Email{" "}
          <a href={`mailto:${HELLO_EMAIL}`} className="link">
            {HELLO_EMAIL}
          </a>
          .
        </p>
      </Container>
    </PageShell>
  );
}
