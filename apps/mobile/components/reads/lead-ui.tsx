// The small parts the read's form and its leader's screens share.
import { Check as CheckIcon } from "phosphor-react-native";
import { type ReactNode, useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  type StyleProp,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
} from "react-native";
import { Button } from "@/components/ui/button";
import { FieldLabel, inputStyle } from "@/components/ui/form-field";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export const dayText = (at: number) =>
  new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** A moment on the phone's own clock. */
export const whenText = (at: number) =>
  `${dayText(at)}, ${new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;

export function Line({
  tone,
  size = 13,
  style,
  onPress,
  children,
}: {
  tone?: "dim" | "crit" | "strong" | "link";
  size?: number;
  style?: StyleProp<TextStyle>;
  /** The line goes somewhere. */
  onPress?: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  const color = {
    crit: colors.error,
    dim: colors.textTertiary,
    strong: colors.textPrimary,
    link: colors.brandText,
    plain: colors.textSecondary,
  }[tone ?? "plain"];
  return (
    <Text
      accessibilityRole={tone === "crit" ? "alert" : onPress ? "link" : undefined}
      onPress={onPress}
      style={[{ fontFamily: Fonts.ui, fontSize: size, lineHeight: size + 6, color }, style]}
    >
      {children}
    </Text>
  );
}

/** Why a write was refused, or nothing. */
export function Problem({ error }: { error: string | null | undefined }) {
  return error ? <Line tone="crit">{error}</Line> : null;
}

export function Heading({ children }: { children: string }) {
  const colors = useColors();
  return (
    <Text
      accessibilityRole="header"
      style={{ fontFamily: Fonts.displayBold, fontSize: 17, color: colors.textPrimary }}
    >
      {children}
    </Text>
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
      <FieldLabel marginTop={0}>{label}</FieldLabel>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={help}
        placeholderTextColor={colors.textTertiary}
        multiline={tall !== undefined}
        autoCorrect={tall !== undefined}
        {...input}
        style={[
          inputStyle(colors),
          tall === undefined ? null : { height: tall, textAlignVertical: "top" },
          style,
        ]}
      />
      {help ? (
        <Line tone="dim" size={12} style={{ marginTop: 4 }}>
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
        borderRadius: round ? 11 : 6,
        borderWidth: 1.5,
        alignItems: "center",
        justifyContent: "center",
        borderColor: on ? colors.brandUi : colors.borderInteractive,
        backgroundColor: on ? colors.brandUi : "transparent",
      }}
    >
      {on ? <CheckIcon color={colors.textOnBrand} size={14} weight="bold" /> : null}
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
      hitSlop={4}
      className="flex-row items-center"
      style={{ gap: 10, paddingVertical: 6, opacity: disabled ? 0.6 : 1, flexShrink: 1 }}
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

/** One of a few, where the web has a select. */
export function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <FieldLabel marginTop={0}>{label}</FieldLabel>
      {options.map((o) => (
        <Tick
          key={o.value}
          kind="radio"
          label={o.label}
          on={o.value === value}
          onPress={() => onChange(o.value)}
        />
      ))}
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

/** The next page of a list that comes a page at a time; nothing when there is none. */
export function ShowMore({
  list,
}: {
  list: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown };
}) {
  if (!list.hasNextPage) return null;
  return (
    <Button
      label={list.isFetchingNextPage ? "Loading..." : "Show more"}
      quiet
      disabled={list.isFetchingNextPage}
      onPress={() => void list.fetchNextPage()}
    />
  );
}
