import { jsonLd, thing } from "@drdustinedwards/site-helpers/schema";
import { useShopCheckout } from "@foxing/client";
import { money } from "@foxing/client/read-words";
import { shop } from "@foxing/core";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { Container, FormError, PageHeader } from "~/components/ui";
import { listingPageHeaders } from "~/lib/loader.server";
import { openShop } from "~/lib/shop.server";
import { absoluteUrl, buildMeta } from "~/lib/seo";
import type { Route } from "./+types/shop-item";
import { requireOpen } from "~/lib/open.server";

// The Buy button is React's (app/root.tsx: hydration is opt-in).
export const handle = { hydrate: true };

export async function loader({ context, params }: Route.LoaderArgs) {
  requireOpen("shop/item/:id");
  const { printfulToken } = openShop(context);
  const id = Number(params.id);
  const product = Number.isInteger(id) && id > 0 ? await shop.getProduct(printfulToken, id) : null;
  if (!product) throw new Response("Not found", { status: 404 });
  // Prices in words are made here, so the page loads no code for them.
  const variants = product.variants.map((v) => ({ ...v, price: money(v.priceCents, "usd") }));
  return {
    product: { ...product, variants },
    shipping: money(shop.SHOP_SHIPPING_CENTS, "usd"),
    max: shop.SHOP_MAX_QUANTITY,
  };
}

export const headers = listingPageHeaders;

export function meta({ loaderData, location }: Route.MetaArgs) {
  if (!loaderData) return [{ title: "Not found | Foxing" }];
  const { name, image, variants } = loaderData.product;
  const description = `${name}, printed for you when you order it from Foxing.`;
  const prices = variants.map((v) => v.priceCents / 100);
  return [
    ...buildMeta({
      title: name,
      description,
      pathname: location.pathname,
      image: image ?? undefined,
      imageAlt: name,
    }),
    jsonLd(
      thing("Product", {
        name,
        description,
        image,
        url: absoluteUrl(location.pathname),
        offers: prices.length
          ? {
              "@type": "AggregateOffer",
              priceCurrency: "USD",
              lowPrice: Math.min(...prices),
              highPrice: Math.max(...prices),
              offerCount: prices.length,
              availability: "https://schema.org/InStock",
            }
          : undefined,
      }),
    ),
  ];
}

export default function ShopItem({ loaderData }: Route.ComponentProps) {
  const { product, shipping, max } = loaderData;
  const [variantId, setVariantId] = useState(product.variants[0]?.id);
  const checkout = useShopCheckout();
  const variant = product.variants.find((v) => v.id === variantId);
  const image = variant?.image ?? product.image;

  async function buy(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (variantId === undefined) return;
    const quantity = Number(new FormData(event.currentTarget).get("quantity"));
    const at = await checkout.run({ productId: product.id, variantId, quantity });
    if (at) window.location.assign(at.url);
  }

  return (
    <PageShell>
      <Container className="measure-prose">
        <PageHeader title={product.name} />
        {image && <img src={image} alt={product.name} width={600} height={600} />}
        {variant ? (
          <form onSubmit={(event) => void buy(event)} className="cap-stack" data-gap="5">
            <p className="cap-text" data-size="lead">
              {variant.price} plus {shipping} shipping. Sales tax is added where it applies. Ships
              within the United States.
            </p>
            <label className="cap-stack" data-gap="2">
              Style
              <select
                className="cap-input"
                value={variantId}
                onChange={(e) => setVariantId(Number(e.target.value))}
              >
                {product.variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cap-stack" data-gap="2">
              Quantity
              <input
                className="cap-input"
                type="number"
                name="quantity"
                min={1}
                max={max}
                defaultValue={1}
                required
              />
            </label>
            <FormError error={checkout.error} />
            <button
              type="submit"
              className="cap-btn"
              data-variant="primary"
              disabled={checkout.pending}
            >
              {checkout.pending ? "Opening checkout" : "Buy"}
            </button>
          </form>
        ) : (
          <p className="cap-text">Not for sale right now.</p>
        )}
      </Container>
    </PageShell>
  );
}
