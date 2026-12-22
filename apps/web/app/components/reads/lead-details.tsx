// A read's own fields, its join link, and the ways it ends. The leader changes everything; a co-leader the About text.
import {
  useCancelRead,
  useDeleteRead,
  useFinishRead,
  usePauseRead,
  useRotateInviteCode,
  useUpdateRead,
} from "@foxing/client";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useHydrated } from "capsomer/react/hooks";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { LeaderPage } from "~/lib/reads.server";
import { SubmitRow } from "../settings/settings-card";
import { FormError } from "../ui";
import { Field, ReadFields, readFieldsFrom } from "./read-fields";

function DetailsForm({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const { read } = page;
  const update = useUpdateRead();
  const [saved, setSaved] = useState(false);
  const hydrated = useHydrated();
  const zone = hydrated ? Intl.DateTimeFormat().resolvedOptions().timeZone : read.timezone;

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaved(false);
    const form = new FormData(e.currentTarget);
    const fields = isLeader
      ? { ...readFieldsFrom(form), ...(form.get("moveZone") === "on" && { timezone: zone }) }
      : { about: String(form.get("about") ?? "").trim() || null };
    if (await update.run({ readId: read.id, ...fields })) setSaved(true);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
      {isLeader ? (
        <ReadFields read={read} bookFixed={read.state !== "draft"} />
      ) : (
        <Field id="about" label="About">
          <textarea
            id="about"
            name="about"
            rows={4}
            maxLength={5000}
            defaultValue={read.about ?? ""}
            className="cap-input py-2 fx-club-new-input"
          />
        </Field>
      )}
      {isLeader && zone !== read.timezone ? (
        <label className="cap-text cap-cluster" data-size="small" data-face="ui" data-gap="3">
          <input type="checkbox" name="moveZone" className="fx-club-new-input-2" />
          Move the read to my time zone, {zone.replaceAll("_", " ")}
        </label>
      ) : null}
      <SubmitRow
        disabled={update.pending}
        pending={update.pending}
        label="Save"
        pendingLabel="Saving..."
        done={saved ? "Saved." : null}
        error={update.error}
      />
    </form>
  );
}

function JoinLink({ page, isLeader }: { page: LeaderPage; isLeader: boolean }) {
  const rotate = useRotateInviteCode();
  const hydrated = useHydrated();
  const [copied, setCopied] = useState(false);
  const code = page.leading.joinCode;
  if (!code) return null;
  const link = `${hydrated ? window.location.origin : "https://foxing.app"}/join/${code}`;
  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Join link
      </h2>
      <p className="cap-text" data-size="small" data-face="ui">
        {link}
      </p>
      <div className="cap-cluster" data-gap="3">
        <button
          type="button"
          className="cap-btn"
          disabled={!hydrated}
          onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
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
              setCopied(false);
              rotate.fire({ readId: page.read.id });
            }}
          >
            Make a new link
          </button>
        ) : null}
      </div>
      <FormError error={rotate.error} />
    </section>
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

/** Pause moves every chapter that has not opened; finish, cancel and delete end the read. */
function Endings({ page }: { page: LeaderPage }) {
  const { read } = page;
  const navigate = useNavigate();
  const pause = usePauseRead();
  const finish = useFinishRead();
  const cancel = useCancelRead();
  const remove = useDeleteRead();
  const confirm = useConfirmAction<Ending>();
  const [paused, setPaused] = useState(false);
  const live = read.state === "open" || read.state === "running";

  async function perform(ending: Ending) {
    const readId = read.id;
    if (ending === "finish") await finish.run({ readId });
    if (ending === "cancel") await cancel.run({ readId });
    if (ending === "delete" && (await remove.run({ readId }))) void navigate("/clubs");
  }

  async function onPause(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPaused(false);
    const days = Number(new FormData(e.currentTarget).get("days"));
    if (await pause.run({ readId: read.id, days })) setPaused(true);
  }

  if (read.state === "finished" || read.state === "cancelled") return null; // codespell:ignore
  const ending = confirm.subject;
  return (
    <section className="cap-stack" data-gap="4">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      {live && !read.selfPaced ? (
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
      ) : null}

      <h2 className="cap-title" data-size="4">
        End
      </h2>
      <div className="cap-cluster" data-gap="3">
        {(live ? (["finish", "cancel"] as const) : (["delete"] as const)).map((kind) => (
          <button
            key={kind}
            type="button"
            className="cap-btn"
            data-variant={kind === "finish" ? undefined : "danger"}
            onClick={(e) => confirm.ask(kind, e.currentTarget)}
          >
            {ENDINGS[kind].action}
          </button>
        ))}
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
  return (
    <div className="cap-stack" data-gap="8">
      <DetailsForm page={page} isLeader={isLeader} />
      <JoinLink page={page} isLeader={isLeader} />
      {isLeader ? <Endings page={page} /> : null}
    </div>
  );
}
