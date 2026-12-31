import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_LABELS,
  useAmountDue,
  useEndConnection,
  usePayDue,
  usePeople,
  useSetNotificationPrefs,
  useSetVisibility,
} from "@foxing/client";
import { money, personName } from "@foxing/client/read-words";
import {
  AUDIENCE_LABELS,
  type MyProfile,
  type PeoplePage,
  type ReadNotificationPrefs,
} from "@foxing/types";
import { useState } from "react";
import { useRevalidator, useSearchParams } from "react-router";
import { UpdateCard, usePortal } from "~/components/update-card";
import { Card, inputClass, SubmitRow, ToggleRow } from "./settings-card";
import { NativeSelect } from "capsomer/react/select-native";
import { ThemeSwitch } from "capsomer/react/theme-switch";
import { THEME_PREF_KEY } from "~/lib/theme";
import { ButtonLink, Link } from "capsomer/react/link";
import { Avatar, FormError, ShowMore } from "~/components/ui";
import { CloseFriendToggle } from "~/components/social/close-friend-toggle";
import "~/styles/account.css";

export function BillingSection({
  tier,
  status,
  from,
  ends,
  periodEndLabel,
  onUpgrade,
}: {
  tier: "free" | "plus";
  status: string | null;
  /** Where Plus was bought: on the web its card is Stripe's to change, and a store's is changed in the store. */
  from: MyProfile["plusFrom"];
  /** Canceled: Plus runs to the end of the time paid for. */
  ends: boolean;
  periodEndLabel: string | null;
  onUpgrade: (() => void) | null;
}) {
  const portal = usePortal();
  const isPlus = tier === "plus";
  const failed = status === "past_due" || status === "unpaid";
  // Back from saving a new card at Stripe. What is owed is shown, and charged only on the reader's press: anyone can write this address.
  const [params] = useSearchParams();
  const backWithCard = params.get("billing") === "card";
  const due = useAmountDue(backWithCard);
  const total = money(due.data ?? 0, "usd");
  const payDue = usePayDue();
  const { revalidate } = useRevalidator();
  const [owed, setOwed] = useState<number | null>(null);
  async function pay(amountCents: number) {
    const result = await payDue.run({ amountCents });
    // Refused, the total may be another by now.
    if (!result) return void due.refetch();
    setOwed(result.owed);
    void revalidate();
  }

  return (
    <Card title="Plan">
      <div className="cap-stack" data-gap="4">
        {isPlus ? (
          <>
            <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
              You are on{" "}
              <span className="cap-text" data-tone="ink" data-weight="strong">
                Foxing Plus
              </span>
              .{periodEndLabel && !failed ? ` ${ends ? "Ends" : "Renews"} ${periodEndLabel}.` : ""}
            </p>
            {failed && from === "web" && owed !== 0 ? <UpdateCard what="Foxing Plus" /> : null}
            {from === "web" ? (
              <button
                type="button"
                onClick={() => void portal.open()}
                disabled={portal.pending}
                className="cap-btn"
              >
                {portal.pending ? "Opening..." : "Manage billing"}
              </button>
            ) : from ? (
              <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
                You bought Plus on your phone. Change or cancel it in your{" "}
                {from === "apple" ? "Apple" : "Google Play"} account&apos;s subscriptions.
              </p>
            ) : null}
          </>
        ) : (
          <>
            <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
              You are on the{" "}
              <span className="cap-text" data-tone="ink" data-weight="strong">
                Free
              </span>{" "}
              plan.
              {onUpgrade ? "" : " Plus is not open for sign-up yet."}
            </p>
            {onUpgrade ? (
              <button
                type="button"
                onClick={onUpgrade}
                className="cap-btn self-start"
                data-variant="primary"
              >
                Upgrade to Plus
              </button>
            ) : null}
          </>
        )}
        {due.data && owed === null ? (
          <>
            <p className="cap-text" data-size="small">
              You owe {total}. It will be charged to your new card.
            </p>
            <button
              type="button"
              onClick={() => void pay(due.data)}
              disabled={payDue.pending}
              className="cap-btn self-start"
              data-variant="primary"
            >
              {payDue.pending ? "Paying..." : `Pay ${total}`}
            </button>
          </>
        ) : null}
        {owed === null && due.data !== 0 ? null : (
          <p className="cap-text" data-size="small" role="status">
            {owed ? "Your card was not charged. Try another card." : "Nothing more is owed."}
          </p>
        )}
        <FormError
          error={
            portal.error ??
            payDue.error ??
            (due.isError ? "What you owe could not be read. Reload the page." : null)
          }
        />
      </div>
    </Card>
  );
}

type VisibilityValues = {
  profile: "public" | "private";
  progress: "public" | "private";
  defaultAnnotation: "private" | "friends" | "public";
};

export function VisibilitySection({ initial }: { initial: VisibilityValues }) {
  const [profile, setProfile] = useState(initial.profile);
  const [progress, setProgress] = useState(initial.progress);
  const [defaultAnnotation, setDefaultAnnotation] = useState(initial.defaultAnnotation);
  const [status, setStatus] = useState<"saved" | null>(null);
  const { run, pending, error } = useSetVisibility();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    if (await run({ profile, progress, defaultAnnotation })) setStatus("saved");
  }

  return (
    <Card title="Visibility">
      <form onSubmit={(e) => void save(e)} className="cap-stack">
        <ToggleRow
          checked={profile === "public"}
          onChange={(on) => setProfile(on ? "public" : "private")}
          label="Public profile"
        />
        <ToggleRow
          checked={progress === "public"}
          onChange={(on) => setProgress(on ? "public" : "private")}
          label="Share reading progress"
        />
        <label className="cap-field">
          <span className="fx-label">Default highlight and note audience</span>
          <NativeSelect
            data-fill="ground"
            value={defaultAnnotation}
            onChange={(e) =>
              setDefaultAnnotation(e.target.value as VisibilityValues["defaultAnnotation"])
            }
            options={[
              { value: "private", label: AUDIENCE_LABELS.private },
              { value: "friends", label: AUDIENCE_LABELS.friends },
              { value: "public", label: AUDIENCE_LABELS.public },
            ]}
          />
          <span className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Close friends see these notes inside the book, once they have reached the chapter.
            Public applies to classics; notes on other books stay private.
          </span>
        </label>
        <SubmitRow
          disabled={pending}
          pending={pending}
          label="Save visibility"
          pendingLabel="Saving..."
          done={status === "saved" ? "Saved." : null}
          error={error}
        />
      </form>
    </Card>
  );
}

function TimeField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label
      className="cap-stack cap-text"
      data-gap="2"
      data-size="small"
      data-tone="muted"
      data-face="ui"
    >
      {label}
      <input
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
      />
    </label>
  );
}

export function NotificationsSection({ initial }: { initial: ReadNotificationPrefs }) {
  const [categories, setCategories] = useState(initial.categories);
  const [emailCategories, setEmailCategories] = useState(initial.emailCategories);
  const [emailCopies, setEmailCopies] = useState(initial.emailCopies);
  const [dailyAt, setDailyAt] = useState(initial.dailyAt);
  const [quietOn, setQuietOn] = useState(Boolean(initial.quietHours));
  const [start, setStart] = useState(initial.quietHours?.start ?? "22:00");
  const [end, setEnd] = useState(initial.quietHours?.end ?? "07:00");
  // What the server holds, as far as this page knows.
  const [stored, setStored] = useState(initial);
  const [status, setStatus] = useState<"saved" | null>(null);
  const { run, pending, error } = useSetNotificationPrefs();

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setStatus(null);
    // Only the switches this page changed: one it merely showed may have been changed elsewhere since, by an unsubscribe link for one.
    const changed = (now: Record<string, boolean>, was: Record<string, boolean>) =>
      Object.fromEntries(Object.entries(now).filter(([kind, on]) => on !== was[kind]));
    const saved = await run({
      categories: changed(categories, stored.categories),
      emailCategories: changed(emailCategories, stored.emailCategories),
      emailCopies,
      dailyAt,
      quietHours: quietOn ? { start, end } : null,
    });
    if (!saved) return;
    setStored({ ...stored, categories, emailCategories });
    setStatus("saved");
  }

  return (
    <Card title="Notifications">
      <form onSubmit={(e) => void save(e)} className="cap-stack">
        <div className="cap-stack" data-gap="4">
          {NOTIFICATION_CATEGORIES.map((cat) => (
            <ToggleRow
              key={cat}
              label={NOTIFICATION_LABELS[cat]}
              caption="Alert"
              checked={categories[cat] ?? false}
              onChange={(on) => setCategories((c) => ({ ...c, [cat]: on }))}
              second={{
                caption: "Email",
                disabled: !categories[cat],
                checked: (categories[cat] ?? false) && (emailCategories[cat] ?? true),
                onChange: (on) => setEmailCategories((c) => ({ ...c, [cat]: on })),
              }}
            />
          ))}
        </div>
        <p className="cap-text" data-size="small" data-tone="muted" data-face="ui">
          Emails go when no phone is set up for alerts. A problem with a payment and a canceled read
          are always emailed.
        </p>
        <ToggleRow
          checked={emailCopies}
          onChange={setEmailCopies}
          label="Email me as well as alerting my phone"
        />
        <TimeField label="Send my daily message at" value={dailyAt} onChange={setDailyAt} />
        <ToggleRow checked={quietOn} onChange={setQuietOn} label="Quiet hours" />
        {quietOn ? (
          <div className="cap-cluster" data-gap="4">
            <TimeField label="From" value={start} onChange={setStart} />
            <TimeField label="To" value={end} onChange={setEnd} />
          </div>
        ) : null}
        <SubmitRow
          disabled={pending}
          pending={pending}
          label="Save notifications"
          pendingLabel="Saving..."
          done={status === "saved" ? "Saved." : null}
          error={error}
        />
      </form>
    </Card>
  );
}

export function AppearanceSection() {
  return (
    <Card title="Appearance">
      <div className="cap-spread" data-gap="5" data-align="center">
        <div>
          <span
            className="cap-text"
            data-size="small"
            data-tone="ink"
            data-weight="strong"
            data-face="ui"
          >
            Theme
          </span>
        </div>
        <ThemeSwitch prefKey={THEME_PREF_KEY} />
      </div>
    </Card>
  );
}

export function CloseFriendsSection({ first }: { first: PeoplePage }) {
  const list = usePeople("close", first);
  const friends = list.data?.pages.flatMap((page) => page.people) ?? [];
  return (
    <Card title="Close friends">
      {friends.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          No close friends yet.
        </p>
      ) : (
        <ul className="cap-stack" data-gap="3">
          {friends.map((f) => (
            <li key={f.id} className="py-2 fx-between fx-row-card">
              <Link to={`/u/${f.username}`} className="fx-preference-sections-link-2">
                <Avatar src={f.avatarUrl} name={personName(f)} size="sm" />
                <span className="cap-shrink">
                  <span className="cap-clamp block fx-field-label" data-lines="1">
                    {personName(f)}
                  </span>
                  <span className="cap-clamp block fx-small-dim" data-lines="1">
                    @{f.username}
                  </span>
                </span>
              </Link>
              <CloseFriendToggle userId={f.id} name={personName(f)} isClose={f.isClose} />
            </li>
          ))}
        </ul>
      )}
      <ShowMore list={list} />
    </Card>
  );
}

/** An app the reader connected, on /connect or by signing in from it. */
interface ConnectedApp {
  id: string;
  name: string;
  canWrite: boolean;
  since: string;
  lastUsed: string | null;
}

export function ConnectedAppsSection({ connected }: { connected: ConnectedApp[] }) {
  const end = useEndConnection();
  const { revalidate } = useRevalidator();
  return (
    <Card title="Connected apps">
      {connected.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          Nothing is connected.
        </p>
      ) : (
        <ul className="cap-stack" data-gap="4">
          {connected.map((app) => (
            <li key={app.id} className="cap-cluster" data-gap="4">
              <span
                className="cap-text cap-grow"
                data-size="small"
                data-tone="muted"
                data-face="ui"
              >
                <span className="cap-text" data-tone="ink" data-weight="strong">
                  {app.name}
                </span>
                <span className="cap-text block" data-size="small" data-tone="dim">
                  Connected {app.since}
                  {app.lastUsed ? `, last used ${app.lastUsed}` : ""}.
                  {app.canWrite ? "" : " It can only read."}
                </span>
              </span>
              <button
                type="button"
                className="cap-btn"
                data-size="sm"
                disabled={end.pending}
                onClick={() => void end.run({ id: app.id }).then(() => revalidate())}
              >
                Turn off<span className="cap-sr-only"> {app.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <FormError error={end.error} />
      <div>
        <ButtonLink to="/connector">Connect an app</ButtonLink>
      </div>
    </Card>
  );
}
