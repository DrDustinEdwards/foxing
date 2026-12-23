import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { Platform, View } from "react-native";
import { Line, whenText } from "@/components/reads/lead-ui";
import { Button } from "@/components/ui/button";
import { FieldLabel } from "@/components/ui/form-field";

/** The next full hour: where the picker starts on an empty field. */
const nextHour = () => new Date(new Date().setMinutes(60, 0, 0));

/** A date and a time, picked with the phone's own pickers: Android asks for the day, then the time. */
export function MomentField({
  label,
  help,
  value,
  optional,
  onChange,
}: {
  label: string;
  help?: string;
  value: number | null;
  /** It may be left empty, so a chosen one can be cleared. */
  optional?: boolean;
  onChange: (at: number | null) => void;
}) {
  const from = value === null ? nextHour() : new Date(value);
  const ios = Platform.OS === "ios";

  function choose() {
    if (ios) return onChange(from.getTime());
    DateTimePickerAndroid.open({
      value: from,
      mode: "date",
      onValueChange: (_, day) =>
        DateTimePickerAndroid.open({
          value: from,
          mode: "time",
          // The time's picker answers a time of day; the day is the one chosen before it.
          onValueChange: (__, time) =>
            onChange(new Date(day).setHours(time.getHours(), time.getMinutes(), 0, 0)),
        }),
    });
  }

  return (
    <View>
      <FieldLabel marginTop={0}>{label}</FieldLabel>
      <View className="flex-row items-center flex-wrap" style={{ gap: 8 }}>
        {ios && value !== null ? (
          <DateTimePicker
            value={from}
            mode="datetime"
            display="compact"
            accessibilityLabel={label}
            onValueChange={(_, at) => onChange(at.getTime())}
          />
        ) : (
          <Button
            quiet
            label={value === null ? "Choose a date and time" : whenText(value)}
            accessibilityLabel={
              value === null ? `${label}: choose` : `${label}: ${whenText(value)}`
            }
            onPress={choose}
          />
        )}
        {optional && value !== null ? (
          <Button
            quiet
            label="Clear"
            accessibilityLabel={`Clear: ${label}`}
            onPress={() => onChange(null)}
          />
        ) : null}
      </View>
      {help ? (
        <Line tone="dim" size={12} style={{ marginTop: 4 }}>
          {help}
        </Line>
      ) : null}
    </View>
  );
}
