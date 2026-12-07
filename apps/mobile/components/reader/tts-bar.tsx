import { Screen } from "@/components/ui/screen";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { Play, Pause, SkipBack, SkipForward, X as XIcon, Moon } from "phosphor-react-native";
import * as Speech from "expo-speech";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { useCountdown } from "./use-countdown";
import { SectionLabel } from "@/components/ui/section-label";
import { splitSentences } from "./readium-helpers";

const SPEED_OPTIONS = [0.75, 1.0, 1.25, 1.5, 2.0] as const;
const SLEEP_TIMERS = [15, 30, 45, 60] as const;

interface TtsBarProps {
  visible: boolean;
  chapterText: string;
  /** The book's language code ("en"), so the voice matches the text, not the device. */
  language?: string;
  onCurrentSentence?: (index: number | null, text: string | null) => void;
  onClose: () => void;
}

export function TtsBar({
  visible,
  chapterText,
  language,
  onCurrentSentence,
  onClose,
}: TtsBarProps) {
  const colors = useColors();
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEED_OPTIONS)[number]>(1);
  const [index, setIndex] = useState(0);
  const [sleepMinutes, setSleepMinutes] = useState<number | null>(null);
  // The parent passes an inline callback; read it through a ref so no effect or callback below re-runs on every parent render.
  const onCurrentSentenceRef = useRef(onCurrentSentence);
  useLayoutEffect(() => {
    onCurrentSentenceRef.current = onCurrentSentence;
  });

  const sentences = useMemo(() => splitSentences(chapterText), [chapterText]);

  // Closing the bar starts the next opening from the top with no timer.
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (!visible) {
      setPlaying(false);
      setIndex(0);
      setSleepMinutes(null);
    }
  }

  // The sentence's onDone callback advances by calling speakAt again; it goes through a ref because speakAt can't name itself while it is being defined.
  const speakAtRef = useRef<(i: number, rate?: number) => void>(() => {});

  const silence = useCallback(() => {
    try {
      void Speech.stop();
    } catch {}
  }, []);

  const stop = useCallback(() => {
    silence();
    setPlaying(false);
  }, [silence]);

  const speakAt = useCallback(
    (i: number, rate: number = speed) => {
      if (i < 0 || i >= sentences.length) {
        setPlaying(false);
        return;
      }
      const text = sentences[i];
      onCurrentSentenceRef.current?.(i + 1, text);
      setIndex(i);
      try {
        Speech.speak(text, {
          rate,
          // Only a well-formed code is passed; anything else leaves the device default.
          ...(language && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(language) ? { language } : {}),
          onDone: () => {
            // Auto-advance. onDone fires only when a sentence finishes; stop() (pause, skip, close) fires onStopped
            // instead, so a paused bar never advances.
            const next = i + 1;
            if (next >= sentences.length) {
              setPlaying(false);
              onCurrentSentenceRef.current?.(null, null);
              return;
            }
            speakAtRef.current(next);
          },
          onStopped: () => {
            /* expected on transitions */
          },
        });
      } catch (e) {
        console.warn("[tts] speak failed:", e instanceof Error ? e.message : e);
        setPlaying(false);
      }
    },
    [sentences, speed, language],
  );
  useLayoutEffect(() => {
    speakAtRef.current = speakAt;
  });

  useEffect(() => {
    if (!visible) {
      silence();
      onCurrentSentenceRef.current?.(null, null);
    }
  }, [visible, silence]);

  // Restart the current sentence so a speed change takes effect.
  const changeSpeed = (next: (typeof SPEED_OPTIONS)[number]) => {
    setSpeed(next);
    if (playing) {
      silence();
      speakAt(index, next);
    }
  };

  const togglePlay = useCallback(() => {
    if (playing) {
      stop();
      return;
    }
    setPlaying(true);
    speakAt(index);
  }, [index, playing, speakAt, stop]);

  const next = useCallback(() => {
    stop();
    const i = Math.min(sentences.length - 1, index + 1);
    setIndex(i);
    if (playing) {
      setPlaying(true);
      speakAt(i);
    }
  }, [index, playing, sentences.length, speakAt, stop]);

  const prev = useCallback(() => {
    stop();
    const i = Math.max(0, index - 1);
    setIndex(i);
    if (playing) {
      setPlaying(true);
      speakAt(i);
    }
  }, [index, playing, speakAt, stop]);

  const sleep = useCountdown(() => {
    stop();
    setSleepMinutes(null);
  }, 10_000);
  const { start: startCountdown, cancel: cancelCountdown } = sleep;

  const startSleepTimer = useCallback(
    (minutes: number) => {
      setSleepMinutes(minutes);
      startCountdown(minutes * 60_000);
    },
    [startCountdown],
  );

  const cancelSleepTimer = useCallback(() => {
    cancelCountdown();
    setSleepMinutes(null);
  }, [cancelCountdown]);

  // Closing the bar ends the timer too (the state reset is above).
  useEffect(() => {
    if (!visible) cancelCountdown();
  }, [visible, cancelCountdown]);

  if (!visible) return null;

  const currentText = sentences[index] ?? "";

  return (
    <Screen
      bare
      edges={["bottom"]}
      pointerEvents="box-none"
      className="absolute bottom-0 left-0 right-0"
    >
      <View
        className="mx-3 mb-2 rounded-2xl border bg-bg-elevated-light dark:bg-bg-elevated-dark border-border-subtle-light dark:border-border-subtle-dark"
        style={{
          padding: 12,
          shadowColor: "#000",
          shadowOpacity: 0.18,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: -2 },
          elevation: 8,
        }}
      >
        <View className="flex-row items-center" style={{ marginBottom: 8 }}>
          <SectionLabel style={{ flex: 1 }}>Listen</SectionLabel>
          {sleep.remainingMs !== null ? (
            <Pressable
              onPress={cancelSleepTimer}
              hitSlop={6}
              style={{ marginRight: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Cancel sleep timer"
            >
              <Text style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.brandText }}>
                {Math.ceil(sleep.remainingMs / 60_000)}m
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={onClose}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Close read aloud"
          >
            <XIcon color={colors.textPrimary} size={16} />
          </Pressable>
        </View>

        <>
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 13,
              color: colors.textPrimary,
              lineHeight: 19,
              marginBottom: 10,
            }}
            numberOfLines={2}
          >
            {currentText || (sentences.length === 0 ? "Nothing to read on this page." : "…")}
          </Text>

          <View className="flex-row items-center justify-center" style={{ gap: 18 }}>
            <Pressable
              onPress={prev}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Previous sentence"
            >
              <SkipBack color={colors.textPrimary} size={20} weight="regular" />
            </Pressable>
            <Pressable
              onPress={togglePlay}
              accessibilityRole="button"
              accessibilityLabel={playing ? "Pause" : "Play"}
              style={{
                width: 48,
                height: 48,
                borderRadius: 24,
                backgroundColor: colors.brandUi,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {playing ? (
                <Pause color={colors.textOnBrand} size={22} weight="fill" />
              ) : (
                <Play color={colors.textOnBrand} size={22} weight="fill" />
              )}
            </Pressable>
            <Pressable
              onPress={next}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Next sentence"
            >
              <SkipForward color={colors.textPrimary} size={20} weight="regular" />
            </Pressable>
          </View>

          <View className="flex-row items-center justify-between" style={{ marginTop: 10 }}>
            <View className="flex-row" style={{ gap: 4 }}>
              {SPEED_OPTIONS.map((s) => (
                <OptionChip
                  key={s}
                  label={`${s}x`}
                  accessibilityLabel={`Speed ${s}x`}
                  active={s === speed}
                  onPress={() => changeSpeed(s)}
                />
              ))}
            </View>
            <View className="flex-row items-center" style={{ gap: 4 }}>
              <Moon color={colors.textTertiary} size={12} />
              {SLEEP_TIMERS.map((m) => (
                <OptionChip
                  key={m}
                  label={String(m)}
                  accessibilityLabel={`Sleep in ${m} minutes`}
                  active={sleepMinutes === m}
                  onPress={() => (sleepMinutes === m ? cancelSleepTimer() : startSleepTimer(m))}
                />
              ))}
            </View>
          </View>
        </>
      </View>
    </Screen>
  );
}

function OptionChip({
  label,
  accessibilityLabel,
  active,
  onPress,
}: {
  label: string;
  accessibilityLabel: string;
  active: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      className="px-2 py-1 rounded-full"
      style={{
        backgroundColor: active ? colors.bgSelected : "transparent",
        borderWidth: 1,
        borderColor: active ? colors.borderBrand : colors.borderSubtle,
      }}
    >
      <Text
        style={{
          fontFamily: Fonts.mono,
          fontSize: 10,
          color: active ? colors.brandText : colors.textSecondary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
