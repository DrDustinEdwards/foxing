import { STATE_WORDS, useAllConversations, useMessages } from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import { messagesDomain } from "@foxing/core";
import type { ConversationItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { MessagesSwitch } from "~/components/messages/turn-on";
import { NewMessage } from "~/components/messages/new-message";
import { PageShell } from "~/components/page-shell";
import { Container, ShowMore } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/messages.css";
import type { Route } from "./+types/messages";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context.get(cloudflareContext).env, request);
  return {
    page: await messagesDomain.listConversations(db, viewerId),
    to: new URL(request.url).searchParams.get("to"),
  };
}

export function meta() {
  return noindexPageMeta("Messages | Foxing");
}

function Row({ c }: { c: ConversationItem }) {
  return (
    <li>
      <Link to={`/messages/${c.id}`}>
        <div className="cap-card fx-message-row">
          <span className="cap-text" data-tone="ink" data-face="ui">
            {personName(c.with)}
            {c.unread > 0 ? ` · ${c.unread} new` : ""}
          </span>
          <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            {STATE_WORDS[c.state] ? `${STATE_WORDS[c.state]} · ` : ""}
            <Time at={c.lastMessageAt} format="relative" />
          </span>
        </div>
      </Link>
    </li>
  );
}

export default function Messages({ loaderData }: Route.ComponentProps) {
  const page = useMessages(loaderData.page).data;
  const { conversations, more } = useAllConversations(page);
  const requests = conversations.filter((c) => c.state === "request_in");
  const rest = conversations.filter((c) => c.state !== "request_in");

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <h1 className="fx-club-thread-title">Messages</h1>
        <MessagesSwitch on={page.on} adult={page.adult} />
        {page.on ? <NewMessage key={loaderData.to ?? ""} to={loaderData.to} /> : null}

        {requests.length > 0 ? (
          <section className="cap-stack" data-gap="4">
            <h2 className="cap-title" data-size="3">
              Requests
            </h2>
            <ul className="cap-stack" data-gap="3">
              {requests.map((c) => (
                <Row key={c.id} c={c} />
              ))}
            </ul>
          </section>
        ) : null}

        <section className="cap-stack" data-gap="4">
          <h2 className="cap-title" data-size="3">
            Conversations
          </h2>
          {rest.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
              No conversations yet.
            </p>
          ) : (
            <ul className="cap-stack" data-gap="3">
              {rest.map((c) => (
                <Row key={c.id} c={c} />
              ))}
            </ul>
          )}
          <ShowMore list={more} />
        </section>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
