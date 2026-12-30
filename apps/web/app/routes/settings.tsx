// Account settings (auth-gated, noindex).
import { readCapped } from "@dustinedwards/site-runtime/body";
import { securityHistoryWords } from "@dustinedwards/site-runtime/sign-in-words";
import {
  accountSessions,
  passkeyLastUsed,
  passkeyRows,
  revokeSessionById,
  securityHistory,
  signInMethods,
} from "@dustinedwards/site-runtime/sign-in";
import { billing, connectionsDomain, plusRepo, views } from "@foxing/core";
import { CONNECTION_LABELS } from "@foxing/types";
import { formatDate, knownZone, UNREADABLE } from "capsomer/behavior/time";
import { useState } from "react";
import { redirect } from "react-router";
import { PageShell } from "~/components/page-shell";
import { Paywall } from "~/components/paywall";
import { getAuth } from "~/lib/auth.server";
import { requireProfile } from "~/lib/profile.server";
import { Container, PageHeader } from "~/components/ui";
import type { Route } from "./+types/settings";
import {
  AdminSection,
  DataSection,
  EmailSection,
  ProfileSection,
  UsernameSection,
} from "~/components/settings/account-sections";
import { DangerSection } from "~/components/settings/account-danger-section";
import {
  SecurityHistorySection,
  SessionsSection,
  SignInSection,
} from "~/components/settings/account-sign-in-sections";
import {
  AppearanceSection,
  BillingSection,
  CloseFriendsSection,
  ConnectedAppsSection,
  NotificationsSection,
  VisibilitySection,
} from "~/components/settings/preference-sections";
import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { noindexPageMeta } from "~/lib/seo";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env, db, user, profile } = await requireProfile(context, request);
  const isPlus = profile.subscriptionTier === "plus";
  const auth = await getAuth(env);
  const [closeFriends, plus, passkeys, lastUsed, accounts, sessions, history, connected] =
    await Promise.all([
      views.people(db, user.id, "close"),
      plusRepo.plusOrder(db, user.id),
      auth.api.listPasskeys({ headers: request.headers }),
      passkeyLastUsed(env.DB, user.id),
      auth.api.listUserAccounts({ headers: request.headers }),
      // Listing sessions needs a sign-in from the last 10 minutes; past that it is null and the section asks for one.
      accountSessions(auth, request),
      securityHistory(env.DB, user.id, 10),
      connectionsDomain.listConnections(db, user.id),
    ]);
  const methods = signInMethods(env, { social: true });
  const linked = new Map(accounts.map((a) => [a.providerId, a.id]));
  const { visibility, notificationPrefs, plusFrom } = views.myProfile(
    profile,
    plus?.provider ?? null,
  );
  // Every date here is on the reader's own calendar: the server's is UTC, a day ahead of an American evening.
  const zone = knownZone(profile.timezone);
  return {
    username: profile.username,
    userId: user.id,
    email: user.email,
    isAdmin: Boolean(profile.isAdmin),
    displayName: profile.displayName ?? "",
    bio: profile.bio ?? "",
    favoriteGenres: (profile.favoriteGenres ?? []).join(", "),
    tier: isPlus ? ("plus" as const) : ("free" as const),
    canUpgrade: !isPlus && billing.stripeSettings(env) !== null,
    subscriptionStatus: profile.subscriptionStatus,
    plusFrom,
    plusEnds: plus?.ends ?? false,
    periodEndLabel: formatDate(profile.subscriptionPeriodEnd, { zone }),
    visibility: visibility as Required<typeof visibility>,
    closeFriends,
    connected: connected.map((one) => ({
      id: one.id,
      name: CONNECTION_LABELS[one.app],
      since: formatDate(one.createdAt, { zone }) ?? UNREADABLE,
      lastUsed: formatDate(one.lastUsedAt, { zone }),
    })),
    notifications: notificationPrefs,
    signIn: {
      passkeys: passkeyRows(passkeys, lastUsed).map((p) => ({
        id: p.id,
        credentialId: passkeys.find((raw) => raw.id === p.id)?.credentialID ?? "",
        name: p.name,
        provider: p.provider,
        created: formatDate(p.createdAt, { zone }),
        lastUsed: formatDate(p.lastUsedAt, { zone }),
      })),
      providers: [
        ...(methods.google
          ? [{ id: "google" as const, label: "Google", accountId: linked.get("google") ?? null }]
          : []),
        ...(methods.apple
          ? [{ id: "apple" as const, label: "Apple", accountId: linked.get("apple") ?? null }]
          : []),
      ],
    },
    activity: history.map((h) => ({
      what: securityHistoryWords(h),
      when: formatDate(h.at, { style: "medium", time: true, zoneName: true, zone }) ?? UNREADABLE,
      device: h.device,
      location: h.location,
    })),
    sessions: sessions
      ? sessions.map((row) => ({
          id: row.id,
          device: row.device ?? "Unknown device",
          location: row.location,
          current: row.current,
          signedIn: formatDate(row.signedInAt, { zone }) ?? UNREADABLE,
          lastActive: formatDate(row.lastActiveAt, { zone }) ?? UNREADABLE,
        }))
      : null,
  };
}

// Signs another device out by session id, so no session token reaches the page; a Better Auth write, not /api/v1.
export async function action({ context, request }: Route.ActionArgs) {
  const { env } = await requireProfile(context, request);
  const form = await readCapped(request, 4 * 1024);
  if (form === null)
    throw new Response("Payload Too Large", {
      status: 413,
      headers: { "Cache-Control": "no-store" },
    });
  const id = new URLSearchParams(form).get("session") ?? "";
  try {
    return { revoked: await revokeSessionById(await getAuth(env), request, id) };
  } catch (err) {
    if ((err as { body?: { code?: string } }).body?.code !== "SESSION_NOT_FRESH") throw err;
    throw redirect(signInHref("/settings"));
  }
}

export function meta() {
  return noindexPageMeta("Settings | Foxing");
}

export default function Settings({ loaderData }: Route.ComponentProps) {
  const [paywallOpen, setPaywallOpen] = useState(false);
  return (
    <PageShell>
      <Container>
        <PageHeader title="Settings" />
        <div className="cap-stack" data-gap="7">
          <ProfileSection initial={loaderData} />
          <UsernameSection initial={loaderData.username} />
          <EmailSection initial={loaderData.email} />
          <BillingSection
            tier={loaderData.tier}
            status={loaderData.subscriptionStatus}
            from={loaderData.plusFrom}
            ends={loaderData.plusEnds}
            periodEndLabel={loaderData.periodEndLabel}
            onUpgrade={loaderData.canUpgrade ? () => setPaywallOpen(true) : null}
          />
          <VisibilitySection initial={loaderData.visibility} />
          <NotificationsSection initial={loaderData.notifications} />
          <AppearanceSection />
          <CloseFriendsSection first={loaderData.closeFriends} />
          <ConnectedAppsSection connected={loaderData.connected} />
          <SignInSection initial={loaderData.signIn} who={loaderData} />
          <SessionsSection sessions={loaderData.sessions} />
          <SecurityHistorySection activity={loaderData.activity} />
          <DataSection fresh={loaderData.sessions !== null} />
          {loaderData.isAdmin ? <AdminSection /> : null}
          {/* No session list means no sign-in in the last 10 minutes. */}
          <DangerSection fresh={loaderData.sessions !== null} />
        </div>
      </Container>
      {loaderData.canUpgrade ? (
        <Paywall open={paywallOpen} onClose={() => setPaywallOpen(false)} />
      ) : null}
    </PageShell>
  );
}

export const handle = { hydrate: true };
