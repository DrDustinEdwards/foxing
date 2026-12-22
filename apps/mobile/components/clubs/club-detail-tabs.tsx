import { useApproveMember } from "@foxing/client";
import type * as W from "@foxing/types";
import { useEffect, useMemo, useState } from "react";
import { View, Text, Pressable, TextInput as RNTextInput } from "react-native";
import { CaretRight, Sparkle, ChatCircle, Plus, PushPin } from "phosphor-react-native";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { relativeTime } from "@/lib/relative-time";

export function DiscussionsTab({
  club,
  threads,
  canPost,
  query,
  setQuery,
  nextUnlock,
  isLocked,
  onAiStarter,
  onNewThread,
  onOpen,
}: {
  club: W.ClubInfo;
  threads: W.ClubThreadItem[];
  canPost: boolean;
  query: string;
  setQuery: (q: string) => void;
  nextUnlock: number | null;
  isLocked: (t: W.ClubThreadItem) => boolean;
  onAiStarter: () => void;
  onNewThread: () => void;
  onOpen: (t: W.ClubThreadItem) => void;
}) {
  const colors = useColors();
  const [now, setNow] = useState(() => Date.now());
  // The countdown moves while the tab is open; once the unlock time has passed it disappears instead of going negative.
  useEffect(() => {
    if (!nextUnlock) return;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, [nextUnlock]);
  const countdown = useMemo(() => {
    if (!nextUnlock) return null;
    const ms = nextUnlock - now;
    if (ms <= 0) return null;
    const d = Math.floor(ms / 86_400_000);
    const h = Math.floor((ms % 86_400_000) / 3_600_000);
    return `${d}d ${h}h`;
  }, [nextUnlock, now]);
  return (
    <View>
      {countdown ? (
        <View className="p-3 mb-3 rounded-xl" style={{ backgroundColor: colors.brandSubtle }}>
          <Text
            style={{
              fontFamily: Fonts.uiMedium,
              fontSize: 12,
              color: colors.brandSubtleText,
            }}
          >
            Next chapter unlocks in {countdown}
          </Text>
        </View>
      ) : null}
      <View className="mb-3">
        <RNTextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search discussions"
          placeholderTextColor={colors.textTertiary}
          style={{
            fontFamily: Fonts.body,
            fontSize: 13,
            color: colors.textPrimary,
            backgroundColor: colors.bgSurface,
            borderColor: colors.borderSubtle,
            borderWidth: 1,
            borderRadius: 999,
            paddingHorizontal: 12,
            paddingVertical: 8,
          }}
        />
      </View>
      {canPost ? (
        <View className="flex-row gap-2 mb-4">
          <Pressable
            accessibilityRole="button"
            onPress={onAiStarter}
            disabled={!club.currentBook}
            className="flex-1 flex-row items-center justify-center gap-2 py-3 rounded-xl"
            style={{ backgroundColor: club.currentBook ? colors.brandUi : colors.bgDisabled }}
          >
            <Sparkle color={colors.textOnBrand} size={16} weight="regular" />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textOnBrand }}>
              AI Starter
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onNewThread}
            className="flex-1 flex-row items-center justify-center gap-2 py-3 rounded-xl border"
            style={{ borderColor: colors.borderInteractive }}
          >
            <Plus color={colors.textPrimary} size={14} weight="bold" />
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              New thread
            </Text>
          </Pressable>
        </View>
      ) : null}

      {threads.length === 0 ? (
        <View style={{ paddingVertical: 48, alignItems: "center" }}>
          <ChatCircle color={colors.textTertiary} size={32} weight="regular" />
          <Text
            style={{
              fontFamily: Fonts.body,
              fontSize: 14,
              color: colors.textTertiary,
              textAlign: "center",
              marginTop: 12,
              paddingHorizontal: 24,
            }}
          >
            No discussions yet.
          </Text>
        </View>
      ) : (
        threads.map((t) => {
          const locked = isLocked(t);
          return (
            <Pressable
              accessibilityRole="button"
              key={t.id}
              onPress={() => onOpen(t)}
              disabled={locked}
              className="flex-row items-center p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
              style={{ opacity: locked ? 0.55 : 1 }}
            >
              <View style={{ flex: 1, paddingRight: 12 }}>
                <View className="flex-row items-center gap-1">
                  {locked ? <Text style={{ fontSize: 12 }}>🔒</Text> : null}
                  {t.isPinned ? (
                    <PushPin color={colors.textTertiary} size={12} weight="fill" />
                  ) : null}
                  {t.isAiStarter ? (
                    <Sparkle color={colors.brandUi} size={12} weight="regular" />
                  ) : null}
                  <Text
                    style={{
                      fontFamily: Fonts.uiMedium,
                      fontSize: 15,
                      color: colors.textPrimary,
                    }}
                    numberOfLines={2}
                  >
                    {t.title}
                  </Text>
                </View>
                {t.chapter ? (
                  <Text
                    style={{
                      fontFamily: Fonts.ui,
                      fontSize: 11,
                      color: colors.textTertiary,
                      marginTop: 4,
                    }}
                    numberOfLines={1}
                  >
                    {t.chapter}
                  </Text>
                ) : null}
                <Text
                  style={{
                    fontFamily: Fonts.mono,
                    fontSize: 11,
                    color: colors.textTertiary,
                    marginTop: 4,
                  }}
                >
                  {t.author ? `${t.author.displayName ?? t.author.username} · ` : ""}
                  {relativeTime(t.createdAt)}
                </Text>
              </View>
              <ReportButton person={t.author} targetType="club_thread" targetId={t.id} />
              <CaretRight color={colors.textTertiary} size={14} />
            </Pressable>
          );
        })
      )}
    </View>
  );
}

export function MembersTab({
  clubId,
  members,
  onOpenMember,
}: {
  clubId: string;
  /** Active members; a moderator's list also holds readers asking to join. */
  members: W.ClubMemberItem[];
  onOpenMember: (username: string) => void;
}) {
  const colors = useColors();
  const approve = useApproveMember();
  if (members.length === 0) {
    return (
      <View style={{ paddingVertical: 32, alignItems: "center" }}>
        <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary }}>
          No members yet.
        </Text>
      </View>
    );
  }
  return (
    <View>
      {members.map((m) => {
        const name = m.profile?.displayName ?? m.profile?.username ?? "Reader";
        return (
          <Pressable
            accessibilityRole="button"
            key={m.userId}
            onPress={() => m.profile && onOpenMember(m.profile.username)}
            className="flex-row items-center p-3 mb-2 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark"
          >
            <Avatar profile={m.profile} size={40} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <Text
                style={{ fontFamily: Fonts.uiMedium, fontSize: 14, color: colors.textPrimary }}
                numberOfLines={1}
              >
                {name}
              </Text>
              <Text
                style={{ fontFamily: Fonts.mono, fontSize: 11, color: colors.textTertiary }}
                numberOfLines={1}
              >
                @{m.profile?.username ?? "reader"} ·{" "}
                {m.status === "requested" ? "asked to join" : m.role}
              </Text>
            </View>
            {m.status === "requested" ? (
              <Pressable
                accessibilityRole="button"
                disabled={approve.pending}
                onPress={() => approve.fire({ clubId, userId: m.userId })}
                className="px-3 py-1 rounded-full"
                style={{ backgroundColor: colors.brandUi }}
              >
                <Text
                  style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: colors.textOnBrand }}
                >
                  Approve
                </Text>
              </Pressable>
            ) : (
              <CaretRight color={colors.textTertiary} size={14} />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

export function AboutTab({ club, threadCount }: { club: W.ClubInfo; threadCount: number }) {
  const colors = useColors();
  return (
    <View>
      {club.description ? (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 15,
            color: colors.textPrimary,
            lineHeight: 22,
            marginBottom: 16,
          }}
        >
          {club.description}
        </Text>
      ) : (
        <Text
          style={{
            fontFamily: Fonts.body,
            fontSize: 14,
            color: colors.textTertiary,
            marginBottom: 16,
          }}
        >
          No description yet.
        </Text>
      )}

      <Row label="Visibility" value={club.visibility === "public" ? "Public" : "Invite-only"} />
      <Row label="Members" value={`${club.memberCount}`} />
      <Row label="Discussions" value={`${threadCount}`} />
      {club.readingPace ? <Row label="Pace" value={club.readingPace} /> : null}
      {club.genreTags.length > 0 ? <Row label="Genres" value={club.genreTags.join(", ")} /> : null}
      <Row label="Created" value={new Date(club.createdAt).toLocaleDateString()} />
      {club.joinCode ? <Row label="Invite code" value={club.joinCode} /> : null}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  const colors = useColors();
  return (
    <View className="flex-row items-center justify-between py-3 border-b border-border-subtle-light dark:border-border-subtle-dark">
      <Text style={{ fontFamily: Fonts.ui, fontSize: 13, color: colors.textTertiary }}>
        {label}
      </Text>
      <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
        {value}
      </Text>
    </View>
  );
}
