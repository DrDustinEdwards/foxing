import { useState } from "react";
import { View, Text, Pressable, TextInput, ActivityIndicator } from "react-native";
import { Screen } from "@/components/ui/screen";
import { Heading as PageHeading, Line } from "@/components/ui/form-parts";
import { clearDevice, signOutAndClear } from "@/lib/sign-out";
import { Check } from "phosphor-react-native";
import { USERNAME_HINT, type UsernameStatus, type useOnboarding } from "@foxing/client";
import { Colors, useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverBox } from "@/components/book/cover-box";
import { ErrorState } from "@/components/ui/error-state";

export function isValidGoal(value: string): boolean {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 && n <= 200;
}

const C = Colors.dark;

export function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <View style={{ flex: 1, backgroundColor: C.bgBase }}>
      <Screen style={{ alignItems: "center", justifyContent: "center", paddingHorizontal: 32 }}>
        <Text
          style={{
            fontFamily: Fonts.display,
            fontSize: 56,
            color: C.brandUi,
            marginBottom: 12,
            letterSpacing: -1,
          }}
        >
          Foxing
        </Text>
        <Text
          style={{
            fontFamily: Fonts.bodyItalic,
            fontSize: 18,
            color: C.textPrimary,
            marginBottom: 48,
            textAlign: "center",
          }}
        >
          reading, together.
        </Text>
        <Pressable
          onPress={onStart}
          accessibilityRole="button"
          accessibilityLabel="Start"
          style={{
            backgroundColor: C.brandUi,
            paddingHorizontal: 28,
            paddingVertical: 14,
            borderRadius: 999,
          }}
        >
          <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 15, color: C.textOnBrand }}>
            Start
          </Text>
        </Pressable>
        {/* Nothing else opens until there is a profile, so the wrong account is left from here. */}
        <Line
          accessibilityRole="button"
          onPress={() => void signOutAndClear().catch(() => clearDevice())}
          style={{ color: C.textSecondary, marginTop: 24, paddingVertical: 8 }}
        >
          Sign out
        </Line>
      </Screen>
    </View>
  );
}

export function TasteStep({
  genres,
  setGenres,
  options,
  goalBooks,
  setGoalBooks,
}: {
  genres: Set<string>;
  setGenres: (s: Set<string>) => void;
  options: { slug: string; label: string }[];
  goalBooks: string;
  setGoalBooks: (v: string) => void;
}) {
  const colors = useColors();
  const [year] = useState(() => new Date().getFullYear());
  return (
    <View>
      <Heading>What do you love to read?</Heading>
      <Hint>Pick at least two, and we will recommend books to match.</Hint>
      <View className="flex-row flex-wrap" style={{ gap: 10 }}>
        {options.map(({ slug, label }) => {
          const active = genres.has(slug);
          return (
            <Pressable
              key={slug}
              onPress={() => {
                const next = new Set(genres);
                if (next.has(slug)) next.delete(slug);
                else next.add(slug);
                setGenres(next);
              }}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              accessibilityLabel={label}
              className="flex-row items-center justify-center px-4 py-4 rounded-2xl border"
              style={{
                width: "47%",
                backgroundColor: active ? colors.bgSelected : colors.bgSurface,
                borderColor: active ? colors.borderBrand : colors.borderSubtle,
              }}
            >
              {active ? <Check color={colors.brandText} size={14} weight="bold" /> : null}
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 13,
                  color: active ? colors.brandText : colors.textPrimary,
                  marginLeft: active ? 6 : 0,
                  textAlign: "center",
                }}
                numberOfLines={2}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={{ marginTop: 24 }}>
        <Heading>How many books do you want to read this year?</Heading>
        <Hint>Pick a number between 1 and 200. You can change it later.</Hint>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Text style={{ fontFamily: Fonts.body, fontSize: 15, color: colors.textSecondary }}>
            I want to read
          </Text>
          <TextInput
            value={goalBooks}
            onChangeText={(t) => setGoalBooks(t.replace(/[^0-9]/g, "").slice(0, 3))}
            keyboardType="number-pad"
            maxLength={3}
            accessibilityLabel="Books per year goal"
            style={{
              fontFamily: Fonts.mono,
              fontSize: 18,
              color: colors.textPrimary,
              backgroundColor: colors.bgSurface,
              borderColor: isValidGoal(goalBooks) ? colors.borderInteractive : colors.error,
              borderWidth: 1,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 8,
              minWidth: 70,
              textAlign: "center",
            }}
          />
          <Text style={{ fontFamily: Fonts.body, fontSize: 15, color: colors.textSecondary }}>
            books in {year}
          </Text>
        </View>
      </View>
    </View>
  );
}

export function ProfileStep({
  username,
  setUsername,
  displayName,
  setDisplayName,
  status,
}: {
  username: string;
  setUsername: (v: string) => void;
  displayName: string;
  setDisplayName: (v: string) => void;
  status: UsernameStatus | null;
}) {
  const colors = useColors();
  const input =
    "font-ui rounded-xl px-4 py-4 text-base bg-bg-surface-light dark:bg-bg-surface-dark text-text-primary-light dark:text-text-primary-dark border border-border-interactive-light dark:border-border-interactive-dark";
  const note =
    status === "invalid"
      ? USERNAME_HINT
      : status === "checking"
        ? "Checking…"
        : status === "available"
          ? `${username.trim().toLowerCase()} is available`
          : status === "taken"
            ? `${username.trim().toLowerCase()} is taken`
            : status === "unchecked"
              ? "This name could not be checked. Go on, and you will hear if it is taken."
              : null;
  return (
    <View>
      <Heading>Make your profile</Heading>
      <View className="gap-4">
        <View className="gap-1">
          <TextInput
            value={username}
            onChangeText={setUsername}
            placeholder="Username"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="none"
            autoComplete="username"
            autoCorrect={false}
            maxLength={30}
            accessibilityLabel="Username"
            className={input}
          />
          {note ? (
            <Text
              accessibilityLiveRegion="polite"
              className={`font-ui text-xs px-2 ${
                status === "available"
                  ? "text-success-light dark:text-success-dark"
                  : status === "checking" || status === "unchecked"
                    ? "text-text-tertiary-light dark:text-text-tertiary-dark"
                    : "text-error-light dark:text-error-dark"
              }`}
            >
              {note}
            </Text>
          ) : null}
        </View>
        <TextInput
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Display name"
          placeholderTextColor={colors.textTertiary}
          maxLength={80}
          accessibilityLabel="Display name"
          className={input}
        />
      </View>
    </View>
  );
}

export function FirstBookStep({
  starters,
  picked,
  setPicked,
}: {
  starters: ReturnType<typeof useOnboarding>;
  picked: Set<string>;
  setPicked: (s: Set<string>) => void;
}) {
  const colors = useColors();
  const books = starters.data?.starters ?? [];
  return (
    <View>
      <Heading>Start with a great book</Heading>
      <Hint>Pick any that catch your eye. They go on your Want to read shelf.</Hint>
      {starters.isPending ? (
        <ActivityIndicator color={colors.brandUi} />
      ) : starters.isError ? (
        <ErrorState query={starters} />
      ) : books.length === 0 ? (
        <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary }}>
          No starter books right now.
        </Text>
      ) : (
        <View className="flex-row flex-wrap" style={{ gap: 10 }}>
          {books.map((b) => {
            const active = picked.has(b.id);
            return (
              <Pressable
                key={b.id}
                onPress={() => {
                  const next = new Set(picked);
                  if (next.has(b.id)) next.delete(b.id);
                  else next.add(b.id);
                  setPicked(next);
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: active }}
                accessibilityLabel={`${b.title} by ${b.author}`}
                className="rounded-xl border overflow-hidden"
                style={{
                  width: "47%",
                  backgroundColor: active ? colors.bgSelected : colors.bgSurface,
                  borderColor: active ? colors.borderBrand : colors.borderSubtle,
                }}
              >
                <CoverBox
                  uri={b.coverUrl}
                  width="100%"
                  radius={0}
                  iconSize={22}
                  imageLabel={`${b.title} cover`}
                />
                <View style={{ padding: 8 }}>
                  <Text
                    style={{
                      fontFamily: Fonts.uiMedium,
                      fontSize: 12,
                      color: colors.textPrimary,
                    }}
                    numberOfLines={2}
                  >
                    {b.title}
                  </Text>
                  <Text
                    style={{ fontFamily: Fonts.ui, fontSize: 10, color: colors.textTertiary }}
                    numberOfLines={1}
                  >
                    {b.author}
                  </Text>
                </View>
                {active ? (
                  <View
                    style={{
                      position: "absolute",
                      top: 6,
                      right: 6,
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      backgroundColor: colors.brandUi,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Check color={colors.textOnBrand} size={12} weight="bold" />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const Heading = ({ children }: { children: string }) => (
  <PageHeading size={24} style={{ marginBottom: 6 }}>
    {children}
  </PageHeading>
);

const Hint = ({ children }: { children: string }) => (
  <Line size={14} style={{ marginBottom: 14 }}>
    {children}
  </Line>
);
