import { clubMoneyDomain, createDb } from "@foxing/core";
import { redirect, useNavigate } from "react-router";
import { ClaimGift } from "~/components/clubs/club-money";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/gift";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const gift = await clubMoneyDomain.giftPreview(createDb(env.DB), params.code, user.id);
  if (!gift) throw new Response("Gift not found", { status: 404 });
  // Their own gift, already taken: straight to the page it opened.
  if (gift.claimed) throw redirect(gift.path);
  return { code: params.code, gift };
}

export function meta() {
  return noindexPageMeta("A gift for you | Foxing");
}

export default function Gift({ loaderData }: Route.ComponentProps) {
  const { code, gift } = loaderData;
  const navigate = useNavigate();
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="5">
        <h1 className="cap-title" data-size="1">
          A place in {gift.name}
        </h1>
        <p className="cap-text">Someone paid for your place. Take it and you are in.</p>
        <ClaimGift code={code} asked={gift} onClaimed={() => void navigate(gift.path)} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
