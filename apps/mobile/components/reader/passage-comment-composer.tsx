import { View, TextInput } from "react-native";
import { Button } from "@/components/ui/button";
import { Check, inputStyle, Line, Problem, WRITING_MAX } from "@/components/ui/form-parts";
import { SPOILER_SWITCH } from "@/components/ui/spoiler-gate";
import { useColors } from "@/constants/colors";

export function PassageCommentComposer({
  body,
  onChangeBody,
  hasSpoilers,
  onChangeHasSpoilers,
  posting,
  error,
  canPost,
  inRead,
  replyTo,
  onCancelReply,
  onSend,
}: {
  body: string;
  onChangeBody: (text: string) => void;
  hasSpoilers: boolean;
  onChangeHasSpoilers: (value: boolean) => void;
  posting: boolean;
  /** Why the last one was refused. */
  error: string | null;
  canPost: boolean;
  inRead: boolean;
  /** The name of the reader being answered. */
  replyTo: string | null;
  onCancelReply: () => void;
  onSend: () => void;
}) {
  const colors = useColors();
  if (!inRead) return <Line tone="dim">Join a read of this book to post here.</Line>;
  const label = replyTo ? `Your reply to ${replyTo}` : "Your take on this passage";
  return (
    <View style={{ gap: 8 }}>
      <Problem error={error} />
      {replyTo ? (
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Line style={{ flex: 1 }} numberOfLines={1}>
            Replying to {replyTo}
          </Line>
          <Button quiet label="Cancel" accessibilityLabel="Cancel reply" onPress={onCancelReply} />
        </View>
      ) : null}
      <View className="flex-row items-end" style={{ gap: 8 }}>
        <TextInput
          value={body}
          onChangeText={onChangeBody}
          accessibilityLabel={label}
          placeholder={`${label}…`}
          placeholderTextColor={colors.textSecondary}
          multiline
          maxLength={WRITING_MAX}
          style={[inputStyle(colors), { flex: 1, maxHeight: 140 }]}
        />
        <Button
          label={posting ? "Sending…" : "Send"}
          disabled={!body.trim() || posting || !canPost}
          onPress={onSend}
        />
      </View>
      <Check
        label={SPOILER_SWITCH}
        on={hasSpoilers}
        disabled={!canPost}
        onChange={onChangeHasSpoilers}
      />
    </View>
  );
}
