// Who is in the read and who is asking: the leaders let people in, mute or remove them; the leader alone names co-leaders and sees
// the emails readers chose to share. A book club's page shows its members the same way, without the chapters and the emails.
import { useExportReadEmails, useReadEmails, useSetSeesMoney } from "@foxing/client";
import { SEAT_LISTS, SEAT_ROLE, useLeadPeople } from "@foxing/client/lead";
import type { ReadPerson, SeatStatus } from "@foxing/types";
import { ConfirmDialog, useConfirmAction } from "capsomer/react/confirm-dialog";
import confirmDialogCss from "capsomer/confirm-dialog.css?url";
import { useNow } from "capsomer/react/hooks";
import { NativeSelect } from "capsomer/react/select-native";
import { Time } from "capsomer/react/time";
import { FormError, ShowMore } from "../ui";
import { must } from "~/lib/read-form";

const nameOf = (p: ReadPerson) => p.profile?.displayName ?? p.profile?.username ?? "A reader";

export function Emails({ readId }: { readId: string }) {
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
  club = false,
}: {
  page: { read: { id: string }; leading: { waiting: number }; chapters?: unknown[] };
  isLeader: boolean;
  viewerId: string;
  /** The page is a book club's: its people are members, with no chapters to count and no emails. */
  club?: boolean;
}) {
  const readId = page.read.id;
  const total = page.chapters?.length ?? 0;
  const group = club ? "club" : "read";
  const now = useNow(60_000);
  const money = useSetSeesMoney(readId);
  const asking = useConfirmAction<{ person: ReadPerson; act: "remove" | "handOver" }>();
  const { status, setStatus, list, people, pending, error, ban, handOver, actions } =
    useLeadPeople<React.MouseEvent>({
      page,
      isLeader,
      viewerId,
      now,
      club,
      ask: (act, person, e) => asking.ask({ person, act }, e.currentTarget),
    });

  const asked = asking.subject;
  const askedName = asked ? nameOf(asked.person) : club ? "this member" : "this reader";

  return (
    <div className="cap-stack" data-gap="7">
      <link rel="stylesheet" href={confirmDialogCss} precedence="default" />
      <section className="cap-stack" data-gap="4">
        <NativeSelect
          aria-label="Show"
          value={status}
          onChange={(e) => setStatus(e.target.value as SeatStatus)}
          options={SEAT_LISTS}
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
            {people.map((p, i) => (
              <li
                key={p.userId}
                className="cap-spread fx-lead-chapter"
                data-gap="4"
                data-align="center"
              >
                <div className="cap-stack" data-gap="1">
                  <span className="cap-text">
                    {nameOf(p)}
                    {SEAT_ROLE[p.role] ? <span data-tone="dim"> · {SEAT_ROLE[p.role]}</span> : null}
                  </span>
                  {p.leading ? (
                    <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                      {status === "active" || status === "past_due" ? (
                        <>
                          {club ? null : (
                            <>
                              {p.leading.chaptersFinished} of {total} chapters finished
                              {p.leading.lastFinishedAt ? (
                                <>
                                  , the last <Time at={p.leading.lastFinishedAt} format="exact" />
                                </>
                              ) : null}
                            </>
                          )}
                          {p.leading.mutedUntil && p.leading.mutedUntil > now
                            ? club
                              ? "Muted"
                              : " · muted"
                            : ""}
                        </>
                      ) : status === "banned" ? (
                        (p.leading.banReason ?? "")
                      ) : p.leading.requestedAt ? (
                        <>
                          {status === "waitlisted" ? `${i + 1} in line, since ` : "Asked "}
                          <Time at={p.leading.requestedAt} format="exact" />
                        </>
                      ) : null}
                    </span>
                  ) : null}
                  {p.leading?.answers.map((a) => (
                    <p key={a.question} className="cap-text" data-size="small">
                      <span data-tone="dim">{a.question}</span> {a.answer}
                    </p>
                  ))}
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
                  {isLeader && status === "active" && p.role !== "owner" && p.leading ? (
                    <button
                      type="button"
                      className="cap-btn"
                      disabled={money.pending}
                      aria-pressed={p.leading.seesMoney}
                      aria-label={`Sees the earnings: ${nameOf(p)}`}
                      onClick={() =>
                        money.fire({ userId: p.userId, seesMoney: !p.leading?.seesMoney })
                      }
                    >
                      Sees the earnings
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
        <ShowMore list={list} />
        <FormError error={error} />
      </section>

      {isLeader && !club ? <Emails readId={readId} /> : null}

      <ConfirmDialog
        open={asked?.act === "remove"}
        title={`Remove ${askedName}?`}
        body={
          club
            ? [
                "They lose the club's talk and their seat in what it is reading at once, and cannot join again unless you lift the ban.",
              ]
            : [
                "They lose the book, the notes and the talk at once, and cannot join again unless you lift the ban.",
                "A paying reader is refunded for the chapters that had not opened.",
              ]
        }
        reason={{ label: "Why", note: `Kept with the ${group}. They are not shown it.` }}
        action="Remove"
        cancelLabel="Keep them"
        perform={async (reason) =>
          must(asked && (await ban.run({ readId, userId: asked.person.userId, reason })))
        }
        {...asking.props}
      />
      <ConfirmDialog
        open={asked?.act === "handOver"}
        title={`Hand the ${group} over to ${askedName}?`}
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
