import { ApiError } from "@foxing/client";
import {
  BAR_WORDS,
  NOBODY_TO_MESSAGE,
  useMessagePeople,
  useMessageWith,
  useStartMessage,
} from "@foxing/client/messages";
import { personName } from "@foxing/client/read-words";
import { useState } from "react";
import { useNavigate } from "react-router";
import { FormError } from "~/components/ui";

/** A first message. `to` is the reader named by a "Message" link beside their name; without it the reader picks one. */
export function NewMessage({ to }: { to: string | null }) {
  const people = useMessagePeople(!to);
  const [picked, setPicked] = useState(to ?? "");
  const asked = useMessageWith(picked, picked.length > 0);
  const start = useStartMessage();
  const navigate = useNavigate();
  const bar = asked.data?.bar ?? null;
  const list = people.data?.people ?? [];

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const body = String(new FormData(e.currentTarget).get("body") ?? "").trim();
    if (!body || !picked) return;
    const sent = await start.run({ toUserId: picked, body });
    if (sent) void navigate(`/messages/${sent.conversationId}`);
  }

  // The two already talk: the message belongs in their conversation.
  const existing = asked.data?.conversationId;

  return (
    <form onSubmit={(e) => void send(e)} className="cap-card cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="3">
        {to && asked.data ? `Message ${personName(asked.data.person)}` : "New message"}
      </h2>
      {to ? null : (
        <div className="cap-field">
          <label htmlFor="message-to" className="block fx-field-label">
            To
          </label>
          {list.length === 0 ? (
            <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
              {people.isPending
                ? "Loading..."
                : people.isError
                  ? "The list did not load. Check your connection and reload the page."
                  : NOBODY_TO_MESSAGE}
            </p>
          ) : (
            <select
              id="message-to"
              className="cap-input"
              value={picked}
              onChange={(e) => setPicked(e.target.value)}
              required
            >
              <option value="">Choose a reader</option>
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {personName(p)}
                </option>
              ))}
            </select>
          )}
        </div>
      )}
      {asked.isError ? (
        <p className="cap-text" data-face="ui" role="status">
          {asked.error instanceof ApiError && asked.error.status === 404
            ? "That reader cannot be messaged."
            : "That did not load. Check your connection and try again."}
        </p>
      ) : bar ? (
        <p className="cap-text" data-face="ui" role="status">
          {BAR_WORDS[bar]}
        </p>
      ) : picked && asked.data ? (
        <>
          <div className="cap-field">
            <label htmlFor="message-body" className="block fx-field-label">
              {existing ? "Your message" : "Your first message is a request they can accept"}
            </label>
            <textarea
              id="message-body"
              name="body"
              rows={3}
              required
              maxLength={2000}
              className="cap-input py-2 fx-full"
            />
          </div>
          <div>
            <button
              type="submit"
              className="cap-btn"
              data-variant="primary"
              disabled={start.pending}
            >
              {existing ? "Send" : "Send request"}
            </button>
          </div>
        </>
      ) : null}
      <FormError error={start.error} />
    </form>
  );
}
