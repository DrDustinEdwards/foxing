import { useAddSchedule, useCreateMeeting, useCreatePoll } from "@foxing/client";
import { useColors } from "@/constants/colors";
import { useState, type ReactNode } from "react";
import { Alert, Modal, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { CaretLeft } from "phosphor-react-native";
import { Fonts } from "@/constants/fonts";
import { SectionLabel } from "@/components/ui/section-label";
import { webUrlOrNull } from "@/lib/web-url";

function FormModal({
  visible,
  onClose,
  title,
  canSave,
  saving,
  onSave,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  canSave: boolean;
  saving: boolean;
  onSave: () => void;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      presentationStyle="pageSheet"
    >
      <View style={{ flex: 1, backgroundColor: colors.bgBase, paddingTop: 16 }}>
        <View className="flex-row items-center px-3 py-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={onClose}
            hitSlop={10}
            className="p-2"
          >
            <CaretLeft color={colors.textPrimary} size={22} />
          </Pressable>
          <Text
            style={{
              fontFamily: Fonts.displayBold,
              fontSize: 18,
              color: colors.textPrimary,
              marginLeft: 4,
              flex: 1,
            }}
          >
            {title}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onSave}
            disabled={saving || !canSave}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              borderRadius: 999,
              backgroundColor: canSave ? colors.brandUi : colors.bgDisabled,
            }}
          >
            <Text style={{ fontFamily: Fonts.uiMedium, color: colors.textOnBrand, fontSize: 13 }}>
              Save
            </Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>{children}</ScrollView>
      </View>
    </Modal>
  );
}

export function AddMeetingModal({
  visible,
  onClose,
  clubId,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  clubId: string;
  onCreated: () => void;
}) {
  const colors = useColors();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [meetingDate, setMeetingDate] = useState("");
  const [locationName, setLocationName] = useState("");
  const [locationUrl, setLocationUrl] = useState("");
  const [meetingType, setMeetingType] = useState<"in_person" | "virtual" | "hybrid">("in_person");
  const createMeeting = useCreateMeeting();
  const saving = createMeeting.pending;

  async function create() {
    if (!title.trim() || !meetingDate.trim()) return;
    const date = new Date(meetingDate.trim());
    if (!Number.isFinite(date.getTime())) {
      Alert.alert("Invalid date", "Use a format like 2026-06-15T19:00");
      return;
    }
    if (locationUrl.trim() && !webUrlOrNull(locationUrl)) {
      Alert.alert("Invalid link", "The location link must start with https:// or http://");
      return;
    }
    const ok = await createMeeting.run({
      clubId,
      title: title.trim().slice(0, 120),
      description: description.trim() || undefined,
      meetingDate: date.getTime(),
      locationName: locationName.trim() || undefined,
      locationUrl: locationUrl.trim() || undefined,
      meetingType,
    });
    if (!ok) {
      Alert.alert("Could not create", "Check the details and try again.");
      return;
    }
    setTitle("");
    setDescription("");
    setMeetingDate("");
    setLocationName("");
    setLocationUrl("");
    setMeetingType("in_person");
    onCreated();
  }

  return (
    <FormModal
      visible={visible}
      onClose={onClose}
      title="New meeting"
      canSave={Boolean(title.trim() && meetingDate.trim())}
      saving={saving}
      onSave={() => void create()}
    >
      <FieldInput label="Title" value={title} onChange={setTitle} placeholder="Book club meeting" />
      <FieldInput
        label="Date and time (ISO)"
        value={meetingDate}
        onChange={setMeetingDate}
        placeholder="2026-06-15T19:00"
      />
      <FieldInput
        label="Description (optional)"
        value={description}
        onChange={setDescription}
        multiline
      />
      <View className="flex-row" style={{ gap: 6 }}>
        {(["in_person", "virtual", "hybrid"] as const).map((t) => {
          const active = meetingType === t;
          return (
            <Pressable
              accessibilityRole="button"
              key={t}
              onPress={() => setMeetingType(t)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? colors.brandUi : colors.borderSubtle,
                backgroundColor: active ? colors.brandSubtle : colors.bgBase,
                alignItems: "center",
              }}
            >
              <Text
                style={{
                  fontFamily: Fonts.uiMedium,
                  fontSize: 12,
                  color: active ? colors.brandSubtleText : colors.textSecondary,
                  textTransform: "capitalize",
                }}
              >
                {t.replace("_", " ")}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <FieldInput
        label="Location name (optional)"
        value={locationName}
        onChange={setLocationName}
      />
      <FieldInput
        label="Location URL (optional)"
        value={locationUrl}
        onChange={setLocationUrl}
        placeholder="https://meet.google.com/..."
      />
    </FormModal>
  );
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The leader adds one chapter to the schedule. The date starts a week after the last one, so a weekly read is a tap each. */
export function AddScheduleModal({
  visible,
  onClose,
  clubId,
  lastUnlock,
}: {
  visible: boolean;
  onClose: () => void;
  clubId: string;
  /** The latest date already on the schedule, if any. */
  lastUnlock: number | null;
}) {
  const [chapterName, setChapterName] = useState("");
  const [typedDay, setTypedDay] = useState<string | null>(null);
  const [today] = useState(() => Date.now());
  const day = typedDay ?? isoDay(lastUnlock ? lastUnlock + 7 * DAY_MS : today);
  const add = useAddSchedule();

  async function save() {
    const unlockDate = new Date(`${day.trim()}T00:00`).getTime();
    if (!Number.isFinite(unlockDate)) {
      Alert.alert("Invalid date", "Use a format like 2026-06-15");
      return;
    }
    const ok = await add.run({ clubId, chapterName: chapterName.trim().slice(0, 240), unlockDate });
    if (!ok) {
      Alert.alert("Could not add", "Check the details and try again.");
      return;
    }
    setChapterName("");
    setTypedDay(null);
    onClose();
  }

  return (
    <FormModal
      visible={visible}
      onClose={onClose}
      title="Add to the schedule"
      canSave={Boolean(chapterName.trim() && day.trim())}
      saving={add.pending}
      onSave={() => void save()}
    >
      <FieldInput
        label="What to read"
        value={chapterName}
        onChange={setChapterName}
        placeholder="Chapters 1 to 3"
      />
      <FieldInput label="Opens on" value={day} onChange={setTypedDay} placeholder="2026-06-15" />
    </FormModal>
  );
}

export function AddPollModal({
  visible,
  onClose,
  clubId,
  onCreated,
}: {
  visible: boolean;
  onClose: () => void;
  clubId: string;
  onCreated: () => void;
}) {
  const colors = useColors();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [options, setOptions] = useState<string[]>(["", ""]);
  const createPoll = useCreatePoll();
  const saving = createPoll.pending;

  async function create() {
    if (!title.trim()) return;
    const filled = options.map((o) => o.trim()).filter(Boolean);
    if (filled.length < 2) {
      Alert.alert("Need at least 2 options");
      return;
    }
    const ok = await createPoll.run({
      clubId,
      title: title.trim().slice(0, 200),
      description: description.trim() || undefined,
      pollType: "single",
      options: filled.map((label, idx) => ({ id: `o${idx + 1}`, label: label.slice(0, 120) })),
    });
    if (!ok) {
      Alert.alert("Could not create", "Try again.");
      return;
    }
    setTitle("");
    setDescription("");
    setOptions(["", ""]);
    onCreated();
  }

  return (
    <FormModal
      visible={visible}
      onClose={onClose}
      title="New poll"
      canSave={Boolean(title.trim())}
      saving={saving}
      onSave={() => void create()}
    >
      <FieldInput
        label="Question"
        value={title}
        onChange={setTitle}
        placeholder="Which book next?"
      />
      <FieldInput
        label="Description (optional)"
        value={description}
        onChange={setDescription}
        multiline
      />
      <SectionLabel>Options</SectionLabel>
      {options.map((opt, idx) => (
        <View key={idx} className="flex-row items-center" style={{ gap: 8 }}>
          <TextInput
            value={opt}
            onChangeText={(t) => {
              const next = [...options];
              next[idx] = t;
              setOptions(next);
            }}
            placeholder={`Option ${idx + 1}`}
            placeholderTextColor={colors.textTertiary}
            style={{
              flex: 1,
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textPrimary,
              backgroundColor: colors.bgSurface,
              borderColor: colors.borderSubtle,
              borderWidth: 1,
              borderRadius: 8,
              paddingHorizontal: 10,
              paddingVertical: 8,
            }}
          />
          {options.length > 2 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setOptions(options.filter((_, i) => i !== idx))}
              hitSlop={10}
              style={{ padding: 6 }}
            >
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 18,
                  color: colors.textTertiary,
                }}
              >
                ×
              </Text>
            </Pressable>
          ) : null}
        </View>
      ))}
      {options.length < 5 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setOptions([...options, ""])}
          style={{
            alignSelf: "flex-start",
            paddingHorizontal: 12,
            paddingVertical: 6,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: colors.borderSubtle,
          }}
        >
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 12,
              color: colors.brandText,
            }}
          >
            Add option
          </Text>
        </Pressable>
      ) : null}
    </FormModal>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  placeholder,
  multiline,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
}) {
  const colors = useColors();
  return (
    <View>
      <SectionLabel style={{ marginBottom: 4 }}>{label}</SectionLabel>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        multiline={multiline}
        style={{
          fontFamily: Fonts.body,
          fontSize: 14,
          color: colors.textPrimary,
          backgroundColor: colors.bgSurface,
          borderColor: colors.borderSubtle,
          borderWidth: 1,
          borderRadius: 8,
          paddingHorizontal: 10,
          paddingVertical: 8,
          minHeight: multiline ? 60 : undefined,
          textAlignVertical: multiline ? "top" : "center",
        }}
      />
    </View>
  );
}
