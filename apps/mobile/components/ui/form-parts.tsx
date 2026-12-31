// The app's small text and form parts.
import { Title } from "@/components/ui/title";
import { Check as CheckIcon } from "phosphor-react-native";
import { type ComponentProps, type ReactNode, useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  View,
} from "react-native";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { CoverRadius, Radius } from "@/constants/shape";

/** A moment on the phone's own clock. */
export const whenText = (at: number) =>
  new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A day of the week in the reader's own language; `day` is a UTC midnight. */
export const weekdayText = (day: number, style: "narrow" | "long") =>
  new Date(day).toLocaleDateString(undefined, { timeZone: "UTC", weekday: style });

/** A day on the phone's own calendar. */
export const dayText = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" });

/** The most the server takes for a note, a post, or a reply. */
export const WRITING_MAX = 20_000;

export function Line({
  tone,
  size = 13,
  style,
  onPress,
  ...text
}: {
  tone?: "dim" | "crit" | "strong" | "link";
  size?: number;
  /** The line goes somewhere. */
  onPress?: () => void;
} & Omit<TextProps, "onPress">) {
  const colors = useColors();
  const color = {
    crit: colors.error,
    dim: colors.textSecondary,
    strong: colors.textPrimary,
    link: colors.brandText,
    plain: colors.textSecondary,
  }[tone ?? "plain"];
  return (
    <Text
      accessibilityRole={tone === "crit" ? "alert" : onPress ? "link" : undefined}
      onPress={onPress}
      {...text}
      style={[{ fontFamily: Fonts.ui, fontSize: size, lineHeight: size + 6, color }, style]}
    />
  );
}

/** A line of its own that goes somewhere, tall enough to tap. */
export function LinkLine({
  onPress,
  ...line
}: ComponentProps<typeof Line> & { onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
    >
      <Line tone="link" {...line} />
    </Pressable>
  );
}

/** Why a write was refused, or nothing. */
export function Problem({ error }: { error: string | null | undefined }) {
  return error ? <Line tone="crit">{error}</Line> : null;
}

export function Heading({
  size = 17,
  style,
  children,
}: {
  /** The size of the words around it; the head is set a fifth larger. */
  size?: number;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
}) {
  return (
    <Title size={Math.round(size * 1.2)} style={style}>
      {children}
    </Title>
  );
}

export function inputStyle(colors: ReturnType<typeof useColors>) {
  return {
    fontFamily: Fonts.ui,
    fontSize: 15,
    color: colors.textPrimary,
    backgroundColor: colors.bgSurface,
    borderRadius: Radius,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
  } as const;
}

/** The words over a field; the field itself carries them as its accessibilityLabel. */
export function FieldLabel({
  children,
  marginTop = 12,
}: {
  children: ReactNode;
  marginTop?: number;
}) {
  return (
    <SectionLabel accessibilityRole="text" style={{ marginTop, marginBottom: 6 }}>
      {children}
    </SectionLabel>
  );
}

export function TextField({
  label,
  help,
  short,
  tall,
  style,
  ...input
}: {
  label: string;
  help?: string;
  /** A number, a day or a time: the box does not span the screen. */
  short?: boolean;
  /** Several lines of writing. */
  tall?: number;
} & TextInputProps) {
  const colors = useColors();
  return (
    <View style={short ? { width: "48%" } : undefined}>
      {/* The field carries the same words as its label, so a screen reader hears them once. */}
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <FieldLabel marginTop={0}>{label}</FieldLabel>
      </View>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={help}
        placeholderTextColor={colors.textSecondary}
        multiline={tall !== undefined}
        autoCorrect={tall !== undefined}
        {...input}
        style={[
          inputStyle(colors),
          // At least this tall: larger type makes the box grow, never clip.
          tall === undefined ? null : { minHeight: tall, textAlignVertical: "top" },
          style,
        ]}
      />
      {help ? (
        // The field says it as its hint, so a screen reader is not told twice.
        <Line
          tone="dim"
          size={12}
          style={{ marginTop: 4 }}
          accessibilityElementsHidden
          importantForAccessibility="no"
        >
          {help}
        </Line>
      ) : null}
    </View>
  );
}

function Mark({ on, round }: { on: boolean; round?: boolean }) {
  const colors = useColors();
  return (
    <View
      style={{
        width: 22,
        height: 22,
        borderRadius: round ? 11 : CoverRadius,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        borderColor: on ? colors.textPrimary : colors.textSecondary,
        backgroundColor: on && !round ? colors.textPrimary : "transparent",
      }}
    >
      {!on ? null : round ? (
        <View
          style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.textPrimary }}
        />
      ) : (
        <CheckIcon color={colors.bgSurface} size={14} weight="bold" />
      )}
    </View>
  );
}

function Tick({
  kind,
  label,
  on,
  disabled,
  onPress,
}: {
  kind: "checkbox" | "radio";
  label: string;
  on: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={kind}
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className="flex-row items-center"
      style={{
        gap: 10,
        minHeight: 44,
        paddingVertical: 6,
        opacity: disabled ? 0.6 : 1,
        flexShrink: 1,
      }}
    >
      <Mark on={on} round={kind === "radio"} />
      <Line tone="strong" size={14} style={{ flexShrink: 1 }}>
        {label}
      </Line>
    </Pressable>
  );
}

export function Check({
  label,
  on,
  disabled,
  onChange,
}: {
  label: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Tick kind="checkbox" label={label} on={on} disabled={disabled} onPress={() => onChange(!on)} />
  );
}

/** A list longer than this shows only what is chosen, until the reader asks for the rest. */
const LONG = 8;

/** One of a few, where the web has a select. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const folded = options.length > LONG && !open;
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <FieldLabel marginTop={0}>{label}</FieldLabel>
      {(folded ? options.filter((o) => o.value === value) : options).map((o) => (
        <Tick
          key={o.value}
          kind="radio"
          label={o.label}
          on={o.value === value}
          disabled={disabled}
          onPress={() => {
            onChange(o.value);
            setOpen(false);
          }}
        />
      ))}
      {folded ? (
        <Button
          quiet
          label="Choose another"
          accessibilityLabel={`${label}: choose another`}
          onPress={() => setOpen(true)}
        />
      ) : null}
    </View>
  );
}

/** The clock, read again each minute: a chapter opens and a mute ends while the screen is up. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(tick);
  }, []);
  return now;
}

/** Asks before an act that cannot be taken back. Why it failed, if it does, is on the screen behind. */
export function confirmAct(ask: {
  title: string;
  body: string[];
  action: string;
  cancelLabel: string;
  destructive?: boolean;
  perform: () => void;
}) {
  Alert.alert(ask.title, ask.body.join("\n\n"), [
    { text: ask.cancelLabel, style: "cancel" },
    { text: ask.action, style: ask.destructive ? "destructive" : "default", onPress: ask.perform },
  ]);
}

/** The same question before anything a reader wrote goes, by its writer or by the people leading. */
export const confirmRemove = (what: string, own: boolean, perform: () => void) =>
  confirmAct({
    title: own ? `Delete your ${what}?` : `Take down this ${what}?`,
    body: ["It cannot be brought back."],
    action: own ? "Delete" : "Take down",
    cancelLabel: "Keep it",
    destructive: true,
    perform,
  });

/** The next page of a list that comes a page at a time; nothing when there is none. */
export function ShowMore({
  list,
  label = "Show more",
}: {
  list: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => unknown;
  };
  label?: string;
}) {
  if (!list.hasNextPage) return null;
  return (
    <View style={{ gap: 6 }}>
      <Problem error={list.isFetchNextPageError ? "The rest did not load. Try again." : null} />
      <Button
        label={list.isFetchingNextPage ? "Loading…" : label}
        quiet
        disabled={list.isFetchingNextPage}
        onPress={() => void list.fetchNextPage()}
      />
    </View>
  );
}
