// The writer's own settings for their page: what it says, the membership, who follows, and the writers they recommend.
import { cents } from "@foxing/client/read-form";
import { personName } from "@foxing/client/read-words";
import { useMyWriterPage, useSaveWriterPage, useSetRecommendations } from "@foxing/client/writers";
import { createDb, views } from "@foxing/core";
import type { MyWriterPage } from "@foxing/types";
import { useHydrated } from "capsomer/react/hooks";
import { Link } from "capsomer/react/link";
import { NativeSelect } from "capsomer/react/select-native";
import { useState } from "react";
import { PageShell } from "~/components/page-shell";
import { LeadEarnings } from "~/components/reads/lead-earnings";
import { Emails } from "~/components/reads/lead-people";
import { Field, submitted, Tick, WriteHeading } from "~/components/release-fields";
import { Container, FormError } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import { noindexPageMeta } from "~/lib/seo";
import type { Route } from "./+types/write-page";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user, profile } = await requireProfile(env, request);
  return { mine: await views.myWriterPage(createDb(env.DB), user.id), username: profile.username };
}

export function meta() {
  return noindexPageMeta("Your page | Foxing");
}

function Settings({ page }: { page: MyWriterPage["page"] }) {
  const hydrated = useHydrated();
  const { run, pending, error } = useSaveWriterPage();
  const [paid, setPaid] = useState(!!page?.price);
  const [saved, setSaved] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    const { text, ticked } = submitted(e);
    setSaved(false);
    const done = await run({
      about: text("about") || null,
      adultsOnly: ticked("adultsOnly"),
      isOpen: ticked("isOpen"),
      price: paid ? { cents: cents(text("dollars")) } : null,
    });
    setSaved(!!done);
  }

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="cap-stack" data-gap="5">
      <Field id="about" label="About you and your books">
        <textarea
          id="about"
          name="about"
          rows={4}
          maxLength={4000}
          defaultValue={page?.about ?? ""}
          className="cap-input py-2 fx-club-new-input"
        />
      </Field>
      <div className="cap-stack" data-gap="3">
        <div className="cap-cluster" data-gap="5" data-align="end">
          <Field id="membership" label="Membership">
            <NativeSelect
              id="membership"
              value={paid ? "monthly" : "none"}
              onChange={(e) => setPaid(e.target.value === "monthly")}
              options={[
                { value: "none", label: "None" },
                { value: "monthly", label: "Monthly" },
              ]}
            />
          </Field>
          {paid ? (
            <Field id="dollars" label="US dollars a month">
              <input
                id="dollars"
                name="dollars"
                type="number"
                min={1}
                max={50}
                step="0.01"
                required
                defaultValue={page?.price ? page.price.cents / 100 : 5}
                className="cap-input py-2 fx-lead-short"
              />
            </Field>
          ) : null}
        </div>
        {paid ? (
          <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
            Members read each chapter the day it opens. Foxing keeps 10% after card fees. It needs
            your <Link to="/payouts">payouts</Link> set up.
          </p>
        ) : page?.price ? (
          <p className="cap-text" data-size="small" data-tone="crit" data-face="ui">
            This ends the membership when you save. Nobody is charged again, and members read on to
            the end of the month they paid for.
          </p>
        ) : null}
      </div>
      <Tick name="adultsOnly" label="For adults only" checked={page?.adultsOnly} />
      <Tick name="isOpen" label="Open to readers" checked={page?.isOpen ?? true} />
      <FormError error={error} />
      <div className="cap-cluster" data-gap="3">
        <button
          type="submit"
          disabled={pending || !hydrated}
          className="cap-btn"
          data-variant="primary"
        >
          {pending ? "Saving..." : page ? "Save" : "Make my page"}
        </button>
        {saved ? (
          <span className="cap-text" data-size="small" data-face="ui" role="status">
            Saved.
          </span>
        ) : null}
      </div>
    </form>
  );
}

function Recommendations({ recommends }: Pick<MyWriterPage, "recommends">) {
  const { run, pending, error } = useSetRecommendations();
  const names = recommends.map((w) => w.username);

  async function add(e: React.FormEvent<HTMLFormElement>) {
    const form = e.currentTarget;
    const name = submitted(e).text("username").replace(/^@/, "");
    if (name && (await run([...names, name]))) form.reset();
  }

  return (
    <section className="cap-stack" data-gap="4">
      <h2 className="cap-title" data-size="4">
        Writers you recommend
      </h2>
      <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
        Your readers see them on your page and at the end of each chapter.
      </p>
      {recommends.length > 0 ? (
        <ul className="cap-stack" data-gap="2">
          {recommends.map((w) => (
            <li key={w.id} className="cap-cluster" data-gap="3">
              <Link to={`/writers/${w.username}`}>{personName(w)}</Link>
              <button
                type="button"
                className="cap-btn"
                data-size="sm"
                disabled={pending}
                aria-label={`Remove ${personName(w)}`}
                onClick={() => void run(names.filter((n) => n !== w.username))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {recommends.length < 10 ? (
        <form onSubmit={(e) => void add(e)} className="cap-cluster" data-gap="3" data-align="end">
          <Field id="username" label="Username">
            <input
              id="username"
              name="username"
              required
              readOnly={pending}
              autoCapitalize="none"
              className="cap-input py-2 fx-lead-short"
            />
          </Field>
          <button type="submit" className="cap-btn" disabled={pending}>
            Add
          </button>
        </form>
      ) : null}
      <FormError error={error} />
    </section>
  );
}

export default function WritePage({ loaderData }: Route.ComponentProps) {
  const { page, recommends } = useMyWriterPage(loaderData.mine).data;

  return (
    <PageShell>
      <Container className="cap-stack" data-gap="7">
        <WriteHeading title="Your page">
          {page ? (
            <>
              {page.members} {page.members === 1 ? "member" : "members"} · {page.followers}{" "}
              {page.followers === 1 ? "follower" : "followers"} ·{" "}
              <Link to={`/writers/${loaderData.username}`}>See it as readers do</Link>
            </>
          ) : null}
        </WriteHeading>
        <Settings page={page} />
        {page ? (
          <>
            <section className="cap-stack" data-gap="4">
              <h2 className="cap-title" data-size="4">
                Earnings
              </h2>
              <LeadEarnings readId={page.id} writer />
            </section>
            <Emails readId={page.id} />
            <Recommendations recommends={recommends} />
          </>
        ) : null}
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
