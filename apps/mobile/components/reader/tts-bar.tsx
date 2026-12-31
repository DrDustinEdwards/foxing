import { Screen } from "@/components/ui/screen";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { View, Text, Pressable } from "react-native";
import { type Icon, Play, Pause, SkipBack, SkipForward, X as XIcon } from "phosphor-react-native";
import * as Speech from "expo-speech";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Line } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { SectionLabel } from "@/components/ui/section-label";
import type { ChapterText } from "./reader-types";
import { sentenceAt, splitSentences } from "./readium-helpers";

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

/** Reads the book aloud from the page in view, on through the chapters. Mount it only while it is open: unmounting is what stops the voice. */
export function TtsBar({
  start,
  language,
  onSentence,
  onChapterEnd,
  onClose,
}: {
  start: ChapterText;
  /** The book's language code ("en"), so the voice matches the text, not the device. */
  language: string;
  /** The sentence to mark on the page; null for none. */
  onSentence: (sentence: string | null) => void;
  /** The next chapter's words, or null to stop there. */
  /** `wanted` is false once Listen was paused or closed, and then the page is not turned. */
  onChapterEnd: (wanted: () => boolean) => Promise<ChapterText | null>;
  onClose: () => void;
}) {
  const colors = useColors();
  const [sentences, setSentences] = useState(() =>
    splitSentences(start.text, Speech.maxSpeechInputLength),
  );
  const [index, setIndex] = useState(() => sentenceAt(sentences, start.progression));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  // The parent's callbacks change every render; the voice answers long after the one it was started in.
  const host = useRef({ onSentence, onChapterEnd });
  useLayoutEffect(() => {
    host.current = { onSentence, onChapterEnd };
  });
  // Counts what was asked of the voice, so an answer about something since stopped or skipped is ignored.
  const asked = useRef(0);

  useEffect(
    () => () => {
      asked.current += 1;
      void Speech.stop();
      host.current.onSentence(null);
    },
    [],
  );

  function show(list: string[], i: number) {
    setIndex(i);
    host.current.onSentence(list[i] ?? null);
  }
  function stop() {
    asked.current += 1;
    void Speech.stop();
    setPlaying(false);
  }

  function speak(list: string[], i: number, rate: number) {
    const ask = ++asked.current;
    const answer = (then: () => void) => () => {
      if (ask === asked.current) then();
    };
    setPlaying(true);
    setFailed(false);
    show(list, i);
    Speech.speak(list[i]!, {
      rate,
      // Only a well-formed code is passed; anything else leaves the device default.
      ...(/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(language) ? { language } : {}),
      // Only a sentence that finished gets here; one that was stopped does not.
      onDone: answer(() => {
        if (i + 1 < list.length) speak(list, i + 1, rate);
        else void turnChapter(ask, rate);
      }),
      onError: answer(() => {
        setPlaying(false);
        setFailed(true);
        host.current.onSentence(null);
      }),
    });
  }

  async function turnChapter(ask: number, rate: number) {
    const next = await host.current.onChapterEnd(() => ask === asked.current).catch(() => null);
    if (ask !== asked.current) return;
    const list = splitSentences(next?.text ?? "", Speech.maxSpeechInputLength);
    if (list.length > 0) {
      setSentences(list);
      speak(list, 0, rate);
      return;
    }
    // Play starts the chapter over.
    setPlaying(false);
    setIndex(0);
    host.current.onSentence(null);
  }

  /** Goes to a sentence, or says the same one at another speed. */
  function go(i: number, rate = speed) {
    if (!playing) {
      show(sentences, i);
      return;
    }
    stop();
    speak(sentences, i, rate);
  }

  const empty = sentences.length === 0;
  const PlayIcon = playing ? Pause : Play;

  return (
    <Screen
      bare
      edges={["bottom"]}
      pointerEvents="box-none"
      className="absolute bottom-0 left-0 right-0"
    >
      <View
        className="mx-3 mb-2 rounded-lg bg-bg-base-light dark:bg-bg-base-dark"
        style={{
          padding: 12,
          gap: 10,
          shadowColor: colors.shadowMd,
          shadowOpacity: 1,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: -2 },
          elevation: 8,
        }}
      >
        <View className="flex-row items-center">
          <SectionLabel style={{ flex: 1 }}>Listen</SectionLabel>
          <Pressable
            onPress={onClose}
            hitSlop={14}
            accessibilityRole="button"
            accessibilityLabel="Close Listen"
          >
            <XIcon color={colors.textPrimary} size={16} />
          </Pressable>
        </View>
        {failed ? (
          <Line tone="crit">This phone could not read that aloud. Press Play to try again.</Line>
        ) : (
          <Text
            style={{
              fontFamily: Fonts.ui,
              fontSize: 13,
              color: colors.textPrimary,
              lineHeight: 19,
            }}
            numberOfLines={2}
          >
            {empty ? "Nothing to read in this chapter." : sentences[index]}
          </Text>
        )}
        <View className="flex-row items-center justify-center" style={{ gap: 24 }}>
          <Skip
            label="Previous sentence"
            Icon={SkipBack}
            disabled={index === 0}
            onPress={() => go(index - 1)}
          />
          <Pressable
            onPress={() => (playing ? stop() : speak(sentences, index, speed))}
            disabled={empty}
            accessibilityRole="button"
            accessibilityLabel={playing ? "Pause" : "Play"}
            accessibilityState={{ disabled: empty }}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              opacity: empty ? 0.4 : 1,
              backgroundColor: colors.brandUi,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <PlayIcon color={colors.textOnBrand} size={22} weight="fill" />
          </Pressable>
          <Skip
            label="Next sentence"
            Icon={SkipForward}
            disabled={index + 1 >= sentences.length}
            onPress={() => go(index + 1)}
          />
        </View>
        <View className="flex-row justify-center" style={{ gap: 8 }}>
          {SPEED_OPTIONS.map((s) => (
            <Pill
              key={s}
              label={`${s}x`}
              accessibilityLabel={`Speed ${s} times`}
              active={s === speed}
              onPress={() => {
                setSpeed(s);
                if (playing) go(index, s);
              }}
            />
          ))}
        </View>
      </View>
    </Screen>
  );
}

function Skip({
  label,
  Icon,
  disabled,
  onPress,
}: {
  label: string;
  Icon: Icon;
  disabled: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={{ opacity: disabled ? 0.4 : 1 }}
    >
      <Icon color={colors.textPrimary} size={22} />
    </Pressable>
  );
}
