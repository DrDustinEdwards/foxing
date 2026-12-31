import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Button } from "@/components/ui/button";
import { Problem } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { CaretLeft } from "phosphor-react-native";
import {
  useCreateGoal,
  useOnboard,
  useOnboarding,
  useSetBookStatus,
  useUsernameStatus,
} from "@foxing/client";
import { authClient } from "@/lib/api";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import {
  FirstBookStep,
  isValidGoal,
  ProfileStep,
  TasteStep,
  Welcome,
} from "@/components/onboarding/onboarding-steps";
import { ErrorState } from "@/components/ui/error-state";

const STEPS = ["profile", "taste", "first_book"] as const;

export default function OnboardingScreen() {
  const colors = useColors();
  const onboard = useOnboard();
  const createGoal = useCreateGoal();
  const setBookStatus = useSetBookStatus();
  const { data: session } = authClient.useSession();
  const onboarding = useOnboarding();
  // -1 is the welcome, which is not counted as a step.
  const [idx, setIdx] = useState(-1);
  const step = STEPS[idx];
  const last = idx === STEPS.length - 1;
  const submitting = onboard.pending || createGoal.pending;

  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState(session?.user?.name ?? "");
  const [genres, setGenres] = useState<Set<string>>(new Set());
  const [goalBooks, setGoalBooks] = useState<string>("12");
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const handle = username.trim().toLowerCase();
  const status = useUsernameStatus(handle);

  // One pass at the end, with the same writes every other screen makes: the profile first, then the picked books, which
  // wait in the queue like any shelf change, and the goal. Skipped steps are cleared, so only what is set is sent. A
  // retry of a profile saved without the answer arriving is refused "Already onboarded"; the write rereads the account
  // either way, and the app moves on.
  async function finish(save: boolean) {
    const made = await onboard.run({
      username: handle,
      displayName: displayName.trim() || undefined,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      favoriteGenres: genres.size > 0 ? [...genres] : undefined,
    });
    if (made === undefined) return;
    if (save) for (const bookId of picked) setBookStatus.fire({ bookId, status: "want" });
    if (!isValidGoal(goalBooks)) return;
    const goal = await createGoal.run({
      type: "books",
      target: parseInt(goalBooks, 10),
      periodType: "year",
      year: new Date().getFullYear(),
    });
    if (goal === undefined)
      Alert.alert("Your goal was not saved", "Your profile is ready. Set the goal in Goals.");
  }

  const go = (save: boolean) => (last ? void finish(save) : setIdx(idx + 1));

  const canAdvance =
    (step === "profile" && (status === "available" || status === "unchecked")) ||
    (step === "taste" && genres.size >= 2 && isValidGoal(goalBooks)) ||
    step === "first_book";

  if (!step) return <Welcome onStart={() => setIdx(0)} />;

  return (
    <Screen>
      <View className="flex-row items-center justify-between px-3 py-2">
        <Pressable
          onPress={() => setIdx(idx - 1)}
          hitSlop={10}
          className="p-2"
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <CaretLeft color={colors.textPrimary} size={20} />
        </Pressable>
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textSecondary }}>
          {idx + 1} of {STEPS.length}
        </Text>
        <View style={{ width: 36 }} />
      </View>
      <View className="flex-row gap-1 px-4 mb-3">
        {STEPS.map((_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 3,
              borderRadius: 2,
              backgroundColor: i <= idx ? colors.brandUi : colors.bgSunken,
            }}
          />
        ))}
      </View>

      <KeyboardAwareScrollView
        bottomOffset={24}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 32 }}
      >
        {step === "profile" ? (
          <ProfileStep
            username={username}
            setUsername={setUsername}
            displayName={displayName}
            setDisplayName={setDisplayName}
            status={handle ? status : null}
          />
        ) : step === "taste" && onboarding.isError ? (
          <ErrorState query={onboarding} />
        ) : step === "taste" && onboarding.isPending ? (
          <ActivityIndicator color={colors.brandUi} />
        ) : step === "taste" ? (
          <TasteStep
            genres={genres}
            setGenres={setGenres}
            options={(onboarding.data?.genres ?? []).map((g) => ({
              slug: g.subject,
              label: g.label,
            }))}
            goalBooks={goalBooks}
            setGoalBooks={setGoalBooks}
          />
        ) : (
          <FirstBookStep starters={onboarding} picked={picked} setPicked={setPicked} />
        )}
        <Problem error={onboard.error} />
      </KeyboardAwareScrollView>

      <View
        className="flex-row items-center px-4 py-3"
        style={{ gap: 12, justifyContent: step === "profile" ? "flex-end" : "space-between" }}
      >
        {step === "profile" ? null : (
          <Button
            quiet
            label={last ? "Skip for now" : "Skip"}
            disabled={submitting}
            onPress={() => {
              if (step === "taste") {
                setGenres(new Set());
                setGoalBooks("");
              }
              go(false);
            }}
          />
        )}
        <Button
          label={last ? "Start reading" : "Next"}
          disabled={!canAdvance}
          busy={submitting}
          onPress={() => go(true)}
        />
      </View>
    </Screen>
  );
}
