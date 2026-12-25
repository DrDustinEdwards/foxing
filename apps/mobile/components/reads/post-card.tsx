import { useLikePost } from "@foxing/client";
import { HELD_WORDS } from "@foxing/client/held-words";
import { personName, REACTION_WORDS } from "@foxing/client/read-words";
import { LEADER_REACTION, POST_REACTIONS, type PostReaction } from "@foxing/types";
import type * as W from "@foxing/types";
import { useRouter } from "expo-router";
import { DotsThree } from "phosphor-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Line, Problem } from "@/components/ui/form-parts";
import { PostPhoto } from "@/components/reads/post-photo";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SpoilerGate } from "@/components/ui/spoiler-gate";
import { useColors } from "@/constants/colors";
import { relativeTime } from "@/lib/relative-time";
import { CARD } from "@/components/ui/card";
import { Byline } from "@/components/ui/byline";

/** The reactions anyone gives, then "Good point", which the people leading give and everyone sees once given. */
function Reactions({
  post,
  at,
  leads,
  own,
}: {
  post: W.ReadPostItem;
  at: { readId: string; threadId: string };
  leads: boolean;
  own: boolean;
}) {
  const colors = useColors();
  const react = useLikePost();
  const [choosing, setChoosing] = useState(false);
  const given = new Map(post.reactions.map((r) => [r.kind, r]));
  const kinds: PostReaction[] = [...POST_REACTIONS, LEADER_REACTION];
  const may = (kind: PostReaction) => !own && (kind !== LEADER_REACTION || leads);
  // The ones given stay in view; the rest are behind React, so a page of posts is not a page of buttons.
  const shown = kinds.filter((k) => given.has(k) || (choosing && may(k)));
  return (
    <>
      {shown.map((kind) => {
        const { mark, label } = REACTION_WORDS[kind];
        const mine = given.get(kind)?.mine ?? false;
        const count = given.get(kind)?.count ?? 0;
        const disabled = !may(kind) || react.pending;
        return (
          <Pressable
            key={kind}
            accessibilityRole="button"
            accessibilityState={{ selected: mine, disabled }}
            accessibilityLabel={count > 0 ? `${label}, ${count}` : label}
            disabled={disabled}
            // 44 tall to the finger, small to the eye.
            hitSlop={{ top: 9, bottom: 9, left: 4, right: 4 }}
            onPress={() => {
              setChoosing(false);
              react.fire({ ...at, postId: post.id, kind, on: !mine });
            }}
            className="px-3 py-1 rounded-lg"
            style={{ backgroundColor: mine ? colors.bgSunken : colors.fill }}
          >
            <Line tone={mine ? "strong" : undefined}>
              {mark}
              {kind === LEADER_REACTION ? ` ${label}` : ""}
              {count > 0 ? ` ${count}` : ""}
            </Line>
          </Pressable>
        );
      })}
      {own ? null : (
        <Button quiet label={choosing ? "Done" : "React"} onPress={() => setChoosing(!choosing)} />
      )}
      <Problem error={react.error} />
    </>
  );
}

export function PostCard({
  post,
  at,
  nested,
  own,
  leads,
  onReply,
  onMore,
  onBlocked,
}: {
  post: W.ReadPostItem;
  at: { readId: string; threadId: string };
  nested?: boolean;
  own: boolean;
  leads: boolean;
  /** Set where the reader may write here. */
  onReply?: () => void;
  /** Edit, pin, delete: whatever this reader may do to it; not set when that is nothing. */
  onMore?: () => void;
  onBlocked?: () => void;
}) {
  const colors = useColors();
  const router = useRouter();
  const name = personName(post.author);
  const { author } = post;
  const openAuthor = author ? () => router.push(`/u/${author.username}`) : undefined;

  return (
    <View className={`${CARD} flex-row p-3 mb-2`}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Open ${name}'s profile`}
        disabled={!openAuthor}
        onPress={openAuthor}
        hitSlop={4}
      >
        <Avatar profile={post.author} size={nested ? 32 : 36} style={{ marginRight: 10 }} />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Byline
          name={own ? "You" : name}
          meta={[
            post.isPinned ? "Pinned" : null,
            relativeTime(post.createdAt),
            post.isEdited ? "edited" : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          onPressName={openAuthor}
          action={
            <>
              {onMore ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`More for the post by ${own ? "you" : name}`}
                  onPress={onMore}
                  className="w-11 h-11 items-center justify-center"
                >
                  <DotsThree color={colors.textSecondary} size={18} weight="bold" />
                </Pressable>
              ) : null}
              <ReportButton
                person={post.author}
                targetType="club_post"
                targetId={post.id}
                onBlocked={onBlocked}
              />
            </>
          }
        />

        <SpoilerGate covers={post.hasSpoiler && !own} body={post.content}>
          {post.hasPhoto ? (
            <PostPhoto postId={post.id} alt={post.imageAlt ?? `Picture posted by ${name}`} />
          ) : null}
        </SpoilerGate>
        {post.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}

        <View className="flex-row items-center mt-3 gap-2 flex-wrap">
          <Reactions post={post} at={at} leads={leads} own={own} />
          {onReply ? (
            <Button
              quiet
              label="Reply"
              accessibilityLabel={`Reply to ${own ? "your post" : name}`}
              onPress={onReply}
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}
