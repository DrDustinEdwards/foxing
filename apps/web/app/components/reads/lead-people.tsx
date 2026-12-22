// Who is in the read and who is asking: the leaders let people in, mute or remove them; the leader alone names co-leaders and sees
// the emails readers chose to share.
import {
  useApproveSeat,
  useBanSeat,
  useDeclineSeat,
  useExportReadEmails,
  useHandOverRead,
  useMuteSeat,
  useReadEmails,
  useReadPeople,
  useSetSeatRole,
  useUnbanSeat,
} from "@foxing/client";
import type { ReadPerson, SeatStatus } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useNow } from "capsomer/react/hooks";
import { NativeSelect } from "capsomer/react/select-native";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import type { LeaderPage } from "~/lib/reads.server";
import { FormError } from "../ui";
import { must } from "~/lib/read-form";

const LISTS: { value: SeatStatus; label: string }[] = [
  { value: "active", label: "With a seat" },
  { value: "requested", label: "Asking to join" },
  { value: "waitlisted", label: "On the waiting list" },
  { value: "invited", label: "Invited" },
  { value: "pending_payment", label: "Yet to pay" },
  { value: "past_due", label: "Payment problem" },
  { value: "banned", label: "Removed" },
];

const ROLE = { owner: "Leader", moderator: "Co-leader", member: "" };
const nameOf = (p: ReadPerson) => p.profile?.displayName ?? p.profile?.username ?? "A reader";

function Emails({ readId }: { readId: string }) {
  const shared = useReadEmails(readId);
  const emails = shared.data?.emails ?? [];
  const download = useExportReadEmails();

  async function save() {
    const csv = await download.run({ readId });
    if (csv === undefined) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "read-emails.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  return (
    <section className="cap-stack" data-gap="3">
      <h2 className="cap-title" data-size="4">
        Emails
      </h2>
      <p className="cap-text" data-size="small" data-tone="muted">
        {shared.isPending
          ? "Loading..."
          : shared.isError
            ? "The list did not load. Reload the page."
            : emails.length === 0
              ? "No reader has chosen to share an email with you."
              : `${emails.length} ${emails.length === 1 ? "reader has" : "readers have"} chosen to share an email with you. Each download is recorded.`}
      </p>
      {emails.length > 0 ? (
        <div>
          <button
            type="button"
            className="cap-btn"
            disabled={download.pending}
            onClick={() => void save()}
          >
            Download the list
          </button>
        </div>
      ) : null}
      <FormError error={download.error} />
    </section>
  );
}

export function LeadPeople({
  page,
  isLeader,
  viewerId,
}: {
  page: LeaderPage;
  isLeader: boolean;
  viewerId: string;
}) {
  const readId = page.read.id;
  const total = page.chapters.length;
  const [status, setStatus] = useState<SeatStatus>(
    page.leading.waiting > 0 ? "requested" : "active",
  );
  const list = useReadPeople(readId, status);
  const people = list.data?.pages.flatMap((p) => p.people) ?? [];
  const now = useNow(60_000);

  const approve = useApproveSeat();
  const decline = useDeclineSeat();
  const ban = useBanSeat();
  const unban = useUnbanSeat();
  const mute = useMuteSeat();
  const role = useSetSeatRole();
  const handOver = useHandOverRead();
  const writes = [approve, decline, ban, unban, mute, role, handOver];
  const pending = writes.some((w) => w.pending);
  const asking = useConfirmAction<{ person: ReadPerson; act: "remove" | "handOver" }>();
  /** One act at a time: an earlier act's error does not stay beside a later one that worked. */
  const fresh = (act: () => void) => () => {
    for (const w of writes) w.reset();
    act();
  };

  function actions(p: ReadPerson) {
    const seat = { readId, userId: p.userId };
    const state = p.leading?.status;
    if (state === "requested" || state === "waitlisted") {
      return [
        { label: "Let in", run: fresh(() => approve.fire(seat)) },
        { label: "Decline", run: fresh(() => decline.fire(seat)) },
      ];
    }
    if (state === "banned") return [{ label: "Lift the ban", run: fresh(() => unban.fire(seat)) }];
    // Nobody acts on the leader or on themselves, and a co-leader not on another co-leader.
    if (p.role === "owner" || p.userId === viewerId) return [];
    if (p.role === "moderator" && !isLeader) return [];
    const muted = (p.leading?.mutedUntil ?? 0) > now;
    const ask = (act: "remove" | "handOver") => (e: React.MouseEvent) =>
      fresh(() => asking.ask({ person: p, act }, e.currentTarget))();
    return [
      ...(isLeader && state === "active"
        ? [
            p.role === "moderator"
              ? { label: "Make a reader", run: fresh(() => role.fire({ ...seat, role: "member" })) }
              : {
                  label: "Make co-leader",
                  run: fresh(() => role.fire({ ...seat, role: "moderator" })),
                },
            { label: "Hand over the read", run: ask("handOver") },
          ]
        : []),
      muted
        ? { label: "Unmute", run: fresh(() => mute.fire({ ...seat, minutes: 0 })) }
        : {
            label: "Mute for a week",
            run: fresh(() => mute.fire({ ...seat, minutes: 7 * 24 * 60 })),
          },
      { label: "Remove", run: ask("remove") },
    ];
  }

  const asked = asking.subject;
  const askedName = asked ? nameOf(asked.person) : "this reader";

  return (
    <div className="cap-stack" data-gap="7">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <section className="cap-stack" data-gap="4">
        <NativeSelect
          aria-label="Show"
          value={status}
          onChange={(e) => setStatus(e.target.value as SeatStatus)}
          options={LISTS}
        />
        {people.length === 0 ? (
          <p className="cap-text" data-tone="dim">
            {list.isPending
              ? "Loading..."
              : list.isError
                ? "The list did not load. Reload the page."
                : "Nobody."}
          </p>
        ) : (
          <ul className="cap-stack" data-gap="3">
            {people.map((p) => (
              <li
                key={p.userId}
                className="cap-spread fx-lead-chapter"
                data-gap="4"
                data-align="center"
              >
                <div className="cap-stack" data-gap="1">
                  <span className="cap-text">
                    {nameOf(p)}
                    {ROLE[p.role] ? <span data-tone="dim"> · {ROLE[p.role]}</span> : null}
                  </span>
                  {p.leading ? (
                    <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                      {status === "active" || status === "past_due" ? (
                        <>
                          {p.leading.chaptersFinished} of {total} chapters finished
                          {p.leading.lastFinishedAt ? (
                            <>
                              , the last <Time at={p.leading.lastFinishedAt} format="exact" />
                            </>
                          ) : null}
                          {p.leading.mutedUntil && p.leading.mutedUntil > now ? " · muted" : ""}
                        </>
                      ) : status === "banned" ? (
                        (p.leading.banReason ?? "")
                      ) : p.leading.requestedAt ? (
                        <>
                          Asked <Time at={p.leading.requestedAt} format="exact" />
                        </>
                      ) : null}
                    </span>
                  ) : null}
                </div>
                <div className="cap-cluster" data-gap="2">
                  {actions(p).map((a) => (
                    <button
                      key={a.label}
                      type="button"
                      className="cap-btn"
                      disabled={pending}
                      aria-label={`${a.label}: ${nameOf(p)}`}
                      onClick={a.run}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
        {list.hasNextPage ? (
          <div>
            <button
              type="button"
              className="cap-btn"
              disabled={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              Show more
            </button>
          </div>
        ) : null}
        <FormError error={writes.find((w) => w.error)?.error ?? null} />
      </section>

      {isLeader ? <Emails readId={readId} /> : null}

      <ConfirmDialog
        open={asked?.act === "remove"}
        title={`Remove ${askedName}?`}
        body={[
          "They lose the book, the notes and the talk at once, and cannot join again unless you lift the ban.",
          "A paying reader is refunded for the chapters that had not opened.",
        ]}
        reason={{ label: "Why", note: "Kept with the read. The reader is not shown it." }}
        action="Remove"
        cancelLabel="Keep them"
        perform={async (reason) =>
          must(asked && (await ban.run({ readId, userId: asked.person.userId, reason })))
        }
        {...asking.props}
      />
      <ConfirmDialog
        open={asked?.act === "handOver"}
        title={`Hand the read over to ${askedName}?`}
        body={[
          `${askedName} becomes its leader and you become a co-leader.`,
          "Only they can hand it back.",
        ]}
        action="Hand it over"
        cancelLabel="Keep leading"
        perform={async () =>
          must(asked && (await handOver.run({ readId, userId: asked.person.userId })))
        }
        {...asking.props}
      />
    </div>
  );
}
