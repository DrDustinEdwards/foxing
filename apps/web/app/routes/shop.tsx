import { shop } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, EntityCard, PageHeader, TagPill } from "~/components/ui";
import { listingPageHeaders } from "~/lib/loader.server";
import { openShop } from "~/lib/shop.server";
import { buildMeta } from "~/lib/seo";
import type { Route } from "./+types/shop";
import { requireOpen } from "~/lib/open.server";

export async function loader({ context, params }: Route.LoaderArgs) {
  requireOpen("shop");
  const { printfulToken } = openShop(context);
  const theme = shop.SHOP_THEMES.find((t) => t.slug === params.theme) ?? null;
  if (params.theme && !theme) throw new Response("Not found", { status: 404 });
  const all = await shop.listProducts(printfulToken);
  return {
    theme,
    // Only shelves with something on them are offered.
    themes: shop.SHOP_THEMES.filter((t) => all.some((p) => p.theme === t.slug)),
    products: theme ? all.filter((p) => p.theme === theme.slug) : all,
  };
}

export const headers = listingPageHeaders;

export function meta({ loaderData, location }: Route.MetaArgs) {
  return buildMeta({
    title: loaderData?.theme ? `${loaderData.theme.name} shop` : "Shop",
    description: "Foxing merch for readers, shelved by the kind of story you love.",
    pathname: location.pathname,
  });
}

export default function Shop({ loaderData }: Route.ComponentProps) {
  const { theme, themes, products } = loaderData;
  return (
    <PageShell>
      <Container>
        <PageHeader title={theme?.name ?? "Shop"} lede={theme?.blurb}>
          <nav aria-label="Shelves" className="cap-cluster" data-gap="3">
            <TagPill to="/shop">All</TagPill>
            {themes.map((t) => (
              <TagPill key={t.slug} to={`/shop/${t.slug}`}>
                {t.name}
              </TagPill>
            ))}
          </nav>
        </PageHeader>
        {products.length === 0 ? (
          <EmptyState title="Nothing on this shelf yet." />
        ) : (
          <div className="fx-card-grid">
            {products.map((p) => (
              <EntityCard key={p.id} to={`/shop/item/${p.id}`}>
                {p.image && <img src={p.image} alt="" loading="lazy" width={300} height={300} />}
                <h2 className="fx-awards-title">{p.name}</h2>
              </EntityCard>
            ))}
          </div>
        )}
      </Container>
    </PageShell>
  );
}
