import { View, Text, Pressable } from "react-native";
import { Fonts } from "@/constants/fonts";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { TEMPLATES, TEMPLATE_ORDER, type TemplateId } from "./types";

interface TemplatePickerProps {
  template: TemplateId;
  setTemplate: (id: TemplateId) => void;
}

export function TemplatePicker({ template, setTemplate }: TemplatePickerProps) {
  const colors = useColors();
  return (
    <View className="flex-row gap-2">
      {TEMPLATE_ORDER.map((id) => {
        const t = TEMPLATES[id];
        const active = id === template;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            key={id}
            onPress={() => setTemplate(id)}
            style={{
              flex: 1,
              aspectRatio: 4 / 5,
              borderRadius: Radius,
              overflow: "hidden",
              borderWidth: active ? 2 : 1,
              borderColor: active ? colors.textPrimary : "transparent",
              backgroundColor: t.background,
              alignItems: "center",
              justifyContent: "center",
              padding: 4,
            }}
          >
            <Text
              style={{
                fontFamily: Fonts.uiMedium,
                fontSize: 10,
                color: t.bodyColor,
              }}
            >
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
