import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Platform, View } from "react-native";
import { FieldLabel, Line, whenText } from "@/components/ui/form-parts";
import { Button } from "@/components/ui/button";

/** The next full hour: where the picker starts on an empty field. */
const nextHour = () => new Date(new Date().setMinutes(60, 0, 0));

const KINDS = {
  datetime: { choose: "Choose a date and time", words: whenText },
  date: {
    choose: "Choose a date",
    words: (at: number) => new Date(at).toLocaleDateString(undefined, { dateStyle: "medium" }),
  },
  time: {
    choose: "Choose a time",
    words: (at: number) => new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" }),
  },
};

interface Moment {
  label: string;
  mode?: keyof typeof KINDS;
  value: number | null;
  /** It may be left empty, so a chosen one can be cleared. */
  optional?: boolean;
  disabled?: boolean;
  onChange: (at: number | null) => void;
}

/** A date, a time or both, picked with the phone's own pickers: Android asks for the day, then the time. */
export function MomentPicker({
  label,
  mode = "datetime",
  value,
  optional,
  disabled,
  onChange,
}: Moment) {
  const from = value === null ? nextHour() : new Date(value);
  const ios = Platform.OS === "ios";
  const { choose, words } = KINDS[mode];

  function open() {
    if (ios) return onChange(from.getTime());
    // The time's picker answers a time of day; the day is the one chosen before it.
    const time = (day: Date) =>
      DateTimePickerAndroid.open({
        value: from,
        mode: "time",
        onValueChange: (_, at) =>
          onChange(new Date(day).setHours(at.getHours(), at.getMinutes(), 0, 0)),
      });
    if (mode === "time") return time(from);
    DateTimePickerAndroid.open({
      value: from,
      mode: "date",
      onValueChange: (_, day) => (mode === "date" ? onChange(day.getTime()) : time(day)),
    });
  }

  return (
    <View className="flex-row items-center flex-wrap" style={{ gap: 8 }}>
      {ios && value !== null ? (
        <DateTimePicker
          value={from}
          mode={mode}
          display="compact"
          disabled={disabled}
          accessibilityLabel={label}
          onValueChange={(_, at) => onChange(at.getTime())}
        />
      ) : (
        <Button
          quiet
          label={value === null ? choose : words(value)}
          accessibilityLabel={value === null ? `${label}: choose` : `${label}: ${words(value)}`}
          disabled={disabled}
          onPress={open}
        />
      )}
      {optional && value !== null ? (
        <Button
          quiet
          label="Clear"
          disabled={disabled}
          accessibilityLabel={`Clear: ${label}`}
          onPress={() => onChange(null)}
        />
      ) : null}
    </View>
  );
}

/** The picker as a form's field, with its label over it. */
export function MomentField({ help, ...moment }: Moment & { help?: string }) {
  return (
    <View style={{ flexShrink: 1 }}>
      <FieldLabel marginTop={0}>{moment.label}</FieldLabel>
      <MomentPicker {...moment} />
      {help ? (
        <Line tone="dim" size={12} style={{ marginTop: 4 }}>
          {help}
        </Line>
      ) : null}
    </View>
  );
}
