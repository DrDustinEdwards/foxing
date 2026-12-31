// The writer's own settings for their page: what it says, the membership, what it earned, who follows, and the writers they recommend.
import { webPage } from "@/lib/web-url";
import { keys, useMe } from "@foxing/client";
import { cents } from "@foxing/client/read-form";
import { personName } from "@foxing/client/read-words";
import {
  MEMBERSHIP_WORDS,
  pageCounts,
  RECOMMEND_NOTE,
  useMyWriterPage,
  useSaveWriterPage,
  useSetRecommendations,
} from "@foxing/client/writers";
import type { MyWriterPage } from "@foxing/types";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Linking, View } from "react-native";
import { LeadEarnings } from "@/components/lead/lead-earnings";
import { LeadEmails } from "@/components/lead/lead-emails";
import { Check, Choice, Heading, Line, Problem, TextField } from "@/components/ui/form-parts";
import { AdultStep } from "@/components/reads/pay";
import { ReadFrame } from "@/components/reads/read-frame";
import { Button } from "@/components/ui/button";

const MEMBERSHIP = [
  { value: "none", label: "None" },
  { value: "monthly", label: "Monthly" },
] as const;

function Settings({
  page,
  reread,
}: Pick<MyWriterPage, "page"> & { reread: () => Promise<MyWriterPage | undefined> }) {
  const router = useRouter();
  const save = useSaveWriterPage();
  const adult = !!useMe().data?.profile?.adultConfirmedAt;
  const [about, setAbout] = useState(page?.about ?? "");
  const [membership, setMembership] = useState<"none" | "monthly">(
    page?.price ? "monthly" : "none",
  );
  const [dollars, setDollars] = useState(String((page?.price?.cents ?? 500) / 100));
  const [adultsOnly, setAdultsOnly] = useState(page?.adultsOnly ?? false);
  const [isOpen, setIsOpen] = useState(page?.isOpen ?? true);
  // The price the form was filled with, then the one it last saved.
  const [seeded, setSeeded] = useState(page?.price?.cents ?? null);
  const [said, setSaid] = useState<"saved" | "price" | "changed" | "unread" | null>(null);
  const paid = membership === "monthly";

  async function submit() {
    setSaid(null);
    const price = cents(dollars);
    if (paid && !(price >= 100 && price <= 5000)) return setSaid("price");
    // A form left open would end or restart memberships that were changed elsewhere since.
    const now = await reread();
    if (!now) return setSaid("unread");
    if ((now.page?.price?.cents ?? null) !== seeded) return setSaid("changed");
    const done = await save.run({
      about: about.trim() || null,
      adultsOnly,
      isOpen,
      price: paid ? { cents: price } : null,
    });
    if (!done) return;
    setSeeded(paid ? price : null);
    setSaid("saved");
  }

  return (
    <View style={{ gap: 16 }}>
      <TextField
        label="About you and your books"
        tall={110}
        maxLength={4000}
        value={about}
        onChangeText={setAbout}
      />
      <Choice label="Membership" options={MEMBERSHIP} value={membership} onChange={setMembership} />
      {paid ? (
        <View style={{ gap: 8 }}>
          <TextField
            label="US dollars a month"
            short
            keyboardType="decimal-pad"
            value={dollars}
            onChangeText={setDollars}
          />
          <Line tone="dim">
            {MEMBERSHIP_WORDS.what} {MEMBERSHIP_WORDS.terms} It needs your payouts set up.
          </Line>
          <Button quiet label="Payouts" onPress={() => router.push("/payouts")} />
        </View>
      ) : page?.price ? (
        <Line tone="crit">{MEMBERSHIP_WORDS.ends}</Line>
      ) : null}
      <Check label="For adults only" on={adultsOnly} onChange={setAdultsOnly} />
      <Check label="Open to readers" on={isOpen} onChange={setIsOpen} />
      {(paid || adultsOnly) && !adult ? (
        <AdultStep words={paid ? "Taking payment" : "A page for adults"} />
      ) : (
        <Button
          label={save.pending ? "Saving…" : page ? "Save" : "Make my page"}
          disabled={save.pending}
          onPress={() => void submit()}
        />
      )}
      {said === "saved" ? <Line>Saved.</Line> : null}
      <Problem
        error={
          said === "price"
            ? "A membership is from $1 to $50 a month, like 5 or 5.50."
            : said === "changed"
              ? "Your membership price was changed somewhere else. Go back, open this page again, and make your change."
              : said === "unread"
                ? "Your page could not be checked. Try again."
                : save.error
        }
      />
    </View>
  );
}

function Recommendations({ recommends }: Pick<MyWriterPage, "recommends">) {
  const router = useRouter();
  const { run, pending, error } = useSetRecommendations();
  const [username, setUsername] = useState("");
  const names = recommends.map((w) => w.username);
  const name = username.trim().replace(/^@/, "");

  return (
    <View style={{ gap: 10 }}>
      <Heading>Writers you recommend</Heading>
      <Line tone="dim">{RECOMMEND_NOTE}</Line>
      {recommends.map((w) => (
        <View key={w.id} className="flex-row items-center justify-between" style={{ gap: 10 }}>
          <Line
            tone="link"
            size={15}
            style={{ flex: 1 }}
            onPress={() => router.push(`/writers/${w.username}`)}
          >
            {personName(w)}
          </Line>
          <Button
            quiet
            label="Remove"
            accessibilityLabel={`Remove ${personName(w)}`}
            disabled={pending}
            onPress={() => void run(names.filter((n) => n !== w.username))}
          />
        </View>
      ))}
      {recommends.length < 10 ? (
        <>
          <TextField
            label="Username"
            autoCapitalize="none"
            maxLength={64}
            editable={!pending}
            value={username}
            onChangeText={setUsername}
          />
          <Button
            quiet
            label="Add"
            disabled={pending || !name}
            onPress={() => void run([...names, name]).then((done) => done && setUsername(""))}
          />
        </>
      ) : null}
      <Problem error={error} />
    </View>
  );
}

export default function MyWriterPageScreen() {
  const router = useRouter();
  const username = useMe().data?.profile?.username;
  const mine = useMyWriterPage();
  // The form is filled once, so it waits for the page as it is now: a kept copy may be older than a change made on the website.
  const [ready, setReady] = useState(false);
  if (!ready && !mine.isFetching) setReady(true);
  return (
    <ReadFrame
      query={ready ? mine : { ...mine, isPending: true }}
      notFound="Sign in to make your page."
      title={() => "Your page"}
      refresh={[keys.myWriterPage, keys.earnings, ["reads", "emails"]]}
      keyboard
    >
      {({ page, recommends }) => (
        <View style={{ gap: 28 }}>
          <View style={{ gap: 10 }}>
            {page ? <Line>{pageCounts(page)}</Line> : null}
            <View className="flex-row flex-wrap" style={{ gap: 10 }}>
              {page && username ? (
                <Button
                  quiet
                  label="See it as readers do"
                  onPress={() => router.push(`/writers/${username}`)}
                />
              ) : null}
              <Button
                quiet
                label="Write on foxing.app"
                onPress={() => void Linking.openURL(webPage("write"))}
              />
            </View>
          </View>
          <Settings
            page={page}
            reread={async () => {
              const fresh = await mine.refetch();
              return fresh.isError ? undefined : fresh.data;
            }}
          />
          {page ? (
            <>
              <View style={{ gap: 10 }}>
                <Heading>Earnings</Heading>
                <LeadEarnings readId={page.id} writer />
              </View>
              <LeadEmails readId={page.id} />
              <Recommendations recommends={recommends} />
            </>
          ) : null}
        </View>
      )}
    </ReadFrame>
  );
}
