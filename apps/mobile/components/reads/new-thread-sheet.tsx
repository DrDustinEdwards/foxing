import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { useCreateThread } from "@foxing/client";
import { useCallback, useEffect, useState } from "react";
import { View, Text, Pressable, ActivityIndicator, TextInput } from "react-native";
import { Check } from "@/components/reads/lead-ui";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { FieldLabel, inputStyle } from "@/components/ui/form-field";

export function NewThreadSheet({
  visible,
  clubId,
  leads,
  onClose,
  onPosted,
}: {
  visible: boolean;
  clubId: string;
  /** The people leading may announce it, which tells everyone here. */
  leads?: boolean;
  onClose: () => void;
  onPosted: (threadId: string) => void;
}) {
  const colors = useColors();
  const [title, setTitle] = useState("");
  const [opening, setOpening] = useState("");
  const [hasSpoilers, setHasSpoilers] = useState(false);
  const [announce, setAnnounce] = useState(false);
  const createThread = useCreateThread();
  const resetCreateThread = createThread.reset;
  const busy = createThread.pending;

  useEffect(() => {
    if (visible) {
      // oxlint-disable-next-line react/set-state-in-effect -- resets the sheet each time it opens
      setTitle("");
      setOpening("");
      setHasSpoilers(false);
      setAnnounce(false);
      resetCreateThread();
    }
  }, [visible, resetCreateThread]);

  const post = useCallback(async () => {
    if (!title.trim() || busy) return;
    const res = await createThread.run({
      readId: clubId,
      title: title.trim(),
      body: opening.trim() || undefined,
      hasSpoilers,
      type: announce ? "announcement" : undefined,
    });
    if (res) onPosted(res.thread.id);
  }, [announce, busy, clubId, createThread, hasSpoilers, onPosted, opening, title]);

  return (
    <SheetScaffold
      visible={visible}
      onClose={onClose}
      contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
      header={<SheetCloseBar onClose={onClose}>New thread</SheetCloseBar>}
      footer={
        <View className="flex-row items-center justify-end" style={{ gap: 12 }}>
          {createThread.error ? (
            <Text style={{ flex: 1, fontFamily: Fonts.ui, fontSize: 12, color: colors.error }}>
              {createThread.error}
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() => void post()}
            disabled={!title.trim() || busy}
            className="px-5 py-2 rounded-full"
            style={{
              backgroundColor: title.trim() ? colors.brandUi : colors.bgDisabled,
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? (
              <ActivityIndicator color={colors.textOnBrand} size="small" />
            ) : (
              <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textOnBrand }}>Post</Text>
            )}
          </Pressable>
        </View>
      }
    >
      <FieldLabel>Title</FieldLabel>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="What do you want to discuss?"
        placeholderTextColor={colors.textTertiary}
        maxLength={120}
        style={inputStyle(colors)}
      />
      <FieldLabel>Opening post (optional)</FieldLabel>
      <TextInput
        value={opening}
        onChangeText={setOpening}
        placeholder="Set the scene for the discussion…"
        placeholderTextColor={colors.textTertiary}
        multiline
        style={{ ...inputStyle(colors), height: 160, textAlignVertical: "top" }}
      />
      <View style={{ marginTop: 12 }}>
        <Check
          label="Gives something away: cover it until a reader asks"
          on={hasSpoilers}
          onChange={setHasSpoilers}
        />
        {leads ? (
          <Check label="Announce it: everyone here is told" on={announce} onChange={setAnnounce} />
        ) : null}
      </View>
    </SheetScaffold>
  );
}
