import { Screen } from "@/components/ui/screen";
import { FormSheet } from "@/components/ui/form-sheet";
import { TextField } from "@/components/ui/form-parts";
import { useColors } from "@/constants/colors";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AccessibilityInfo, Platform, Text, View } from "react-native";
import { Fonts } from "@/constants/fonts";

export function ReaderToast({ message, onHide }: { message: string | null; onHide: () => void }) {
  const colors = useColors();
  const onHideRef = useRef(onHide);
  useLayoutEffect(() => {
    onHideRef.current = onHide;
  });
  useEffect(() => {
    if (!message) return;
    // iOS has no live regions.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
    const t = setTimeout(() => onHideRef.current(), 2500);
    return () => clearTimeout(t);
  }, [message]);
  return (
    <Screen
      bare
      edges={["bottom"]}
      pointerEvents="none"
      className="absolute bottom-0 left-0 right-0"
    >
      <View accessibilityLiveRegion="polite">
        {message ? (
          <View
            className="mx-6 mb-6 px-4 py-3 rounded-xl"
            style={{ backgroundColor: colors.tooltipBg, alignItems: "center" }}
          >
            <Text
              style={{
                color: colors.tooltipText,
                fontFamily: Fonts.uiMedium,
                fontSize: 13,
                textAlign: "center",
              }}
            >
              {message}
            </Text>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}

export function BookmarkSheet({
  suggested,
  onClose,
  onSave,
}: {
  suggested: string;
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(suggested);
  const save = () => onSave(name.trim() || suggested);
  return (
    <FormSheet
      title="New bookmark"
      action="Save"
      busy={false}
      error={null}
      onClose={onClose}
      onSave={save}
    >
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        placeholder={suggested}
        maxLength={80}
        autoFocus
        selectTextOnFocus
        returnKeyType="done"
        onSubmitEditing={save}
      />
    </FormSheet>
  );
}
