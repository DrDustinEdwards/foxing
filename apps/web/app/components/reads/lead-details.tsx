// A read's own fields, its join link, and the ways it ends. The leader changes everything; a co-leader the About text.
import {
  changedFields,
  fieldsProblem,
  useCancelRead,
  useDeleteRead,
  useFinishRead,
  usePauseRead,
  useRotateInviteCode,
  useStartNextRead,
  useUpdateRead,
} from "@foxing/client";
import type { UpdateReadInput } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useBrowserZone, useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { LeaderPage } from "~/lib/reads.server";
import { SubmitRow } from "../settings/settings-card";
import { FormError } from "../ui";
import { formFields, must } from "~/lib/read-form";
import { AboutField, Field, ReadFields } from "./read-fields";

function DetailsForm({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const { read } = page;
  const update = useUpdateRead();
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const zone = useBrowserZone(read.timezone);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const form = new FormData(e.currentTarget);
    const typed = formFields(form);
    // A co-leader's form has the About text alone, so only that is checked and sent.
    const wrong = isLeader ? fieldsProblem(typed) : null;
    setProblem(wrong);
    if (wrong) return;
    const about = typed.about || null;
    const fields: UpdateReadInput = isLeader
      ? { ...changedFields(typed, read), ...(form.get("moveZone") === "on" && { timezone: zone }) }
      : about === read.about
        ? {}
        : { about };
    // Nothing changed is already saved.
    if (Object.keys(fields).length === 0 || (await update.run({ readId: read.id, ...fields }))) {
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
          <input type="checkbox" name="moveZone" className="fx-club-new-input-2" />
          Move the read to my time zone, {zone.replaceAll("_", " ")}
        </label>
      ) : null}
      {isLeader && page.chapters.length > 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          A new first day, time, pace or zone does not move chapters that already have a date: use
          "Set the dates from the pace" under Schedule. Turning on self-paced in a published read
          opens every chapter at once.
        </p>
      ) : null}
      <SubmitRow
        disabled={update.pending}
        pending={update.pending}
        label="Save"
        pendingLabel="Saving..."
        done={saved ? "Saved." : null}
        error={problem ?? update.error}
      />
    </form>
  );
}

function JoinLink({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const rotate = useRotateInviteCode();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState<boolean | null>(null);
  const code = page.leading.joinCode;
  // A draft's link opens nothing yet, and an ended read takes nobody.
  if (!code || !page.read.publishedAt || isOver(page)) return null;
  const link = `${hydrated ? window.location.origin : "https://foxing.app"}/join/${code}`;
  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Join link
      </h2>
      <p className="cap-text" data-size="small" data-face="ui">
        {link}
      </p>
      <div className="cap-cluster" data-gap="3" data-align="center">
        <button
          type="button"
          className="cap-btn"
          disabled={!hydrated}
          onClick={() =>
            void navigator.clipboard.writeText(link).then(
              () => setCopied(true),
              () => setCopied(false),
            )
          }
        >
          {copied ? "Copied" : "Copy"}
        </button>
        {isLeader ? (
          <button
            type="button"
            className="cap-btn"
            data-variant="quiet"
            disabled={rotate.pending}
            onClick={() => {
              setCopied(null);
              rotate.fire({ readId: page.read.id });
            }}
          >
            Make a new link
          </button>
        ) : null}
      </div>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
        {copied === false
          ? "Your browser did not allow the copy: select the link and copy it."
          : isLeader
            ? "A new link stops the old one working."
            : ""}
      </p>
      <FormError error={rotate.error} />
    </section>
  );
}

const isOver = (page: LeaderPage) => !!(page.read.finishedAt ?? page.read.cancelledAt); // codespell:ignore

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

type Ending = "finish" | "cancel" | "delete";

const ENDINGS: Record<Ending, { title: string; body: string[]; action: string }> = {
  finish: {
    title: "Finish this read?",
    body: [
      "No more chapters open and nobody new can join, unless it is self-paced.",
      "Its readers keep the book, their notes and the talk.",
    ],
    action: "Finish the read",
  },
  cancel: {
    title: "Cancel this read?",
    body: [
      "Every seat ends now and the readers are told.",
      "Paying readers are refunded for the chapters that had not opened.",
      "This cannot be undone.",
    ],
    action: "Cancel the read",
  },
  delete: {
    title: "Delete this draft?",
    body: ["The draft and its schedule are deleted. This cannot be undone."],
    action: "Delete the draft",
  },
};

/** Finish and cancel end a published read; a draft is deleted. */
function Endings({ page }: { page: LeaderPage }) {
  const { read } = page;
  const navigate = useNavigate();
  const finish = useFinishRead();
  const cancel = useCancelRead();
  const remove = useDeleteRead();
  const confirm = useConfirmAction<Ending>();

  async function perform(ending: Ending) {
    const readId = read.id;
    if (ending === "finish") must(await finish.run({ readId }));
    if (ending === "cancel") must(await cancel.run({ readId }));
    if (ending === "delete") {
      must(await remove.run({ readId }));
      void navigate("/clubs");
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
        {(read.publishedAt ? (["finish", "cancel"] as const) : (["delete"] as const)).map(
          (kind) => (
            <button
              key={kind}
              type="button"
              className="cap-btn"
              data-variant={kind === "finish" ? undefined : "danger"}
              onClick={(e) => confirm.ask(kind, e.currentTarget)}
            >
              {ENDINGS[kind].action}
            </button>
          ),
        )}
      </div>
      <FormError error={finish.error ?? cancel.error ?? remove.error} />
      <ConfirmDialog
        open={ending !== null}
        {...ENDINGS[ending ?? "finish"]}
        cancelLabel="Keep it"
        perform={() => perform(ending ?? "finish")}
        {...confirm.props}
      />
    </section>
  );
}

export function LeadDetails({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const { read } = page;
  const over = isOver(page);
  return (
    <div className="cap-stack" data-gap="8">
      <DetailsForm page={page} isLeader={isLeader} />
      <JoinLink page={page} isLeader={isLeader} />
      {read.publishedAt && !over && !read.selfPaced ? <Pause readId={read.id} /> : null}
      {isLeader && !over ? <Endings page={page} /> : null}
      {isLeader && read.publishedAt ? <NextRead page={page} /> : null}
    </div>
  );
}
