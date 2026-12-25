import { MagnifyingGlass, X as XIcon } from "phosphor-react-native";
import { Pressable, TextInput, type TextInputProps, View } from "react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

/** The box a reader searches from; `label` is its name and what it says while empty. */
export function SearchField({
  label,
  value,
  onChangeText,
  className = "",
  ...input
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  className?: string;
} & Pick<TextInputProps, "onSubmitEditing" | "autoFocus">) {
  const colors = useColors();
  return (
    <View
      className={`flex-row items-center px-4 rounded-lg ${className}`}
      style={{ backgroundColor: colors.bgSurface }}
    >
      <MagnifyingGlass color={colors.textSecondary} size={20} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.textSecondary}
        returnKeyType="search"
        autoCapitalize="none"
        autoCorrect={false}
        {...input}
        style={{
          flex: 1,
          minHeight: 56,
          fontFamily: Fonts.ui,
          fontSize: 17,
          color: colors.textPrimary,
          marginLeft: 8,
        }}
      />
      {value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => onChangeText("")}
          hitSlop={15}
        >
          <XIcon color={colors.textSecondary} size={14} />
        </Pressable>
      ) : null}
    </View>
  );
}
