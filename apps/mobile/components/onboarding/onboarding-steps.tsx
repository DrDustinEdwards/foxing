import { useState } from "react";
import { View, Text, Pressable, TextInput, ActivityIndicator } from "react-native";
import { DeleteAccountSheet } from "@/components/settings/account-sheets";
import { Button } from "@/components/ui/button";
import { Screen } from "@/components/ui/screen";
import { Slogan } from "@/components/ui/slogan";
import { TailBookmark } from "@/components/ui/tail";
import { Heading as PageHeading, Line, TextField } from "@/components/ui/form-parts";
import { signOut } from "@/lib/sign-out";
import { Check } from "phosphor-react-native";
import { USERNAME_HINT, type UsernameStatus, type useOnboarding } from "@foxing/client";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";
import { CoverBox } from "@/components/book/cover-box";
import { ErrorState } from "@/components/ui/error-state";

export function isValidGoal(value: string): boolean {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 1 && n <= 200;
}

/** The first screen: the fox field, the slogan, and the tail as a bookmark hanging from the top edge. */
export function Welcome({ onStart }: { onStart: () => void }) {
  const colors = useColors();
  const [deleting, setDeleting] = useState(false);
  return (
    <View style={{ flex: 1, backgroundColor: colors.field }}>
      <TailBookmark />
      <Screen
        style={{
          backgroundColor: "transparent",
          justifyContent: "flex-end",
          paddingHorizontal: 24,
          paddingBottom: 24,
          gap: 32,
        }}
      >
        <View style={{ gap: 14 }}>
          <Slogan size={52} white />
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 18,
              lineHeight: 26,
              color: colors.textOnField,
            }}
          >
            Classics, your own ebooks, and a book club that reads at your speed.
          </Text>
        </View>
        <View style={{ gap: 16 }}>
          <Button wide tone="white" label="Start reading" onPress={onStart} />
          {/* Nothing else opens until there is a profile, so the wrong account is left, or deleted, from here. */}
          <View className="flex-row" style={{ gap: 8 }}>
            <Button onDark label="Sign out" onPress={() => void signOut()} />
            <Button onDark label="Delete account" onPress={() => setDeleting(true)} />
          </View>
        </View>
      </Screen>
      {deleting ? <DeleteAccountSheet onClose={() => setDeleting(false)} /> : null}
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
              className="flex-row items-center justify-center px-4 py-4 rounded-lg"
              style={{
                width: "47%",
                backgroundColor: active ? colors.textPrimary : colors.bgSurface,
              }}
            >
              {active ? <Check color={colors.bgSurface} size={14} weight="bold" /> : null}
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 13,
                  color: active ? colors.bgSurface : colors.textPrimary,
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
          <Text style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}>
            I want to read
          </Text>
          <TextInput
            value={goalBooks}
            onChangeText={(t) => setGoalBooks(t.replace(/[^0-9]/g, "").slice(0, 3))}
            keyboardType="number-pad"
            maxLength={3}
            accessibilityLabel="Books per year goal"
            style={{
              fontFamily: Fonts.ui,
              fontSize: 18,
              color: colors.textPrimary,
              backgroundColor: colors.bgSurface,
              borderColor: isValidGoal(goalBooks) ? "transparent" : colors.error,
              borderWidth: 1,
              borderRadius: Radius,
              paddingHorizontal: 12,
              paddingVertical: 8,
              minWidth: 70,
              textAlign: "center",
            }}
          />
          <Text style={{ fontFamily: Fonts.ui, fontSize: 15, color: colors.textSecondary }}>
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
          <TextField
            label="Username"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoComplete="username"
            maxLength={30}
          />
          {note ? (
            <Text
              accessibilityLiveRegion="polite"
              style={{
                fontFamily: Fonts.ui,
                fontSize: 12,
                paddingHorizontal: 8,
                color:
                  status === "available"
                    ? colors.success
                    : status === "checking" || status === "unchecked"
                      ? colors.textSecondary
                      : colors.error,
              }}
            >
              {note}
            </Text>
          ) : null}
        </View>
        <TextField
          label="Display name"
          value={displayName}
          onChangeText={setDisplayName}
          maxLength={80}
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
        <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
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
                className="rounded-lg overflow-hidden"
                style={{
                  width: "47%",
                  backgroundColor: active ? colors.textPrimary : colors.bgSurface,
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
                      color: active ? colors.bgSurface : colors.textPrimary,
                    }}
                    numberOfLines={2}
                  >
                    {b.title}
                  </Text>
                  <Text
                    style={{
                      fontFamily: Fonts.ui,
                      fontSize: 12,
                      color: active ? colors.bgSurface : colors.textSecondary,
                    }}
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
