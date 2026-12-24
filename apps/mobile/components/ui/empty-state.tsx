import { Text, View } from "react-native";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export function EmptyState({
  icon,
  title,
  body,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  body?: string;
  children?: React.ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 32,
        paddingTop: 80,
        paddingBottom: 64,
      }}
    >
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: colors.bgSunken,
          marginBottom: 16,
        }}
      >
        {icon}
      </View>
      <Title size={28} style={{ textAlign: "center", marginBottom: 8 }}>
        {title}
      </Title>
      {body ? (
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 16,
            color: colors.textSecondary,
            textAlign: "center",
            lineHeight: 23,
          }}
        >
          {body}
        </Text>
      ) : null}
      {children ? <View style={{ marginTop: 10 }}>{children}</View> : null}
    </View>
  );
}
