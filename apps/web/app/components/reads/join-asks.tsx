// What a read or a club asks of a person before they join: its rules, agreed to with a tick, and an answer to each of the leader's
// questions. And what it says to them once they are in: the leader's welcome, shown until they close it.
import { type Asked, useAnswers, useJoinAsks, useWelcome } from "@foxing/client/book-clubs";
import { useHydrated } from "capsomer/react/hooks";
import { ButtonLink } from "capsomer/react/link";
import { useState } from "react";

/** The asks as form fields, with what was entered (`useAnswers`). */
export function useJoinAsksForm(idOrSlug: string, code?: string) {
  return useAsksForm(useJoinAsks(idOrSlug, code));
}

/** The same form for asks that came with the page (a gift's link). */
export function useAsksForm(asked: Asked) {
  const asks = useAnswers(asked);
  const { rules, questions } = asks;
  const fields =
    rules || questions.length > 0 ? (
      <div className="cap-stack" data-gap="4">
        {rules ? (
          <div className="cap-stack" data-gap="3">
            <h3 className="group-label">Rules</h3>
            <p className="fx-club-detail-text">{rules}</p>
            <label className="cap-cluster" data-gap="3">
              <input
                type="checkbox"
                checked={asks.agree}
                onChange={(e) => asks.setAgree(e.target.checked)}
              />
              <span className="cap-text" data-size="small" data-face="ui">
                I agree to these rules
              </span>
            </label>
          </div>
        ) : null}
        {questions.map((question, i) => (
          <label key={question} className="cap-stack" data-gap="2">
            <span className="group-label">{question}</span>
            <textarea
              rows={2}
              maxLength={1000}
              value={asks.answers[i]}
              onChange={(e) => asks.answer(i, e.target.value)}
              className="cap-input py-2 fx-club-new-input"
            />
          </label>
        ))}
        {questions.length > 0 ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Only the leaders see your answers.
          </p>
        ) : null}
      </div>
    ) : null;
  return { fields, input: asks.input, ready: asks.ready, error: asks.error };
}

const seenKey = (id: string) => `foxing:welcome:${id}`;

/** The leader's welcome (`useWelcome`), at the top of the page. */
export function Welcome({ id, joinedAt }: { id: string; joinedAt: number | null }) {
  const welcome = useWelcome(id, joinedAt);
  const hydrated = useHydrated();
  const [closed, setClosed] = useState(false);
  if (!welcome || !hydrated || closed || localStorage.getItem(seenKey(id))) return null;
  return (
    <aside className="cap-card cap-stack" data-gap="3" aria-label="Welcome">
      <h2 className="cap-title" data-size="4">
        Welcome
      </h2>
      <p className="fx-club-detail-text">{welcome}</p>
      <button
        type="button"
        className="cap-btn"
        data-size="sm"
        onClick={() => {
          localStorage.setItem(seenKey(id), "1");
          setClosed(true);
        }}
      >
        Got it
      </button>
    </aside>
  );
}

/** In place of the join button for a visitor who is not signed in. */
export function SignInToJoin({ href }: { href: string }) {
  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <ButtonLink to={href} variant="primary">
        Sign in to join
      </ButtonLink>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        You join with a Foxing account. Making one is free.
      </p>
    </div>
  );
}
