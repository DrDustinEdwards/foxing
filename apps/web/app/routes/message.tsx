import {
  BAR_WORDS,
  useAnswerRequest,
  useConversation,
  useConversationMessages,
  useRemoveMessage,
  useSendMessage,
} from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import { messagesDomain } from "@foxing/core";
import type { ConversationPage, MessageItem } from "@foxing/types";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { PageShell } from "~/components/page-shell";
import { SafetyActions } from "~/components/social/safety-actions";
import { Container, FormError, Waiting } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/messages.css";
import type { Route } from "./+types/message";

export async function loader({ context, request, params }: Route.LoaderArgs) {
  const { db, viewerId } = await seatViewer(context.get(cloudflareContext).env, request);
  return { page: await gated(() => messagesDomain.openConversation(db, viewerId, params.id)) };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${personName(loaderData?.page.conversation.with ?? null)} | Foxing`);
}

function Message({ m, page }: { m: MessageItem; page: ConversationPage }) {
  const remove = useRemoveMessage();
  const them = page.conversation.with;
  return (
    <li className="cap-card cap-stack fx-message" data-gap="2" data-mine={m.mine}>
      <p className="fx-club-thread-text">{m.body}</p>
      <Waiting held={m.held} />
      <p className="fx-club-thread-caps">
        {m.mine ? "You" : personName(them)} · <Time at={m.createdAt} format="exact" />
      </p>
      <div className="cap-cluster" data-gap="4">
        {m.mine ? (
          <button
            type="button"
            className="fx-club-sections-btn"
            disabled={remove.pending}
            onClick={() => remove.fire({ messageId: m.id })}
          >
            Delete
          </button>
        ) : (
          <SafetyActions person={them} targetType="message" targetId={m.id} />
        )}
      </div>
      <FormError error={remove.error} />
    </li>
  );
}

export default function Conversation({ loaderData, params }: Route.ComponentProps) {
  const page = useConversation(params.id, loaderData.page).data;
  const { conversation, bar } = page;
  const { messages: shown, more } = useConversationMessages(page);
  const send = useSendMessage();
  const answer = useAnswerRequest();
  const navigate = useNavigate();
  const asked = conversation.state === "request_in";
  // A conversation opens at its newest message, and follows a new one down.
  const end = useRef<HTMLDivElement>(null);
  const newest = shown[shown.length - 1]?.id;
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [newest]);

  async function decline() {
    if (await answer.run({ conversationId: conversation.id, accept: false }))
      void navigate("/messages");
  }

  async function write(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const body = String(new FormData(form).get("body") ?? "").trim();
    if (body && (await send.run({ conversationId: conversation.id, body }))) form.reset();
  }

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="6">
        <div className="cap-stack" data-gap="3">
          <p>
            <Link to="/messages" className="fx-club-thread-link">
              &larr; Messages
            </Link>
          </p>
          <h1 className="fx-club-thread-title">{personName(conversation.with)}</h1>
          <SafetyActions
            person={conversation.with}
            targetType="profile"
            targetId={conversation.with?.id ?? ""}
            onBlocked={() => void navigate("/messages")}
          />
        </div>

        {more.hasNextPage ? (
          <div className="cap-stack" data-gap="2">
            <div>
              <button
                type="button"
                className="fx-club-sections-btn"
                disabled={more.isFetchingNextPage}
                onClick={() => void more.fetchNextPage()}
              >
                Earlier messages
              </button>
            </div>
            <FormError
              error={
                more.isFetchNextPageError ? "The earlier messages did not load. Try again." : null
              }
            />
          </div>
        ) : null}

        <ul className="fx-message-list" aria-label="Messages">
          {shown.map((m) => (
            <Message key={m.id} m={m} page={page} />
          ))}
        </ul>

        {asked ? (
          <div className="cap-card cap-stack" data-gap="3">
            <p className="cap-text" data-face="ui">
              {personName(conversation.with)} would like to message you. They are not told if you
              decline.
            </p>
            <div className="cap-cluster" data-gap="4">
              <button
                type="button"
                className="cap-btn"
                data-variant="primary"
                disabled={answer.pending}
                onClick={() => answer.fire({ conversationId: conversation.id, accept: true })}
              >
                Accept
              </button>
              <button
                type="button"
                className="cap-btn"
                disabled={answer.pending}
                onClick={() => void decline()}
              >
                Decline
              </button>
            </div>
            <FormError error={answer.error} />
          </div>
        ) : null}

        {bar ? (
          <p className="cap-text" data-face="ui" role="status">
            {BAR_WORDS[bar]}{" "}
            {bar === "off" || bar === "adult" ? <Link to="/messages">Messages</Link> : null}
          </p>
        ) : (
          <form onSubmit={(e) => void write(e)} className="cap-stack" data-gap="3">
            <div className="cap-field">
              <label htmlFor="message-body" className="block fx-club-thread-field">
                {asked ? "Or answer, which accepts" : "Write a message"}
              </label>
              <textarea
                id="message-body"
                name="body"
                rows={3}
                required
                maxLength={2000}
                className="cap-input py-2 fx-club-thread-input"
              />
            </div>
            <FormError error={send.error} />
            <div>
              <button
                type="submit"
                className="cap-btn"
                data-variant="primary"
                disabled={send.pending}
              >
                Send
              </button>
            </div>
          </form>
        )}
        <div ref={end} />
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };

export { ErrorBoundary } from "~/components/route-error";
