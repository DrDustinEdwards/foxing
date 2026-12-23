import { PageShell } from "~/components/page-shell";
import { ListForm } from "~/components/social/list-form";
import { Container, PageHeader } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/list-new";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { profile } = await requireProfile(context, request);
  return { username: profile.username };
}

export function meta() {
  return noindexPageMeta("New list | Foxing");
}

export default function ListNew({ loaderData }: Route.ComponentProps) {
  return (
    <PageShell>
      <Container>
        <PageHeader title="New reading list" />
        <ListForm mode="create" redirectTo={`/u/${loaderData.username}`} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
