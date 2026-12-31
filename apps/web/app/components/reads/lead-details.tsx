// A read's own fields, its join link, and the ways it ends. The leader changes everything; a co-leader the About text.
import { useReopenRead } from "@foxing/client/book-clubs";
import {
  useAskRefunds,
  useCancelRead,
  useDeleteRead,
  useFinishRead,
  usePauseRead,
  useStartNextRead,
  useUpdateRead,
} from "@foxing/client";
import { changedFields, fieldsOfRead, fieldsProblem } from "@foxing/client/read-form";
import {
  type LeaderPage,
  ENDING_LABELS,
  endingWords,
  leadFacts,
  type ReadEnding,
  readEndings,
} from "@foxing/client/lead";
import type { RefundsDue, UpdateReadInput } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useBrowserZone } from "capsomer/react/hooks";
import { useState } from "react";
import { useNavigate } from "react-router";
import { SubmitRow } from "../settings/settings-card";
import { FormError } from "../ui";
import { formFields, must } from "~/lib/read-form";
import { JoinLink } from "./join-link";
import { Field } from "../form-fields";
import { AboutField, ReadFields } from "./read-fields";
import "~/styles/clubs.css";

function DetailsForm({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const { read } = page;
  const update = useUpdateRead();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const zone = useBrowserZone(read.timezone);
  // What the form was filled with, then what it last saved.
  const [seeded, setSeeded] = useState(() => fieldsOfRead(read));

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const { elements } = e.currentTarget;
    const form = new FormData(e.currentTarget);
    const typed = formFields(form, seeded, (name) => !!elements.namedItem(name));
    // A co-leader's form has the About text alone, so only that is checked and sent.
    const wrong = isLeader ? fieldsProblem(typed) : null;
    setProblem(wrong);
    if (wrong) return;
    const about = typed.about || null;
    const fields: UpdateReadInput = isLeader
      ? {
          ...changedFields(typed, seeded),
          ...(form.get("moveZone") === "on" && { timezone: zone }),
        }
      : about === (seeded.about.trim() || null)
        ? {}
        : { about };
    // Nothing changed is already saved.
    if (Object.keys(fields).length === 0 || (await update.run({ readId: read.id, ...fields }))) {
      setSeeded(typed);
      setSaved(true);
    }
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
      {isLeader ? (
        <ReadFields
          read={read}
          bookFixed={!!read.publishedAt}
          hasChapters={page.chapters.length > 0}
        />
      ) : (
        <AboutField about={read.about} />
      )}
      {isLeader && zone !== read.timezone ? (
        <label className="cap-text cap-cluster" data-size="small" data-face="ui" data-gap="3">
          <input type="checkbox" name="moveZone" className="fx-tick" />
          Move the read to my time zone, {zone.replaceAll("_", " ")}
        </label>
      ) : null}
      {isLeader && page.chapters.length > 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          A new first day, time, pace, or zone does not move chapters that already have a date: use
          "Set the dates from the pace" under Schedule. Turning on self-paced in a published read
          opens every chapter at once.
        </p>
      ) : null}
      <SubmitRow
        pending={update.pending}
        label="Save"
        pendingLabel="Saving..."
        done={saved ? "Saved." : null}
        error={problem ?? update.error}
      />
    </form>
  );
}

function Pause({ readId }: { readId: string }) {
  const pause = usePauseRead();
  const [paused, setPaused] = useState(false);

  async function onPause(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPaused(false);
    const days = Number(new FormData(e.currentTarget).get("days"));
    if (await pause.run({ readId, days })) setPaused(true);
  }

  return (
    <form onSubmit={(e) => void onPause(e)} className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Pause
      </h2>
      <p className="cap-text" data-size="small" data-tone="muted">
        Every chapter that has not opened moves later, and the readers are told.
      </p>
      <div className="cap-cluster" data-gap="3" data-align="end">
        <Field id="days" label="Days">
          <input
            id="days"
            name="days"
            type="number"
            min={1}
            max={365}
            required
            defaultValue={7}
            className="cap-input py-2 fx-lead-short"
          />
        </Field>
        <button type="submit" className="cap-btn" disabled={pause.pending}>
          {pause.pending ? "Moving..." : "Move the dates"}
        </button>
      </div>
      {paused ? (
        <p className="cap-text" data-size="small" data-tone="dim" role="status">
          Moved.
        </p>
      ) : null}
      <FormError error={pause.error} />
    </form>
  );
}

/** "Start the next read with these people": a draft that invites every seat of this one. */
function NextRead({ page }: { page: LeaderPage }) {
  const navigate = useNavigate();
  const next = useStartNextRead();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const title = String(new FormData(e.currentTarget).get("nextTitle") ?? "").trim();
    const made = await next.run({ readId: page.read.id, title });
    if (made) void navigate(`/reads/${made.read.slug ?? made.read.id}/lead`);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Start the next read with these people
      </h2>
      <p className="cap-text" data-size="small" data-tone="muted">
        A new draft. Everyone with a seat here is invited to it when you publish.
      </p>
      <div className="cap-cluster" data-gap="3" data-align="end">
        <Field id="nextTitle" label="Its title">
          <input
            id="nextTitle"
            name="nextTitle"
            required
            maxLength={120}
            className="cap-input py-2"
          />
        </Field>
        <button type="submit" className="cap-btn" disabled={next.pending}>
          {next.pending ? "Starting..." : "Start the draft"}
        </button>
      </div>
      <FormError error={next.error} />
    </form>
  );
}

/** Finish and cancel end a published read; a draft is deleted. */
function Endings({ page }: { page: LeaderPage }) {
  const { read } = page;
  const navigate = useNavigate();
  const finish = useFinishRead();
  const cancel = useCancelRead();
  const remove = useDeleteRead();
  const refunds = useAskRefunds();
  const confirm = useConfirmAction<{ kind: ReadEnding; due: RefundsDue | null }>();

  // "working" while the refunds are worked out, "failed" when the answer did not come.
  const [preview, setPreview] = useState<"working" | "failed" | null>(null);

  async function ask(kind: ReadEnding, button: HTMLElement) {
    if (preview === "working") return;
    let due: RefundsDue | null = null;
    if (kind !== "delete") {
      setPreview("working");
      due = await refunds(read.id, kind === "cancel" ? "canceled" : "finished");
      // No answer reads the same as "nothing goes back", so a read with a price is not ended on it.
      setPreview(!due && read.price ? "failed" : null);
      if (!due && read.price) return;
    }
    confirm.ask({ kind, due }, button);
  }

  async function perform(ending: ReadEnding) {
    const readId = read.id;
    if (ending === "finish") must(await finish.run({ readId }));
    if (ending === "cancel") must(await cancel.run({ readId }));
    if (ending === "delete") {
      must(await remove.run({ readId }));
      void navigate("/reads");
    }
  }

  const ending = confirm.subject;
  return (
    <section className="cap-stack" data-gap="4">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <h2 className="cap-title" data-size="4">
        End
      </h2>
      <div className="cap-cluster" data-gap="3">
        {readEndings(read).map((kind) => (
          <button
            key={kind}
            type="button"
            className="cap-btn"
            data-variant={kind === "finish" ? undefined : "danger"}
            // Not `disabled`, which drops focus: the dialog hands focus back to this button.
            aria-disabled={preview === "working"}
            onClick={(e) => void ask(kind, e.currentTarget)}
          >
            {ENDING_LABELS[kind]}
          </button>
        ))}
      </div>
      <FormError
        error={
          finish.error ??
          cancel.error ??
          remove.error ??
          (preview === "failed" ? "Could not work out the refunds. Try again." : null)
        }
      />
      <ConfirmDialog
        open={ending !== null}
        {...endingWords(ending?.kind ?? "finish", read, ending?.due ?? null)}
        cancelLabel="Keep it"
        perform={() => perform(ending?.kind ?? "finish")}
        {...confirm.props}
      />
    </section>
  );
}

/** A finished read opens again: its seats are as they were, and people can join. */
function Reopen({ readId }: { readId: string }) {
  const reopen = useReopenRead();
  return (
    <section className="cap-stack" data-gap="3" data-align="start">
      <h2 className="cap-title" data-size="4">
        Reopen this read
      </h2>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        Everyone keeps their seat and the talk, and people can join again.
      </p>
      <button
        type="button"
        className="cap-btn"
        disabled={reopen.pending}
        onClick={() => reopen.fire({ readId })}
      >
        {reopen.pending ? "Reopening..." : "Reopen the read"}
      </button>
      <FormError error={reopen.error} />
    </section>
  );
}

export function LeadDetails({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const { pauses, ends, continues, joinCode } = leadFacts(page);
  return (
    <div className="cap-stack" data-gap="8">
      <DetailsForm page={page} isLeader={isLeader} />
      {joinCode ? (
        <JoinLink
          readId={page.read.id}
          name={page.read.title}
          code={joinCode}
          isLeader={isLeader}
        />
      ) : null}
      {pauses ? <Pause readId={page.read.id} /> : null}
      {ends ? <Endings page={page} /> : null}
      {/* A read with monthly seats cannot be reopened; its way on is the next read, below. */}
      {isLeader &&
      page.read.finishedAt &&
      page.read.state === "finished" &&
      page.read.price?.kind !== "monthly" ? (
        <Reopen readId={page.read.id} />
      ) : null}
      {continues ? <NextRead page={page} /> : null}
    </div>
  );
}
