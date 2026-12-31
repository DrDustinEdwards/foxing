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
import { NativeSelect } from "capsomer/react/select-native";
import { Field } from "~/components/form-fields";
import { FormError, Status } from "~/components/ui";

/** A first message. `to` is the reader named by a "Message" link beside their name; without it the reader picks one. */
export function NewMessage({ to }: { to: string | null }) {
  const people = useMessagePeople(!to);
  const [picked, setPicked] = useState(to ?? "");
  // Kept here: the box is gone while a newly picked reader is looked up.
  const [draft, setDraft] = useState("");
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
        <>
          <Status>
            {list.length > 0
              ? null
              : people.isPending
                ? "Loading..."
                : people.isError
                  ? "The list did not load. Check your connection and reload the page."
                  : NOBODY_TO_MESSAGE}
          </Status>
          {list.length === 0 ? null : (
            <Field id="message-to" label="To">
              <NativeSelect
                id="message-to"
                value={picked}
                onChange={(e) => setPicked(e.target.value)}
                required
                options={[
                  { value: "", label: "Choose a reader" },
                  ...list.map((p) => ({ value: p.id, label: `${personName(p)} (@${p.username})` })),
                ]}
              />
            </Field>
          )}
        </>
      )}
      <Status data-size={undefined} data-tone={undefined}>
        {asked.isError
          ? asked.error instanceof ApiError && asked.error.status === 404
            ? "That reader cannot be messaged."
            : "That did not load. Check your connection and try again."
          : bar
            ? BAR_WORDS[bar]
            : null}
      </Status>
      {asked.isError || bar ? null : picked && asked.data ? (
        <>
          <div className="cap-field">
            <label htmlFor="message-body" className="block fx-field-label">
              {existing ? "Your message" : "Your first message is a request they can accept"}
            </label>
            <textarea
              id="message-body"
              name="body"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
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
