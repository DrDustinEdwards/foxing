import { Tabs } from "expo-router";
import { BookOpen, Books, Chat, MagnifyingGlass, User } from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

export default function TabsLayout() {
  const colors = useColors();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.brandText,
        tabBarInactiveTintColor: colors.textSecondary,
        sceneStyle: { backgroundColor: colors.bgBase },
        tabBarLabelStyle: {
          fontFamily: Fonts.uiMedium,
          fontSize: 12,
        },
        tabBarStyle: {
          backgroundColor: colors.bgSurface,
          borderTopWidth: 0,
          elevation: 0,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Today",
          tabBarAccessibilityLabel: "Today tab",
          tabBarIcon: ({ color, size }) => <BookOpen color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="browse"
        options={{
          title: "Discover",
          tabBarAccessibilityLabel: "Discover tab",
          tabBarIcon: ({ color, size }) => <MagnifyingGlass color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="library"
        options={{
          title: "Library",
          tabBarAccessibilityLabel: "Library tab",
          tabBarIcon: ({ color, size }) => <Books color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="reads"
        options={{
          title: "Clubs",
          tabBarAccessibilityLabel: "Clubs tab",
          tabBarIcon: ({ color, size }) => <Chat color={color as string} size={size} />,
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: "Me",
          tabBarAccessibilityLabel: "Me tab",
          tabBarIcon: ({ color, size }) => <User color={color as string} size={size} />,
        }}
      />
    </Tabs>
  );
}
