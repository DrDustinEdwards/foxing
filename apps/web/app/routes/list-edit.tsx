import { socialRepo } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { ListForm, RemoveList } from "~/components/social/list-form";
import { Container, PageHeader } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/list-edit";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  const list = await socialRepo.getListById(db, params.id);
  if (!list || list.userId !== user.id) throw new Response("Not found", { status: 404 });
  return {
    list: {
      id: list.id,
      title: list.title,
      description: list.description,
      isPublic: list.isPublic,
    },
  };
}

export function meta() {
  return noindexPageMeta("Edit list | Foxing");
}

export default function ListEdit({ loaderData }: Route.ComponentProps) {
  const { list } = loaderData;
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <PageHeader title="Edit list" />
        <ListForm
          mode="edit"
          listId={list.id}
          redirectTo={`/lists/${list.id}`}
          initial={{ title: list.title, description: list.description, isPublic: list.isPublic }}
        />
        <RemoveList id={list.id} title={list.title} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
