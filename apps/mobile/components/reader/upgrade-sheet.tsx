import { View, Text } from "react-native";
import { Lock } from "phosphor-react-native";
import { BuyPlus } from "@/components/reader/buy-plus";
import { Button } from "@/components/ui/button";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

interface UpgradeSheetProps {
  visible: boolean;
  onClose: () => void;
  feature: string | null;
}

export function UpgradeSheet({ visible, onClose, feature }: UpgradeSheetProps) {
  const colors = useColors();
  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      variant="bottom"
      scroll={false}
      contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 8 }}
    >
      <View style={{ alignItems: "center", paddingTop: 8 }}>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 24,
            backgroundColor: colors.bgSunken,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 14,
          }}
        >
          <Lock color={colors.brandUi} size={24} weight="fill" />
        </View>
        <Text
          style={{
            fontFamily: Fonts.strong,
            fontSize: 20,
            color: colors.textPrimary,
            textAlign: "center",
            marginBottom: 6,
          }}
        >
          {feature ? `${feature} is a Plus feature` : "A Foxing Plus feature"}
        </Text>
        <Text
          style={{
            fontFamily: Fonts.ui,
            fontSize: 15,
            lineHeight: 22,
            color: colors.textSecondary,
            textAlign: "center",
            marginBottom: 20,
          }}
        >
          Foxing Plus unlocks the AI reading companion: ask questions, analyze passages, translate,
          and build character maps.
        </Text>
        <BuyPlus onBought={onClose} />
        <Button quiet label="Not now" onPress={onClose} />
      </View>
    </SheetScaffold>
  );
}
