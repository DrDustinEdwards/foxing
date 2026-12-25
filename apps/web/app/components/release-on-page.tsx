// How a release reaches readers: the KDP Select question first, then its place on the writer's page and whether others may pick it for a
// read. A chapter that has opened keeps its day; the server holds that rule and this screen only shows it.
import { useUpdateRelease } from "@foxing/client";
import { useSetReleasePage } from "@foxing/client/writers";
import type { ReleasePage } from "@foxing/types";
import { cents } from "@foxing/client/read-form";
import { BOOK_SHARE_PERCENT } from "@foxing/core/billing/config";
import { useHydrated, useNow } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { Time } from "capsomer/react/time";
import { useState } from "react";
import { fromDateField, toField } from "~/lib/read-form";
import { Field } from "./form-fields";
import { FormError } from "./ui";
import "~/styles/clubs.css";

const DAY_MS = 86_400_000;

function SavedTick({
  id,
  field,
  label,
  checked,
  children,
}: {
  id: string;
  field: "notInSelect" | "openToClubs";
  label: string;
  checked: boolean;
  children: React.ReactNode;
}) {
  const { run, pending, error } = useUpdateRelease();
  return (
    <div className="cap-stack" data-gap="2">
      <label
        className="cap-text cap-cluster"
        data-size="small"
        data-tone="muted"
        data-face="ui"
        data-gap="3"
      >
        <input
          type="checkbox"
          className="fx-tick"
          checked={checked}
          disabled={pending}
          onChange={(e) => void run({ id, [field]: e.target.checked })}
        />
        {label}
      </label>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {children}
      </p>
      <FormError error={error} />
    </div>
  );
}

function OnPage({ release }: { release: ReleasePage }) {
  const { book, chapters, opensAt, onPage } = release;
  const hydrated = useHydrated();
  const now = useNow(60_000);
  const { run, pending, error } = useSetReleasePage();
  const [free, setFree] = useState(String(onPage?.freeChapters ?? 3));
  const [later, setLater] = useState(
    !onPage
      ? "never"
      : onPage.freeAfterDays === null
        ? "never"
        : onPage.freeAfterDays
          ? "days"
          : "at",
  );
  const [days, setDays] = useState(String(onPage?.freeAfterDays || 14));
  const [price, setPrice] = useState(
    onPage?.priceCents ? (onPage.priceCents / 100).toFixed(2) : "",
  );
  const finished = chapters.length > 0 && chapters.every((c) => c.status === "ready");
  const [every, setEvery] = useState("7");
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);

  const openedAt = (id: string) => {
    const at = opensAt[id] ?? null;
    return at !== null && at <= now ? at : null;
  };
  // The dates are this browser's clock, so the server's render leaves them empty.
  const dateOf = (id: string) => typed[id] ?? (hydrated ? toField(opensAt[id] ?? null) : "");

  /**
   * Each chapter without a day gets one, so many days after the chapter before it and never in the past (a past date would
   * open the chapter on Save); the first of all opens now.
   */
  function fill() {
    const step = Math.max(0, Number(every) || 0) * DAY_MS;
    let last: number | null = null;
    const next = { ...typed };
    for (const c of chapters) {
      const at: number | null = openedAt(c.id) ?? fromDateField(dateOf(c.id));
      last = at ?? (last === null ? now : Math.max(now, last + step));
      if (at === null) next[c.id] = toField(last);
    }
    setTyped(next);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaved(false);
    const done = await run({
      id: book.id,
      input: {
        freeChapters: Number(free),
        freeAfterDays: later === "never" ? null : later === "at" ? 0 : Number(days),
        // An amount that cannot be read is sent as nothing, and the server says what it takes.
        priceCents: price.trim() ? cents(price) || 0 : null,
        chapters: chapters.map((c) => ({
          chapterId: c.id,
          opensAt: openedAt(c.id) ?? fromDateField(dateOf(c.id)),
        })),
      },
    });
    if (done) setTyped({});
    setSaved(!!done);
  }

  return (
    <form onSubmit={(e) => void save(e)} className="cap-stack" data-gap="4">
      <div className="cap-cluster" data-gap="5" data-align="end">
        <Field id="freeChapters" label="Free first chapters">
          <input
            id="freeChapters"
            type="number"
            min={1}
            max={1000}
            required
            value={free}
            onChange={(e) => setFree(e.target.value)}
            className="cap-input py-2 fx-lead-short"
          />
        </Field>
        <Field id="later" label="The rest">
          <NativeSelect
            id="later"
            value={later}
            onChange={(e) => setLater(e.target.value)}
            options={[
              { value: "never", label: "Members only" },
              { value: "days", label: "Free some days after members get them" },
              { value: "at", label: "Free as they open" },
            ]}
          />
        </Field>
        {later === "days" ? (
          <Field id="days" label="Days">
            <input
              id="days"
              type="number"
              min={1}
              max={365}
              required
              value={days}
              onChange={(e) => setDays(e.target.value)}
              className="cap-input py-2 fx-lead-short"
            />
          </Field>
        ) : null}
      </div>

      {chapters.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Add its chapters first.
        </p>
      ) : (
        <>
          <ol className="cap-stack" data-gap="0">
            {chapters.map((c) => (
              <li
                key={c.id}
                className="cap-spread fx-lead-chapter"
                data-gap="4"
                data-align="center"
              >
                <span className="cap-text">
                  {c.title}
                  {c.status === "ready" ? null : <span data-tone="dim"> · draft</span>}
                </span>
                {openedAt(c.id) ? (
                  <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
                    Opened <Time at={openedAt(c.id)} format="exact" />
                  </span>
                ) : (
                  <input
                    type="datetime-local"
                    max="9999-12-31T23:59"
                    aria-label={`${c.title} opens`}
                    className="cap-input py-2 fx-lead-short"
                    value={dateOf(c.id)}
                    onChange={(e) => setTyped({ ...typed, [c.id]: e.target.value })}
                  />
                )}
              </li>
            ))}
          </ol>
          <div className="cap-cluster" data-gap="3" data-align="end">
            <Field id="every" label="Days between chapters">
              <input
                id="every"
                type="number"
                min={0}
                max={365}
                value={every}
                onChange={(e) => setEvery(e.target.value)}
                className="cap-input py-2 fx-lead-short"
              />
            </Field>
            <button type="button" className="cap-btn" onClick={fill}>
              Fill the empty dates
            </button>
          </div>
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Dates are on your clock. A chapter with no date stays closed, and one still in draft
            opens when it is ready.
          </p>
        </>
      )}

      <div className="cap-cluster">
        <Field id="bookPrice" label="Price of the finished ebook, in US dollars">
          <input
            id="bookPrice"
            inputMode="decimal"
            disabled={!finished && !price}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="cap-input py-2 fx-lead-short"
          />
        </Field>
      </div>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        {finished
          ? `Leave it empty to sell no ebook. You keep ${BOOK_SHARE_PERCENT}% after the card fee. A buyer keeps the book, even if you take it down.`
          : "Once every chapter is ready, you can sell the whole book here."}
      </p>

      <FormError error={error} />
      <div className="cap-cluster" data-gap="3">
        <button
          type="submit"
          className="cap-btn"
          data-variant="primary"
          disabled={pending || !hydrated}
        >
          {pending ? "Saving..." : onPage ? "Save" : "Put it on my page"}
        </button>
        {onPage ? (
          <button
            type="button"
            className="cap-btn"
            disabled={pending}
            onClick={() => void run({ id: book.id, input: null })}
          >
            Take it off
          </button>
        ) : null}
        {saved ? (
          <span className="cap-text" data-size="small" data-face="ui" role="status">
            Saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function ReleaseOnPage({ release }: { release: ReleasePage }) {
  const { book, notInSelect, onPage, openToClubs } = release;
  return (
    <section className="cap-stack" data-gap="5">
      <h2 className="cap-title" data-size="2">
        Readers
      </h2>
      <SavedTick
        id={book.id}
        field="notInSelect"
        label="This book is not in Amazon's KDP Select"
        checked={notInSelect}
      >
        KDP Select does not allow the ebook anywhere else while it is enrolled, free or paid, and a
        website counts. If yours is enrolled, turn off its renewal and wait for the term to end
        first, or Amazon can take the book down. The printed book is not affected.
        {onPage ? " Unticking this takes the book off your page." : ""}
      </SavedTick>
      {notInSelect ? (
        <>
          <h3 className="cap-title" data-size="3">
            On <Link to="/write/page">your page</Link>
          </h3>
          <OnPage key={onPage ? "on" : "off"} release={release} />
          {onPage ? (
            <SavedTick
              id={book.id}
              field="openToClubs"
              label="Other people may pick it for a read"
              checked={openToClubs}
            >
              Each reader opens only what your page gives them, so a member reads ahead and anyone
              else reads the free chapters.
            </SavedTick>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
