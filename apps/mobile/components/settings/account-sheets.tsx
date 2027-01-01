import { endsWithAccount } from "@foxing/client/read-words";
import { useAccountClubs, useDeleteAccount, useMe } from "@foxing/client";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Linking, View } from "react-native";

import { authClient } from "@/lib/api";
import { webPage } from "@/lib/web-url";
import { clearDevice, signOutAndClear } from "@/lib/sign-out";
import { Choice, Line, Problem, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { ErrorState } from "@/components/ui/error-state";

function useAuthAction() {
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (
    call: () => Promise<{ error: { message?: string } | null }>,
    ok: string,
    fallback: string,
  ) => {
    setPending(true);
    setDone(null);
    setError(null);
    try {
      const res = await call();
      if (res.error) setError(res.error.message ?? fallback);
      else setDone(ok);
      return !res.error;
    } catch {
      setError(`${fallback} Check your connection and try again.`);
      return false;
    } finally {
      setPending(false);
    }
  };
  return { pending, done, error, run };
}

export function ChangeEmailSheet({ email, onClose }: { email: string; onClose: () => void }) {
  const [next, setNext] = useState("");
  const { run, pending, done, error } = useAuthAction();
  const submit = async () => {
    const ok = await run(
      () => authClient.changeEmail({ newEmail: next.trim(), callbackURL: "/settings" }),
      `Open the link we sent to ${email}. The new address then gets a link of its own.`,
      "Could not change your email.",
    );
    if (ok) setNext("");
  };
  return (
    <FormSheet
      title="Email"
      action="Change"
      busy={pending}
      disabled={!next.trim().includes("@")}
      done={done}
      error={error}
      onClose={onClose}
      onSave={() => void submit()}
    >
      <Line size={14}>
        Your account email is {email}. Changing it sends a link to that address first, then one to
        the new address.
      </Line>
      <TextField
        label="New email"
        value={next}
        onChangeText={setNext}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
      />
    </FormSheet>
  );
}

const PROVIDERS = [
  { id: "apple", label: "Apple" },
  { id: "google", label: "Google" },
] as const;

/** Which of Apple and Google are linked to this account, with a button to link the rest.
 *  Signing in with a provider never joins an existing account by email address, so a
 *  reader who started with an emailed code links Apple or Google here. */
export function LinkedAccounts({
  Row,
}: {
  Row: (props: { label: string; onPress: () => void }) => ReactNode;
}) {
  const accounts = useQuery({
    queryKey: ["auth", "accounts"],
    queryFn: async () => {
      const { data, error } = await authClient.listAccounts();
      if (error) throw new Error(error.message);
      return data.map((a) => a.providerId);
    },
  });
  const [error, setError] = useState<string | null>(null);
  const link = async (provider: "apple" | "google") => {
    setError(null);
    const { error } = await authClient.linkSocial({ provider, callbackURL: "/settings" });
    if (error) setError(error.message ?? "Could not link that account.");
    else void accounts.refetch();
  };
  if (accounts.isPending) return <Line style={{ padding: 12 }}>Loading…</Line>;
  if (!accounts.data) return <ErrorState query={accounts} />;
  return (
    <>
      {PROVIDERS.map((p) =>
        accounts.data.includes(p.id) ? (
          <Line key={p.id} size={14} style={{ padding: 12 }}>
            {p.label} is linked
          </Line>
        ) : (
          <Row key={p.id} label={`Link ${p.label}`} onPress={() => void link(p.id)} />
        ),
      )}
      {error ? (
        <View style={{ padding: 12 }}>
          <Problem error={error} />
        </View>
      ) : null}
    </>
  );
}

const CONFIRM_PHRASE = "delete my account";

export function DeleteAccountSheet({ onClose }: { onClose: () => void }) {
  const clubs = useAccountClubs();
  const del = useDeleteAccount();
  const plusFrom = useMe().data?.profile?.plusFrom;
  const [confirm, setConfirm] = useState("");
  const [choice, setChoice] = useState<Record<string, string | null>>({});
  const owned = clubs.data ?? [];
  const successorOf = (club: (typeof owned)[number]) =>
    club.clubId in choice
      ? choice[club.clubId]
      : (club.suggested ?? club.candidates[0]?.userId ?? null);

  const submit = async () => {
    // A club with no other members goes with the account; the server needs no answer for it.
    const successors = Object.fromEntries(
      owned.filter((c) => c.candidates.length > 0).map((c) => [c.clubId, successorOf(c)]),
    );
    if (!(await del.run({ successors }))) return;
    // The account is already deleted on the server: nothing unsent has anywhere to go, and a sign-out that fails here
    // still clears this device.
    await signOutAndClear(true).catch(() => clearDevice());
  };

  return (
    <FormSheet
      title="Delete account"
      action="Delete"
      destructive
      // Without the clubs, nobody has been asked who takes each one over.
      disabled={confirm.trim().toLowerCase() !== CONFIRM_PHRASE || !clubs.data || clubs.isFetching}
      busy={del.pending}
      error={del.error}
      onClose={onClose}
      onSave={() => void submit()}
    >
      <Line size={14}>
        This permanently removes your account and what you kept in it. It cannot be undone.
      </Line>
      <Line
        tone="link"
        size={14}
        accessibilityRole="link"
        onPress={() => void Linking.openURL(webPage("delete-account"))}
      >
        What is deleted and what is kept
      </Line>
      {plusFrom === "apple" || plusFrom === "google" ? (
        <Line size={14}>
          If you subscribed to Plus in this app, cancel it in your Apple or Google account first;
          Foxing cannot do that for you.
        </Line>
      ) : null}
      {clubs.isPending ? <Line tone="dim">Loading your clubs…</Line> : null}
      {clubs.isError && !clubs.data ? <ErrorState query={clubs} /> : null}
      {owned.map((club) => {
        const names = club.candidates.map((m) => m.name);
        const label = ({ name, username, role }: (typeof club.candidates)[number]) =>
          [
            name,
            names.indexOf(name) === names.lastIndexOf(name) ? "" : ` @${username}`,
            role === "moderator" ? " (co-leader)" : "",
          ].join("");
        const ends = endsWithAccount(club, successorOf(club));
        return club.candidates.length === 0 ? (
          <View key={club.clubId}>
            <Line tone="strong">{club.name}</Line>
            <Line>{ends}</Line>
          </View>
        ) : (
          <View key={club.clubId}>
            <Choice
              label={`Who takes over ${club.name}?`}
              value={successorOf(club) ?? ""}
              onChange={(userId) => setChoice((c) => ({ ...c, [club.clubId]: userId || null }))}
              options={[
                ...club.candidates.map((m) => ({ value: m.userId, label: label(m) })),
                { value: "", label: "Nobody: delete the club" },
              ]}
            />
            {ends ? <Line>{ends}</Line> : null}
          </View>
        );
      })}
      <TextField
        label={`Type "${CONFIRM_PHRASE}" to confirm`}
        value={confirm}
        onChangeText={setConfirm}
        autoCapitalize="none"
      />
    </FormSheet>
  );
}
