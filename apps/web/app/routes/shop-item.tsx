import { shop } from "@foxing/core";
import { useState } from "react";
import { data } from "react-router";
import { PageShell } from "~/components/page-shell";
import { Container, FormError, PageHeader } from "~/components/ui";
import { openShop, price } from "~/lib/shop.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/shop-item";

// The Buy button is React's (app/root.tsx: hydration is opt-in).
export const handle = { hydrate: true };

export async function loader({ context, params }: Route.LoaderArgs) {
  const { printfulToken } = openShop(context);
  const id = Number(params.id);
  const product = Number.isInteger(id) && id > 0 ? await shop.getProduct(printfulToken, id) : null;
  if (!product) throw data(null, { status: 404 });
  return {
    product: {
      ...product,
      variants: product.variants.map((v) => ({ ...v, price: price(v.priceCents) })),
    },
    shipping: price(shop.SHOP_SHIPPING_CENTS),
  };
}

export function meta({ loaderData, location }: Route.MetaArgs) {
  return buildMeta({
    title: loaderData?.product.name ?? "Shop",
    description: "Foxing merch for readers.",
    pathname: location.pathname,
  });
}

export default function ShopItem({ loaderData }: Route.ComponentProps) {
  const { product, shipping } = loaderData;
  const [variantId, setVariantId] = useState(product.variants[0]?.id);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const variant = product.variants.find((v) => v.id === variantId);
  const image = variant?.image ?? product.image;

  async function buy(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = Number(new FormData(event.currentTarget).get("quantity"));
    setBusy(true);
    setProblem(null);
    const res = await fetch("/api/v1/shop/checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId: product.id, variantId, quantity }),
    }).catch(() => null);
    if (res?.ok) {
      window.location.assign(((await res.json()) as { url: string }).url);
      return;
    }
    setProblem("Checkout did not open. Please try again.");
    setBusy(false);
  }

  return (
    <PageShell>
      <Container className="measure-prose">
        <PageHeader title={product.name} />
        {image && <img src={image} alt={product.name} width={600} height={600} />}
        {variant ? (
          <form onSubmit={(event) => void buy(event)} className="cap-stack" data-gap="5">
            <p className="cap-text" data-size="lead">
              {variant.price} plus {shipping} shipping. Ships within the United States.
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
                max={10}
                defaultValue={1}
                required
              />
            </label>
            <FormError error={problem} />
            <button type="submit" className="cap-btn" data-variant="primary" disabled={busy}>
              {busy ? "Opening checkout" : "Buy"}
            </button>
          </form>
        ) : (
          <p className="cap-text">Not for sale right now.</p>
        )}
      </Container>
    </PageShell>
  );
}
