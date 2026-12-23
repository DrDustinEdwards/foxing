// What a read or a club asks of a person before they join: its rules, agreed to with a tick, and an answer to each of the leader's
// questions. And what it says to them once they are in: the leader's welcome, shown until they close it.
import { useJoinAsks } from "@foxing/client/book-clubs";
import type { JoinReadInput } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { ButtonLink } from "capsomer/react/link";
import { useState } from "react";

/**
 * The asks as form fields, and what was entered. `ready` is false until every question has an answer and the rules are agreed to,
 * and while the asks are still loading: the join button waits on it.
 */
export function useJoinAsksForm(idOrSlug: string, code?: string) {
  return useAsksForm(useJoinAsks(idOrSlug, code).data);
}

/** The rules and questions as a form. `ready` once they are agreed to and answered; nothing is ready before they are known. */
export function useAsksForm(asks: { rules: string | null; questions: string[] } | undefined) {
  const [agree, setAgree] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const questions = asks?.questions ?? [];
  const ready =
    !!asks && (!asks.rules || agree) && questions.every((_, i) => (answers[i] ?? "").trim());
  const input: JoinReadInput = {
    ...(questions.length > 0 && { answers: questions.map((_, i) => answers[i] ?? "") }),
    ...(asks?.rules && { agreeRules: agree }),
  };
  const fields =
    asks && (asks.rules || questions.length > 0) ? (
      <div className="cap-stack" data-gap="4">
        {asks.rules ? (
          <div className="cap-stack" data-gap="3">
            <h3 className="group-label">Rules</h3>
            <p className="fx-club-detail-text">{asks.rules}</p>
            <label className="cap-cluster" data-gap="3">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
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
              value={answers[i] ?? ""}
              onChange={(e) =>
                setAnswers((old) =>
                  questions.map((_, j) => (j === i ? e.target.value : (old[j] ?? ""))),
                )
              }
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
  return { fields, input, ready };
}

const seenKey = (id: string) => `foxing:welcome:${id}`;

const NEW_MEMBER_MS = 14 * 86_400_000;

/**
 * The leader's welcome, at the top of the page for a new member until they close it. Closing is kept on the device, so it is offered
 * only in a member's first two weeks: a phone bought a year on does not welcome them again.
 */
export function Welcome({ id, joinedAt }: { id: string; joinedAt: number | null }) {
  const welcome = useJoinAsks(id).data?.welcome;
  const hydrated = useHydrated();
  const [closed, setClosed] = useState(false);
  const [now] = useState(() => Date.now());
  const isNew = joinedAt !== null && now - joinedAt < NEW_MEMBER_MS;
  if (!welcome || !isNew || !hydrated || closed || localStorage.getItem(seenKey(id))) return null;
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
