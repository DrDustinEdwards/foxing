import { webPage } from "@/lib/web-url";
import {
  failedRequestMessage,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_LABELS,
  useMe,
  useSetNotificationPrefs,
  useSetVisibility,
  useStreak,
} from "@foxing/client";
import { WORDS_PER_PAGE } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import { useRouter } from "expo-router";
import { Trash } from "phosphor-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Linking, ScrollView, View } from "react-native";
import {
  ChangeEmailSheet,
  DeleteAccountSheet,
  LinkedAccounts,
} from "@/components/settings/account-sheets";
import {
  LinkRow,
  MetaHeader,
  Section,
  SegmentedRow,
  TimeRow,
  ToggleRow,
} from "@/components/settings/settings-rows";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorState } from "@/components/ui/error-state";
import { Line, Problem } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { shareAccountExport } from "@/lib/account-export";
import { getHapticsEnabled, setHapticsEnabled } from "@/lib/haptics";
import {
  DEFAULT_REMINDERS,
  readReminders,
  type ReminderPrefs,
  saveReminders,
} from "@/lib/local-notifications";
import { DEFAULT_USER_PREFS, getUserPrefs, setUserPrefs, type UserPrefs } from "@/lib/user-prefs";

const APP_VERSION = Constants.expoConfig?.version ?? "";

const LINKS = [
  ["Privacy policy", webPage("privacy")],
  ["Terms of service", webPage("terms")],
  ["Send feedback", "mailto:feedback@foxing.app"],
] as const;

export default function SettingsScreen() {
  const me = useMe();
  const profile = me.data?.profile;
  return (
    <Screen>
      <BackHeader title="Settings" />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 48 }}>
        <PhoneSettings />
        <MetaHeader>Account</MetaHeader>
        {me.data && profile ? (
          <AccountSettings email={me.data.user.email} profile={profile} />
        ) : me.isPending ? (
          <Loading />
        ) : (
          <ErrorState query={me} />
        )}
        <About />
      </ScrollView>
    </Screen>
  );
}

function Loading() {
  return <ActivityIndicator color={useColors().brandUi} style={{ marginVertical: 24 }} />;
}

/** A row of the card with words in it and nothing to press. */
function FactRow({ label, children }: { label: string; children: string }) {
  const colors = useColors();
  return (
    <View className="px-3 py-3 border-t" style={{ borderTopColor: colors.borderSubtle }}>
      <Line size={12} tone="dim">
        {label}
      </Line>
      <Line tone="strong">{children}</Line>
    </View>
  );
}

/** What this phone keeps for the reader. */
function PhoneSettings() {
  const streak = useStreak().data;
  const [hapticsOn, setHapticsOn] = useState(true);
  const [prefs, setPrefs] = useState<UserPrefs>(DEFAULT_USER_PREFS);
  const [reminders, setReminders] = useState<ReminderPrefs>(DEFAULT_REMINDERS);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    void Promise.all([getHapticsEnabled(), getUserPrefs(), readReminders()])
      .then(([haptics, stored, reminding]) => {
        setHapticsOn(haptics);
        setPrefs(stored);
        setReminders(reminding);
      })
      .catch(Sentry.captureException)
      .finally(() => setLoaded(true));
  }, []);

  const change = (next: Partial<UserPrefs>) => {
    setPrefs({ ...prefs, ...next });
    void setUserPrefs(next);
  };
  const remind = (next: Partial<ReminderPrefs>) => {
    const all = { ...reminders, ...next };
    setReminders(all);
    void saveReminders(all, streak)
      .then((allowed) => {
        if (allowed) return;
        // Left on, the switch would promise a reminder that never comes.
        const off = { ...all, dailyReminder: false, streakAtRisk: false };
        setReminders(off);
        Alert.alert(
          "Notifications are off for Foxing",
          "Allow them in your phone's settings, then turn the reminder on again.",
          [
            { text: "Not now", style: "cancel" },
            { text: "Open settings", onPress: () => void Linking.openSettings() },
          ],
        );
        return saveReminders(off, streak);
      })
      .catch((error) => {
        Sentry.captureException(error);
        Alert.alert("Could not set the reminder", "Try again.");
      });
  };

  if (!loaded) return <Loading />;
  const pace = prefs.calibratedWpm;
  return (
    <>
      <MetaHeader>Reading</MetaHeader>
      <Section title="Defaults">
        <ToggleRow
          label="Keep screen awake while reading"
          value={prefs.keepAwake}
          onChange={(keepAwake) => change({ keepAwake })}
        />
        <ToggleRow
          label="Haptic feedback"
          value={hapticsOn}
          onChange={(on) => {
            setHapticsOn(on);
            void setHapticsEnabled(on);
          }}
        />
      </Section>

      <Section title="Reading speed">
        <SegmentedRow
          label="Unit"
          value={prefs.speedUnit}
          options={[
            { value: "wpm", label: "Words/min" },
            { value: "pages_per_hour", label: "Pages/hr" },
          ]}
          onChange={(speedUnit) => change({ speedUnit })}
        />
        <FactRow label="Your pace">
          {!pace
            ? "Still learning your pace…"
            : prefs.speedUnit === "wpm"
              ? `${pace} words a minute`
              : `${Math.round((pace * 60) / WORDS_PER_PAGE)} pages an hour`}
        </FactRow>
      </Section>

      <Section title="Reminders on this phone">
        <ToggleRow
          label="Daily reading reminder"
          value={reminders.dailyReminder}
          onChange={(dailyReminder) => remind({ dailyReminder })}
        />
        {reminders.dailyReminder ? (
          <TimeRow
            label="Reminder time"
            value={reminders.reminderTime}
            onChange={(reminderTime) => remind({ reminderTime })}
          />
        ) : null}
        <ToggleRow
          label="Streak reminder at 8 PM"
          sub="Only on a day you have not read yet"
          value={reminders.streakAtRisk}
          onChange={(streakAtRisk) => remind({ streakAtRisk })}
        />
      </Section>
    </>
  );
}

/** What the server keeps, once it is here: a switch shown before that would save a guess over it. */
function AccountSettings({ email, profile }: { email: string; profile: W.MyProfile }) {
  const router = useRouter();
  const setVisibility = useSetVisibility();
  const setPrefs = useSetNotificationPrefs();
  const [sheet, setSheet] = useState<"email" | "delete" | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const visibility = {
    profile: "public",
    progress: "public",
    defaultAnnotation: "private",
    ...profile.visibility,
  } as const;
  const show = (change: Partial<W.MyProfile["visibility"]>) =>
    setVisibility.fire({ ...visibility, ...change });
  const { categories, quietHours } = profile.notificationPrefs;

  const exportData = async () => {
    setExporting(true);
    setExportError(null);
    try {
      await shareAccountExport();
    } catch (error) {
      Sentry.captureException(error);
      setExportError(failedRequestMessage(error));
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Problem error={setVisibility.error ?? setPrefs.error} />

      <Section title="Sign-in">
        <LinkRow label={`Email: ${email}`} onPress={() => setSheet("email")} />
        <LinkedAccounts Row={(row) => <LinkRow {...row} />} />
      </Section>

      <Section title="Notifications">
        {NOTIFICATION_CATEGORIES.map((category) => (
          <ToggleRow
            key={category}
            label={NOTIFICATION_LABELS[category]}
            value={categories[category] ?? false}
            onChange={(on) => setPrefs.fire({ categories: { [category]: on } })}
          />
        ))}
        <ToggleRow
          label="Quiet hours"
          value={quietHours !== null}
          onChange={(on) =>
            setPrefs.fire({ quietHours: on ? { start: "22:00", end: "07:00" } : null })
          }
        />
        {quietHours ? (
          <>
            <TimeRow
              label="From"
              value={quietHours.start}
              onChange={(start) => setPrefs.fire({ quietHours: { ...quietHours, start } })}
            />
            <TimeRow
              label="To"
              value={quietHours.end}
              onChange={(end) => setPrefs.fire({ quietHours: { ...quietHours, end } })}
            />
          </>
        ) : null}
      </Section>

      <Section title="Privacy">
        <ToggleRow
          label="Public profile"
          value={visibility.profile === "public"}
          onChange={(on) => show({ profile: on ? "public" : "private" })}
        />
        <ToggleRow
          label="Share reading progress"
          value={visibility.progress === "public"}
          onChange={(on) => show({ progress: on ? "public" : "private" })}
        />
        <SegmentedRow
          label="New highlights and notes are seen by"
          value={visibility.defaultAnnotation}
          options={[
            { value: "private", label: "Only me" },
            { value: "friends", label: "Close friends" },
            { value: "public", label: "Everyone" },
          ]}
          onChange={(defaultAnnotation) => show({ defaultAnnotation })}
        />
      </Section>

      <Section title="Data">
        <LinkRow
          label="Import from Goodreads or StoryGraph"
          onPress={() => router.push("/import")}
        />
        <LinkRow
          label={exporting ? "Preparing export…" : "Export my data"}
          onPress={() => {
            if (!exporting) void exportData();
          }}
        />
        {exportError ? (
          <View className="p-3">
            <Problem error={exportError} />
          </View>
        ) : null}
        <LinkRow
          label="Delete account"
          Icon={Trash}
          destructive
          onPress={() => setSheet("delete")}
        />
      </Section>

      <Section title="People">
        <LinkRow label="Manage close friends" onPress={() => router.push("/close-friends")} />
        <LinkRow label="Blocked people" onPress={() => router.push("/settings/blocked")} />
      </Section>

      {sheet === "email" ? <ChangeEmailSheet email={email} onClose={() => setSheet(null)} /> : null}
      {sheet === "delete" ? <DeleteAccountSheet onClose={() => setSheet(null)} /> : null}
    </>
  );
}

function About() {
  // A phone with no mail app cannot open the last one.
  const open = (url: string) =>
    void Linking.openURL(url).catch(() =>
      Alert.alert("Could not open that", url.replace("mailto:", "Write to us at ")),
    );
  return (
    <Section title="About">
      <FactRow label="Version">{APP_VERSION}</FactRow>
      {LINKS.map(([label, url]) => (
        <LinkRow key={url} label={label} onPress={() => open(url)} />
      ))}
    </Section>
  );
}
