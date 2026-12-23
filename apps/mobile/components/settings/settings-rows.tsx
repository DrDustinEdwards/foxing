import { useColors } from "@/constants/colors";
import { Pressable, Switch, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";
import { CaretRight } from "phosphor-react-native";
import { SectionLabel } from "@/components/ui/section-label";
import { Pill } from "@/components/ui/pill";
import { CARD } from "@/components/ui/card";
import { Heading } from "@/components/ui/form-parts";
import { MomentPicker } from "@/components/ui/moment-field";
import { momentFrom, momentText } from "@foxing/client/read-form";

export function MetaHeader({ children }: { children: React.ReactNode }) {
  return (
    <Heading size={20} style={{ marginTop: 24, marginBottom: 4 }}>
      {children}
    </Heading>
  );
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 18 }} className={`${CARD} overflow-hidden`}>
      <SectionLabel style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 }}>
        {title}
      </SectionLabel>
      {children}
    </View>
  );
}

export function ToggleRow({
  label,
  sub,
  value,
  onChange,
}: {
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) {
  const colors = useColors();
  return (
    <View
      className="flex-row items-center px-3 py-3 border-t"
      style={{ borderTopColor: colors.borderSubtle }}
    >
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}>
          {label}
        </Text>
        {sub ? (
          <Text
            style={{ fontFamily: Fonts.ui, fontSize: 11, color: colors.textTertiary, marginTop: 2 }}
          >
            {sub}
          </Text>
        ) : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={sub}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.bgDisabled, true: colors.toggleOn }}
      />
    </View>
  );
}

export function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  const colors = useColors();
  return (
    <View className="px-3 py-3 border-t" style={{ borderTopColor: colors.borderSubtle }}>
      <Text
        style={{
          fontFamily: Fonts.uiMedium,
          fontSize: 12,
          color: colors.textTertiary,
          marginBottom: 6,
        }}
      >
        {label}
      </Text>
      <View className="flex-row" style={{ gap: 6 }}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pill
              key={String(o.value)}
              label={o.label}
              active={active}
              onPress={() => onChange(o.value)}
              compact
            />
          );
        })}
      </View>
    </View>
  );
}

export function TimeRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const colors = useColors();
  return (
    <View
      className="flex-row items-center px-3 py-3 border-t"
      style={{ borderTopColor: colors.borderSubtle }}
    >
      <Text style={{ flex: 1, fontFamily: Fonts.ui, fontSize: 13, color: colors.textSecondary }}>
        {label}
      </Text>
      <MomentPicker
        label={label}
        mode="time"
        value={momentFrom(`2000-01-01 ${value}`)}
        onChange={(at) => onChange(momentText(at).slice(11))}
      />
    </View>
  );
}

export function LinkRow({
  label,
  onPress,
  Icon,
  destructive,
}: {
  label: string;
  onPress: () => void;
  Icon?: React.ComponentType<{ color: string; size: number }>;
  destructive?: boolean;
}) {
  const colors = useColors();
  const tint = destructive ? colors.error : colors.textPrimary;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center px-3 py-3 border-t"
      style={{ borderTopColor: colors.borderSubtle }}
    >
      {Icon ? (
        <View style={{ marginRight: 10 }}>
          <Icon color={tint} size={16} />
        </View>
      ) : null}
      <Text style={{ flex: 1, fontFamily: Fonts.uiMedium, fontSize: 14, color: tint }}>
        {label}
      </Text>
      <CaretRight color={colors.textTertiary} size={14} />
    </Pressable>
  );
}
